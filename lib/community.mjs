import {id} from './auth.mjs';
import {isModelCheckoutTest} from './payments.mjs';
import {walletStatus,walletPass} from './wallet.mjs';

const now=()=>new Date().toISOString();
const memberRoles=['model','photographer'];
const active=person=>person?.status==='approved'&&memberRoles.includes(person.role)&&!isModelCheckoutTest(person.id);
const personFields=`SELECT u.id,u.name,u.role,u.profile,u.status,v.verified_at FROM users u
 LEFT JOIN email_verifications v ON v.user_id=u.id
 WHERE u.role IN ('model','photographer') AND u.status='approved' AND u.id NOT LIKE 'deleted-%'
 AND u.id NOT LIKE 'model-qa-%' AND NOT EXISTS (SELECT 1 FROM signup_verifications g WHERE g.user_id=u.id)`;

export function createCommunity(store,options){
 const {one,all,run,audit}=store;
 const {bookingRows,booking,usableEvent,upcoming,transaction,eventById,getEvents,check,requireUser,requireStaff,
  send,body,text,completedShoot,siteOrigin,releaseBranding,profileUrl,limit,shootTimeFormatter,localShootTime}=options;
 async function notify(member,subject,message){
  await run('INSERT INTO member_notifications(id,recipient_id,subject,message,created) VALUES(?,?,?,?,?)',id(),member,subject,message,now());
 }
 async function register(member,input){
  const code=text(input.referral,60);
  if(code){
   const owner=await one(`SELECT p.member_id FROM creative_preferences p JOIN users u ON u.id=p.member_id
    WHERE p.invite_code=? AND u.status='approved' AND u.role IN ('model','photographer')
    AND NOT EXISTS(SELECT 1 FROM signup_verifications s WHERE s.user_id=u.id)`,code);
   check(owner&&owner.member_id!==member,'This referral code is unavailable. Remove it or check the invitation.');
   await run('INSERT INTO creative_referrals(invitee,referrer) VALUES(?,?)',member,owner.member_id);
  }
  await run('INSERT INTO creative_preferences(member_id,invite_code,marketing,updated) VALUES(?,?,?,?)',
   member,id(),Number(input.marketing===true),now());
 }
 async function verified(id){
  return Boolean(await one('SELECT 1 FROM creative_verifications WHERE member_id=?',id));
 }
 async function rewards(memberId){
  const records=await all(`SELECT f.invitee,f.referrer,f.redeemed,f.reward,u.name,
   EXISTS(SELECT 1 FROM requests r JOIN event_checkins c ON c.request_id=r.id
    WHERE r.user_id=u.id AND r.status='approved' AND r.event_id NOT LIKE 'stripe-test-%'
    AND r.event_id NOT LIKE 'model-qa-%' AND NOT EXISTS(SELECT 1 FROM event_member_cancellations x WHERE x.request_id=r.id)) AS attended
   FROM creative_referrals f JOIN users u ON u.id=f.invitee
   WHERE u.status='approved' AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)
    AND (?='' OR f.referrer=?) ORDER BY u.created DESC`,memberId,memberId);
  return records.map(({attended,redeemed,...r})=>({...r,status:redeemed?'redeemed':attended?'earned':'pending',redeemed}));
 }
 async function roster(event){
  const people=await bookingRows(event);
  const misses=new Set((await all('SELECT a.request_id FROM creative_absences a JOIN requests r ON r.id=a.request_id WHERE r.event_id=?',event.id)).map(r=>r.request_id));
  return people.map(({id,user_id,name,role,checked_at})=>({id,userId:user_id,name,role,checkedAt:checked_at,noShow:!checked_at&&misses.has(id)}));
 }
 async function reliability(){
  const people=await all(`SELECT u.id,u.name,u.role,v.verified_at FROM users u LEFT JOIN creative_verifications v ON v.member_id=u.id
   WHERE u.role IN ('model','photographer') AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%' ORDER BY u.name,u.id`);
  const summaries=new Map(people.map(member=>[member.id,{...member,attended:0,missed:0,cancelled:0}]));
  for(const event of (await getEvents()).filter(completed=>completedShoot(completed)&&usableEvent(completed))){
   for(const row of await roster(event)){
    const summary=summaries.get(row.userId);
    if(row.checkedAt)summary.attended++;
    else if(row.noShow)summary.missed++;
   }
   const cancellations=await all(`SELECT user_id FROM requests r WHERE event_id=? AND NOT EXISTS(SELECT 1 FROM event_checkins ci WHERE ci.request_id=r.id) AND
    (EXISTS(SELECT 1 FROM creative_withdrawals w WHERE w.request_id=r.id) OR EXISTS(SELECT 1 FROM event_member_cancellations c WHERE c.request_id=r.id))`,event.id);
   for(const {user_id} of cancellations)if(summaries.has(user_id))summaries.get(user_id).cancelled++;
  }
  return [...summaries.values()].map(row=>{
   const total=row.attended+row.missed+row.cancelled;
   return {...row,score:total?Math.round(row.attended*100/total):null};
  });
 }
 async function memberInfo(user){
  const members=await all(personFields),directory=new Map();
  for(const member of members){
   if(member.id===user.id||!JSON.parse(member.profile).published)continue;
   const {name,role,id}=member;
   directory.set(id,{name,role,id});
  }
  const favorites=(await all('SELECT target_id FROM creative_favorites WHERE owner_id=?',user.id))
   .map(row=>directory.get(row.target_id)).filter(Boolean);
  const matches=await all('SELECT * FROM creative_pairs WHERE sender=? OR recipient=? ORDER BY updated DESC',user.id,user.id);
  const shoots=[],history=[];
  const rows=await all(`SELECT r.id,e.data,c.checked_at FROM requests r JOIN events e ON e.id=r.event_id
   LEFT JOIN event_checkins c ON c.request_id=r.id WHERE r.user_id=? AND r.status='approved' ORDER BY r.created DESC`,user.id);
  for(const row of rows){
   const event=JSON.parse(row.data);
   if(!usableEvent(event)||event.status==='draft'||completedShoot(event)&&!row.checked_at)continue;
   const attendees=await bookingRows(event);
   if(!attendees.some(a=>a.id===row.id))continue;
   const pairs=matches.filter(pair=>pair.event_id===event.id);
   const shared={title:event.title,eventId:event.id,startsAt:event.startsAt,zone:event.timeZone||'America/Phoenix'};
   if(completedShoot(event)){
    if(row.checked_at)history.push({...shared,partners:attendees.filter(other=>other.checked_at&&directory.has(other.user_id)&&
     pairs.some(pair=>pair.state==='accepted'&&[pair.sender,pair.recipient].includes(other.user_id))).map(other=>directory.get(other.user_id))});
   }else if(event.status==='published'){
    const people=attendees.filter(other=>other.role!==user.role&&directory.has(other.user_id)).map(other=>{
     const pair=pairs.find(pair=>[pair.sender,pair.recipient].includes(other.user_id));
     return {...directory.get(other.user_id),state:pair?.state??'',incoming:pair?.recipient===user.id};
    });
    shoots.push({...shared,requestId:row.id,people,location:event.location,
     slots:await all('SELECT * FROM creative_slots WHERE request_id=? ORDER BY starts_at',row.id)});
   }
  }
  const visible=new Set([...favorites,...shoots.flatMap(e=>e.people),...history.flatMap(e=>e.partners)].map(m=>m.id));
  for(const key of visible){
   const person=directory.get(key);
   person.url=await profileUrl(person);
  }
  for(const e of shoots)for(const person of e.people)person.url=directory.get(person.id).url;
  await run('INSERT INTO creative_preferences(member_id,invite_code,marketing,updated) VALUES(?,?,0,?) ON CONFLICT(member_id) DO NOTHING',user.id,id(),now());
  const prefs=await one('SELECT invite_code,marketing FROM creative_preferences WHERE member_id=?',user.id);
  const referrals=(await rewards(user.id)).map(({status,reward})=>({status,reward}));
  return {favorites,history,shoots:shoots.sort((a,b)=>a.startsAt.localeCompare(b.startsAt)),referrals,code:prefs.invite_code,marketing:!!prefs.marketing,
   verified:await verified(user.id),wallets:siteOrigin?walletStatus():{}};
 }
 async function match(user,input){
  const event=await eventById(text(input.eventId,100));
  check(upcoming(event),'Choose a future shoot.',409);
  const attendees=await bookingRows(event);
  const self=attendees.find(row=>row.user_id===user.id),other=attendees.find(row=>row.user_id===input.memberId);
  check(self&&other&&self.role!==other.role,'Both participants must have confirmed bookings for opposite roles.',403);
  const [a,b]=[user.id,other.user_id].sort();
  const previous=await one('SELECT * FROM creative_pairs WHERE event_id=? AND member_a=? AND member_b=?',event.id,a,b);
  if(input.state==='requested'){
   check(!previous||previous.state==='cancelled'&&previous.sender===user.id,'This invitation has already been handled.',409);
   for(const person of [user,other]){
    const row=await one('SELECT profile FROM users WHERE id=?',person.id===user.id?user.id:other.user_id);
    check(JSON.parse(row.profile).published,'Both members need published profiles to collaborate.',409);
   }
   await run(`INSERT INTO creative_pairs VALUES(?,?,?,?,?,?,?) ON CONFLICT(event_id,member_a,member_b)
    DO UPDATE SET state=excluded.state,sender=excluded.sender,recipient=excluded.recipient,updated=excluded.updated`,event.id,user.id,other.user_id,a,b,'requested',now());
  }else{
   const responding=['accepted','declined'].includes(input.state)&&previous?.state==='requested'&&previous.recipient===user.id;
   const cancelling=input.state==='cancelled'&&(previous?.state==='accepted'||previous?.state==='requested'&&previous.sender===user.id);
   check(responding||cancelling,'This invitation cannot be changed.',409);
   const result=await run('UPDATE creative_pairs SET state=?,updated=? WHERE event_id=? AND member_a=? AND member_b=? AND state=?',
    input.state,now(),event.id,a,b,previous.state);
   check(result.changes,'Invitation has already changed.',409);
  }
  await notify(other.user_id,'Collaboration · '+event.title,user.name+' '+({requested:'invited you to collaborate',accepted:'accepted your collaboration request',declined:'declined your collaboration request',cancelled:'cancelled the collaboration'}[input.state])+'. Open Collaborations in your dashboard for details.');
 }
 async function memberRoute(path,method,user,req,res){
  if(path==='/api/creative/unsubscribe'&&method==='POST'){
   const {code}=await body(req);
   check(typeof code==='string'&&/^[a-f0-9]{36}$/.test(code),'Invalid link.');
   const result=await run('UPDATE creative_preferences SET marketing=0,updated=? WHERE member_id=(SELECT member_id FROM creative_unsubscribes WHERE code=?)',now(),code);
   check(result.changes,'Unsubscribe link unavailable.',404);
   return send(res,{ok:true});
  }
  requireUser(user);
  check(active(user)&&!user.must_change,'Approved members only.',403);
  if(method==='GET'&&path==='/api/creative/workspace')return send(res,await memberInfo(user));
  const wallet=path.match(/^\/api\/creative\/pass\/(apple|google)\/([a-z0-9_-]{1,100})$/i);
  if(wallet&&method==='GET'){
   const {event}=await booking(wallet[2],user);
   check(upcoming(event),'Passes require a confirmed upcoming shoot.',409);
   check(siteOrigin&&walletStatus()[wallet[1]],'This wallet is not configured.',503);
   const brand=await releaseBranding();
   return async()=>{
    try{
     const pass=await walletPass(wallet[1],{event,member:user,requestId:wallet[2],origin:siteOrigin,brand});
     if(wallet[1]==='google')res.writeHead(302,{Location:pass,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
     else res.writeHead(200,{'Content-Type':'application/vnd.apple.pkpass','Content-Disposition':'attachment; filename="shoot.pkpass"','Cache-Control':'private, no-store'});
     res.end(wallet[1]==='apple'?pass:undefined);
    }catch{send(res,{error:'Unable to issue the pass. Have the organizer check wallet credentials.'},503);}
   };
  }
  check(method==='POST'&&path==='/api/creative/workspace','Unknown member action.',404);
  const input=await body(req),{action,memberId}=input;
  if(action==='marketing'){
   await run(`INSERT INTO creative_preferences(member_id,invite_code,marketing,updated) VALUES(?,?,?,?)
    ON CONFLICT(member_id) DO UPDATE SET marketing=excluded.marketing,updated=excluded.updated`,user.id,id(),Number(input.enabled===true),now());
  }else if(action==='favorite'){
   const target=await one(personFields+' AND u.id=?',text(memberId,100));
   check(target&&target.id!==user.id&&JSON.parse(target.profile).published,'Profile unavailable.',404);
   if(input.enabled===true)await run('INSERT INTO creative_favorites VALUES(?,?) ON CONFLICT DO NOTHING',user.id,target.id);
   else await run('DELETE FROM creative_favorites WHERE owner_id=? AND target_id=?',user.id,target.id);
  }else if(action==='pair'){
   limit('match:'+user.id,40);
   await transaction(()=>match(user,input));
  }else check(false,'Unknown member action.');
  return send(res,{ok:true});
 }
 return {memberRoute,memberInfo,verified,register,reliability,roster,notify,rewards};
}
