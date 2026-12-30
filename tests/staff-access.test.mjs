import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.mjs';
import {hashPassword,id,digest} from '../lib/auth.mjs';

process.env.DATABASE_URL='';
const password='Pass2026';

test('staff access supports three Admins, emailed setup, and Super Admin removal',async t=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'sw-staff-test-'));
 const outgoing=[];
 const app=await createApp({dataDir:dir,origin:'https://southwestshoot.com',production:true,mailOptions:{
  username:'sender@example.test',appPassword:'test-only',createTransport:()=>({
   async sendMail(message){
    if(message.to.address==='delivery-fails@example.test')throw Object.assign(new Error('Fixture delivery error'),{code:'EENVELOPE'});
    outgoing.push(message);
   }
  })
 }});
 t.after(async()=>{
  await new Promise(resolve=>app.server.close(resolve));
  await rm(dir,{recursive:true,force:true});
 });
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+app.server.address().port;
 const call=async(route,method='GET',data,session='',headers={})=>{
  const response=await fetch(base+route,{method,headers:{
   ...(method==='GET'?{}:{'Content-Type':'application/json','X-SW-Request':'1'}),
   ...(session?{Cookie:session}:{}),...headers
  },...(data===undefined?{}:{body:JSON.stringify(data)})});
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 };
 const login=async email=>{
  const response=await call('/api/login','POST',{email,password});
  assert.equal(response.status,200);
  return response.cookie;
 };
 const modelId=id(),nowIso=new Date().toISOString(),fixtureHash=await hashPassword(password);
 for(const [uid,email,name,role] of [
  [id(),'owner@example.test','Owner Fixture','admin'],
  [modelId,'model@example.test','Model Fixture','model']
 ])await app.store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,?,?,'approved',?)",uid,email,name,role,fixtureHash,nowIso);
 const admin=await login('owner@example.test'),model=await login('model@example.test');
 const owner=(await call('/api/me','GET',undefined,admin)).data.user;
 assert.equal(owner.staffLevel,'super-admin');
 assert.ok(owner.staffPermissions.includes('staff'));
 const endpoint='/api/admin/staff';
 assert.equal((await call(endpoint,'GET',undefined,model)).status,403);
 assert.equal((await call(endpoint+'/'+owner.id,'PATCH',{level:'editor',enabled:false},admin)).status,403);
 const create=(name,level)=>call(endpoint,'POST',{name,level,email:name+'@example.test'},admin);
 const first=await create('level-admin','admin');
 const remaining=await Promise.all([create('other-admin','admin'),create('third-admin','admin'),create('fourth-admin','admin')]);
 assert.equal(first.status,201);
 assert.deepEqual(remaining.map(result=>result.status).sort(),[201,201,409]);
 assert.equal(first.data.emailSent,true);
 assert.equal(first.data.setupPath,undefined);
 assert.equal(first.data.expiresHours,24);
 const now=Date.now();
 const reset=await app.store.one('SELECT expires FROM resets WHERE user_id=?',first.data.id);
 assert.ok(Number(reset.expires)>now+23*60*60_000&&Number(reset.expires)<=now+24*60*60_000);
 const setupToken=name=>outgoing.findLast(mail=>mail.to.address===name+'@example.test'&&
  mail.subject==='Set up your Southwest Shoot staff account').text.match(/#reset\/([a-f0-9]{36})/)[1];
 const expired=setupToken('level-admin');
 await app.store.run('UPDATE resets SET expires=0 WHERE user_id=?',first.data.id);
 assert.equal((await call('/api/reset-password','POST',{token:expired,password})).status,400);
 assert.equal((await call(endpoint+'/'+first.data.id+'/setup','POST',{},admin)).data.emailSent,true);
 assert.notEqual(setupToken('level-admin'),expired);
 assert.equal((await call('/api/reset-password','POST',{token:expired,password})).status,400);
 assert.equal((await create('other-owner','super-admin')).status,400);
 const manager=await create('level-manager','manager');
 const editor=await create('level-editor','editor');
 const extra=await create('second-editor','editor');
 assert.equal(extra.status,201);
 const start=async (name,invitation)=>{
  assert.equal(invitation.status,201);
  const token=setupToken(name);
  assert.equal((await call('/api/reset-password','POST',{token,password})).status,200);
  assert.equal((await call('/api/reset-password','POST',{token,password})).status,400);
  return login(name+'@example.test');
 };
 const [adminCookie,managerCookie,editorCookie]=await Promise.all([
  start('level-admin',first),start('level-manager',manager),start('level-editor',editor)
 ]);
 const templates='/api/admin/email-templates';
 const catalog=(await call(templates,'GET',undefined,admin)).data.templates;
 for(const key of ['signInLocked','signInUnlocked']){
  const entry=catalog.find(item=>item.id===key);
  assert.ok(entry.tokens.includes('name'));
  const {heading,body,action}=entry;
  const saved=await call(templates+'/'+key,'PATCH',{heading,body,action,subject:'Custom '+key+' for {name}'},admin);
  assert.equal(saved.status,200);
 }
 const locks='/api/admin/lockouts';
 const getLocks=cookie=>call(locks,'GET',undefined,cookie);
 const alerts=async cookie=>(await call('/api/notifications/unread','GET',undefined,cookie)).data;
 const unlock=(cookie,userId,expires)=>call(locks,'POST',{userId,expires},cookie);
 const until=Date.now()+900000;
 for(const [address,count,expires] of [
  ['model@example.test',5,until],['unknown@example.test',5,until],
  ['owner@example.test',5,until],['level-editor@example.test',4,until],
  ['level-manager@example.test',5,Date.now()-1]
 ])await app.store.run('INSERT INTO login_failures VALUES(?,?,?)',digest(address),count,expires);
 assert.equal((await getLocks('')).status,401);
 for(const blocked of [model,managerCookie,editorCookie]){
  assert.equal((await getLocks(blocked)).status,403);
  assert.equal((await unlock(blocked,modelId,until)).status,403);
 }
 const ownerAlerts=await alerts(admin);
 assert.equal(ownerAlerts.lockouts.count,2);
 assert.ok(ownerAlerts.lockouts.nextExpiryMs>0&&ownerAlerts.lockouts.nextExpiryMs<=900000);
 assert.deepEqual(Object.keys(ownerAlerts.lockouts).sort(),['count','nextExpiryMs']);
 assert.equal((await alerts(adminCookie)).lockouts.count,1);
 assert.equal((await alerts(managerCookie)).lockouts,undefined);
 assert.equal((await alerts(model)).lockouts,undefined);
 const adminLocks=await getLocks(adminCookie);
 assert.equal(adminLocks.status,200);
 assert.deepEqual(adminLocks.data.accounts.map(person=>person.id),[modelId]);
 const memberLock=adminLocks.data.accounts[0];
 assert.equal(memberLock.failures,5);
 assert.equal(memberLock.expires,until);
 assert.equal(memberLock.email,'model@example.test');
 assert.ok(!JSON.stringify(memberLock).includes(digest(memberLock.email)));
 assert.ok(!Object.hasOwn(memberLock,'password'));
 assert.equal((await unlock(adminCookie,owner.id,until)).status,404);
 assert.equal((await getLocks(admin)).data.accounts.length,2);
 assert.equal((await unlock(admin,owner.id,until)).status,200);
 assert.equal((await unlock(adminCookie,modelId,until-1)).status,409);
 assert.equal((await call('/api/login','POST',{email:memberLock.email,password})).status,429);
 assert.equal((await unlock(adminCookie,modelId,until)).status,200);
 assert.equal((await unlock(adminCookie,modelId,until)).status,409);
 const notices=()=>outgoing.filter(message=>message.subject.startsWith('Custom signInUnlocked for '));
 for(let i=0;i<100&&notices().length<2;i++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.deepEqual(notices().map(message=>message.to.address).sort(),['model@example.test','owner@example.test']);
 assert.ok(notices().every(message=>message.text.includes('/#login')));
 for(const key of ['signInLocked','signInUnlocked'])assert.equal((await call(templates+'/'+key,'DELETE',undefined,admin)).status,200);
 assert.equal((await getLocks(admin)).data.accounts.length,0);
 assert.deepEqual((await alerts(adminCookie)).lockouts,{count:0,nextExpiryMs:0});
 assert.equal((await alerts(admin)).unread,ownerAlerts.unread);
 assert.equal((await call('/api/login','POST',{email:memberLock.email,password:'wrong'})).status,401);
 await login(memberLock.email);
 assert.ok(await app.store.one("SELECT 1 FROM audit WHERE action='sign-in.unlocked' AND actor=? AND detail=?",first.data.id,modelId));
 assert.equal((await call(endpoint,'GET',undefined,adminCookie)).status,403);
 assert.equal((await call(endpoint+'/'+manager.data.id,'DELETE',undefined,adminCookie)).status,403);
 assert.equal((await call(endpoint+'/'+owner.id,'DELETE',undefined,admin)).status,403);
 assert.equal((await call('/api/admin/activity','GET',undefined,adminCookie)).status,200);
 assert.equal((await call('/api/admin/members','GET',undefined,managerCookie)).status,200);
 assert.equal((await call('/api/admin/payments','GET',undefined,managerCookie)).status,403);
 assert.equal((await call('/api/admin/members/'+modelId,'PATCH',{email:'changed@example.test'},managerCookie)).status,403);
 assert.equal((await call('/api/admin/members/'+modelId,'DELETE',{},managerCookie)).status,403);
 assert.equal((await call('/api/admin/members','GET',undefined,editorCookie)).status,403);
 const editorOverview=await call('/api/admin/overview','GET',undefined,editorCookie);
 assert.deepEqual([editorOverview.data.users,editorOverview.data.events,editorOverview.data.requests],[[],[],[]]);
 assert.equal((await call('/api/admin/settings','PATCH',{communityCopy:'Staff test edit'},editorCookie)).status,200);
 assert.equal((await call('/api/admin/settings','PATCH',{branding:{title:'Forbidden'}},editorCookie)).status,403);
 assert.equal((await call('/api/admin/settings','PATCH',{contactEmail:'changed@example.test'},editorCookie)).status,403);
 const native=await call('/api/v1/admin/session','POST',{email:'level-editor@example.test',password});
 assert.equal(native.status,200);
 assert.equal(native.data.user.staffLevel,'editor');
 const bearer={Authorization:'Bearer '+native.data.accessToken};
 assert.equal((await call('/api/v1/admin/staff','GET',undefined,'',bearer)).status,403);
 assert.equal((await call('/api/v1/admin/payments','GET',undefined,'',bearer)).status,403);
 const staffList=(await call(endpoint,'GET',undefined,admin)).data;
 assert.ok(staffList.staff.every(person=>person.id!==owner.id));
 assert.equal(staffList.adminLimit,3);
 assert.equal(staffList.staff.find(person=>person.id===editor.data.id).pages,null);
 assert.equal((await call(endpoint+'/'+editor.data.id,'PATCH',{level:'editor',enabled:true,pages:['staff']},admin)).status,400);
 assert.equal((await call(endpoint+'/'+editor.data.id,'PATCH',{level:'editor',enabled:true,pages:['members','payments']},admin)).status,200);
 assert.equal((await call('/api/v1/admin/session','GET',undefined,'',bearer)).status,401);
 const editedCookie=await login('level-editor@example.test');
 assert.equal((await getLocks(editedCookie)).status,403);
 assert.equal((await call('/api/admin/members','GET',undefined,editedCookie)).status,200);
 assert.equal((await call('/api/admin/payments','GET',undefined,editedCookie)).status,200);
 assert.equal((await call('/api/admin/slides','GET',undefined,editedCookie)).status,403);
 assert.equal((await call('/api/admin/members/'+modelId,'DELETE',{},editedCookie)).status,403);
 const editedNative=await call('/api/v1/admin/session','POST',{email:'level-editor@example.test',password});
 assert.deepEqual(editedNative.data.user.staffPermissions,['overview','security','members','payments']);
 assert.equal((await call(endpoint+'/'+manager.data.id,'PATCH',{level:'manager',enabled:true,pages:[]},admin)).status,200);
 const limitedManager=await login('level-manager@example.test');
 assert.equal((await call('/api/admin/members','GET',undefined,limitedManager)).status,403);
 assert.deepEqual((await call('/api/me','GET',undefined,limitedManager)).data.user.staffPermissions,['overview','security']);
 assert.equal((await call(endpoint+'/'+editor.data.id,'PATCH',{level:'admin',enabled:true},admin)).status,409);
 assert.equal((await call(endpoint+'/'+editor.data.id,'PATCH',{level:'editor',enabled:false},admin)).status,200);
 assert.equal((await call('/api/me','GET',undefined,editorCookie)).data.user,null);
 assert.equal((await call('/api/v1/admin/session','GET',undefined,'',bearer)).status,401);
 assert.equal((await call('/api/login','POST',{email:'level-editor@example.test',password})).status,403);
 const pending=staffList.staff.find(person=>person.level==='admin'&&person.setupPending);
 const pendingToken=setupToken(pending.email.split('@')[0]);
 assert.equal((await call(endpoint+'/'+pending.id,'DELETE',undefined,admin)).status,200);
 assert.equal((await call('/api/reset-password','POST',{token:pendingToken,password})).status,400);
 assert.equal((await call(endpoint+'/'+first.data.id,'DELETE',undefined,admin)).status,200);
 assert.equal((await call('/api/me','GET',undefined,adminCookie)).data.user,null);
 assert.equal((await call('/api/login','POST',{email:'level-admin@example.test',password})).status,401);
 assert.equal((await create('replacement-admin','admin')).status,201);
 const failed=await create('delivery-fails','manager');
 assert.equal(failed.status,201);
 assert.equal(failed.data.emailSent,false);
 assert.equal((await call('/api/login','POST',{email:'delivery-fails@example.test',password})).status,401);
 assert.equal((await call(endpoint+'/'+failed.data.id,'DELETE',undefined,admin)).status,200);
 const deletedMember=id();
 await app.store.run("INSERT INTO users(id,email,name,role,password,created) VALUES(?,?,?,'model',?,?)",
  deletedMember,'removed-member@example.test','Removed member',await hashPassword(password),new Date().toISOString());
 assert.equal((await call('/api/admin/members/'+deletedMember,'DELETE',undefined,admin)).status,200);
 await call('/api/admin/settings','PATCH',{communityCopy:''},admin);
});
