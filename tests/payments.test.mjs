import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Stripe from 'stripe';
import sharp from 'sharp';
import {createApp} from '../server.mjs';
import {hashPassword} from '../lib/auth.mjs';
import {createPayments} from '../lib/payments.mjs';

test('approved paid shoot checkout, signed reconciliation and out-of-order refunds', async t=>{
 const directory=await mkdtemp(join(tmpdir(),'sw-payments-'));
 const origin='http://localhost:3000', stripeKey='sk_test_fixture', secret='whsec_fixture';
 const stripeSdk=new Stripe(stripeKey);
 let created, calls=0, connectionError, refundStatus='pending', refundCalls=0;
 const publishableKey='pk_test_fixture';
 const checkoutUrl='https://checkout.stripe.com/c/pay/test';
 const session={id:'cs_test_fixture',url:checkoutUrl,status:'open'};
 const stripe={webhooks:stripeSdk.webhooks,refunds:{
  async create({payment_intent,amount},{idempotencyKey}){
   if(payment_intent==='pi_test_cancellation_45'){
    assert.equal(amount,3750);
    assert.match(idempotencyKey,/southwest-refund-cancellation-45-1-0/);
    return {id:'re_policy_fixture',amount,status:'succeeded'};
   }
   assert.equal(payment_intent,'pi_test_admin_refund');
   assert.equal(amount,900);
   assert.match(idempotencyKey,/southwest-refund-admin-refund-1-100/);
   refundCalls++;
   return {id:'re_admin_fixture',amount,status:refundStatus};
  },
  async retrieve(id){return {id,status:refundStatus};}
 },accounts:{retrieve:async()=>{
  if(connectionError)throw connectionError;
  return {id:'acct_fixture',business_profile:{name:'Test business'}};
 }},checkout:{sessions:{
  list:async()=>{if(connectionError)throw connectionError;return {data:[]};},
  create:async(input)=>{created=input;calls++;return checkoutSession();},
  retrieve:async()=>checkoutSession(),
  expire:async id=>({id,status:'expired'})
 }}};
 const checkoutSession=()=>created?.ui_mode==='elements'?{...session,ui_mode:'elements',url:null,client_secret:'fixture_client_secret'}:session;
 const sent=[];
 const mailOptions={username:'sender@example.test',appPassword:'fixture',createTransport:()=>({
  async sendMail(message){sent.push(message);}
 })};
 const {server,store}=await createApp({dataDir:directory,origin,paymentOptions:{stripeKey,publishableKey,webhookSecret:secret,stripe},mailOptions});
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const now=new Date().toISOString();
 const hash=await hashPassword('Test only fixture password');
 for(const [id,role] of [['member','model'],['second-model','model'],['photographer','photographer'],['admin','admin']]){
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
 assert.equal((await(await start()).json()).clientSecret,'fixture_client_secret');
 assert.equal((await(await start()).json()).clientSecret,'fixture_client_secret');
 assert.equal(calls,1);
 assert.equal(created.line_items[0].price_data.unit_amount,2500);
 const webhook=(type,object,valid=true)=>{
  const payload=JSON.stringify({type,livemode:false,data:{object}});
  const signature=valid?stripeSdk.webhooks.generateTestHeaderString({payload,secret}):'invalid';
  return fetch(base+'/api/billing/webhook',{method:'POST',headers:{'Stripe-Signature':signature},body:payload});
 };
 const completion={id:session.id,metadata:created.metadata,payment_status:'paid',currency:'usd',amount_total:2813,payment_intent:'pi_test_fixture'};
 assert.equal((await webhook('checkout.session.completed',completion,false)).status,400);
 assert.equal((await webhook('checkout.session.completed',completion)).status,200);
 assert.equal((await webhook('checkout.session.completed',completion)).status,200);
 assert.equal((await start()).status,409);
 const refund={metadata:created.metadata,currency:'usd',amount:2813,payment_intent:'pi_test_fixture'};
 await webhook('charge.refunded',{...refund,amount_refunded:2813});
 await webhook('charge.refunded',{...refund,amount_refunded:1000});
 assert.equal((await fetch(base+'/api/admin/payments',{headers:{Cookie:member}})).status,403);
 const ledger=await(await fetch(base+'/api/admin/payments',{headers:{Cookie:admin}})).json();
 assert.equal(ledger.transactions.length,1);
 assert.equal(ledger.transactions[0].status,'paid');
 assert.equal(ledger.transactions[0].refunded_cents,2813);
 const checkConnection=Cookie=>fetch(base+'/api/admin/payments/connection',{method:'POST',
  headers:{Cookie,Origin:origin,'Content-Type':'application/json','X-SW-Request':'1'},body:'{}'});
 assert.equal((await checkConnection(member)).status,403);
 assert.deepEqual(await(await checkConnection(admin)).json(),{
  status:'connected',testMode:true,checkoutReadable:true,accountId:'acct_fixture',accountName:'Test business'
 });
 connectionError=Object.assign(new Error('Do not expose '+stripeKey),{statusCode:401});
 assert.deepEqual(await(await checkConnection(admin)).json(),{status:'rejected',testMode:true,checkoutReadable:false});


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
 assert.match(created.return_url,/#invoice\/photo-apply$/);
 assert.equal((await store.one('SELECT amount_cents FROM event_payments WHERE request_id=?','apply')).amount_cents,2813);

 await t.test('checkout holds a role spot and only the matching Stripe payment confirms it',async()=>{
  await store.run('INSERT INTO events VALUES(?,?)','direct-booking',JSON.stringify({
   id:'direct-booking',title:'Direct booking',status:'published',startsAt:'2099-01-01',capacity:2,modelSpots:1,photographerSpots:1,modelPriceCents:2600,photographerPriceCents:4900
  }));
  const secondModel=await login('second-model');
  const book=cookie=>post('/api/requests',{eventId:'direct-booking'},cookie);
  const getRequest=(id,cookie)=>fetch(base+'/api/my-requests/'+id,{headers:{Cookie:cookie}}).then(response=>response.json()).then(data=>data.request);
  session.id='cs_test_first_reservation';
  const first=await book(member);
  assert.equal(first.status,201);
  const reservation=await first.json();
  assert.equal(reservation.clientSecret,'fixture_client_secret');
  assert.deepEqual(created.line_items.map(item=>item.price_data.unit_amount),[2600,250,65]);
  assert.ok(created.expires_at>Date.now()/1000+30*60);
  const expiry={id:session.id,metadata:created.metadata};
  const pending=await getRequest(reservation.requestId,member);
  assert.equal(pending.status,'pending');
  assert.equal(pending.automatic,true);
  assert.equal((await book(secondModel)).status,400);
  const blockedAdmin=await fetch(base+'/api/admin/requests/'+reservation.requestId,{method:'PATCH',headers:{Cookie:admin,Origin:origin,'Content-Type':'application/json','X-SW-Request':'1'},body:JSON.stringify({status:'approved'})});
  assert.equal(blockedAdmin.status,409);
  session.id='cs_test_direct_photographer';
  assert.equal((await book(photographer)).status,201);
  assert.equal(created.line_items[0].price_data.unit_amount,4900);
  assert.equal((await webhook('checkout.session.expired',expiry)).status,200);
  assert.equal((await getRequest(reservation.requestId,member)).payment.status,'expired');
  session.id='cs_test_second_reservation';
  const second=await (await book(secondModel)).json();
  assert.equal(second.clientSecret,'fixture_client_secret');
  const paid={id:session.id,metadata:created.metadata,payment_status:'paid',currency:'usd',amount_total:2915,payment_intent:'pi_test_direct'};
  assert.equal((await webhook('checkout.session.completed',{...paid,amount_total:2600})).status,200);
  assert.equal((await getRequest(second.requestId,secondModel)).status,'pending');
  assert.equal((await webhook('checkout.session.completed',paid)).status,200);
  assert.equal((await webhook('checkout.session.completed',paid)).status,200);
  assert.equal((await getRequest(second.requestId,secondModel)).status,'approved');
  const paidRequest=await getRequest(second.requestId,secondModel);
  assert.equal(paidRequest.payment.status,'paid');
  assert.equal(paidRequest.payment.live_mode,0);
  assert.equal(paidRequest.payment.service_fee_cents,250);
  assert.equal(paidRequest.payment.amount_cents,2915);
  assert.ok(paidRequest.payment.created&&paidRequest.payment.updated);
  const history=await (await fetch(base+'/api/my-requests',{headers:{Cookie:secondModel}})).json();
  assert.equal(history.requests.find(request=>request.id===second.requestId).invoiceQr,paidRequest.invoiceQr);
  const qr=await fetch(base+paidRequest.invoiceQr,{headers:{Cookie:secondModel}});
  assert.equal(qr.status,200);
  assert.equal(qr.headers.get('content-type'),'image/gif');
  assert.equal(Buffer.from(await qr.arrayBuffer()).toString('ascii',0,6),'GIF87a');
  assert.equal((await fetch(base+paidRequest.invoiceQr)).status,401);
  assert.equal((await fetch(base+paidRequest.invoiceQr,{headers:{Cookie:member}})).status,404);
  assert.equal((await fetch(base+'/api/my-requests/apply/qr',{headers:{Cookie:member}})).status,404);
  assert.equal((await book(member)).status,400);
  const audit=await store.all("SELECT * FROM audit WHERE action='attendance.payment-confirmed' AND detail=?",second.requestId);
  assert.equal(audit.length,1);
 });

 await t.test('destination villa inventory and Stripe line items are role-specific',async()=>{
  const sets='/api/admin/destination-travel';
  const villa={model:{priceCents:10000,spots:1},photographer:{priceCents:15000,spots:1}};
  const bad=await post(sets,{name:'Invalid villa',travel:{villa:{...villa,model:{priceCents:15,spots:1}}}},admin);
  assert.equal(bad.status,400);
  const saved=await post(sets,{name:'Host villa test',travel:{villa}},admin);
  assert.equal(saved.status,201);
  const {set}=await saved.json();
  assert.deepEqual(set.travel.villa,villa);
  const createdShoot=await post('/api/admin/events',{title:'Villa destination',category:'Destination',
   destinationTravelSetId:set.id,status:'published',location:'Punta Cana',startsAt:'2099-01-01',
   image:'/assets/hero.jpg',modelSpots:3,photographerSpots:3,modelPriceCents:5000,photographerPriceCents:7500},admin);
  assert.equal(createdShoot.status,201);
  const {event}=await createdShoot.json();
  const getEvent=async Cookie=>(await (await fetch(base+'/api/public',{headers:{Cookie}})).json()).events.find(e=>e.id===event.id);
  assert.deepEqual((await getEvent(member)).villaOffer,{priceCents:10000,remaining:1});
  assert.deepEqual((await getEvent(photographer)).villaOffer,{priceCents:15000,remaining:1});
  assert.equal((await getEvent(member)).destinationTravel.villa,undefined);
  const book=(Cookie,includeVilla)=>post('/api/requests',{eventId:event.id,includeVilla},Cookie);
  session.id='cs_test_villa_model';
  const booked=await book(member,true);
  assert.equal(booked.status,201);
  const reservation=await booked.json();
  assert.equal(reservation.totalCents,15625);
  assert.deepEqual(created.line_items.map(item=>[item.price_data.product_data.name,item.price_data.unit_amount]),
   [['Villa destination',5000],['Host villa lodging',10000],['Service fee',250],['Processing fee',375]]);
  const expiry={id:session.id,metadata:created.metadata};
  const secondModel=await login('second-model');
  assert.equal((await book(secondModel,true)).status,409);
  assert.equal((await getEvent(secondModel)).villaOffer.remaining,0);
  assert.equal((await getEvent(photographer)).villaOffer.remaining,1);

  session.id='cs_test_villa_photo';
  const photo=await (await book(photographer,true)).json();
  assert.equal(photo.totalCents,23313);
  assert.equal(photo.villaCents,15000);
  assert.equal((await webhook('checkout.session.expired',expiry)).status,200);
  assert.equal((await getEvent(secondModel)).villaOffer.remaining,1);
  session.id='cs_test_villa_model_second';
  const confirmed=await (await book(secondModel,true)).json();
  assert.equal((await webhook('checkout.session.completed',{id:session.id,metadata:created.metadata,
   payment_status:'paid',currency:'usd',amount_total:confirmed.totalCents,payment_intent:'pi_test_villa'})).status,200);
  const status=await (await fetch(base+'/api/my-requests/'+confirmed.requestId,{headers:{Cookie:secondModel}})).json();
  assert.equal(status.request.status,'approved');
  assert.equal(status.request.villaCents,10000);
  assert.equal(status.request.payment.amount_cents,15625);
  assert.ok(status.request.invoiceQr);
  session.id='cs_test_admission_only_after_villa';
  const rebooked=await (await book(member,false)).json();
  assert.equal(rebooked.requestId,reservation.requestId);
  assert.equal(rebooked.totalCents,5375);
  assert.equal(rebooked.villaCents,undefined);
  assert.deepEqual(created.line_items.map(item=>item.price_data.unit_amount),[5000,250,125]);
 });

 await t.test('admin model test uses a private shoot with normal model booking and fee calculation',async()=>{
  const path='/api/admin/payments/model-test';
  assert.equal((await post(path,{},member)).status,403);
  const fixture=await post(path,{},admin);
  assert.equal(fixture.status,201);
  const credentials=await fixture.json();
  const modelLogin=await post('/api/login',credentials);
  assert.equal(modelLogin.status,200);
  const modelCookie=modelLogin.headers.get('set-cookie').split(';')[0];
  const modelEvents=(await (await fetch(base+'/api/public',{headers:{Cookie:modelCookie}})).json()).events;
  assert.equal(modelEvents.length,1);
  const eventId=modelEvents[0].id;
  assert.equal(modelEvents[0].admissionCents,5000);
  assert.ok(!(await (await fetch(base+'/api/public')).json()).events.some(event=>event.id===eventId));
  assert.equal((await post('/api/requests',{eventId},member)).status,404);
  assert.equal((await post('/api/requests',{eventId:'paid-shoot'},modelCookie)).status,404);
  session.id='cs_test_private_model';
  const booking=await post('/api/requests',{eventId},modelCookie);
  assert.equal(booking.status,201);
  assert.deepEqual(created.line_items.map(item=>item.price_data.unit_amount),[5000,250,125]);
  const {requestId}=await booking.json();
  const complete={id:session.id,metadata:created.metadata,payment_status:'paid',currency:'usd',amount_total:5375,payment_intent:'pi_test_model_sandbox'};
  assert.equal((await webhook('checkout.session.completed',complete)).status,200);
  const mine=await(await fetch(base+'/api/my-requests',{headers:{Cookie:modelCookie}})).json();
  assert.equal(mine.requests[0].id,requestId);
  assert.equal(mine.requests[0].status,'approved');
  assert.equal(mine.requests[0].payment.processing_fee_cents,125);
  assert.ok(mine.requests[0].invoiceQr);
  assert.equal((await fetch(base+mine.requests[0].invoiceQr,{headers:{Cookie:modelCookie}})).status,200);
  const repeat='/api/billing/model-test/repeat';
  assert.equal((await post(repeat,{},member)).status,403);
  assert.equal((await post(repeat,{},modelCookie)).status,201);
  const repeatEvents=(await(await fetch(base+'/api/public',{headers:{Cookie:modelCookie}})).json()).events;
  assert.equal(repeatEvents.length,2);
 });

 await t.test('admin can cancel pending checkout and request exactly one refund of the remaining balance',async()=>{
  const seed=async(id,status,refunded,paymentIntent)=>{
   const eventId=id+'-event';
   await store.run('INSERT INTO events VALUES(?,?)',eventId,JSON.stringify({id:eventId,title:id,status:'draft'}));
   await store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',id,eventId,'admin','approved','',now,now);
   await store.run(`INSERT INTO event_payments
    (request_id,amount_cents,status,session_id,payment_intent,refunded_cents,live_mode,created,updated) VALUES(?,?,?,?,?,?,0,?,?)`,
    id,1000,status,id+'-session',paymentIntent,refunded,now,now);
  };
  await seed('admin-cancel','pending',0,null);
  await seed('admin-refund','paid',100,'pi_test_admin_refund');
  const cancel='/api/admin/payments/admin-cancel/cancel';
  const refund='/api/admin/payments/admin-refund/refund';
  assert.equal((await post(cancel,{attempt:1},member)).status,403);
  assert.equal((await post(cancel,{attempt:2},admin)).status,409);
  assert.deepEqual(await(await post(cancel,{attempt:1},admin)).json(),{status:'cancelled'});
  assert.equal((await store.one("SELECT status FROM event_payments WHERE request_id='admin-cancel'")).status,'expired');
  assert.equal((await post(refund,{attempt:1,amount:1000},admin)).status,409);
  assert.deepEqual(await(await post(refund,{attempt:1,amount:900},admin)).json(),{status:'refund_pending'});
  assert.equal((await post(refund,{attempt:1,amount:900},admin)).status,409);
  assert.equal(refundCalls,1);
  refundStatus='succeeded';
  const ledger=await(await fetch(base+'/api/admin/payments',{headers:{Cookie:admin}})).json();
  assert.equal(ledger.transactions.find(row=>row.request_id==='admin-cancel').cancelled_attempt,1);
  assert.equal(ledger.transactions.find(row=>row.request_id==='admin-refund').refunded_cents,1000);
  assert.equal(ledger.transactions.find(row=>row.request_id==='admin-refund').refund_status,'succeeded');
  assert.equal((await store.one("SELECT status FROM requests WHERE id='admin-refund'")).status,'approved');
  for(let i=0;i<20&&!sent.some(email=>email.subject.includes('refund for'));i++){
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  const emails=sent.filter(email=>email.subject.includes('refund for'));
  assert.equal(emails.length,1);
  assert.equal(emails[0].to.address,'admin@example.test');
  assert.match(emails[0].text,/\$9\.00/);
  assert.match(emails[0].text,/Stripe test transaction/);
  await fetch(base+'/api/admin/payments',{headers:{Cookie:admin}});
  assert.equal(sent.filter(email=>email.subject.includes('refund for')).length,1);
 });

 await t.test('member cancellations release the spot and cap the admin refund at the recorded tier',async()=>{
  for(const [days,percent] of [[20,50],[45,75],[80,100]]){
   const requestId='cancellation-'+days,eventId=requestId+'-shoot';
   const startsAt=new Date(Date.now()+days*86_400_000).toISOString();
   await store.run('INSERT INTO events VALUES(?,?)',eventId,JSON.stringify({id:eventId,title:eventId,status:'published',startsAt,priceCents:5000,capacity:2}));
   await store.run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',requestId,eventId,'member','approved','',now,now);
   await store.run("INSERT INTO event_payments(request_id,amount_cents,status,payment_intent,live_mode,created,updated) VALUES(?,5000,'paid',?,0,?,?)",requestId,'pi_test_cancellation_'+days,now,now);
   const requestResponse=await(await fetch(base+'/api/my-requests/'+requestId,{headers:{Cookie:member}})).json();
   const refundCents=5000*percent/100;
   assert.deepEqual(requestResponse.request.cancellationQuote,{percent,total:refundCents,remaining:refundCents});
   const getEvent=async cookie=>(await(await fetch(base+'/api/public',{headers:{Cookie:cookie}})).json()).events.find(e=>e.id===eventId);
   assert.equal((await getEvent(member)).alreadyAttending,true);
   assert.equal((await getEvent(admin)).alreadyAttending,undefined);
   const cancel='/api/requests/'+requestId+'/cancel-attendance';
   assert.equal((await post(cancel,{refundCents},admin)).status,404);
   assert.equal((await post(cancel,{refundCents:999},member)).status,409);
   assert.equal((await post(cancel,{refundCents},member)).status,200);
   assert.equal((await post(cancel,{refundCents},member)).status,200);
   assert.equal((await getEvent(member)).bookingCancelled,true);
   assert.equal((await store.one('SELECT status FROM requests WHERE id=?',requestId)).status,'withdrawn');
   assert.equal((await store.one('SELECT refunded_cents FROM event_payments WHERE request_id=?',requestId)).refunded_cents,0);
   if(days===45){
    const refund='/api/admin/payments/'+requestId+'/refund';
    assert.equal((await post(refund,{attempt:1,amount:5000},admin)).status,409);
    const outcome=await post(refund,{attempt:1,amount:refundCents},admin);
    assert.deepEqual(await outcome.json(),{status:'refunded'});
    assert.equal((await store.one('SELECT refunded_cents FROM event_payments WHERE request_id=?',requestId)).refunded_cents,3750);
   }
  }
 });
 await t.test('the private $1 test uses hosted Stripe Checkout and appears in the admin ledger',async()=>{
  const endpoint='/api/admin/payments/test';
  assert.equal((await post(endpoint,{},member)).status,403);
  session.id='cs_test_private_checkout';
  assert.equal((await post(endpoint,{},admin)).status,201);
  assert.equal(created.line_items[0].price_data.unit_amount,100);
  assert.equal(created.customer_email,undefined);
  const requestId=created.metadata.southwest_request_id;
  assert.equal(new URL(created.success_url).searchParams.get('stripe_test'),requestId);
  assert.equal((await post(endpoint,{},admin)).status,201);
  Object.assign(session,{status:'complete',livemode:false,metadata:created.metadata,amount_total:100,currency:'usd',payment_status:'paid',payment_intent:'pi_test_private_checkout'});
  const status=await post('/api/admin/payments/test-status',{requestId},admin);
  assert.deepEqual(await status.json(),{status:'paid'});
  const ledger=await(await fetch(base+'/api/admin/payments',{headers:{Cookie:admin}})).json();
  assert.ok(ledger.transactions.some(row=>row.request_id===requestId&&row.amount_cents===100&&row.status==='paid'&&row.eventTitle==='$1 Stripe test checkout'));
  const overview=await(await fetch(base+'/api/admin/overview',{headers:{Cookie:admin}})).json();
  assert.ok(overview.events.every(event=>!event.id.startsWith('stripe-test-')));
  assert.ok(overview.requests.every(request=>request.id!==requestId));
 });
});


test('a secret key alone can verify checkout without trusting the browser return',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'sw-no-webhook-'));
 const origin='http://localhost:3000',stripeKey='sk_test_fixture';
 const sessions=new Map();
 let next=0,sessionInput;
 const stripe={checkout:{sessions:{
  async create(input){
   sessionInput=input;
   const session={id:`cs_test_direct_${++next}`,status:'open',livemode:false,ui_mode:input.ui_mode,
    ...(input.ui_mode==='elements'?{client_secret:'fixture_checkout_client_secret'}:{url:'https://checkout.stripe.com/c/pay/test'}),
    currency:'usd',payment_status:'unpaid',metadata:input.metadata,amount_total:input.line_items.reduce((total,item)=>total+item.price_data.unit_amount,0)};
   sessions.set(session.id,session);
   return {...session};
  },
  async retrieve(id){return {...sessions.get(id)};},
  async expire(id){const session=sessions.get(id);session.status='expired';return {...session};}
 }}};
 const {server,store}=await createApp({dataDir:directory,origin,paymentOptions:{stripeKey,publishableKey:'pk_test_fixture',stripe,webhookSecret:''}});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true});});
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port,now=new Date().toISOString(),password='Fixture passphrase';
 const hash=await hashPassword(password);
 for(const id of ['owner','alternate'])await store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,'model',?,'approved',?)",id,id+'@example.test',id,hash,now);
 await store.run('INSERT INTO events VALUES(?,?)','checkout-test',JSON.stringify({id:'checkout-test',title:'Checkout test',status:'published',startsAt:'2099-05-01',priceCents:2500,capacity:2}));
 const post=(endpoint,data,cookie)=>fetch(base+endpoint,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-SW-Request':'1',...(cookie&&{Cookie:cookie})},body:JSON.stringify(data)});
 const login=async id=>(await post('/api/login',{email:id+'@example.test',password})).headers.get('set-cookie').split(';')[0];
 const owner=await login('owner'), alternate=await login('alternate');
 const publicStatus=await (await fetch(base+'/api/public')).json();
 assert.equal(publicStatus.paymentsEnabled,true);
 assert.equal(publicStatus.paymentsTestMode,true);
 assert.equal((await post('/api/billing/webhook',{})).status,503);
 const booking=await (await post('/api/requests',{eventId:'checkout-test'},owner)).json();
 assert.ok(booking.clientSecret);
 const endpoint=base+'/api/my-requests/'+booking.requestId;
 const show=async()=>(await (await fetch(endpoint,{headers:{Cookie:owner}})).json()).request;
 assert.equal((await fetch(endpoint,{headers:{Cookie:alternate}})).status,404);
 assert.equal((await show()).status,'pending');
 const session=[...sessions.values()][0];
 Object.assign(session,{status:'complete',payment_status:'paid',payment_intent:'pi_test_direct_protocol'});
 const confirmed=await show();
 assert.equal(confirmed.status,'approved');
 assert.equal(confirmed.payment.status,'paid');
 assert.equal((await show()).status,'approved');
 assert.equal((await store.all("SELECT 1 FROM audit WHERE action='attendance.payment-confirmed' AND detail=?",booking.requestId)).length,1);
 await store.run('UPDATE users SET profile=? WHERE id=?',JSON.stringify({published:true}),'owner');
 const rosterResponse=await fetch(base+'/api/events/checkout-test/attendees',{headers:{Cookie:alternate}});
 assert.equal(rosterResponse.status,200);
 const roster=(await rosterResponse.json()).attendees;
 assert.deepEqual(roster.model,[{id:'owner',name:'owner',testPayment:true,profileUrl:'/model/owner'}]);
 const guestEvent=(await (await fetch(base+'/api/public')).json()).events.find(event=>event.id==='checkout-test');
 assert.deepEqual(guestEvent.attendingModels,[]);
 const liveRoster=createPayments(store,{origin,stripeKey:'sk_live_fixture',stripe});
 assert.deepEqual(await liveRoster.attendingMembers('checkout-test','model',2500),[]);
 const other=await (await post('/api/requests',{eventId:'checkout-test'},alternate)).json();
 assert.ok(other.clientSecret);
 const provider=createPayments(store,{origin,stripeKey,stripe});
 await store.run("UPDATE requests SET status='pending' WHERE id=?",booking.requestId);
 assert.deepEqual(new Set(await provider.pendingCheckouts()),new Set([booking.requestId,other.requestId]));
 await provider.refresh(booking.requestId);
 await provider.refresh(booking.requestId);
 assert.equal((await store.one('SELECT status FROM requests WHERE id=?',booking.requestId)).status,'approved');
 assert.equal((await store.all("SELECT 1 FROM audit WHERE action='attendance.payment-confirmed' AND detail=?",booking.requestId)).length,2);
 await provider.refresh(other.requestId);
 assert.equal((await store.one('SELECT status FROM requests WHERE id=?',other.requestId)).status,'pending');
 const manual=[...sessions.values()].at(-1);
 Object.assign(manual,{status:'complete',payment_status:'paid',payment_intent:'pi_test_sweep'});
 assert.ok(await provider.refresh(other.requestId));
 assert.deepEqual(await provider.pendingCheckouts(),[]);
 assert.equal((await store.one('SELECT status FROM requests WHERE id=?',other.requestId)).status,'approved');

 await t.test('a one-click reservation holds the spot and opens the on-site payment form with the fee',async()=>{
  await store.run('INSERT INTO events VALUES(?,?)','embedded-shoot',JSON.stringify({id:'embedded-shoot',title:'Embedded shoot',status:'published',startsAt:'2099-05-01',priceCents:2500,capacity:1}));
  await assert.rejects(provider.savePublishableKey('sk_test_example'),{status:400});
  await provider.savePublishableKey('pk_test_fixture');
  const before=sessions.size;
  const held=await(await post('/api/requests',{eventId:'embedded-shoot',prepareOnly:true},owner)).json();
  assert.equal(held.status,'pending');
  assert.equal(sessions.size,before);
  assert.equal((await post('/api/requests',{eventId:'embedded-shoot',prepareOnly:true},alternate)).status,400);
  const checkout=await (await post('/api/billing/checkout',{requestId:held.requestId},owner)).json();
  assert.deepEqual(checkout,{
   clientSecret:'fixture_checkout_client_secret',publishableKey:'pk_test_fixture',
   totalCents:2813,serviceFeeCents:250,processingFeeCents:63,
   url:'/?resume=checkout#checkout/'+held.requestId
  });
  const previousBadLink=await fetch(base+'/undefined',{redirect:'manual'});
  assert.equal(previousBadLink.status,302);
  assert.equal(previousBadLink.headers.get('location'),'/#dashboard/payments');
  assert.equal(sessionInput.ui_mode,'elements');
  assert.equal(sessionInput.return_url,origin+'/?checkout=returned#invoice/'+held.requestId);
  assert.equal(sessionInput.success_url,undefined);
  assert.deepEqual(sessionInput.line_items.map(item=>item.price_data.unit_amount),[2500,250,63]);
  assert.equal((await post('/api/billing/checkout',{requestId:held.requestId},alternate)).status,404);
  const payment=await provider.forRequest(held.requestId);
  assert.equal(payment.service_fee_cents,250);
  assert.equal(payment.amount_cents,2813);
  const stored=await store.one('SELECT attempt,session_id FROM event_payments WHERE request_id=?',held.requestId);
  const old=sessions.get(stored.session_id);
  old.ui_mode='embedded_page';
  const replacement=await (await post('/api/billing/checkout',{requestId:held.requestId},owner)).json();
  assert.equal(replacement.clientSecret,'fixture_checkout_client_secret');
  assert.equal(replacement.url,'/?resume=checkout#checkout/'+held.requestId);
  assert.equal(old.status,'expired');
  const refreshed=await store.one('SELECT attempt,session_id,amount_cents FROM event_payments WHERE request_id=?',held.requestId);
  assert.equal(refreshed.attempt,stored.attempt+1);
  assert.notEqual(refreshed.session_id,stored.session_id);
  assert.equal(refreshed.amount_cents,2813);
  const legacy=sessions.get(refreshed.session_id);
  await store.run('DELETE FROM event_service_fees WHERE request_id=?',held.requestId);
  await store.run('DELETE FROM event_processing_fees WHERE request_id=?',held.requestId);
  await store.run('UPDATE event_payments SET amount_cents=5000 WHERE request_id=?',held.requestId);
  legacy.amount_total=5000;
  const resumed=await(await post('/api/requests',{eventId:'embedded-shoot'},owner)).json();
  assert.equal(resumed.requestId,held.requestId);
  assert.equal(resumed.totalCents,5375);
  assert.deepEqual(sessionInput.line_items.map(item=>item.price_data.unit_amount),[5000,250,125]);
  assert.equal(legacy.status,'expired');
  const invoice=(await(await fetch(base+'/api/my-requests/'+held.requestId,{headers:{Cookie:owner}})).json()).request;
  assert.equal(invoice.payment.amount_cents,5375);
  assert.equal(invoice.payment.service_fee_cents,250);
  assert.equal(invoice.payment.processing_fee_cents,125);
 });
 await t.test('global fees and a QR discount update Stripe totals and preserve settled amounts',async()=>{
  await store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES('fee-admin','fee-admin@example.test','Fee admin','admin',?,'approved',?)",hash,now);
  const admin=await login('fee-admin');
  const patch=(path,data,cookie=admin)=>fetch(base+path,{method:'PATCH',headers:{Origin:origin,'Content-Type':'application/json','X-SW-Request':'1',Cookie:cookie},body:JSON.stringify(data)});
  const config='/api/admin/checkout-fees',discounts='/api/admin/discounts';
  assert.equal((await patch(config,{serviceCents:350,processingBps:300},owner)).status,403);
  assert.equal((await patch(config,{serviceCents:350,processingBps:300})).status,200);
  const publicFees=await (await fetch(base+'/api/public')).json();
  assert.equal(publicFees.serviceFeeCents,350);
  assert.equal(publicFees.processingFeeRate,0.03);
  assert.equal((await patch(discounts,{code:'desert20',rateBps:2000,enabled:true})).status,200);
  const listed=await (await fetch(base+discounts,{headers:{Cookie:admin}})).json();
  assert.equal(listed.discounts[0].link,'/?discount=DESERT20#shoots');
  const qr=await fetch(base+discounts+'/DESERT20/qr',{headers:{Cookie:admin}});
  assert.equal(qr.status,200);
  assert.equal(Buffer.from(await qr.arrayBuffer()).toString('ascii',0,6),'GIF87a');
  assert.equal((await fetch(base+discounts+'/DESERT20/qr')).status,401);
  await store.run('INSERT INTO events VALUES(?,?)','discount-shoot',JSON.stringify({id:'discount-shoot',title:'Discount shoot',status:'published',startsAt:'2099-05-01',priceCents:5000,capacity:2}));
  const {requestId}=await (await post('/api/requests',{eventId:'discount-shoot',prepareOnly:true},owner)).json();
  const original=await (await post('/api/billing/checkout',{requestId},owner)).json();
  assert.equal(original.totalCents,5500);
  const getStored=()=>store.one('SELECT * FROM event_payments WHERE request_id=?',requestId);
  const originalSession=(await getStored()).session_id;
  assert.equal((await post('/api/billing/checkout',{requestId,discountCode:'BADCODE'},owner)).status,400);
  assert.equal(sessions.get(originalSession).status,'open');
  const discounted=await post('/api/billing/checkout',{requestId,discountCode:'desert20'},owner);
  assert.equal(discounted.status,200);
  const quote=await discounted.json();
  assert.deepEqual([quote.totalCents,quote.discountCode,quote.discountCents,quote.processingFeeCents],[4470,'DESERT20',1000,120]);
  assert.deepEqual(sessionInput.line_items.map(item=>item.price_data.unit_amount),[4000,350,120]);
  assert.equal(sessions.get(originalSession).status,'expired');
  assert.equal((await provider.forRequest(requestId)).discount_code,'DESERT20');
  assert.equal((await patch(discounts,{code:'DESERT20',rateBps:2000,enabled:false})).status,200);
  assert.equal((await post('/api/billing/checkout',{requestId,discountCode:'DESERT20'},owner)).status,400);
  const resumed=(await getStored()).session_id;
  Object.assign(sessions.get(resumed),{status:'complete',payment_status:'paid',payment_intent:'pi_test_global_fees'});
  assert.equal((await provider.refresh(requestId)).amount,4470);
  await patch(config,{serviceCents:0,processingBps:0});
  assert.deepEqual(await provider.feeSettings(),{serviceCents:0,processingBps:0});
  assert.equal((await provider.forRequest(requestId)).amount_cents,4470);
  const next=await (await post('/api/requests',{eventId:'discount-shoot'},alternate)).json();
  assert.equal(next.totalCents,5000);
  assert.deepEqual(sessionInput.line_items.map(item=>item.price_data.unit_amount),[5000]);
 });

});


