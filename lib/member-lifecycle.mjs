import {id} from './auth.mjs';

export const dayMilliseconds=86_400_000;

export function addCalendarMonths(value,months){
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return NaN;
 const day=date.getUTCDate();
 date.setUTCDate(1);
 date.setUTCMonth(date.getUTCMonth()+months);
 const lastDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,lastDay));
 return date.getTime();
}

const activeMemberFilter=`u.role IN ('model','photographer') AND u.status IN ('approved','pending')
 AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%'
 AND NOT EXISTS(SELECT 1 FROM account_inactivity_holds h WHERE h.user_id=u.id)`;
const memberQuery=`SELECT u.id,u.name,u.email,u.role,COALESCE(l.last_login_at,u.created) AS activity_at
 FROM users u LEFT JOIN user_logins l ON l.user_id=u.id WHERE ${activeMemberFilter}`;
const isInactive=(member,now)=>member&&addCalendarMonths(member.activity_at,18)<=now;

export function createInactivityProcessor(store,mailer,deleteMemberAccount,cleanupUploads){
 const {one,all,run,audit,db,withRequest}=store;
 let processing;
 async function prepare(memberId,now){
  return withRequest(async()=>{
   await db.exec('BEGIN IMMEDIATE');
   let action;
   try{
    const member=await one(memberQuery+' AND u.id=?',memberId);
    if(isInactive(member,now)){
     let notice=await one('SELECT * FROM account_inactivity_notices WHERE user_id=?',memberId);
     if(notice&&notice.activity_at!==member.activity_at){
      await run('DELETE FROM account_inactivity_notices WHERE user_id=?',memberId);
      notice=null;
     }
     if(notice?.warned_at){
      if(Date.parse(notice.delete_after)<=now){
       await deleteMemberAccount(member);
       await audit('system','member.inactivity-deleted','');
       action={kind:'delete',member};
      }
     }else if(mailer.configured&&(!notice||Number(notice.claim_until)<=now)){
      const claim=id(),deadline=new Date(now+90*dayMilliseconds).toISOString();
      await run(`INSERT INTO account_inactivity_notices(user_id,activity_at,claim_token,claim_until)
       VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET claim_token=excluded.claim_token,claim_until=excluded.claim_until`,
       memberId,member.activity_at,claim,now+600_000);
      action={kind:'warn',member,claim,deadline};
     }
    }
    await db.exec('COMMIT');
   }catch(error){await db.exec('ROLLBACK');throw error;}
   return action;
  });
 }
 async function process(nowOverride){
  const cutoff=new Date(addCalendarMonths(nowOverride??Date.now(),-17)).toISOString();
  const members=await withRequest(()=>all(memberQuery+' AND COALESCE(l.last_login_at,u.created)<=? ORDER BY activity_at,u.id',cutoff));
  for(const member of members){
   try{
    const action=await prepare(member.id,nowOverride??Date.now());
    if(!action)continue;
    if(action.kind==='delete'){
     await cleanupUploads();
     await mailer.accountDeleted(action.member.email);
    }else{
     const sent=await mailer.inactivityWarning(action.member,action.deadline);
     const warnedAt=nowOverride??Date.now();
     const deleteAfter=new Date(warnedAt+90*dayMilliseconds).toISOString();
     await withRequest(()=>sent?
      run(`UPDATE account_inactivity_notices SET warned_at=?,delete_after=?,claim_token=NULL,claim_until=0
       WHERE user_id=? AND claim_token=?`,new Date(warnedAt).toISOString(),deleteAfter,member.id,action.claim):
      run('DELETE FROM account_inactivity_notices WHERE user_id=? AND claim_token=?',member.id,action.claim));
    }
   }catch(error){
    // Existing checkout restrictions may defer account deletion until reconciliation.
    if(error.status!==409)console.warn('Inactive member processing will retry.',error.code??'UNKNOWN');
   }
  }
 }
 return now=>{
  if(!processing)processing=process(now).catch(error=>console.warn('Inactive member processing failed.',error.code??'UNKNOWN')).finally(()=>{processing=null;});
  return processing;
 };
}
