import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Stripe from 'stripe';
import {createApp} from '../server.mjs';
import {hashPassword} from '../lib/auth.mjs';

test('approved paid shoot checkout, signed reconciliation and out-of-order refunds', async t=>{
 const directory=await mkdtemp(join(tmpdir(),'sw-payments-'));
 const origin='http://localhost:3000', stripeKey='sk_test_fixture', secret='whsec_fixture';
 const stripeSdk=new Stripe(stripeKey);
 let created, calls=0;
 const checkoutUrl='https://checkout.stripe.com/c/pay/test';
 const session={id:'cs_test_fixture',url:checkoutUrl,status:'open'};
 const stripe={webhooks:stripeSdk.webhooks,checkout:{sessions:{
  create:async(input)=>{created=input;calls++;return session;},
  retrieve:async()=>session
 }}};
 const {server,store}=await createApp({dataDir:directory,origin,paymentOptions:{stripeKey,webhookSecret:secret,stripe}});
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const now=new Date().toISOString();
 const hash=await hashPassword('Test only fixture password');
 for(const [id,role] of [['member','model'],['photographer','photographer'],['admin','admin']]){
  await store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,?,?,'approved',?)",id,id+'@example.test',id,role,hash,now);
 }
 await store.run('INSERT INTO events VALUES(?,?)','paid-shoot',JSON.stringify({
  id:'paid-shoot',title:'Test paid shoot',status:'published',startsAt:'2099-01-01',priceCents:2500,capacity:2
 }));
 await store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)','apply','paid-shoot','member','pending','',now,now);
 const post=(route,data,cookie)=>fetch(base+route,{method:'POST',headers:{
  'Content-Type':'application/json','X-SW-Request':'1',Origin:origin,...(cookie&&{Cookie:cookie})
 },body:JSON.stringify(data)});
 const login=async id=>(await post('/api/login',{email:id+'@example.test',password:'Test only fixture password'}))
  .headers.get('set-cookie').split(';')[0];
 const member=await login('member'), admin=await login('admin');
 const start=()=>post('/api/billing/checkout',{requestId:'apply',amount:1},member);
 assert.equal((await start()).status,404);
 await store.run("UPDATE requests SET status='approved' WHERE id=?",'apply');
 assert.equal((await(await start()).json()).url,checkoutUrl);
 assert.equal((await(await start()).json()).url,checkoutUrl);
 assert.equal(calls,1);
 assert.equal(created.line_items[0].price_data.unit_amount,2500);
 const webhook=(type,object,valid=true)=>{
  const payload=JSON.stringify({type,livemode:false,data:{object}});
  const signature=valid?stripeSdk.webhooks.generateTestHeaderString({payload,secret}):'invalid';
  return fetch(base+'/api/billing/webhook',{method:'POST',headers:{'Stripe-Signature':signature},body:payload});
 };
 const completion={id:session.id,metadata:created.metadata,payment_status:'paid',currency:'usd',amount_total:2500,payment_intent:'pi_test_fixture'};
 assert.equal((await webhook('checkout.session.completed',completion,false)).status,400);
 assert.equal((await webhook('checkout.session.completed',completion)).status,200);
 assert.equal((await webhook('checkout.session.completed',completion)).status,200);
 assert.equal((await start()).status,409);
 const refund={metadata:created.metadata,currency:'usd',amount:2500,payment_intent:'pi_test_fixture'};
 await webhook('charge.refunded',{...refund,amount_refunded:2500});
 await webhook('charge.refunded',{...refund,amount_refunded:1000});
 assert.equal((await fetch(base+'/api/admin/payments',{headers:{Cookie:member}})).status,403);
 const ledger=await(await fetch(base+'/api/admin/payments',{headers:{Cookie:admin}})).json();
 assert.equal(ledger.transactions.length,1);
 assert.equal(ledger.transactions[0].status,'paid');
 assert.equal(ledger.transactions[0].refunded_cents,2500);

 const event=JSON.parse((await store.one('SELECT data FROM events WHERE id=?','paid-shoot')).data);
 await store.run('UPDATE events SET data=? WHERE id=?',JSON.stringify({
  ...event,photographerPriceCents:4750,modelPriceCents:0
 }),event.id);
 await store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)','photo-apply',event.id,'photographer','approved','',now,now);
 await store.run('INSERT INTO event_invoices VALUES(?,?)','photo-apply',4750);
 await store.run('UPDATE events SET data=? WHERE id=?',JSON.stringify({...event,photographerPriceCents:5200,modelPriceCents:0}),event.id);
 session.id='cs_test_photographer';
 const photographer=await login('photographer');
 const result=await post('/api/billing/checkout',{requestId:'photo-apply',amount:1},photographer);
 assert.equal(result.status,200);
 assert.equal(created.line_items[0].price_data.unit_amount,4750);
 assert.match(created.success_url,/#invoice\/photo-apply$/);
 assert.equal((await store.one('SELECT amount_cents FROM event_payments WHERE request_id=?','apply')).amount_cents,2500);
});