test('mobile sessions switch securely between hosted, embedded and native checkout on one reservation',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'sw-mobile-payment-'));
 const origin='http://localhost:3000',password='Mobile fixture password';
 const calls=[],sessions=new Map(),intents=new Map();
 const stripe={paymentIntents:{
  async create(input){
   const id='pi_native_'+(intents.size+1);
   const intent={id,...input,status:'requires_payment_method',livemode:false,amount_received:0,client_secret:id+'_secret_fixture'};
   intents.set(id,intent);
   return {...intent};
  },
  async retrieve(id){return {...intents.get(id)};},
  async cancel(id){
   const intent=intents.get(id);
   assert.equal(intent.status,'requires_payment_method');
   intent.status='canceled';
   return {...intent};
  }
 },checkout:{sessions:{
  async create(input,{idempotencyKey}){
   const session={
    id:'cs_mobile_'+(sessions.size+1),status:'open',livemode:false,ui_mode:input.ui_mode,
    payment_status:'unpaid',currency:'usd',metadata:input.metadata,
    amount_total:input.line_items.reduce((total,item)=>total+item.price_data.unit_amount,0),
    ...(input.ui_mode==='hosted'?{url:'https://checkout.stripe.com/c/pay/mobile-fixture'}:{client_secret:'browser_secret'})
   };
   calls.push({input,idempotencyKey});
   sessions.set(session.id,session);
   return {...session};
  },
  async retrieve(id){return {...sessions.get(id)};},
  async expire(id){
   const session=sessions.get(id);
   assert.equal(session.status,'open');
   session.status='expired';
   return {...session};
  }
 }}};
 const {server,store}=await createApp({dataDir:dir,origin,
  paymentOptions:{stripeKey:'sk_test_fixture',publishableKey:'pk_test_fixture',webhookSecret:'',stripe}});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});});
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const hash=await hashPassword(password),created=new Date().toISOString();
 for(const [id,role,status] of [['owner','model','approved'],['alternate','model','approved'],
  ['unverified','model','pending'],['operator','admin','approved']]){
  await store.run('INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,?,?,?,?)',
   id,id+'@example.test',id,role,hash,status,created);
 }
 await store.run("INSERT INTO signup_verifications VALUES('unverified')");
 const shoot={id:'mobile-shoot',title:'Mobile shoot',category:'Studio',status:'published',
  startsAt:'2099-01-01',capacity:2,modelSpots:1,photographerSpots:1,modelPriceCents:5000};
 await store.run('INSERT INTO events VALUES(?,?)',shoot.id,JSON.stringify(shoot));
 const call=(path,{token,method='GET',data,headers}={})=>fetch(base+path,{method,headers:{
  ...(token?{Authorization:'Bearer '+token}:{}),
  ...(method!=='GET'?{'Content-Type':'application/json','X-SW-Request':'1'}:{}),...headers
 },body:data===undefined?undefined:JSON.stringify(data)});
 const signIn=id=>call('/api/v1/auth/sign-in',{method:'POST',data:{email:id+'@example.test',password}});
 assert.equal((await signIn('operator')).status,403);
 assert.equal((await call('/api/v1/me')).status,401);
 const adminPath='/api/v1/admin/';
 const adminLogin=id=>call(adminPath+'session',{method:'POST',data:{email:id+'@example.test',password}});
 assert.equal((await adminLogin('owner')).status,403);
 assert.equal((await call(adminPath+'overview')).status,401);
 const privileged=await adminLogin('operator');
 assert.equal(privileged.status,200);
 assert.equal(privileged.headers.get('set-cookie'),null);
 const {accessToken:admin,expiresAt}=await privileged.json();
 assert.match(admin,/^swa_[a-f0-9]{36}$/);
 assert.ok(Date.parse(expiresAt)-Date.now()<=8*60*60*1000);
 assert.equal((await call('/api/v1/me',{token:admin})).status,401);
 assert.equal((await call('/api/admin/overview',{token:admin})).status,401);
 assert.equal((await call(adminPath+'overview',{token:admin})).status,200);
 assert.equal((await call(adminPath+'password',{token:admin,method:'POST',data:{current:'wrong',password:'a-replacement'}})).status,400);
 assert.equal((await call(adminPath+'reset/operator',{token:admin,method:'POST',data:{}})).status,404);
 const draft=await call(adminPath+'events',{token:admin,method:'POST',data:{title:'Native admin draft',
  status:'draft',category:'Studio',modelSpots:2,photographerSpots:3,image:'/assets/hero.jpg'}});
 assert.equal(draft.status,201);
 assert.equal((await draft.json()).event.capacity,5);
 const settings=await call(adminPath+'checkout-fees',{token:admin,method:'PATCH',data:{serviceCents:250,processingBps:250}});
 assert.equal(settings.status,200);
 assert.equal((await call(adminPath+'session',{token:admin,method:'DELETE',data:{}})).status,200);
 assert.equal((await call(adminPath+'overview',{token:admin})).status,401);
 const login=await signIn('owner');
 assert.equal(login.headers.get('set-cookie'),null);
 const session=await login.json(),token=session.accessToken;
 assert.match(token,/^swm_[a-f0-9]{36}$/);
 assert.equal((await call(adminPath+'overview',{token})).status,401);
 assert.equal((await call(adminPath+'maintenance',{token,method:'PATCH',data:{enabled:true}})).status,401);
 assert.equal(session.tokenType,'Bearer');
 assert.ok(Date.parse(session.expiresAt)>Date.now());
 const alternate=(await(await signIn('alternate')).json()).accessToken;
 const unverified=(await(await signIn('unverified')).json()).accessToken;
 assert.equal((await call('/api/v1/bookings',{token:unverified})).status,403);
 const webLogin=await call('/api/login',{method:'POST',data:{email:'owner@example.test',password}});
 const webCookie=webLogin.headers.get('set-cookie').split(';')[0];
 assert.equal((await call('/api/v1/me',{headers:{Cookie:webCookie}})).status,401);
 assert.equal((await call('/api/v1/me',{token:webCookie.split('=')[1]})).status,401);
 assert.equal((await (await call('/api/me',{headers:{Cookie:'sw_session='+token}})).json()).user,null);
 const profile=await call('/api/v1/me/profile',{token,method:'PATCH',data:{firstName:'Mobile',lastName:'Member',bio:'Mobile edit'}});
 assert.equal((await profile.json()).user.profile.bio,'Mobile edit');
 const photo=await call('/api/v1/me/photos',{method:'POST',token,data:{
  data:'data:image/png;base64,'+(await sharp({create:{width:20,height:20,channels:3,background:'#dd6030'}}).png().toBuffer()).toString('base64')
 }});
 assert.equal(photo.status,201);
 const {id:photoId,url:photoPath}=await photo.json();
 assert.equal(photoPath,'/api/v1/me/photos/'+photoId);
 assert.equal((await call(photoPath,{token:alternate})).status,404);
 assert.equal((await call(photoPath,{token})).headers.get('content-type'),'image/webp');
 await store.run('UPDATE users SET profile=? WHERE id=?',JSON.stringify({published:true,avatar:photoId,location:'Phoenix, AZ'}),'owner');
 const directory=async (path,bearer)=>(await call('/api/v1/members'+path,{token:bearer})).json();
 const guestDirectory=(await directory('')).members;
 assert.equal(guestDirectory.length,1);
 assert.equal(guestDirectory[0].blurred,true);
 assert.equal(guestDirectory[0].name,undefined);
 assert.equal(guestDirectory[0].profile.location,undefined);
 assert.equal((await directory('/owner',unverified)).member.blurred,true);
 assert.equal((await directory('/owner',alternate)).member.profile.location,'Phoenix, AZ');
 const staffToken=(await (await adminLogin('operator')).json()).accessToken;
 assert.equal((await directory('',staffToken)).members[0].name,'Mobile Member');
 assert.equal((await directory('/owner',staffToken)).member.profile.location,'Phoenix, AZ');
 assert.equal((await call(adminPath+'files/'+photoId,{token:staffToken})).headers.get('content-type'),'image/webp');
 await store.run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,?,'admin',?,'approved',?)",
  'directory-editor','directory-editor@example.test','Directory editor',hash,created);
 await store.run("INSERT INTO staff_access(user_id,level) VALUES(?,'editor')",'directory-editor');
 const editorToken=(await (await adminLogin('directory-editor')).json()).accessToken;
 assert.equal((await directory('/owner',editorToken)).member.blurred,true);
 assert.equal((await call(photoPath)).status,401);
 assert.equal((await call(photoPath,{token:alternate})).headers.get('content-type'),'image/webp');
 assert.equal((await call('/api/v1/members/alternate',{token})).status,404);

 const reserve=(bearer)=>call('/api/v1/bookings',{token:bearer,method:'POST',data:{eventId:shoot.id}});
 const booked=await reserve(token);
 assert.equal(booked.status,201);
 const booking=await booked.json(),requestId=booking.requestId;
 assert.deepEqual([booking.status,booking.admissionCents,booking.serviceFeeCents,booking.processingFeeCents,booking.totalCents],
  ['pending',5000,250,125,5375]);
 assert.match(booking.url,/^https:\/\/checkout\.stripe\.com/);
 assert.equal(calls[0].input.ui_mode,'hosted');
 assert.equal(new URL(calls[0].input.success_url).hash,'#mobile-payment');
 assert.equal((await reserve(alternate)).status,400);
 const read=(bearer)=>call('/api/v1/bookings/'+requestId,{token:bearer});
 assert.equal((await read(alternate)).status,404);
 const pay=(bearer)=>call('/api/v1/checkout',{token:bearer,method:'POST',data:{requestId}});
 assert.equal((await pay(alternate)).status,404);
 assert.equal((await (await pay(token)).json()).url,booking.url);
 assert.equal(calls.length,1);
 const embedded=await call('/api/billing/checkout',{method:'POST',headers:{Cookie:webCookie},data:{requestId}});
 assert.equal(embedded.status,200);
 assert.equal((await embedded.json()).clientSecret,'browser_secret');
 assert.equal(sessions.get('cs_mobile_1').status,'expired');
 assert.equal((await pay(token)).status,200);
 assert.equal(sessions.get('cs_mobile_2').status,'expired');
 assert.equal(calls[2].input.ui_mode,'hosted');
 assert.equal(new Set(calls.map(call=>call.idempotencyKey)).size,3);
 const native=(bearer)=>call('/api/v1/checkout',{token:bearer,method:'POST',data:{requestId,native:true}});
 assert.equal((await native(alternate)).status,404);
 const nativeCheckout=await native(token);
 assert.equal(nativeCheckout.status,200);
 const sheet=await nativeCheckout.json();
 assert.equal(sheet.url,undefined);
 assert.equal(sheet.paymentIntentClientSecret,'pi_native_1_secret_fixture');
 assert.deepEqual([sheet.admissionCents,sheet.serviceFeeCents,sheet.processingFeeCents,sheet.totalCents],[5000,250,125,5375]);
 assert.equal(sessions.get('cs_mobile_3').status,'expired');
 assert.equal((await (await native(token)).json()).paymentIntentClientSecret,sheet.paymentIntentClientSecret);
 assert.equal(intents.size,1);
 assert.equal((await pay(token)).status,200);
 assert.equal(intents.get('pi_native_1').status,'canceled');
 assert.equal((await native(token)).status,200);
 assert.equal((await (await read(token)).json()).request.status,'pending');
 Object.assign(intents.get('pi_native_2'),{status:'succeeded',amount_received:5374});
 assert.equal((await (await read(token)).json()).request.status,'pending');
 Object.assign(intents.get('pi_native_2'),{amount_received:5375});
 const {request}=await (await read(token)).json();
 assert.equal(request.status,'approved');
 assert.equal(request.payment.status,'paid');
 assert.equal(request.invoiceQr,'/api/v1/bookings/'+requestId+'/qr');
 const qr=await call(request.invoiceQr,{token});
 assert.equal(qr.headers.get('content-type'),'image/gif');
 assert.equal((await call(request.invoiceQr,{token:alternate})).status,404);
 const {payments}=await (await call('/api/v1/payments',{token})).json();
 assert.equal(payments[0].id,requestId);
 assert.equal((await call('/api/v1/auth/sign-out',{token,method:'POST',data:{}})).status,200);
 assert.equal((await read(token)).status,401);
 assert.equal((await call('/api/me',{headers:{Cookie:webCookie}})).status,200);
 const again=(await(await signIn('owner')).json()).accessToken;
 const changed=await call('/api/password',{method:'POST',headers:{Cookie:webCookie},data:{current:password,password:'Mobile fixture new password'}});
 assert.equal(changed.status,200);
 assert.equal((await read(again)).status,401);
});
