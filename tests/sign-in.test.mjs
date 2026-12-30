import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server.mjs';
import {hashPassword,id,digest} from '../lib/auth.mjs';

process.env.DATABASE_URL=process.env.TEST_DATABASE_URL||'';

test('five failed passwords lock sign-in for 15 minutes across devices, with recovery and no password logging',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'sw-sign-in-'));
 const outgoing=[];
 const app=await createApp({dataDir:dir,origin:'http://localhost:3000',mailOptions:{
  username:'sender@example.test',appPassword:'test-only',
  createTransport:()=>({async sendMail(message){outgoing.push(message);}})
 }});
 t.after(async()=>{
  await new Promise(resolve=>app.server.close(resolve));
  await rm(dir,{recursive:true,force:true});
 });
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+app.server.address().port;
 async function post(route,data){
  const response=await fetch(base+route,{method:'POST',headers:{
   'Content-Type':'application/json','X-SW-Request':'1',Origin:'http://localhost:3000'
  },body:JSON.stringify(data)});
  return {status:response.status,data:await response.json(),retryAfter:response.headers.get('retry-after'),cookie:response.headers.get('set-cookie')};
 }
 const password='Example2026!',uid=id(),address='lock-'+uid+'@example.test';
 const secret='wrong-'+id();
 await app.store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,'model',?,'approved',?)",
  uid,address,'Lockout test',await hashPassword(password),new Date().toISOString());
 const attempt=(value=secret,addr=address,route='/api/login')=>post(route,{email:addr,password:value});
 const state=()=>app.store.one('SELECT * FROM login_failures WHERE address_hash=?',digest(address));
 for(let i=1;i<=4;i++){
  const r=await attempt();
  assert.equal(r.status,401);
  assert.match(r.data.error,new RegExp((5-i)+' attempt'));
  assert.ok(!JSON.stringify(r.data).includes(secret));
 }
 assert.equal((await attempt(password)).status,200);
 assert.ok(!await state());
 assert.equal(outgoing.length,0);
 const concurrent=await Promise.all(Array.from({length:5},()=>attempt(secret,address.toUpperCase())));
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[401,401,401,401,429]);
 const blocked=concurrent.find(r=>r.status===429);
 assert.match(blocked.data.error,/15 minutes/);
 assert.ok(Number(blocked.retryAfter)>=895&&Number(blocked.retryAfter)<=900);
 assert.equal(blocked.cookie,null);
 for(let i=0;i<100&&!outgoing.length;i++)await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(outgoing.length,1);
 assert.equal(outgoing[0].to.address,address);
 assert.match(outgoing[0].text,/15 minutes/);
 assert.match(outgoing[0].text,/#forgot-password/);
 assert.ok(!outgoing[0].text.includes(secret));
 const lock=await state();
 assert.ok(Number(lock.expires)>Date.now()+895_000);
 assert.ok(Number(lock.expires)<=Date.now()+900_000);
 assert.equal(lock.failures,5);
 assert.deepEqual(Object.keys(lock).sort(),['address_hash','expires','failures']);
 assert.equal((await attempt(password)).status,429);
 assert.equal((await attempt(password,address,'/api/v1/auth/sign-in')).status,429);
 assert.equal((await attempt(secret)).status,429);
 assert.equal((await state()).expires,lock.expires);
 assert.equal((await attempt(secret,uid+'@unknown.example.test')).status,401);
 await app.store.run('UPDATE login_failures SET expires=? WHERE address_hash=?',Date.now()-1,digest(address));
 assert.equal((await attempt(password)).status,200);
 assert.ok(!await state());
 assert.equal(outgoing.length,1);
 for(let i=0;i<5;i++)assert.equal((await attempt()).status,i===4?429:401);
 const token=id();
 await app.store.run('INSERT INTO resets VALUES(?,?,?)',digest(token),uid,Date.now()+60000);
 assert.equal((await post('/api/reset-password',{token,password:'Replacement2026!'})).status,200);
 assert.ok(!await state());
 assert.equal((await attempt('Replacement2026!')).status,200);
});
