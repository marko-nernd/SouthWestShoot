import {id,digest} from './auth.mjs';
import {releasePdf} from './release-pdf.mjs';
import {walletStatus} from './wallet.mjs';

const timestamp=()=>new Date().toISOString();
const selectedRoles=['model','photographer'];
export function createStudio(store,deps,community){
 const {all,one,run,audit,withRequest}=store;
 const {requireStaff,body,send,check,text,eventById,getEvents,usableEvent,upcoming,booking,transaction,
  localShootTime,shootTimeFormatter,completedShoot,releaseBranding,payments,mailer,siteOrigin,limit,eventData}=deps;
 const {notify,roster,reliability,rewards}=community;
 const mailingAddress=process.env.CAMPAIGN_POSTAL_ADDRESS?.trim();
 async function duplicate(user,input){
  const original=await eventById(input.eventId);
  check(usableEvent(original),'Choose a regular shoot.');
  const {removedDraftAt,archivedAt,...content}=original;
  const event=await eventData({...content,title:('Copy of '+original.title).slice(0,160),status:'draft'},id());
  await run('INSERT INTO events VALUES(?,?)',event.id,JSON.stringify(event));
  await run(`INSERT INTO event_release_forms(event_id,title,body,version,enabled,updated)
    SELECT ?,title,body,1,enabled,? FROM event_release_forms WHERE event_id=?`,event.id,timestamp(),original.id);
  await audit(user.id,'shoot.duplicated',event.id);
  return {event};
 }
 async function attendance(event){
  const attendees=await roster(event);
  const slots=await all(`SELECT s.*,u.name FROM creative_slots s JOIN requests r ON r.id=s.request_id JOIN users u ON u.id=r.user_id
   WHERE r.event_id=? ORDER BY s.starts_at,u.name`,event.id);
  return {attendees,slots:slots.filter(slot=>attendees.some(row=>row.id===slot.request_id)),complete:completedShoot(event),open:upcoming(event)};
 }
 async function assign(input){
  const {event,attendee}=await booking(text(input.requestId,100));
  check(event.id===input.eventId&&upcoming(event),'Choose a confirmed booking for this future shoot.',409);
  const day=text(input.date,10),start=text(input.start,5),end=text(input.end,5),location=text(input.location,200),note=text(input.note,400);
  check(location&&/^\d{4}-\d\d-\d\d$/.test(day)&&[start,end].every(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t))&&start<end,'Choose a date, a start before the end, and a location.');
  const formatter=shootTimeFormatter(event.timeZone||'America/Phoenix');
  const from=localShootTime(day,start,formatter),to=localShootTime(day,end,formatter);
  const valid=event.schedule?.length?event.schedule.some(d=>d.date===day&&start>=d.startTime&&end<=d.endTime)
   :Date.parse(from)>=Date.parse(event.startsAt)&&(event.endsAt?Date.parse(to)<=Date.parse(event.endsAt):formatter.format(new Date(event.startsAt)).startsWith(day));
  check(valid&&Date.parse(from)>Date.now(),'Choose a future slot within the shoot’s scheduled hours.');
  // Both stores run the overlap check and write in one serializable transaction.
  const clash=await one(`SELECT s.id FROM creative_slots s JOIN requests r ON r.id=s.request_id
   WHERE r.user_id=? AND r.status='approved' AND s.starts_at<? AND s.ends_at>? AND s.id<>?
   AND NOT EXISTS(SELECT 1 FROM event_member_cancellations x WHERE x.request_id=r.id) LIMIT 1`,attendee.user_id,to,from,text(input.slotId,100));
  check(!clash,'This attendee already has a session at that time.',409);
  if(input.slotId){
   const changed=await run('UPDATE creative_slots SET starts_at=?,ends_at=?,location=?,note=? WHERE id=? AND request_id=?',from,to,location,note,input.slotId,attendee.id);
   check(changed.changes,'Session not found.',404);
  }else await run('INSERT INTO creative_slots VALUES(?,?,?,?,?,?)',id(),attendee.id,from,to,location,note);
  await notify(attendee.user_id,'Your schedule · '+event.title,day+' · '+start+'–'+end+' ('+(event.timeZone||'America/Phoenix')+') at '+location+'. '+note);
 }
 async function audience(input){
  const role=text(input.role,20),city=text(input.location,120),past=text(input.past,100);
  check(['all',...selectedRoles].includes(role),'Choose an audience.');
  if(past)check(completedShoot(await eventById(past)),'Choose a completed shoot.');
  const rows=await all(`SELECT u.id,u.profile,u.email FROM users u JOIN creative_preferences c ON c.member_id=u.id
   WHERE c.marketing=1 AND u.status='approved' AND u.role IN ('model','photographer')
   AND u.id NOT LIKE 'model-qa-%' AND u.id NOT LIKE 'deleted-%' AND NOT EXISTS(SELECT 1 FROM signup_verifications s WHERE s.user_id=u.id)
   AND (?='all' OR u.role=?) AND (?='' OR EXISTS (
    SELECT 1 FROM requests r JOIN event_checkins ci ON ci.request_id=r.id WHERE r.user_id=u.id AND r.event_id=? AND r.status='approved'
    AND NOT EXISTS(SELECT 1 FROM event_member_cancellations x WHERE x.request_id=r.id))) ORDER BY u.id`,role,role,past,past);
  return rows.filter(r=>!city||JSON.parse(r.profile).location?.toLowerCase().includes(city.toLowerCase()))
   .map(r=>({key:r.id,hash:digest(r.email)}));
 }
 async function campaign(input,user){
  const subject=text(input.subject,181),message=text(input.message,4001);
  check(subject&&subject.length<=180&&message&&message.length<=4000,'Enter a subject and promotional message.');
  const recipients=await audience(input);
  const segment={role:input.role,location:text(input.location,120),past:text(input.past,100)};
  const fingerprint=digest(JSON.stringify([subject,message,segment,recipients]));
  if(input.action==='preview')return {total:recipients.length,fingerprint};
  check(mailer.configured&&mailingAddress,'Set up email and CAMPAIGN_POSTAL_ADDRESS first.',409);
  if(input.action==='preview-mail'){
   limit('creative-mail:'+user.id,5);
   return async()=>send(input.response,{ok:await mailer.promotion(user,'[Preview] '+subject,message,mailingAddress,'')});
  }
  check(recipients.length&&input.fingerprint===fingerprint&&input.confirm===true,'Preview the current audience and confirm delivery first.',409);
  limit('campaign-send:'+user.id,5);
  const campaignId=id();
  await run('INSERT INTO creative_campaigns VALUES(?,?,?,?,?)',campaignId,subject,message,JSON.stringify(segment),timestamp());
  for(const recipient of recipients)await run("INSERT INTO creative_deliveries VALUES(?,?,?,'queued')",campaignId,recipient.key,recipient.hash);
  await audit(user.id,'campaign.queued',campaignId);
  return {queued:recipients.length};
 }
 let working;
 async function processQueue(){
  if(!mailer.configured||!mailingAddress)return;
  const jobs=await withRequest(()=>all(`SELECT d.campaign_id,d.member_id FROM creative_deliveries d JOIN creative_campaigns c ON c.id=d.campaign_id
   WHERE d.state='queued' ORDER BY c.created,d.member_id LIMIT 15`));
  for(const job of jobs){
   const keys=[job.campaign_id,job.member_id];
   const member=await withRequest(async()=>{
    const result=await run("UPDATE creative_deliveries SET state='sending' WHERE campaign_id=? AND member_id=? AND state='queued'",...keys);
    if(!result.changes)return;
    const person=await one(`SELECT u.email,u.name,d.address_hash,c.subject,c.message FROM creative_deliveries d
     JOIN creative_campaigns c ON c.id=d.campaign_id JOIN users u ON u.id=d.member_id JOIN creative_preferences pref ON pref.member_id=u.id
     WHERE d.campaign_id=? AND d.member_id=? AND pref.marketing=1 AND u.status='approved' AND u.role IN ('model','photographer')
     AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)`,...keys);
    if(!person||digest(person.email)!==person.address_hash){
     await run("UPDATE creative_deliveries SET state='skipped' WHERE campaign_id=? AND member_id=?",...keys);
     return;
    }
    const code=id();
    await run('INSERT INTO creative_unsubscribes VALUES(?,?)',code,job.member_id);
    return {...person,code};
   });
   if(!member)continue;
   const sent=await mailer.promotion(member,member.subject,member.message,mailingAddress,member.code);
   await withRequest(()=>run('UPDATE creative_deliveries SET state=? WHERE campaign_id=? AND member_id=?',sent?'sent':'failed',...keys));
  }
 }
 const drain=()=>working??=processQueue().finally(()=>{working=null;});
 async function panel(section,eventId){
  const events=(await getEvents()).filter(usableEvent).sort((a,b)=>String(b.startsAt).localeCompare(String(a.startsAt)));
  const event=events.find(e=>e.id===eventId)??events.filter(upcoming).at(-1)??events[0];
  if(section==='schedule')return {events:events.map(({id,title,startsAt})=>({id,title,startsAt})),event,
   ...(event?await attendance(event):{})};
  if(section==='reliability')return {members:await reliability()};
  if(section==='referrals'){
   const people=new Map((await all('SELECT id,name FROM users')).map(row=>[row.id,row.name]));
   return {rows:(await rewards('')).map(r=>({...r,referrerName:people.get(r.referrer)}))};
  }
  if(section==='campaigns'){
   const history=await all(`SELECT c.id,c.created,c.subject,c.audience,d.state,COUNT(*) AS count FROM creative_campaigns c
    JOIN creative_deliveries d ON d.campaign_id=c.id GROUP BY c.id,c.created,c.subject,c.audience,d.state ORDER BY c.created DESC LIMIT 100`);
   return {events:events.filter(e=>completedShoot(e)).map(({id,title,startsAt})=>({id,title,startsAt})),history,configured:!!(mailer.configured&&mailingAddress)};
  }
  if(section==='tests')return {email:mailer.configured,wallets:walletStatus(),stripe:payments.configured,recipients:await all(`SELECT id,name,role FROM users u
   WHERE status='approved' AND role IN ('model','photographer') AND id NOT LIKE 'deleted-%' AND id NOT LIKE 'model-qa-%'
   AND NOT EXISTS(SELECT 1 FROM signup_verifications s WHERE s.user_id=u.id) ORDER BY name`)};
  check(false,'Page not found.',404);
 }
 async function routes(path,method,user,req,res,url){
  const section=path.slice('/api/admin/studio/'.length);
  requireStaff(user,section==='duplicate'?'shoots':'admin-operations');
  if(method==='GET'&&section==='sample-pdf'){
   limit('pdf-check:'+user.id,10);
   const brand=await releaseBranding(),signed_at=timestamp();
   return async()=>{
    const data=await releasePdf({title:'PDF generation test',role:'model'},{title:'Sample release',body:'Sample for PDF preview only.',signer:'Test Member',
     version:1,signed_at,document_hash:'Sample'},'event','sample',brand);
    res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="test-release.pdf"'});
    res.end(data);
   };
  }
  if(method==='GET')return send(res,await panel(section,url.searchParams.get('event')));
  check(method==='POST','Unsupported method.',405);
  const input=await body(req),{action}=input,memberId=text(input.memberId,100);
  if(section==='tests'){
   limit('studio-test:'+user.id,10);
   if(action==='stripe')return async()=>send(res,await payments.checkConnection());
   if(action==='email')return async()=>send(res,{ok:await mailer.testMessage(user)});
   check(action==='notification'&&input.confirm===true,'Confirm the test recipient.');
   const member=await one("SELECT id FROM users WHERE id=? AND role IN ('model','photographer') AND status='approved' AND id NOT LIKE 'deleted-%' AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=users.id)",memberId);
   check(member,'Choose an approved member.');
   await notify(memberId,'Test notification','This test confirms that member notifications are working. No action is needed.');
   await audit(user.id,'notification.test',memberId);
   return send(res,{ok:true});
  }
  if(section==='campaigns'&&['preview','preview-mail','send'].includes(action)){
   if(action!=='send'){
    const result=await campaign({...input,response:res},user);
    return typeof result==='function'?result:send(res,result);
   }
   const result=await transaction(()=>campaign(input,user));
   send(res,result,201);
   return drain;
  }
  const result=await transaction(async()=>{
   if(section==='duplicate'){
    const copy=await duplicate(user,input);
    return copy;
   }
   if(section==='schedule'){
    if(action==='slot')await assign(input);
    else if(action==='remove-slot'){
     const slot=await one('SELECT r.user_id FROM creative_slots s JOIN requests r ON r.id=s.request_id WHERE s.id=? AND r.event_id=?',input.slotId,input.eventId);
     check(slot,'Time slot not found.',404);
     await run('DELETE FROM creative_slots WHERE id=?',input.slotId);
     await notify(slot.user_id,'Your shoot schedule changed','A session was removed from '+(await eventById(input.eventId)).title+'. See Collaborations for your updated times.');
    }else{
     check(['missed','clear'].includes(action),'Choose an attendance status.');
     const {event,attendee}=await booking(text(input.requestId,100));
     check(event.id===input.eventId&&completedShoot(event)&&!attendee.checked_at,'Only unmarked, completed bookings can be marked as missed.',409);
     if(action==='missed')await run('INSERT INTO creative_absences VALUES(?,?,?) ON CONFLICT(request_id) DO NOTHING',attendee.id,timestamp(),user.id);
     else await run('DELETE FROM creative_absences WHERE request_id=?',attendee.id);
    }
   }else if(section==='reliability'){
    check(action==='badge'&&await one("SELECT id FROM users WHERE id=? AND role IN ('model','photographer') AND status='approved' AND id NOT LIKE 'deleted-%'",memberId),'Select an approved creative.');
    if(input.enabled===true)await run('INSERT INTO creative_verifications VALUES(?,?,?) ON CONFLICT(member_id) DO NOTHING',memberId,timestamp(),user.id);
    else await run('DELETE FROM creative_verifications WHERE member_id=?',memberId);
   }else if(section==='referrals'){
    const reward=text(input.reward,160);
    check(action==='redeem'&&reward,'Describe the reward.');
    check((await rewards('')).some(r=>r.invitee===memberId&&r.status==='earned'),'This credit is unavailable.',409);
    const result=await run('UPDATE creative_referrals SET redeemed=?,reward=? WHERE invitee=? AND redeemed IS NULL',timestamp(),reward,memberId);
    check(result.changes,'Already redeemed.',409);
    const row=await one('SELECT referrer FROM creative_referrals WHERE invitee=?',memberId);
    await notify(row.referrer,'Referral reward recorded','Reward: '+reward);
   }else check(false,'Unknown operation.',404);
   await audit(user.id,'studio.'+action,memberId||input.eventId||'');
   return {ok:true};
  });
  return send(res,result);
 }
 return {routes,drain};
}
