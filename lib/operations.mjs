import {walletStatus} from './wallet.mjs';
import {createHash} from 'node:crypto';
import {admissionPrice,isModelCheckoutTest,isTestCheckoutEvent} from './payments.mjs';
import {addCalendarMonths,dayMilliseconds} from './member-lifecycle.mjs';
import {invoiceQrGif} from './email-templates.mjs';
import {createBackups} from './operations-backups.mjs';
import {defaultReleaseTemplates} from './release-templates.mjs';
import {releaseFilename,releasePdf} from './release-pdf.mjs';

const hour=3_600_000;
const roles=['model','photographer'];
const usableEvent=event=>event&&!isTestCheckoutEvent(event.id)&&!isModelCheckoutTest(event.id)&&!event.removedDraftAt;
const upcoming=event=>usableEvent(event)&&event.status==='published'&&Date.parse(event.startsAt)>Date.now();
const reminderDefaults={enabled:true,hours:[168,24,2]};
const backupDefaults={enabled:true,retention:7};

export function createOperations(store,{payments,mailer,siteOrigin,releaseBranding,eventById,getEvents,countedSpots,spotsLeft,check,requireUser,requireStaff,body,send,text}){
 const {one,all,run,audit,db,withRequest}=store;
 const readSettings=async(name,defaults)=>{
  const row=await one('SELECT data FROM operation_settings WHERE name=?',name);
  return row?{...defaults,...JSON.parse(row.data)}:defaults;
 };
 const saveSettings=(name,data)=>run('INSERT INTO operation_settings(name,data) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET data=excluded.data',name,JSON.stringify(data));
 const backups=createBackups(store,readSettings,saveSettings);
 const transaction=async work=>{
  await db.exec('BEGIN IMMEDIATE');
  try{const result=await work();await db.exec('COMMIT');return result;}
  catch(error){await db.exec('ROLLBACK');throw error;}
 };
 const eligibleMember=user=>user&&roles.includes(user.role)&&user.status==='approved'&&!user.must_change&&!user.requires_email_verification;
 async function bookingRows(event){
  const rows=await all(`SELECT r.id,r.event_id,r.user_id,r.status,u.name,u.email,u.role,u.status AS member_status,
   p.status AS payment_status,p.amount_cents,p.refunded_cents,p.live_mode,i.amount_cents AS admission_cents,
   v.amount_cents AS villa_cents,c.checked_at
   FROM requests r JOIN users u ON u.id=r.user_id
   LEFT JOIN event_payments p ON p.request_id=r.id LEFT JOIN event_invoices i ON i.request_id=r.id
   LEFT JOIN event_villa_bookings v ON v.request_id=r.id LEFT JOIN event_checkins c ON c.request_id=r.id
   WHERE r.event_id=? AND r.status='approved' AND u.role IN ('model','photographer') AND u.status='approved'
   AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%'
   AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)
   AND NOT EXISTS(SELECT 1 FROM event_member_cancellations x WHERE x.request_id=r.id)
   ORDER BY u.role,u.name,r.id`,event.id);
  return rows.filter(row=>{
   const free=(row.admission_cents??admissionPrice(event,row.role))+(row.villa_cents??0)===0;
   return row.payment_status==='paid'?row.refunded_cents<row.amount_cents:
    free&&(!row.payment_status||row.payment_status==='expired');
  });
 }
 async function booking(id,user){
  const request=await one('SELECT id,event_id,user_id FROM requests WHERE id=?',id);
  check(request&&(!user||request.user_id===user.id),'Booking not found.',404);
  const event=await eventById(request.event_id);
  check(usableEvent(event),'Shoot not found.',404);
  const attendee=(await bookingRows(event)).find(row=>row.id===id);
  check(attendee,'An active confirmed booking is required.',409);
  return {event,attendee};
 }
 const defaultRelease=role=>readSettings('release-default-'+role,defaultReleaseTemplates[role]);
 async function configuredRelease(eventId,role){
  const form=await one('SELECT * FROM event_release_forms WHERE event_id=?',eventId);
  if(form&&Number(form.enabled)!==2)return Number(form.enabled)===1?{...form,source:'event'}:null;
  const defaults=await defaultRelease(role);
  return defaults.enabled?{...defaults,source:role}:null;
 }
 const copyPath=(requestId,source,version,admin=false)=>
  '/api/'+(admin?'admin/':'')+'operations/release-copy/'+encodeURIComponent(requestId)+'/'+source+'/'+version;
 async function signedRelease(requestId,source,version){
  return source==='event'
   ?one('SELECT * FROM event_release_signatures WHERE request_id=? AND version=?',requestId,version)
   :one('SELECT * FROM event_default_release_signatures WHERE request_id=? AND role=? AND version=?',requestId,source,version);
 }
 async function releaseCopies(id,forMember=false){
  const rows=await all(`SELECT s.*,r.event_id,e.data AS event_data
   FROM requests r JOIN events e ON e.id=r.event_id JOIN (
    SELECT request_id,'event' AS source,version,title,signer,signed_at,event_snapshot FROM event_release_signatures
    UNION ALL
    SELECT request_id,role AS source,version,title,signer,signed_at,event_snapshot FROM event_default_release_signatures
   ) s ON s.request_id=r.id
   WHERE ${forMember?'r.user_id':'r.id'}=? ORDER BY s.signed_at DESC,s.version DESC,s.source,s.request_id`,id);
  return rows.map(({event_data,event_snapshot,...row})=>{
   const snapshot=JSON.parse(event_snapshot||'{}'),event=JSON.parse(event_data);
   return {...row,eventTitle:snapshot.title||event.title,
    downloadUrl:copyPath(row.request_id,row.source,row.version,forMember)};
  });
 }
 async function releaseInfo(requestId,eventId,role,full=false){
  const form=await configuredRelease(eventId,role);
  if(!form)return null;
  const signature=await signedRelease(requestId,form.source,form.version);
  return {title:signature?.title??form.title,source:form.source,version:form.version,signed:Boolean(signature),
   ...(signature?{signer:signature.signer,signed_at:signature.signed_at,downloadUrl:copyPath(requestId,form.source,form.version)}:{}),
   ...(full?{body:signature?.body??form.body}:{})};
 }
 async function memberBookingInfo(request,event,full=false){
  const copies=await releaseCopies(request.id);
  if(request.status!=='approved'||!usableEvent(event))return copies.length?{releaseCopies:copies}:{};
  const attendee=(await bookingRows(event)).find(row=>row.id===request.id);
  if(!attendee)return copies.length?{releaseCopies:copies}:{};
  const release=await releaseInfo(request.id,event.id,attendee.role,full);
  if(release)release.canSign=event.status==='published'&&Date.parse(event.endsAt||event.startsAt)>Date.now();
  return {wallets:siteOrigin&&upcoming(event)?walletStatus():{},checkinQr:siteOrigin?'/api/operations/check-in-qr/'+request.id:null,checkedInAt:attendee.checked_at,release,releaseCopies:copies};
 }
 async function saveReleasePdf(requestId,source,signature,snapshot,queueEmail=false){
  const content=await releasePdf(snapshot,signature,source,requestId,await releaseBranding());
  await run(`INSERT INTO event_release_documents(request_id,source,version,pdf,retry_after)
   VALUES(?,?,?,?,?) ON CONFLICT(request_id,source,version) DO NOTHING`,
   requestId,source,signature.version,content.toString('base64'),queueEmail?Date.now():null);
 }
 async function downloadRelease(requestId,source,version,user,res,admin=false){
  const request=await one(`SELECT r.user_id,e.data,u.role FROM requests r JOIN events e ON e.id=r.event_id
   JOIN users u ON u.id=r.user_id WHERE r.id=?`,requestId);
  check(request&&(admin||request.user_id===user.id),'Signed release not found.',404);
  const signature=await signedRelease(requestId,source,version);
  check(signature,'Signed release not found.',404);
  const pdf=()=>one('SELECT pdf FROM event_release_documents WHERE request_id=? AND source=? AND version=?',requestId,source,version);
  let saved=await pdf();
  if(!saved){
   const stored=JSON.parse(signature.event_snapshot||'{}');
   const snapshot=stored.title?stored:{...JSON.parse(request.data),role:request.role};
   await saveReleasePdf(requestId,source,signature,snapshot);
   saved=await pdf();
  }
  const content=Buffer.from(saved.pdf,'base64');
  res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':content.length,
   'Content-Disposition':`attachment; filename="${releaseFilename(requestId,source,version)}"`,'Cache-Control':'private, no-store'});
  return res.end(content);
 }
 async function sendReleaseEmail(requestId,source,version){
  if(!mailer.configured)return false;
  try{
   const message=await withRequest(async()=>{
    const now=Date.now();
    const claimed=await run(`UPDATE event_release_documents SET retry_after=? WHERE request_id=? AND source=? AND version=?
     AND sent_at IS NULL AND retry_after<=?`,now+300_000,requestId,source,version,now);
    if(!claimed.changes)return null;
    const document=await one(`SELECT d.pdf,u.name,u.email FROM event_release_documents d JOIN requests r ON r.id=d.request_id
     JOIN users u ON u.id=r.user_id WHERE d.request_id=? AND d.source=? AND d.version=? AND u.id NOT LIKE 'deleted-%'`,requestId,source,version);
    if(!document)return null;
    const signature=await signedRelease(requestId,source,version);
    return signature?{member:document,eventTitle:JSON.parse(signature.event_snapshot).title,signature,
     filename:releaseFilename(requestId,source,version),content:Buffer.from(document.pdf,'base64')}:null;
   });
   if(!message)return Boolean((await withRequest(()=>one('SELECT sent_at FROM event_release_documents WHERE request_id=? AND source=? AND version=?',requestId,source,version)))?.sent_at);
   if(!await mailer.releaseSigned(message))return false;
   await withRequest(()=>run('UPDATE event_release_documents SET sent_at=?,retry_after=NULL WHERE request_id=? AND source=? AND version=?',
    new Date().toISOString(),requestId,source,version));
   return true;
  }catch(error){
   console.warn('Release email will retry.',error.code??'UNKNOWN');
   return false;
  }
 }
 async function drainReleaseEmails(){
  if(!mailer.configured)return;
  const pending=await withRequest(()=>all(`SELECT request_id,source,version FROM event_release_documents
   WHERE sent_at IS NULL AND retry_after<=? ORDER BY retry_after,request_id LIMIT 20`,Date.now()));
  for(const item of pending)await sendReleaseEmail(item.request_id,item.source,item.version);
 }
 async function waitlistFor(eventId,userId){
  const row=await one(`SELECT w.role,w.status,w.joined_at,w.offer_until FROM event_waitlists w JOIN users u ON u.id=w.user_id
   WHERE w.event_id=? AND w.user_id=? AND w.status IN ('waiting','offered') AND w.role=u.role AND u.status='approved'`,eventId,userId);
  if(row?.status==='offered'&&Number(row.offer_until)<=Date.now())return null;
  return row??null;
 }
 async function offer(event,userId){
  check(upcoming(event),'The shoot is closed.',409);
  const entry=await one(`SELECT w.*,u.status AS member_status FROM event_waitlists w JOIN users u ON u.id=w.user_id
   WHERE w.event_id=? AND w.user_id=? AND w.status='waiting' AND u.role=w.role AND u.status='approved'
   AND NOT EXISTS(SELECT 1 FROM signup_verifications s WHERE s.user_id=u.id)`,event.id,userId);
  check(entry,'Waiting member not found.',404);
  check(spotsLeft(event,await countedSpots(event.id,true))[entry.role]>0,'No available spots for this role.',409);
  const deadline=Math.min(Date.now()+24*hour,Date.parse(event.startsAt));
  await run("UPDATE event_waitlists SET status='offered',offer_until=?,notified_at=NULL,claim_until=0 WHERE event_id=? AND user_id=?",deadline,event.id,userId);
 }
 async function waitlistJoin(user,eventId){
  check(eligibleMember(user),'An approved member account is required.',403);
  const event=await eventById(eventId);
  check(upcoming(event),'The shoot is closed.',409);
  const request=await one('SELECT r.status,p.status AS payment_status FROM requests r LEFT JOIN event_payments p ON p.request_id=r.id WHERE r.event_id=? AND r.user_id=?',eventId,user.id);
  check(!request||request.status==='withdrawn'||(request.status==='pending'&&request.payment_status==='expired'),'You already have a booking or request for this shoot.',409);
  if(await waitlistFor(eventId,user.id))return;
  const queued=await one("SELECT 1 FROM event_waitlists w JOIN users u ON u.id=w.user_id WHERE w.event_id=? AND w.role=? AND w.status='waiting' AND u.status='approved' AND u.role=w.role AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id) LIMIT 1",event.id,user.role);
  check(queued||spotsLeft(event,await countedSpots(event.id,true))[user.role]===0,'A spot is available. Use Request a Spot.',409);
  await run(`INSERT INTO event_waitlists(event_id,user_id,role,status,joined_at) VALUES(?,?,?,'waiting',?)
   ON CONFLICT(event_id,user_id) DO UPDATE SET role=excluded.role,status='waiting',joined_at=excluded.joined_at,offer_until=NULL,notified_at=NULL,claim_until=0`,
   eventId,user.id,user.role,new Date().toISOString());
 }
 function eventSummary(event){return {id:event.id,title:event.title,startsAt:event.startsAt,endsAt:event.endsAt,status:event.status,location:event.location};}
 async function memberRoutes(p,method,user,req,res){
  requireUser(user);
  check(roles.includes(user.role),'Member access is required.',403);
  if(p==='/api/operations/waitlists'&&method==='GET'){
   const entries=await all("SELECT w.*,e.data FROM event_waitlists w JOIN events e ON e.id=w.event_id WHERE w.user_id=? AND w.status IN ('waiting','offered','expired') ORDER BY w.joined_at",user.id);
   return send(res,{entries:entries.flatMap(({data,...entry})=>{const event=JSON.parse(data);return upcoming(event)?[{...entry,event:eventSummary(event),status:entry.status==='offered'&&Number(entry.offer_until)<=Date.now()?'expired':entry.status}]:[];})});
  }
  const copy=p.match(/^\/api\/operations\/release-copy\/([a-zA-Z0-9_-]{1,100})\/(event|model|photographer)\/(\d{1,9})$/);
  if(copy&&method==='GET')return downloadRelease(copy[1],copy[2],Number(copy[3]),user,res);
  check(eligibleMember(user),'An approved member account is required.',403);
  if(p==='/api/operations/waitlists'&&method==='POST'){
   const input=await body(req),eventId=text(input.eventId,100);
   await transaction(()=>waitlistJoin(user,eventId));
   return send(res,{ok:true},201);
  }
  if(p==='/api/operations/waitlists'&&method==='DELETE'){
   const {eventId}=await body(req);
   await run("UPDATE event_waitlists SET status='removed',offer_until=NULL WHERE event_id=? AND user_id=? AND status IN ('waiting','offered')",text(eventId,100),user.id);
   return send(res,{ok:true});
  }
  const qr=p.match(/^\/api\/operations\/check-in-qr\/([a-zA-Z0-9_-]{1,100})$/);
  if(qr&&method==='GET'){
   await booking(qr[1],user);
   check(siteOrigin,'Site origin is not configured.',503);
   const image=invoiceQrGif(new URL('/#invoice/'+encodeURIComponent(qr[1]),siteOrigin).href);
   res.writeHead(200,{'Content-Type':'image/gif','Content-Length':image.length,'Cache-Control':'private, no-store'});
   return res.end(image);
  }
  const signature=p.match(/^\/api\/operations\/release\/([a-zA-Z0-9_-]{1,100})$/);
  if(signature&&method==='POST'){
   const input=await body(req),signer=text(input.signer,160);
   check(signer.length>=2&&input.consent===true,'Enter your full name and confirm your agreement.');
   const signed=await transaction(async()=>{
    const {event,attendee}=await booking(signature[1],user);
    check(event.status==='published'&&Date.parse(event.endsAt||event.startsAt)>Date.now(),'The release signing period has ended.',409);
    const form=await configuredRelease(event.id,attendee.role);
    const source=input.source??'event';
    check(form&&form.source===source&&form.version===Number(input.version),'The release has changed. Reopen the current form.',409);
    const snapshot={title:event.title,startsAt:event.startsAt,endsAt:event.endsAt,timeZone:event.timeZone,location:event.location,role:attendee.role};
    const snapshotJson=JSON.stringify(snapshot);
    const digest=createHash('sha256').update(JSON.stringify([form.title,form.body,form.version,form.source,event.id,snapshotJson])).digest('hex');
    const signedAt=new Date().toISOString();
    const record={title:form.title,body:form.body,version:form.version,signer,signed_at:signedAt,document_hash:digest};
    let inserted;
    if(form.source==='event'){
     inserted=await run(`INSERT INTO event_release_signatures(request_id,version,title,body,signer,signed_at,document_hash,event_snapshot)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(request_id,version) DO NOTHING`,signature[1],form.version,form.title,form.body,signer,signedAt,digest,snapshotJson);
    }else{
     inserted=await run(`INSERT INTO event_default_release_signatures(request_id,role,version,title,body,signer,signed_at,document_hash,event_snapshot)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(request_id,role,version) DO NOTHING`,signature[1],form.source,form.version,form.title,form.body,signer,signedAt,digest,snapshotJson);
    }
    if(inserted.changes){
     await saveReleasePdf(signature[1],source,record,snapshot,true);
     await audit(user.id,'event.release-signed',signature[1]);
    }
    return {source,version:form.version};
   });
   // SMTP runs after the signature and PDF commit and after the database connection is released.
   return async()=>{
    const emailSent=await sendReleaseEmail(signature[1],signed.source,signed.version);
    send(res,{ok:true,emailSent,emailConfigured:mailer.configured},201);
   };
  }
  check(false,'Operations endpoint not found.',404);
 }
 async function inactiveAccounts(){
  const rows=await all(`SELECT u.id,u.name,u.email,u.role,COALESCE(l.last_login_at,u.created) AS activity_at,
   n.warned_at,n.delete_after,h.created AS paused_at FROM users u LEFT JOIN user_logins l ON l.user_id=u.id
   LEFT JOIN account_inactivity_notices n ON n.user_id=u.id LEFT JOIN account_inactivity_holds h ON h.user_id=u.id
   WHERE u.role IN ('model','photographer') AND u.status IN ('approved','pending')
   AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%' ORDER BY activity_at,u.id`);
  return rows.filter(row=>addCalendarMonths(row.activity_at,18)<=Date.now()||row.warned_at||row.paused_at)
   .map(row=>({...row,inactiveAt:new Date(addCalendarMonths(row.activity_at,18)).toISOString()}));
 }
 async function analytics(events){
  const paymentsByEvent=await all(`SELECT r.event_id,p.live_mode,COUNT(*) AS count,SUM(p.amount_cents) AS gross,
   SUM(p.refunded_cents) AS refunded FROM event_payments p JOIN requests r ON r.id=p.request_id WHERE p.status='paid' GROUP BY r.event_id,p.live_mode`);
  const members=await all("SELECT role,status,COUNT(*) AS count FROM users WHERE role IN ('model','photographer') AND id NOT LIKE 'deleted-%' AND id NOT LIKE 'model-qa-%' GROUP BY role,status");
  const result=[];
  for(const event of events){
   const attendees=await bookingRows(event),live=paymentsByEvent.find(row=>row.event_id===event.id&&Number(row.live_mode)===1);
   const test=paymentsByEvent.find(row=>row.event_id===event.id&&Number(row.live_mode)===0);
   const expense=await one('SELECT amount_cents FROM event_expenses WHERE event_id=?',event.id);
   const wait=await one("SELECT COUNT(*) AS count FROM event_waitlists WHERE event_id=? AND status IN ('waiting','offered')",event.id);
   result.push({...eventSummary(event),modelCount:attendees.filter(row=>row.role==='model').length,photographerCount:attendees.filter(row=>row.role==='photographer').length,
    checkins:attendees.filter(row=>row.checked_at).length,gross:Number(live?.gross??0),refunds:Number(live?.refunded??0),
    profit:expense?Number(live?.gross??0)-Number(live?.refunded??0)-expense.amount_cents:null,
    margin:live&&Number(live.gross)>Number(live.refunded)&&expense?100*(Number(live.gross)-Number(live.refunded)-expense.amount_cents)/(Number(live.gross)-Number(live.refunded)):null,
    testGross:Number(test?.gross??0),expense:expense?.amount_cents??null,waitlist:Number(wait.count)});
  }
  return {events:result,members:members.map(row=>({...row,count:Number(row.count)}))};
 }
 async function adminRoutes(p,method,user,req,res,url){
  requireStaff(user,'admin-operations');
  const section=url.searchParams.get('section')||'check-in';
  const copy=p.match(/^\/api\/admin\/operations\/release-copy\/([a-zA-Z0-9_-]{1,100})\/(event|model|photographer)\/(\d{1,9})$/);
  if(copy&&method==='GET')return downloadRelease(copy[1],copy[2],Number(copy[3]),user,res,true);
  if(p.startsWith('/api/admin/operations/backups/')&&method==='GET'){
   requireStaff(user,'staff');
   check(await backups.download(p.slice('/api/admin/operations/backups/'.length),res),'Backup not found.',404);
   return;
  }
  if(method==='GET'&&p==='/api/admin/operations'){
   const events=(await getEvents()).filter(usableEvent).sort((a,b)=>String(b.startsAt).localeCompare(String(a.startsAt)));
   let event=events.find(event=>event.id===url.searchParams.get('event'))??events[0];
   const focus=url.searchParams.get('booking');
   if(focus&&section==='check-in')event=(await booking(focus)).event;
   const data={events:events.map(eventSummary),event:event?eventSummary(event):null,focus};
   if(section==='check-in'&&event){
    data.attendees=await Promise.all((await bookingRows(event)).map(async row=>({...row,release:await releaseInfo(row.id,event.id,row.role)})));
   }else if(section==='waitlists'&&event){
    data.waitlist=await all(`SELECT w.*,u.name,u.email FROM event_waitlists w JOIN users u ON u.id=w.user_id
     WHERE w.event_id=? ORDER BY w.role,w.joined_at,w.user_id`,event.id);
    data.spots=spotsLeft(event,await countedSpots(event.id,true));
   }else if(section==='releases'){
    data.defaults=await Promise.all(roles.map(async role=>({role,...await defaultRelease(role)})));
    if(event){
     data.form=await one('SELECT * FROM event_release_forms WHERE event_id=?',event.id);
     const custom=await all(`SELECT s.*,u.name,u.role,'event' AS source FROM event_release_signatures s JOIN requests r ON r.id=s.request_id
      JOIN users u ON u.id=r.user_id WHERE r.event_id=?`,event.id);
     const defaults=await all(`SELECT s.*,u.name,s.role AS source FROM event_default_release_signatures s JOIN requests r ON r.id=s.request_id
      JOIN users u ON u.id=r.user_id WHERE r.event_id=?`,event.id);
     data.signatures=[...custom,...defaults].sort((a,b)=>b.signed_at.localeCompare(a.signed_at))
      .map(row=>({...row,downloadUrl:copyPath(row.request_id,row.source,row.version,true)}));
     data.attendees=await Promise.all((await bookingRows(event)).map(async row=>({...row,release:await releaseInfo(row.id,event.id,row.role)})));
    }
   }else if(section==='reminders'){
    data.settings=await readSettings('reminders',reminderDefaults);
    data.deliveries=await all(`SELECT d.*,u.name,e.data FROM event_reminder_deliveries d JOIN requests r ON r.id=d.request_id
     JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id WHERE d.sent_at IS NOT NULL ORDER BY d.sent_at DESC LIMIT 100`);
    data.deliveries=data.deliveries.map(({data,...row})=>({...row,eventTitle:JSON.parse(data).title}));
    data.emailConfigured=mailer.configured;
   }else if(section==='analytics')Object.assign(data,await analytics(events));
   else if(section==='inactive')data.members=await inactiveAccounts();
   else if(section==='backups'){
    requireStaff(user,'staff');
    data.settings=await readSettings('backups',backupDefaults);
    data.backups=await backups.list();
    Object.assign(data,backups.status());
   }
   return send(res,data);
  }
  if(method==='POST'&&p==='/api/admin/operations'){
   const input=await body(req),action=input.action,eventId=text(input.eventId,100),memberId=text(input.memberId,100);
   if(action==='backup-now'){
    requireStaff(user,'staff');
    return async()=>{try{send(res,await backups.create());}catch(error){send(res,{error:error.message},error.status??500);}};
   }
   if(action==='reminders-run')return async()=>{await runJobs();send(res,{ok:true});};
   await transaction(async()=>{
    if(action==='check-in'||action==='undo-check-in'){
     const id=text(input.requestId,100),{event,attendee}=await booking(id);
     if(action==='check-in'){
      await run('DELETE FROM creative_absences WHERE request_id=?',id);
      const release=await releaseInfo(id,event.id,attendee.role);
      check(!release||release.signed,'The attendee must sign the current release first.',409);
      await run('INSERT INTO event_checkins VALUES(?,?,?) ON CONFLICT(request_id) DO NOTHING',id,new Date().toISOString(),user.id);
     }else await run('DELETE FROM event_checkins WHERE request_id=?',id);
    }else if(action==='offer'||action==='remove-waitlist'){
     if(action==='offer')await offer(await eventById(eventId),memberId);
     else await run("UPDATE event_waitlists SET status='removed',offer_until=NULL WHERE event_id=? AND user_id=? AND status IN ('waiting','offered')",eventId,memberId);
    }else if(action==='release-default-save'){
     const role=text(input.role,30);
     check(roles.includes(role),'Choose model or photographer.');
     const title=text(input.title,160),releaseBody=text(input.body,12000),enabled=input.enabled===true;
     check(title&&releaseBody,'Enter a release title and text.');
     const previous=await defaultRelease(role);
     const version=previous.version+Number(previous.title!==title||previous.body!==releaseBody);
     await saveSettings('release-default-'+role,{title,body:releaseBody,enabled,version});
    }else if(action==='release-save'){
     await eventById(eventId);
     const mode=input.mode??(input.enabled===true?'custom':'disabled');
     check(['custom','disabled','defaults'].includes(mode),'Choose a release option.');
     const title=text(input.title,160),releaseBody=text(input.body,12000);
     check(mode!=='custom'||(title&&releaseBody),'Enter a title and your approved release text before enabling it.');
     const previous=await one('SELECT * FROM event_release_forms WHERE event_id=?',eventId);
     const version=previous?previous.version+Number(previous.title!==title||previous.body!==releaseBody):1;
     const enabled=mode==='defaults'?2:Number(mode==='custom');
     await run(`INSERT INTO event_release_forms VALUES(?,?,?,?,?,?) ON CONFLICT(event_id) DO UPDATE SET
      title=excluded.title,body=excluded.body,version=excluded.version,enabled=excluded.enabled,updated=excluded.updated`,eventId,title,releaseBody,version,enabled,new Date().toISOString());
    }else if(action==='reminders-settings'){
     check(Array.isArray(input.hours)&&input.hours.every(value=>[168,24,2].includes(value)),'Choose valid reminder times.');
     await saveSettings('reminders',{enabled:input.enabled===true,hours:[...new Set(input.hours)]});
    }else if(action==='expense'){
     await eventById(eventId);
     check(Number.isSafeInteger(input.amountCents)&&input.amountCents>=0&&input.amountCents<=100_000_000,'Enter valid expenses.');
     await run('INSERT INTO event_expenses VALUES(?,?) ON CONFLICT(event_id) DO UPDATE SET amount_cents=excluded.amount_cents',eventId,input.amountCents);
    }else if(['inactive-pause','inactive-resume','inactive-extend'].includes(action)){
     const member=await one("SELECT id FROM users WHERE id=? AND role IN ('model','photographer') AND id NOT LIKE 'deleted-%' AND id NOT LIKE 'model-qa-%'",memberId);
     check(member,'Member not found.',404);
     if(action==='inactive-pause')await run('INSERT INTO account_inactivity_holds VALUES(?,?) ON CONFLICT(user_id) DO NOTHING',memberId,new Date().toISOString());
     else if(action==='inactive-resume'){
      await run('DELETE FROM account_inactivity_holds WHERE user_id=?',memberId);
      await run('DELETE FROM account_inactivity_notices WHERE user_id=?',memberId);
     }else{
      const days=Number(input.days),notice=await one('SELECT delete_after FROM account_inactivity_notices WHERE user_id=? AND warned_at IS NOT NULL',memberId);
      check(notice&&Number.isInteger(days)&&days>=1&&days<=365,'Choose an extension of 1–365 days for a warned member.');
      await run('UPDATE account_inactivity_notices SET delete_after=? WHERE user_id=?',new Date(Math.max(Date.now(),Date.parse(notice.delete_after))+days*dayMilliseconds).toISOString(),memberId);
     }
    }else if(action==='backup-settings'){
     requireStaff(user,'staff');
     const retention=Number(input.retention);
     check(Number.isInteger(retention)&&retention>=1&&retention<=30,'Choose retention between 1 and 30 backups.');
     await saveSettings('backups',{enabled:input.enabled===true,retention});
    }else check(false,'Unknown operation.');
    await audit(user.id,'operations.'+action,eventId||memberId||'');
   });
   return send(res,{ok:true});
  }
  check(false,'Operations endpoint not found.',404);
 }
 let job;
 async function sweep(){
  const deliveries=await withRequest(async()=>{
   const events=(await getEvents()).filter(upcoming),settings=await readSettings('reminders',reminderDefaults);
   return transaction(async()=>{
    const now=Date.now(),messages=[];
    await run("UPDATE event_waitlists SET status='expired' WHERE status='offered' AND offer_until<=?",now);
    for(const event of events){
     const waiters=await all(`SELECT w.user_id,w.role FROM event_waitlists w JOIN users u ON u.id=w.user_id
      WHERE w.event_id=? AND w.status='waiting' AND u.status='approved' AND u.role=w.role
      AND NOT EXISTS(SELECT 1 FROM signup_verifications s WHERE s.user_id=u.id)
      ORDER BY w.joined_at,w.user_id`,event.id);
     for(const waiter of waiters){
      if(spotsLeft(event,await countedSpots(event.id,true))[waiter.role]>0)await offer(event,waiter.user_id);
     }
     if(mailer.configured){
      const offers=await all(`SELECT w.*,u.email,u.name FROM event_waitlists w JOIN users u ON u.id=w.user_id WHERE w.event_id=?
       AND w.status='offered' AND w.offer_until>? AND w.notified_at IS NULL AND w.claim_until<=?`,event.id,now,now);
      for(const entry of offers){
       await run('UPDATE event_waitlists SET claim_until=? WHERE event_id=? AND user_id=?',now+600_000,event.id,entry.user_id);
       messages.push({kind:'offer',event,entry});
      }
      if(settings.enabled){
       const remaining=(Date.parse(event.startsAt)-now)/hour;
       const offset=settings.hours.filter(value=>remaining<=value).sort((a,b)=>a-b)[0];
       if(offset!==undefined){
        for(const attendee of await bookingRows(event)){
         const existing=await one('SELECT sent_at,claim_until FROM event_reminder_deliveries WHERE request_id=? AND starts_at=? AND hours_before=?',attendee.id,event.startsAt,offset);
         if(existing&&(existing.sent_at||Number(existing.claim_until)>now))continue;
         await run(`INSERT INTO event_reminder_deliveries(request_id,starts_at,hours_before,claim_until) VALUES(?,?,?,?)
          ON CONFLICT(request_id,starts_at,hours_before) DO UPDATE SET claim_until=excluded.claim_until`,attendee.id,event.startsAt,offset,now+600_000);
         messages.push({kind:'reminder',event,attendee,offset});
        }
       }
      }
     }
    }
    return messages;
   });
  });
  for(const message of deliveries){
   if(message.kind==='offer'){
    const {event,entry}=message;
    const current=await withRequest(()=>one("SELECT 1 FROM event_waitlists WHERE event_id=? AND user_id=? AND status='offered' AND offer_until=? AND offer_until>?",event.id,entry.user_id,entry.offer_until,Date.now()));
    if(current&&await mailer.waitlistOffer(entry,event))await withRequest(()=>run('UPDATE event_waitlists SET notified_at=? WHERE event_id=? AND user_id=? AND status=\'offered\' AND offer_until=?',new Date().toISOString(),event.id,entry.user_id,entry.offer_until));
   }else{
    const {event,attendee,offset}=message;
    const current=await withRequest(async()=>{
     const fresh=await one('SELECT data FROM events WHERE id=?',event.id);
     const updated=fresh&&JSON.parse(fresh.data);
     return upcoming(updated)&&updated.startsAt===event.startsAt&&(await bookingRows(updated)).some(row=>row.id===attendee.id);
    });
    if(current&&await mailer.eventReminder(attendee,event,offset))await withRequest(()=>run('UPDATE event_reminder_deliveries SET sent_at=? WHERE request_id=? AND starts_at=? AND hours_before=?',new Date().toISOString(),attendee.id,event.startsAt,offset));
   }
  }
 }
 function runJobs(){
  if(!job)job=drainReleaseEmails().catch(error=>console.warn('Release emails will retry.',error.code??'UNKNOWN'))
   .then(sweep).catch(error=>console.warn('Event operations will retry.',error.code??error.message)).finally(()=>{job=null;});
  return job;
 }
 return {bookingRows,booking,upcoming,usableEvent,transaction,memberRoutes,adminRoutes,memberBookingInfo,memberReleaseCopies:memberId=>releaseCopies(memberId,true),waitlistFor,runJobs,backupTick:()=>backups.tick().catch(error=>console.warn('Scheduled backup will retry.',error.code??error.message))};
}
