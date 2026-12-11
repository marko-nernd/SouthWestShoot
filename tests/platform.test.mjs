import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.mjs';
import {hashPassword,id} from '../lib/auth.mjs';
import {connectStore} from '../lib/store.mjs';
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL||'';
let app,dir,base,admin,model,photographer,shoot,upload,modelId,photoId;
const outgoing=[];
const mailOptions={
 username:"southwest@example.test",appPassword:"test only app password",
 createTransport(options){
  assert.equal(options.host,"smtp.gmail.com");
  assert.equal(options.port,587);
  assert.equal(options.requireTLS,true);
  return {async sendMail(message){
   outgoing.push(message);
   if(message.to.address==="delivery-fails@example.test")throw Object.assign(new Error("Fixture delivery error"),{code:"EENVELOPE"});
  }};
 }
};
const password='Pass2026';
async function call(route,method='GET',body,session='',headers={}){const response=await fetch(base+route,{method,headers:{...(method==='GET'?{}:{'Content-Type':'application/json','X-SW-Request':'1'}),...(session?{Cookie:session}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});let data;try{data=await response.json();}catch{data=null;}return {status:response.status,data,cookie:response.headers.get('set-cookie')?.split(';')[0]};}
async function login(email){const r=await call('/api/login','POST',{email,password});assert.equal(r.status,200);return r.cookie;}
before(async()=>{dir=await mkdtemp(path.join(os.tmpdir(),'sw-platform-test-'));app=await createApp({dataDir:dir,origin:' https://southwestshoot.com/ ',additionalOrigins:'https://preview.example.test/',production:true,mailOptions});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));base='http://127.0.0.1:'+app.server.address().port;const uid=id();await app.store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,'admin',?,'approved',?)",uid,'admin@example.test','Admin',await hashPassword(password),new Date().toISOString());admin=await login('admin@example.test');});
after(async()=>{await new Promise(r=>app.server.close(r));const persisted=await connectStore(dir);assert.ok(await persisted.one('SELECT 1 FROM users WHERE email=?','admin@example.test'));assert.ok(await persisted.one('SELECT 1 FROM events WHERE id=?',shoot));await persisted.db.close();await rm(dir,{recursive:true,force:true});});
test('public archive is seeded and database is not served as a static file',async()=>{const r=await call('/api/public');assert.equal(r.status,200);assert.equal(r.data.events.length,3);assert.ok(r.data.events.every(e=>e.status==='archived'));assert.equal((await call('/data/southwest.sqlite')).status,404);});
test('public signup accepts eight characters, rejects seven, and creates pending members only',async()=>{assert.equal((await call('/api/signup','POST',{name:'Short password',email:'short@example.test',role:'model',password:'Seven77'})).status,400);assert.equal((await call('/api/signup','POST',{name:'Bad admin',email:'bad@example.test',role:'admin',password})).status,400);let r=await call('/api/signup','POST',{name:'Test Model',email:'model@example.test',role:'model',password});assert.equal(r.status,201);model=r.cookie;modelId=r.data.user.id;assert.equal(r.data.user.status,'pending');assert.equal(r.data.user.profile.published,true);assert.equal(r.data.user.password,undefined);r=await call('/api/signup','POST',{name:'Test Photographer',email:'photo@example.test',role:'photographer',password,published:false});assert.equal(r.data.user.profile.published,false);photographer=r.cookie;photoId=r.data.user.id;assert.equal((await call('/api/members')).data.members.length,0);});
test('admin operations reject anonymous and member sessions and cross-site requests',async()=>{assert.equal((await call('/api/admin/overview')).status,401);assert.equal((await call('/api/admin/overview','GET',undefined,model)).status,403);assert.equal((await call('/api/profile','PATCH',{},model,{'X-SW-Request':''})).status,403);assert.equal((await call('/api/logout','POST',{},admin,{Origin:'https://evil.example'})).status,403);});
test('configured production URLs normalize trailing slashes and allow explicit aliases',async()=>{
 const credentials={email:'admin@example.test',password};
 for(const Origin of ['https://southwestshoot.com','https://preview.example.test']){
  const result=await call('/api/login','POST',credentials,'',{Origin,'Sec-Fetch-Site':'same-origin'});
  assert.equal(result.status,200);
 }
 for(const Origin of ['https://www.southwestshoot.com','http://southwestshoot.com','null']){
  assert.equal((await call('/api/login','POST',credentials,'',{Origin})).status,403);
 }
 assert.equal((await call('/api/login','POST',credentials,'',{
  Origin:'https://southwestshoot.com','Sec-Fetch-Site':'cross-site'
 })).status,403);
});
test('pending member can edit their own profile without elevating their role',async()=>{const r=await call('/api/profile','PATCH',{name:'Test Model',bio:'<script>alert(1)</script>',location:'Phoenix, AZ',published:true,available:true,role:'admin'},model);assert.equal(r.status,200);assert.equal(r.data.user.role,'model');assert.equal((await call('/api/members')).data.members.length,0);assert.equal((await call('/api/profile','PATCH',{name:'Test Model',website:'javascript:alert(1)'},model)).status,400);});
test('private uploads stay private until profile publication and approval',async()=>{const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=';let r=await call('/api/uploads','POST',{data:image,purpose:'profile'},model);assert.equal(r.status,201);upload=r.data.id;assert.equal((await fetch(base+'/media/'+upload)).status,404);assert.equal((await fetch(base+'/media/'+upload,{headers:{Cookie:photographer}})).status,404);assert.equal((await fetch(base+'/media/'+upload,{headers:{Cookie:model}})).status,200);assert.equal((await call('/api/uploads','POST',{data:'data:image/svg+xml;base64,PHN2Zz4=',purpose:'profile'},model)).status,400);assert.equal((await call('/api/profile','PATCH',{name:'Test Photographer',avatar:upload},photographer)).status,400);assert.equal((await call('/api/uploads','POST',{data:image,purpose:'event'},model)).status,403);});
test('admins can create drafts and publish validated future shoots',async()=>{const payload={title:'Test shoot',description:'Test fixture only',category:'Studio',status:'draft',capacity:1,priceCents:1800,image:'/assets/hero.jpg',location:'Phoenix',startsAt:new Date(Date.now()+86400000*2).toISOString()};let r=await call('/api/admin/events','POST',payload,admin);assert.equal(r.status,201);shoot=r.data.event.id;assert.equal(r.data.event.photographerPriceCents,1800);assert.equal(r.data.event.modelPriceCents,1800);assert.ok(!(await call('/api/public')).data.events.some(e=>e.id===shoot));assert.equal((await call('/api/requests','POST',{eventId:shoot},model)).status,403);r=await call('/api/admin/events/'+shoot,'PATCH',{...payload,status:'published',photographerPriceCents:3200,modelPriceCents:0},admin);assert.equal(r.status,200);assert.equal(r.data.event.photographerPriceCents,3200);assert.equal(r.data.event.modelPriceCents,0);assert.ok((await call('/api/public')).data.events.some(e=>e.id===shoot));});
test('shoot schedules sort dates and compute capacity from both roles',async()=>{
 const first={date:'2099-03-15',startTime:'10:00',endTime:'12:00'};
 const second={date:'2099-03-16',startTime:'13:30',endTime:'16:00'};
 const payload={title:'Schedule test',status:'published',location:'Phoenix',image:'/assets/hero.jpg',modelSpots:2,photographerSpots:5,capacity:99};
 const create=schedule=>call('/api/admin/events','POST',{...payload,schedule},admin);
 const single=await create([first]);
 assert.equal(single.status,201);
 assert.equal(single.data.event.capacity,7);
 assert.equal(single.data.event.startsAt,'2099-03-15T10:00:00-07:00');
 assert.equal(single.data.event.endsAt,'2099-03-15T12:00:00-07:00');
 const multi=await create([second,first]);
 assert.equal(multi.status,201);
 assert.deepEqual(multi.data.event.schedule,[first,second]);
 assert.equal(multi.data.event.endsAt,'2099-03-16T16:00:00-07:00');
 assert.equal((await create([first,{...first,endTime:'13:00'}])).status,400);
 assert.equal((await create([{...first,endTime:'09:59'}])).status,400);
 assert.equal((await create([{...first,date:'2099-02-29'}])).status,400);
});
test('shoot prices are scoped to the signed-in role and new categories are saved',async()=>{
 for(const [session,price] of [['',undefined],[model,0],[photographer,3200]]){
  const {data}=await call('/api/public','GET',undefined,session);
  const event=data.events.find(e=>e.id===shoot);
  assert.equal(event.admissionCents,price);
  for(const field of ['priceCents','modelPriceCents','photographerPriceCents'])assert.ok(!Object.hasOwn(event,field));
 }
 const {data}=await call('/api/admin/overview','GET',undefined,admin);
 const event=data.events.find(e=>e.id===shoot);
 assert.equal(event.modelPriceCents,0);
 assert.equal(event.photographerPriceCents,3200);
 for(const category of ['House','Outside','Destination']){
  const result=await call('/api/admin/events','POST',{...event,category,status:'draft'},admin);
  assert.equal(result.status,201);
  assert.equal(result.data.event.category,category);
 }
});
test('approval exposes only opted-in public profile fields, without email or credentials',async()=>{for(const uid of [modelId,photoId])assert.equal((await call('/api/admin/users/'+uid,'PATCH',{status:'approved'},admin)).status,200);model=await login('model@example.test');photographer=await login('photo@example.test');const result=await call('/api/profile','PATCH',{name:'Test Model',published:true,avatar:upload,portfolio:[upload]},model);assert.equal(result.status,200);const r=await call('/api/members');assert.equal(r.data.members.length,1);assert.equal(r.data.members[0].email,undefined);assert.equal(r.data.members[0].password,undefined);assert.equal((await fetch(base+'/media/'+upload)).status,200);});
test('attendance requests are unique, owned by the member, and capacity enforced under concurrent decisions',async()=>{const now=new Date().toISOString();for(const uid of [modelId,photoId])await app.store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',id(),shoot,uid,'pending','',now,now);assert.equal((await call('/api/requests','POST',{eventId:shoot},model)).status,400);const mr=(await call('/api/my-requests','GET',undefined,model)).data.requests[0],pr=(await call('/api/my-requests','GET',undefined,photographer)).data.requests[0];assert.equal(mr.admissionCents,0);assert.equal(pr.admissionCents,3200);assert.ok(!Object.hasOwn(mr.event,'photographerPriceCents'));assert.ok(!Object.hasOwn(pr.event,'modelPriceCents'));assert.equal((await call('/api/requests/'+mr.id,'PATCH',{},photographer)).status,404);const decisions=await Promise.all([mr,pr].map(r=>call('/api/admin/requests/'+r.id,'PATCH',{status:'approved'},admin)));assert.equal(decisions.filter(r=>r.status===200).length,1);assert.ok(decisions.some(r=>[400,409].includes(r.status)));assert.equal((await call('/api/public')).data.events.find(e=>e.id===shoot).availability.remaining,0);});
test('role limits control approvals and public availability only counts down below six',async()=>{
 const payload={title:'Role limits',status:'published',startsAt:'2099-01-01T10:00:00-07:00',location:'Phoenix',image:'/assets/hero.jpg',modelSpots:1,photographerSpots:6};
 const created=await call('/api/admin/events','POST',payload,admin);
 assert.equal(created.status,201);
 const eventId=created.data.event.id;
 const availability=async()=>(await call('/api/public')).data.events.find(e=>e.id===eventId).availability;
 assert.deepEqual(await availability(),{remaining:null,modelFull:false,photographerFull:false});
 const otherModel=id();
 const now=new Date().toISOString();
 const hash=await hashPassword(password);
 await app.store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,'model',?,'approved',?)",otherModel,'other-model@example.test','Other model',hash,now);
 const alternate=await login('other-model@example.test');
 for(const uid of [modelId,photoId,otherModel])await app.store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',id(),eventId,uid,'pending','',now,now);
 const request=async session=>(await call('/api/my-requests','GET',undefined,session)).data.requests.find(r=>r.event_id===eventId);
 const approve=async session=>call('/api/admin/requests/'+(await request(session)).id,'PATCH',{status:'approved'},admin);
 assert.equal((await approve(model)).status,200);
 assert.deepEqual(await availability(),{remaining:null,modelFull:true,photographerFull:false});
 const blocked=await approve(alternate);
 assert.equal(blocked.status,400);
 assert.match(blocked.data.error,/No more model spots/);
 assert.equal((await call('/api/requests','POST',{eventId},alternate)).status,400);
 assert.equal((await approve(photographer)).status,200);
 assert.deepEqual(await availability(),{remaining:5,modelFull:true,photographerFull:false});
 const tooSmall=await call('/api/admin/events/'+eventId,'PATCH',{...payload,modelSpots:0},admin);
 assert.equal(tooSmall.status,400);
 assert.equal((await call('/api/admin/events/'+eventId,'PATCH',{...payload,photographerSpots:1},admin)).status,200);
 assert.deepEqual(await availability(),{remaining:0,modelFull:true,photographerFull:true});
 const {data}=await call('/api/admin/overview','GET',undefined,admin);
 assert.deepEqual(data.events.find(e=>e.id===eventId).approvedSpots,{model:1,photographer:1});
});
test('six live paid models unlock public circles, with private profiles anonymized',async()=>{
 const event={id:id(),title:'Paid models',status:'published',startsAt:'2099-01-01',capacity:20};
 const now=new Date().toISOString();
 const hash=await hashPassword(password);
 await app.store.run('INSERT INTO events VALUES(?,?)',event.id,JSON.stringify(event));
 let lastRequest;
 for(let i=0;i<6;i++){
  const user=id(),profile=JSON.stringify({published:i===0});
  lastRequest=id();
  await app.store.run("INSERT INTO users(id,email,name,role,password,status,profile,created) VALUES(?,?,?,'model',?,'approved',?,?)",user,`paid-model-${i}@example.test`,`Paid model ${i}`,hash,profile,now);
  await app.store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',lastRequest,event.id,user,'approved','',now,now);
  await app.store.run("INSERT INTO event_payments(request_id,amount_cents,status,live_mode,created,updated) VALUES(?,2500,'paid',?,?,?)",lastRequest,i===5?0:1,now,now);
 }
 const circles=async()=>(await call('/api/public')).data.events.find(e=>e.id===event.id).paidModels;
 assert.deepEqual(await circles(),[]);
 await app.store.run('UPDATE event_payments SET live_mode=1 WHERE request_id=?',lastRequest);
 const visible=await circles();
 assert.equal(visible.length,6);
 assert.equal(visible.filter(circle=>circle===null).length,5);
 assert.equal(visible.find(Boolean).name,'Paid model 0');
 assert.ok(!Object.hasOwn(visible.find(Boolean),'email'));
 await app.store.run('UPDATE event_payments SET refunded_cents=2500 WHERE request_id=?',lastRequest);
 assert.deepEqual(await circles(),[]);
});
test('paid attendance approval emails an invoice QR and preserves the price for the owner',async()=>{
 const payload={title:'Private invoice test',status:'published',startsAt:'2099-06-01T10:00:00-07:00',location:'Phoenix',image:'/assets/hero.jpg',modelSpots:4,photographerSpots:4,photographerPriceCents:3500};
 const event=(await call('/api/admin/events','POST',payload,admin)).data.event;
 assert.equal((await call('/api/requests','POST',{eventId:event.id},photographer)).status,503);
 const now=new Date().toISOString();
 await app.store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',id(),event.id,photoId,'pending','',now,now);
 const request=(await call('/api/my-requests','GET',undefined,photographer)).data.requests.find(row=>row.event_id===event.id);
 const invoiceRoute='/api/my-requests/'+request.id;
 const decide=status=>call('/api/admin/requests/'+request.id,'PATCH',{status},admin);
 assert.equal((await decide('approved')).status,200);
 assert.equal((await decide('approved')).status,200);
 const invoices=outgoing.filter(message=>message.subject.includes('invoice: Private invoice test'));
 assert.equal(invoices.length,1);
 const invoice=invoices[0];
 assert.equal(invoice.to.address,'photo@example.test');
 assert.match(invoice.text,/Admission: \$35\.00/);
 assert.ok(invoice.text.includes(`https://southwestshoot.com/#invoice/${request.id}`));
 assert.match(invoice.html,/cid:invoice-status@southwestshoot.com/);
 assert.equal(invoice.attachments.find(file=>file.contentType==='image/gif').content.subarray(0,6).toString(),'GIF87a');
 assert.equal(invoice.attachments.find(file=>file.contentType==='image/png').cid,'logo@southwestshoot.com');
 assert.equal((await call(invoiceRoute)).status,401);
 assert.equal((await call(invoiceRoute,'GET',undefined,model)).status,404);
 assert.equal((await call('/api/admin/events/'+event.id,'PATCH',{...payload,photographerPriceCents:4200},admin)).status,200);
 const owned=await call(invoiceRoute,'GET',undefined,photographer);
 assert.equal(owned.status,200);
 assert.equal(owned.data.request.admissionCents,3500);
 assert.equal(owned.data.request.status,'approved');
 assert.equal((await decide('declined')).status,200);
 assert.ok(outgoing.some(message=>message.subject==='Your Southwest Shoot request was declined'&&message.text.includes(request.id)));
});
test('free bookings confirm immediately and cannot exceed the role limit',async()=>{
 const event=(await call('/api/admin/events','POST',{title:'Free booking',status:'published',startsAt:'2099-05-15',location:'Phoenix',image:'/assets/hero.jpg',modelSpots:1,photographerSpots:0},admin)).data.event;
 const booked=await call('/api/requests','POST',{eventId:event.id},model);
 assert.equal(booked.status,201);
 assert.equal(booked.data.status,'approved');
 assert.equal(booked.data.url,undefined);
 const {data}=await call('/api/my-requests/'+booked.data.requestId,'GET',undefined,model);
 assert.equal(data.request.status,'approved');
 assert.equal(data.request.payment,undefined);
 assert.equal((await call('/api/requests','POST',{eventId:event.id},photographer)).status,400);
});
test('removing a photo deletes its upload row and file after its last profile reference',async()=>{
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=';
 const created=await call('/api/uploads','POST',{data:image,purpose:'profile'},model);
 assert.equal(created.status,201);
 const removed=created.data.id;
 const file=await app.store.one('SELECT filename FROM uploads WHERE id=?',removed);
 const diskPath=path.join(dir,'uploads',file.filename);
 const profile=body=>call('/api/profile','PATCH',body,model);
 assert.equal((await profile({avatar:removed,portfolio:[removed,upload]})).status,200);
 assert.equal((await profile({portfolio:[upload]})).status,200);
 await access(diskPath);
 assert.equal((await fetch(base+'/media/'+removed)).status,200);
 assert.equal((await profile({avatar:upload})).status,200);
 await assert.rejects(access(diskPath),{code:'ENOENT'});
 assert.equal(await app.store.one('SELECT 1 FROM uploads WHERE id=?',removed),undefined);
 assert.equal(await app.store.one('SELECT 1 FROM upload_deletions WHERE filename=?',file.filename),undefined);
 assert.equal((await fetch(base+'/media/'+removed)).status,404);
 assert.equal((await fetch(base+'/media/'+upload)).status,200);
});
test('unpublishing a profile immediately hides its images and suspending revokes sessions',async()=>{assert.equal((await call('/api/profile','PATCH',{name:'Test Model',published:false,avatar:upload,portfolio:[upload]},model)).status,200);assert.equal((await fetch(base+'/media/'+upload)).status,404);assert.ok(!(await call('/api/members')).data.members.some(member=>member.id===modelId));assert.equal((await call('/api/admin/users/'+modelId,'PATCH',{status:'suspended'},admin)).status,200);assert.equal((await call('/api/me','GET',undefined,model)).data.user,null);assert.equal((await call('/api/login','POST',{email:'model@example.test',password})).status,403);});
test('password reset links expire, work once, and invalidate sessions',async()=>{const r=await call('/api/admin/reset/'+photoId,'POST',{},admin);assert.equal(r.status,200);let token=r.data.path.split('/')[1];await app.store.run('UPDATE resets SET expires=0 WHERE user_id=?',photoId);assert.equal((await call('/api/reset-password','POST',{token,password:'Reset123'})).status,400);token=(await call('/api/admin/reset/'+photoId,'POST',{},admin)).data.path.split('/')[1];assert.equal((await call('/api/reset-password','POST',{token,password:'Seven77'})).status,400);assert.equal((await call('/api/reset-password','POST',{token,password:'Reset123'})).status,200);assert.equal((await call('/api/reset-password','POST',{token,password})).status,400);assert.equal((await call('/api/me','GET',undefined,photographer)).data.user,null);assert.equal((await call('/api/login','POST',{email:'photo@example.test',password})).status,401);assert.equal((await call('/api/login','POST',{email:'photo@example.test',password:'Reset123'})).status,200);});
test('temporary admin password cannot manage the site until changed',async()=>{const uid=id();await app.store.run("INSERT INTO users(id,email,name,role,password,status,must_change,created) VALUES(?,?,?,'admin',?,'approved',1,?)",uid,'newadmin@example.test','New admin',await hashPassword(password),new Date().toISOString());const cookie=await login('newadmin@example.test');assert.equal((await call('/api/admin/overview','GET',undefined,cookie)).status,403);assert.equal((await call('/api/password','POST',{current:password,password:'Seven77'},cookie)).status,400);const r=await call('/api/password','POST',{current:password,password:'Change12'},cookie);assert.equal(r.status,200);assert.equal((await call('/api/admin/overview','GET',undefined,r.cookie)).status,200);assert.equal((await call('/api/me','GET',undefined,cookie)).data.user,null);});
test('signup and approval send the right notifications without blocking account changes',async()=>{
 const modelMail=outgoing.filter(message=>message.to.address==='model@example.test'&&(/application$|account is approved$/.test(message.subject)));
 assert.equal(modelMail.length,2);
 assert.match(modelMail[0].text,/https:\/\/southwestshoot\.com\/#dashboard/);
 assert.match(modelMail[1].text,/https:\/\/southwestshoot\.com\/#login/);
 const alerts=outgoing.filter(message=>message.to.address==='pixbymarko@gmail.com');
 assert.equal(alerts.length,2);
 assert.match(alerts[0].text,/#admin\/members/);
 assert.equal(alerts[0].from.address,'southwest@example.test');
 assert.match(alerts[0].html,/<a href="https:\/\/southwestshoot\.com\/#admin\/members"/);
 assert.match(modelMail[1].html,/Sign in to Southwest Shoot/);
 const signup=await call('/api/signup','POST',{name:'Delivery <fixture>',email:'delivery-fails@example.test',role:'model',password});
 assert.equal(signup.status,201);
 const route='/api/admin/users/'+signup.data.user.id;
 assert.equal((await call(route,'PATCH',{status:'approved'},admin)).status,200);
 assert.equal((await call(route,'PATCH',{status:'approved'},admin)).status,200);
 const failed=outgoing.filter(message=>message.to.address==='delivery-fails@example.test');
 assert.equal(failed.length,3);
 assert.match(failed[0].html,/Delivery &lt;fixture&gt;/);
 assert.equal((await call('/api/me','GET',undefined,signup.cookie)).data.user.status,'approved');
});
test('email verification and password recovery send scoped single-use links',async()=>{
 const address='verify-flow@example.test';
 const signup=await call('/api/signup','POST',{name:'Verify flow',email:address,role:'model',password});
 assert.equal(signup.status,201);
 const findToken=(subject,route)=>{
  const message=outgoing.findLast(email=>email.to.address===address&&email.subject===subject);
  return message.text.match(new RegExp(`#${route}/([a-f0-9]+)`))[1];
 };
 const original=findToken('Verify your Southwest Shoot email address','verify-email');
 assert.equal((await call('/api/email-verification','GET',undefined,signup.cookie)).data.verified,false);
 assert.equal((await call('/api/email-verification','POST',{},signup.cookie)).status,200);
 const token=findToken('Verify your Southwest Shoot email address','verify-email');
 assert.notEqual(original,token);
 assert.equal((await call('/api/verify-email','POST',{token:original})).status,400);
 assert.equal((await call('/api/reset-password','POST',{token,password:'Newpass1'})).status,400);
 assert.equal((await call('/api/verify-email','POST',{token})).status,200);
 assert.equal((await call('/api/verify-email','POST',{token})).status,400);
 assert.equal((await call('/api/email-verification','GET',undefined,signup.cookie)).data.verified,true);
 const recover=email=>call('/api/forgot-password','POST',{email});
 assert.deepEqual((await recover(address)).data,(await recover('unknown-address@example.test')).data);
 const reset=findToken('Reset your Southwest Shoot password','reset');
 assert.equal((await call('/api/reset-password','POST',{token:reset,password:'Newpass1'})).status,200);
 assert.equal((await call('/api/reset-password','POST',{token:reset,password:'Newpass2'})).status,400);
 assert.equal((await call('/api/login','POST',{email:address,password:'Newpass1'})).status,200);
 assert.ok(!outgoing.some(message=>message.to.address==='unknown-address@example.test'));
});
test('admin can list and edit members without exposing private fields or changing an attendance role',async()=>{
 const signup=await call('/api/signup','POST',{name:'Member <Editor>',email:'member-edit@example.test',role:'model',password,published:false});
 assert.equal(signup.status,201);
 const uid=signup.data.user.id, route='/api/admin/members/'+uid;
 assert.equal((await call('/api/admin/members')).status,401);
 assert.equal((await call('/api/admin/members','GET',undefined,signup.cookie)).status,403);
 assert.equal((await call(route,'PATCH',{name:'Unauthorized',email:'member-edit@example.test'},signup.cookie)).status,403);
 const code=outgoing.findLast(message=>message.to.address==='member-edit@example.test'&&message.subject==='Verify your Southwest Shoot email address').text.match(/#verify-email\/([a-f0-9]+)/)[1];
 assert.equal((await call('/api/verify-email','POST',{token:code})).status,200);
 const form={name:'Updated member',email:'member-edit-new@example.test',role:'photographer',bio:'Updated bio',location:'Phoenix, AZ'};
 assert.equal((await call(route,'PATCH',{...form,role:'admin'},admin)).status,400);
 assert.equal((await call(route,'PATCH',{...form,email:'admin@example.test'},admin)).status,409);
 assert.equal((await call(route,'PATCH',form,admin)).status,200);
 assert.equal((await call('/api/me','GET',undefined,signup.cookie)).data.user,null);
 assert.equal((await call('/api/login','POST',{email:'member-edit@example.test',password})).status,401);
 const updated=await login(form.email);
 assert.equal((await call('/api/email-verification','GET',undefined,updated)).data.verified,false);
 const {data}=await call('/api/admin/members','GET',undefined,admin);
 const member=data.members.find(m=>m.id===uid);
 assert.equal(member.name,form.name);
 assert.equal(member.email,form.email);
 assert.equal(member.role,form.role);
 assert.equal(member.profile.bio,form.bio);
 assert.equal(member.profile.published,false);
 assert.equal(member.password,undefined);
 assert.equal(data.members.find(m=>m.id===photoId).canChangeRole,false);
 assert.equal((await call('/api/admin/members/'+photoId,'PATCH',{name:'Test Photographer',email:'photo@example.test',role:'model'},admin)).status,409);
});
test('admin template changes are private, render tokens safely, and can restore defaults',async()=>{
 const route='/api/admin/email-templates',signupRoute=route+'/signupConfirmation';
 assert.equal((await call(route)).status,401);
 const {data}=await call(route,'GET',undefined,admin);
 assert.equal(data.templates.length,8);
 assert.ok(data.templates.some(template=>template.id==='eventInvoice'&&template.tokens.includes('amount')));
 const custom={subject:'Welcome, {name}',heading:'Application received',body:'Hi {name},\n\nYour application is in review.',action:'Open workspace'};
 assert.equal((await call(signupRoute,'PATCH',{...custom,body:'Hi {password}'},admin)).status,400);
 assert.equal((await call(signupRoute,'PATCH',custom,admin)).status,200);
 assert.ok(!(await call('/api/public')).data.settings.emailTemplates);
 const memberAddress='template-test@example.test';
 assert.equal((await call('/api/signup','POST',{name:'<Member>',email:memberAddress,role:'model',password})).status,201);
 const sent=outgoing.find(message=>message.to.address===memberAddress&&message.subject=== 'Welcome, <Member>');
 assert.match(sent.html,/Hi &lt;Member&gt;/);
 assert.match(sent.html,/cid:logo@southwestshoot.com/);
 assert.match(sent.html,/#f67b25/);
 assert.match(sent.html,/#121619/);
 assert.match(sent.html,/<a href="https:\/\/southwestshoot\.com\/#dashboard"/);
 assert.equal((await call(signupRoute,'DELETE',{},admin)).status,200);
 const restored=(await call(route,'GET',undefined,admin)).data.templates.find(template=>template.id==='signupConfirmation');
 assert.equal(restored.custom,false);
 assert.equal(restored.subject,'We received your Southwest Shoot application');
});
test('model profile fields store separate names, measurement choices, and canonical social links',async()=>{
 const signup=await call('/api/signup','POST',{firstName:'Sample',lastName:'Van Model',email:'profile-fields@example.test',role:'model',password,published:false});
 assert.equal(signup.status,201);
 assert.equal(signup.data.user.name,'Sample Van Model');
 const route='/api/profile',session=signup.cookie;
 assert.equal((await call(route,'PATCH',{heightFeet:5,heightInches:12},session)).status,400);
 assert.equal((await call(route,'PATCH',{waistInches:101},session)).status,400);
 assert.equal((await call(route,'PATCH',{youtubeHandle:'https://youtube.com/@sample'},session)).status,400);
 const result=await call(route,'PATCH',{firstName:'Samantha',lastName:'Van Model',heightFeet:5,heightInches:0,bustInches:36,waistInches:28,hipsInches:38,
  specialtyList:['Glamour','Bikini','Editorial','Bikini'],instagramHandle:'@sample.model',xHandle:'sample_model',youtubeHandle:'@sample-model',experience:12},session);
 assert.equal(result.status,200);
 assert.equal(result.data.user.name,'Samantha Van Model');
 const profile=result.data.user.profile;
 assert.equal(profile.firstName,'Samantha');
 assert.equal(profile.lastName,'Van Model');
 assert.equal(profile.height,'5 ft 0 in');
 assert.equal(profile.measurements,'Bust 36 in · Waist 28 in · Hips 38 in');
 assert.deepEqual(profile.specialtyList,['Glamour','Bikini','Editorial']);
 assert.equal(profile.instagramHandle,'sample.model');
 assert.equal(profile.instagram,'https://www.instagram.com/sample.model');
 assert.equal(profile.x,'https://x.com/sample_model');
 assert.equal(profile.youtube,'https://www.youtube.com/@sample-model');
 assert.ok(!Object.hasOwn(profile,'experience'));
 assert.equal((await call('/api/admin/members/'+signup.data.user.id,'PATCH',{firstName:'Sam',lastName:'Van Model',email:'profile-fields@example.test',specialtyList:['Glamour','Portrait'],heightFeet:6,heightInches:1},admin)).status,200);
 const edited=(await call('/api/me','GET',undefined,session)).data.user.profile;
 assert.equal(edited.height,'6 ft 1 in');
 assert.equal(edited.waistInches,28);
 assert.equal(edited.youtube,'https://www.youtube.com/@sample-model');
 assert.deepEqual(edited.specialtyList,['Glamour','Portrait']);
});
test('existing profile names, measurements and social links survive the profile refresh',async()=>{
 const signup=await call('/api/signup','POST',{name:'Legacy Model',email:'old-profile-fields@example.test',role:'model',password,published:false});
 const old={height:'178 cm',measurements:'Custom sizing',specialties:'Glamour, Creative Portraits',instagram:'https://instagram.com/old.model/',experience:5};
 await app.store.run('UPDATE users SET profile=? WHERE id=?',JSON.stringify(old),signup.data.user.id);
 const result=await call('/api/profile','PATCH',{location:'Phoenix, AZ',heightFeet:'',heightInches:'',bustInches:'',waistInches:'',hipsInches:''},signup.cookie);
 assert.equal(result.status,200);
 const p=result.data.user.profile;
 assert.equal(p.firstName,'Legacy');
 assert.equal(p.lastName,'Model');
 assert.equal(p.height,'178 cm');
 assert.equal(p.measurements,'Custom sizing');
 assert.deepEqual(p.specialtyList,['Glamour','Creative Portraits']);
 assert.equal(p.instagramHandle,'old.model');
 assert.ok(!Object.hasOwn(p,'experience'));
});
test('location suggestions rank large metros and validate member city selections',async()=>{
 const popular=(await call('/api/locations')).data.locations;
 assert.deepEqual(popular.slice(0,4),['New York, NY','Los Angeles, CA','Chicago, IL','Dallas, TX']);
 assert.deepEqual((await call('/api/locations?q=phoenix%2C%20ari')).data.locations,['Phoenix, AZ']);
 assert.ok((await call('/api/locations?q=Andover%2C%20MA')).data.locations.includes('Andover, MA'));
 const uid=id(),address='location-fixture@example.test';
 await app.store.run("INSERT INTO users(id,email,name,role,password,created) VALUES(?,?,?,'model',?,?)",uid,address,'City Model',await hashPassword(password),new Date().toISOString());
 const session=await login(address);
 assert.equal((await call('/api/profile','PATCH',{location:'invented city, TX'},session)).status,400);
 const saved=await call('/api/profile','PATCH',{location:'phoenix az'},session);
 assert.equal(saved.data.user.profile.location,'Phoenix, AZ');
 const changed=await call('/api/admin/members/'+uid,'PATCH',{name:'City Model',email:address,location:'Elsewhere'},admin);
 assert.equal(changed.status,400);
});
test('admin website changes persist and logout invalidates its session',async()=>{const settings=(await call('/api/public')).data.settings;assert.equal((await call('/api/admin/settings','PATCH',{...settings,headline:'Updated test headline'},admin)).status,200);assert.equal((await call('/api/public')).data.settings.headline,'Updated test headline');assert.equal((await call('/api/logout','POST',{},admin)).status,200);assert.equal((await call('/api/admin/overview','GET',undefined,admin)).status,401);});
