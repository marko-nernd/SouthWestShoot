import {brandText,originalSiteTitle} from './branding.mjs';
import Stripe from 'stripe';
import {id} from './auth.mjs';

const currency = 'usd';
const defaultFees={serviceCents:250,processingBps:250};
export const discountCodePattern=/^[A-Z0-9_-]{3,32}$/;
export const isModelCheckoutTest = value => value?.startsWith('model-qa-')??false;
export const isTestCheckoutEvent = eventId => eventId.startsWith('stripe-test-');

export function admissionPrice(event, role) {
 const rolePrice = role === 'photographer' ? event.photographerPriceCents : event.modelPriceCents;
 return rolePrice ?? event.priceCents ?? 0;
}

function fail(status, message) {
 throw Object.assign(new Error(message), {status});
}

export function createPayments(store, {origin, stripeKey, publishableKey, webhookSecret, stripe, readSiteTitle=async()=>originalSiteTitle}) {
 const {one, all, run, db} = store;
 const configured = Boolean(/^(sk|rk)_(test|live)_/.test(stripeKey||'')&&origin);
 const webhookConfigured=configured&&/^whsec_/.test(webhookSecret||'');
 const liveMode = Number(/^(sk|rk)_live_/.test(stripeKey || ''));
 const validPublishableKey=key=>configured&&new RegExp('^pk_'+(liveMode?'live':'test')+'_[A-Za-z0-9]+$').test(key||'');
 const environmentKey=validPublishableKey(publishableKey)?publishableKey:null;
 async function embeddedCheckoutKey() {
  if(environmentKey)return environmentKey;
  const settings=await one('SELECT publishable_key FROM checkout_settings WHERE id=1');
  return validPublishableKey(settings?.publishable_key)?settings.publishable_key:null;
 }
 async function savePublishableKey(key) {
  if(environmentKey)fail(409,'Update STRIPE_PUBLISHABLE_KEY in the hosting settings.');
  if(!validPublishableKey(key))fail(400,`Enter the matching Stripe ${liveMode?'live':'test'} publishable key.`);
  await run('INSERT INTO checkout_settings VALUES(1,?) ON CONFLICT(id) DO UPDATE SET publishable_key=excluded.publishable_key',key);
 }

 const stripeClient = stripe || (configured && new Stripe(stripeKey, {timeout: 8000, maxNetworkRetries: 1}));

 async function checkConnection() {
  if(!configured)return {status:'unconfigured'};
  const [checkout,account]=await Promise.allSettled([
   stripeClient.checkout.sessions.list({limit:1}),
   stripeClient.accounts.retrieve(null)
  ]);
  const checkoutReadable=checkout.status==='fulfilled';
  const accountReadable=account.status==='fulfilled';
  const statuses=[checkout,account].filter(result=>result.status==='rejected').map(result=>result.reason?.statusCode);
  const status=checkoutReadable||accountReadable?'connected':statuses.includes(401)?'rejected':statuses.includes(403)?'restricted':'unreachable';
  return {
   status,testMode:!liveMode,checkoutReadable,
   ...(accountReadable?{accountId:account.value.id,accountName:account.value.business_profile?.name||account.value.settings?.dashboard?.display_name||''}:{})
  };
 }
 async function transaction(operation) {
  await db.exec('BEGIN IMMEDIATE');
  try {
   const result = await operation();
   await db.exec('COMMIT');
   return result;
  } catch (error) {
   await db.exec('ROLLBACK');
   throw error;
  }
 }

 async function amountForRequest(requestId,event,role) {
  const invoice=await one('SELECT amount_cents FROM event_invoices WHERE request_id=?',requestId);
  return invoice?.amount_cents??admissionPrice(event,role);
 }

 async function createInvoice(requestId,event,role) {
  await run('INSERT INTO event_invoices(request_id,amount_cents) VALUES(?,?) ON CONFLICT(request_id) DO NOTHING',
   requestId,admissionPrice(event,role));
  return amountForRequest(requestId,event,role);
 }

 async function feeSettings() {
  const row=await one('SELECT service_cents,processing_bps FROM checkout_fees WHERE id=1');
  return row?{serviceCents:row.service_cents,processingBps:row.processing_bps}:defaultFees;
 }
 function estimateFees(admission,settings){
  return {feeCents:settings.serviceCents,processingCents:Math.round(admission*settings.processingBps/10_000)};
 }
 async function feeQuote(requestId,total) {
  const fee=await one('SELECT amount_cents FROM event_service_fees WHERE request_id=?',requestId);
  const processing=await one('SELECT amount_cents FROM event_processing_fees WHERE request_id=?',requestId);
  const discount=await one('SELECT code,amount_cents FROM event_checkout_discounts WHERE request_id=?',requestId);
  const admission=total-(fee?.amount_cents??0)-(processing?.amount_cents??0);
  return {admission,feeCents:fee?.amount_cents??0,processingCents:processing?.amount_cents??null,
   discountCode:discount?.code??null,discountCents:discount?.amount_cents??0};
 }
 async function saveFees(requestId,{feeCents,processingCents}) {
  if(feeCents)await run(`INSERT INTO event_service_fees VALUES(?,?)
   ON CONFLICT(request_id) DO UPDATE SET amount_cents=excluded.amount_cents`,requestId,feeCents);
  else await run('DELETE FROM event_service_fees WHERE request_id=?',requestId);
  await run(`INSERT INTO event_processing_fees VALUES(?,?)
   ON CONFLICT(request_id) DO UPDATE SET amount_cents=excluded.amount_cents`,requestId,processingCents);
 }
 const isAutomatic=async requestId=>!!await one('SELECT 1 FROM event_booking_intents WHERE request_id=?',requestId);
 async function reserve(requestId,amount,{useCurrentSubtotal=false}={}) {
  if(!configured)fail(503,'Online payments are not configured yet.');
  const payment=await one('SELECT * FROM event_payments WHERE request_id=?',requestId);
  const now=new Date().toISOString();
  if(payment&&(payment.live_mode!==liveMode||payment.status!=='expired'))fail(409,'Contact the team about this payment.');
  const oldQuote=payment&&await feeQuote(requestId,payment.amount_cents);
  const admission=oldQuote&&!useCurrentSubtotal?oldQuote.admission+oldQuote.discountCents:amount;
  const fees=estimateFees(admission,await feeSettings());
  const total=admission+fees.feeCents+fees.processingCents;
  if(payment){
   await run("UPDATE event_payments SET attempt=attempt+1,amount_cents=?,status='pending',session_id=NULL,updated=? WHERE request_id=?",total,now,requestId);
  }else{
   await run('INSERT INTO event_payments(request_id,amount_cents,live_mode,created,updated) VALUES(?,?,?,?,?)',requestId,total,liveMode,now,now);
  }
  await saveFees(requestId,fees);
  if(oldQuote?.discountCode)await run('DELETE FROM event_checkout_discounts WHERE request_id=?',requestId);
  await run('INSERT INTO event_booking_intents VALUES(?) ON CONFLICT(request_id) DO NOTHING',requestId);
 }

 async function startTestCheckout(user) {
  if(!configured||liveMode||user.role!=='admin'||user.status!=='approved'||user.must_change){
   fail(403,'An approved admin and a Stripe test key are required.');
  }
  const pending=await transaction(async()=>{
   const existing=await one(`SELECT r.id FROM requests r JOIN event_payments p ON p.request_id=r.id
    WHERE r.user_id=? AND r.event_id LIKE 'stripe-test-%' AND p.live_mode=0 AND p.status='pending'
    ORDER BY r.created DESC LIMIT 1`,user.id);
   if(existing)return existing.id;
   const now=new Date().toISOString(), requestId=id(), eventId='stripe-test-'+requestId;
   const event={id:eventId,title:'$1 Stripe test checkout',status:'draft',priceCents:100,capacity:0};
   await run('INSERT INTO events VALUES(?,?)',eventId,JSON.stringify(event));
   await run("INSERT INTO requests VALUES(?,?,?,'approved','',?,?)",requestId,eventId,user.id,now,now);
   await run('INSERT INTO event_payments(request_id,amount_cents,live_mode,created,updated) VALUES(?,100,0,?,?)',requestId,now,now);
   return requestId;
  });
  return checkout(user,pending);
 }

 const nativeReference=id=>id?.startsWith('pi_');
 const intentSession=intent=>({
  id:intent.id,ui_mode:'native',metadata:intent.metadata,livemode:intent.livemode,
  amount_total:intent.amount,currency:intent.currency,client_secret:intent.client_secret,payment_intent:intent,
  status:{succeeded:'complete',canceled:'expired',processing:'processing',requires_capture:'processing'}[intent.status]??'open',
  payment_status:intent.status==='succeeded'&&intent.amount_received===intent.amount?'paid':'unpaid'
 });
 const retrieveCheckout=async (id,expand=false)=>nativeReference(id)
  ?intentSession(await stripeClient.paymentIntents.retrieve(id,expand?{expand:['latest_charge']}:{}))
  :stripeClient.checkout.sessions.retrieve(id,expand?{expand:['payment_intent.latest_charge']}:{});
 const expireCheckout=async id=>nativeReference(id)
  ?intentSession(await stripeClient.paymentIntents.cancel(id))
  :stripeClient.checkout.sessions.expire(id);

 async function checkout(user, requestId, requestedDiscount, {hosted=false,native=false}={}) {
  if (!configured) fail(503, 'Online payments are not configured yet.');
  const payment = await transaction(async () => {
   const request = await one('SELECT * FROM requests WHERE id=? AND user_id=?', requestId, user.id);
   const automatic=request&&await isAutomatic(requestId);
   if(!request||user.status!=='approved'||(request.status!=='approved'&&!(automatic&&request.status==='pending'))){
    fail(404,'A shoot booking is required.');
   }
   const event = JSON.parse((await one('SELECT data FROM events WHERE id=?', request.event_id)).data);
   const testCheckout=isTestCheckoutEvent(event.id);
   if(requestedDiscount!==undefined&&(testCheckout||isModelCheckoutTest(event.id)))fail(400,'Discounts are unavailable for private test checkouts.');
   if(isModelCheckoutTest(event.id)&&(liveMode||event.sandboxModelId!==user.id))fail(403,'This model test requires Stripe test mode.');
   if(testCheckout&&(liveMode||user.role!=='admin'||user.must_change))fail(403,'This checkout requires an admin and a Stripe test key.');
   if (!testCheckout&&(event.status !== 'published' || Date.parse(event.startsAt) <= Date.now())) {
    fail(409, 'This shoot is closed to payments.');
   }
   let payment = await one('SELECT * FROM event_payments WHERE request_id=?', requestId);
   const amount = payment?.amount_cents ?? await amountForRequest(requestId,event,user.role);
   if (!payment && !amount) fail(400, 'This shoot is free.');
   if (payment && payment.live_mode !== liveMode) fail(409, 'Contact the team about this payment.');
   const now = new Date().toISOString();
   const settings=await feeSettings();
   if (!payment) {
    const fees=estimateFees(amount,settings);
    await run('INSERT INTO event_payments(request_id,amount_cents,live_mode,created,updated) VALUES(?,?,?,?,?)',
     requestId, amount+fees.feeCents+fees.processingCents, liveMode, now, now);
    await saveFees(requestId,fees);
   } else if (payment.status === 'paid') {
    fail(409, 'This request already has a payment. Contact the team for help.');
   } else if (payment.status === 'expired') {
    if(automatic)fail(409,'This reservation expired. Request the spot again.');
    await run("UPDATE event_payments SET attempt=attempt+1,status='pending',session_id=NULL,updated=? WHERE request_id=?", now, requestId);
   }
   const current=await one('SELECT * FROM event_payments WHERE request_id=?',requestId);
   const quote=await feeQuote(requestId,current.amount_cents);
   let discountCode=quote.discountCode,discountCents=quote.discountCents;
   if(requestedDiscount!==undefined){
    discountCode=requestedDiscount||null;
    if(discountCode){
     const discount=await one('SELECT rate_bps FROM checkout_discounts WHERE code=? AND enabled=1',discountCode);
     if(!discount)fail(400,'This discount code is invalid or inactive.');
     discountCents=Math.round((quote.admission+quote.discountCents)*discount.rate_bps/10_000);
    }else discountCents=0;
   }
   const admission=quote.admission+quote.discountCents-discountCents;
   const fees=estimateFees(admission,settings);
   const next={admission,...fees,discountCode,discountCents};
   const total=admission+fees.feeCents+fees.processingCents;
   if(!testCheckout&&total<50)fail(400,'This discount would bring the total below the $0.50 minimum payment.');
   const villa=await one('SELECT amount_cents FROM event_villa_bookings WHERE request_id=?',requestId);
   return {...current,...quote,next,total,automatic,testCheckout,eventTitle:event.title,villaCents:villa?.amount_cents};
  });

  const mode=payment.testCheckout||hosted?'hosted':native?'native':'elements';
  const embeddedKey=mode!=='hosted'?await embeddedCheckoutKey():null;
  if(mode!=='hosted'&&!embeddedKey)fail(503,'Secure checkout is temporarily unavailable.');
  let existing = payment.session_id && await retrieveCheckout(payment.session_id).catch(()=>{
   fail(502,'Stripe Checkout is temporarily unavailable. Please try again.');
  });
  if(existing?.ui_mode==='native'&&existing.status==='open'&&payment.automatic&&Date.now()-Date.parse(payment.updated)>=40*60_000){
   existing=await expireCheckout(existing.id).catch(()=>fail(409,'Stripe is updating this reservation. Refresh your booking.'));
  }
  if(existing?.status==='expired'){
   await run("UPDATE event_payments SET status='expired',updated=? WHERE request_id=? AND attempt=? AND status='pending'",new Date().toISOString(),requestId,payment.attempt);
   fail(409,payment.automatic?'This reservation expired. Request the spot again.':'Your checkout expired. Start checkout again.');
  }
  const villaBreakdown=payment.villaCents!=null?{villaCents:payment.villaCents}:{};
  const checkoutDetails=session=>{
   if(session.status!=='open')fail(409,'Stripe is updating this payment. Refresh your requests shortly.');
   if(payment.testCheckout&&session.url)return {url:session.url};
   if(hosted&&session.url&&(session.ui_mode??'hosted')==='hosted'){
    return {url:session.url,...villaBreakdown,totalCents:payment.amount_cents,admissionCents:payment.admission,
     serviceFeeCents:payment.feeCents,processingFeeCents:payment.processingCents,
     ...(payment.discountCode?{discountCode:payment.discountCode,discountCents:payment.discountCents}:{})};
   }
   if(mode==='native'&&session.ui_mode==='native'&&session.client_secret){
    return {...villaBreakdown,paymentIntentClientSecret:session.client_secret,publishableKey:embeddedKey,totalCents:payment.amount_cents,
     admissionCents:payment.admission,serviceFeeCents:payment.feeCents,processingFeeCents:payment.processingCents};
   }
   if(mode==='elements'&&embeddedKey&&session.ui_mode==='elements'&&session.client_secret){
    return {...villaBreakdown,clientSecret:session.client_secret,publishableKey:embeddedKey,totalCents:payment.amount_cents,
     serviceFeeCents:payment.feeCents,processingFeeCents:payment.processingCents,
     ...(payment.discountCode?{discountCode:payment.discountCode,discountCents:payment.discountCents}:{})};
   }
   fail(503,'This checkout is temporarily unavailable.');
  };
  const staleStripeTotal=typeof existing?.amount_total==='number'&&existing.amount_total!==payment.amount_cents;
  const refreshFees=!payment.testCheckout&&(payment.feeCents!==payment.next.feeCents||
   payment.processingCents!==payment.next.processingCents||payment.discountCode!==payment.next.discountCode||
   payment.discountCents!==payment.next.discountCents);
  if((!existing&&refreshFees)||(existing?.status==='open'&&!payment.testCheckout&&(refreshFees||staleStripeTotal||(existing.ui_mode??'hosted')!==mode))){
   if(existing){
    const expired=await expireCheckout(existing.id).catch(()=>{
     fail(409,'Your previous checkout is being updated. Refresh your booking shortly.');
    });
    if(expired.id!==existing.id||expired.status!=='expired')fail(409,'Your previous checkout is being updated.');
   }
   await transaction(async()=>{
    const updated=new Date().toISOString();
    const total=refreshFees?payment.total:payment.amount_cents;
    const next=await run(`UPDATE event_payments SET attempt=attempt+1,amount_cents=?,status='pending',session_id=NULL,updated=?
     WHERE request_id=? AND attempt=? AND (status='pending' OR (?=1 AND status='expired')) AND COALESCE(session_id,'')=?
     AND NOT EXISTS (SELECT 1 FROM event_admin_checkout_cancellations c
      WHERE c.request_id=event_payments.request_id AND c.attempt=event_payments.attempt)
     AND (session_id IS NOT NULL OR (
      NOT EXISTS (SELECT 1 FROM event_checkout_channels c WHERE c.request_id=event_payments.request_id AND c.attempt=event_payments.attempt)
      AND NOT EXISTS (SELECT 1 FROM event_checkout_modes c WHERE c.request_id=event_payments.request_id AND c.attempt=event_payments.attempt)
     ))`,
    total,updated,requestId,payment.attempt,Number(Boolean(existing)),existing?.id??'');
    if(!next.changes)fail(409,'Your previous checkout is being updated. Refresh your booking shortly.');
    if(refreshFees){
     await saveFees(requestId,payment.next);
     if(payment.next.discountCode)await run(`INSERT INTO event_checkout_discounts VALUES(?,?,?)
      ON CONFLICT(request_id) DO UPDATE SET code=excluded.code,amount_cents=excluded.amount_cents`,requestId,payment.next.discountCode,payment.next.discountCents);
     else await run('DELETE FROM event_checkout_discounts WHERE request_id=?',requestId);
     Object.assign(payment,payment.next);
    }
    Object.assign(payment,{attempt:payment.attempt+1,updated,amount_cents:total});
   });
  }else if(existing){
   return checkoutDetails(existing);
  }
  // Stripe may discard idempotency keys after 24 hours. Do not recreate an
  // unresolved session once its key is close to that limit.
  if (Date.now() - Date.parse(payment.updated) >= 23 * 60 * 60 * 1000) {
   fail(409, 'Contact the team to reconcile this checkout.');
  }
  if(!payment.testCheckout){
   // Share the same idempotency key across clients and only allow one Stripe
   // session configuration per attempt, including concurrent requests.
   await transaction(async()=>{
    const current=await one('SELECT attempt,status,session_id FROM event_payments WHERE request_id=?',requestId);
    if(current?.attempt!==payment.attempt||current.status!=='pending'||current.session_id)fail(409,'This checkout changed. Refresh your booking.');
    const legacy=await one('SELECT mode FROM event_checkout_modes WHERE request_id=? AND attempt=?',requestId,payment.attempt);
    await run('INSERT INTO event_checkout_channels VALUES(?,?,?) ON CONFLICT DO NOTHING',
     requestId,payment.attempt,legacy?.mode??mode);
    const claim=await one('SELECT mode FROM event_checkout_channels WHERE request_id=? AND attempt=?',requestId,payment.attempt);
    if(claim.mode!==mode)fail(409,'A checkout is being opened on another device. Retry there or refresh this booking shortly.');
   });
  }
  const metadata = {southwest_request_id: requestId, southwest_attempt: String(payment.attempt)};
  const mobileReturn=new URL('/#mobile-payment',origin).href;
  const invoiceUrl=new URL(`/?checkout=returned#invoice/${requestId}`,origin).href;
  const lineItem=(name,amount)=>({quantity:1,price_data:{currency,unit_amount:amount,product_data:{name}}});
  const title=await readSiteTitle();
  const villaCharge=Math.min(payment.villaCents??0,payment.admission);
  const eventCharge=payment.admission-villaCharge;
  const key={idempotencyKey:`southwest-shoot-${requestId}-${payment.attempt}`};
  if(mode==='native'&&payment.automatic&&Date.now()-Date.parse(payment.updated)>=40*60_000){
   fail(409,'This reservation expired. Request the spot again.');
  }
  const session = await (mode==='native'
   ?stripeClient.paymentIntents.create({
    amount:payment.amount_cents,currency,payment_method_types:['card'],
    metadata:{...metadata,southwest_checkout:'native'}
   },key).then(intentSession)
   :stripeClient.checkout.sessions.create({
   mode: 'payment',
   payment_method_types: ['card'],
   ...(payment.automatic?{expires_at:Math.floor(Date.parse(payment.updated)/1000)+40*60}:{}),
   ...(!payment.testCheckout?{customer_email:user.email}:{}),
   metadata,
   payment_intent_data: {metadata},
   line_items: [
    ...(eventCharge?[lineItem(payment.testCheckout?title+' $1 test checkout':brandText(payment.eventTitle,title),eventCharge)]:[]),
    ...(villaCharge?[lineItem('Host villa lodging',villaCharge)]:[]),
    ...(payment.feeCents?[lineItem('Service fee',payment.feeCents)]:[]),
    ...(payment.processingCents?[lineItem('Processing fee',payment.processingCents)]:[])
   ],
   ...(payment.testCheckout?{
    success_url:new URL(`/?stripe_test=${requestId}#admin/payments`,origin).href,
    cancel_url:new URL('/#admin/payments',origin).href
   }:hosted?{
    ui_mode:'hosted',success_url:mobileReturn,cancel_url:mobileReturn,adaptive_pricing:{enabled:false}
   }:{
    ui_mode:'elements',return_url:invoiceUrl,adaptive_pricing:{enabled:false}
   }),
  },key)).catch(async error => {
   // A rejected expiry parameter means no Checkout Session was created for this attempt.
   if(payment.automatic&&error.type==='StripeInvalidRequestError'&&error.param==='expires_at'){
    await run("UPDATE event_payments SET status='expired',updated=? WHERE request_id=? AND attempt=? AND status='pending' AND session_id IS NULL",
     new Date().toISOString(),requestId,payment.attempt);
    fail(409,'This reservation expired. Request the spot again.');
   }
   fail(502,'Stripe Checkout is temporarily unavailable. Please try again.');
  });
  const saved=await run("UPDATE event_payments SET session_id=? WHERE request_id=? AND attempt=? AND status='pending'",session.id,requestId,payment.attempt);
  if(!saved.changes)fail(409,'Stripe is updating this payment. Refresh your requests shortly.');
  return checkoutDetails(session);
 }

 async function cancelCheckout(requestId,payment) {
  if(payment.status!=='pending')fail(409,'Only pending payments can be cancelled.');
  if(payment.session_id){
   const expired=await expireCheckout(payment.session_id).catch(async()=>{
    const existing=await retrieveCheckout(payment.session_id).catch(()=>null);
    if(existing?.status==='expired')return existing;
    fail(409,'Stripe could not cancel this checkout. Refresh the transaction before trying again.');
   });
   if(expired.id!==payment.session_id||expired.status!=='expired')fail(409,'Stripe has not cancelled this checkout.');
  }
  await transaction(async()=>{
   const updated=await run(`UPDATE event_payments SET status='expired',updated=?
    WHERE request_id=? AND attempt=? AND live_mode=? AND status='pending' AND COALESCE(session_id,'')=?`,
    new Date().toISOString(),requestId,payment.attempt,liveMode,payment.session_id??'');
   if(!updated.changes){
    const current=await one('SELECT status,attempt FROM event_payments WHERE request_id=?',requestId);
    if(current?.status!=='expired'||current.attempt!==payment.attempt)fail(409,'The checkout changed. Refresh the transaction before trying again.');
   }
   await run('INSERT INTO event_admin_checkout_cancellations VALUES(?,?) ON CONFLICT DO NOTHING',requestId,payment.attempt);
  });
  return {status:'cancelled'};
 }

 async function updateAdminRefund(requestId, refundId, status) {
  if(!['succeeded','failed','canceled'].includes(status))return;
  await transaction(async()=>{
   const row=await one(`UPDATE event_admin_refunds SET status=?
    WHERE request_id=? AND refund_id=? AND status='pending' RETURNING *`,status,requestId,refundId);
   if(!row)return;
   if(status==='succeeded'){
    const total=row.amount_cents+row.previously_refunded_cents;
    await run(`UPDATE event_payments SET refunded_cents=?,updated=?
     WHERE request_id=? AND status='paid' AND refunded_cents<? AND amount_cents>=?`,total,new Date().toISOString(),requestId,total,total);
    const request=await one('SELECT event_id FROM requests WHERE id=?',requestId);
    if(request&&!isTestCheckoutEvent(request.event_id)&&!isModelCheckoutTest(request.event_id)){
     await run('INSERT INTO event_refund_emails(refund_id,request_id,amount_cents) VALUES(?,?,?) ON CONFLICT DO NOTHING',refundId,requestId,row.amount_cents);
    }
   }
  });
 }

 async function reconcileAdminRefunds() {
  if(!configured)return;
  const pending=await all(`SELECT r.request_id,r.refund_id FROM event_admin_refunds r
   JOIN event_payments p ON p.request_id=r.request_id WHERE r.status='pending' AND p.live_mode=? LIMIT 12`,liveMode);
  const refunds=await Promise.all(pending.map(row=>stripeClient.refunds.retrieve(row.refund_id).catch(()=>null)));
  for(const [index,row] of pending.entries()){
   const refund=refunds[index];
   if(refund?.id===row.refund_id)await updateAdminRefund(row.request_id,row.refund_id,refund.status);
  }
 }

 async function managePayment(requestId,action,attempt,amount) {
  if(!configured)fail(503,'Stripe is unavailable.');
  const payment=await one('SELECT * FROM event_payments WHERE request_id=?',requestId);
  if(!payment)fail(404,'Payment not found.');
  if(payment.live_mode!==liveMode)fail(409,'Use the Stripe account that processed this transaction.');
  if(payment.attempt!==attempt)fail(409,'The checkout changed. Refresh the transaction before trying again.');
  if(action==='cancel')return cancelCheckout(requestId,payment);

  const cancellation=await one('SELECT refund_total_cents FROM event_member_cancellations WHERE request_id=?',requestId);
  const remaining=(cancellation?.refund_total_cents??payment.amount_cents)-payment.refunded_cents;
  if(payment.status!=='paid'||!payment.payment_intent||remaining<=0||remaining!==amount){
   fail(409,'The refundable amount changed. Refresh the transaction before trying again.');
  }
  const existing=await one('SELECT status FROM event_admin_refunds WHERE request_id=?',requestId);
  if(existing?.status==='pending')fail(409,'A refund is already processing.');
  if(existing)fail(409,'Open Stripe to review the previous refund.');
  const key=`southwest-refund-${requestId}-${payment.attempt}-${payment.refunded_cents}`;
  const refund=await stripeClient.refunds.create({payment_intent:payment.payment_intent,amount},
   {idempotencyKey:key}).catch(()=>{
    fail(409,'Stripe could not confirm the refund request. Check Stripe before retrying.');
   });
  if(!refund.id||refund.amount!==amount)fail(502,'Stripe returned an unexpected refund. Check Stripe for its status.');
  await run(`INSERT INTO event_admin_refunds VALUES(?,?,?,?,'pending')
   ON CONFLICT(request_id) DO NOTHING`,requestId,refund.id,amount,payment.refunded_cents);
  await updateAdminRefund(requestId,refund.id,refund.status);
  return {status:refund.status==='succeeded'?'refunded':['failed','canceled'].includes(refund.status)?'refund_failed':'refund_pending'};
 }

 async function recordRefund(requestId,attempt,charge,now) {
  if(charge.currency!==currency||typeof charge.payment_intent!=='string')return;
  await run(`UPDATE event_payments SET refunded_cents=?,payment_intent=?,updated=?
   WHERE request_id=? AND attempt=? AND live_mode=? AND amount_cents=? AND refunded_cents<?
   AND (payment_intent IS NULL OR payment_intent=?)`,charge.amount_refunded,charge.payment_intent,now,
   requestId,attempt,liveMode,charge.amount,charge.amount_refunded,charge.payment_intent);
 }

 async function applySession(session,status) {
  const requestId=session.metadata?.southwest_request_id;
  const attempt=Number(session.metadata?.southwest_attempt);
  if(!requestId||!Number.isInteger(attempt))return;
  const now=new Date().toISOString();
  if(status==='expired'){
   await run("UPDATE event_payments SET status='expired',updated=? WHERE request_id=? AND attempt=? AND live_mode=? AND status='pending' AND (session_id IS NULL OR session_id=?)",
    now,requestId,attempt,liveMode,session.id);
   return;
  }
  const intent=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id;
  if(status!=='complete'||session.payment_status!=='paid'||typeof intent!=='string'||session.currency!==currency)return;
  return transaction(async()=>{
   const charge=session.payment_intent?.latest_charge;
   if(charge&&typeof charge==='object'&&charge.amount_refunded>0){
    await recordRefund(requestId,attempt,{...charge,payment_intent:intent},now);
   }
   const automatic=await isAutomatic(requestId);
   await run(`UPDATE event_payments SET status='paid',session_id=?,payment_intent=?,updated=?
    WHERE request_id=? AND attempt=? AND live_mode=? AND (status='pending' OR (status='expired' AND ?=0)) AND amount_cents=?
    AND (session_id IS NULL OR session_id=?)`,session.id,intent,now,requestId,attempt,liveMode,Number(automatic),session.amount_total,session.id);
   if(!automatic)return;
   // A retry can finish a booking whose Stripe payment was already recorded.
   const payment=await one(`SELECT amount_cents,refunded_cents FROM event_payments
    WHERE request_id=? AND attempt=? AND live_mode=? AND status='paid'
    AND session_id=? AND payment_intent=? AND amount_cents=?`,requestId,attempt,liveMode,session.id,intent,session.amount_total);
   if(!payment||payment.refunded_cents>=payment.amount_cents)return;
   const confirmed=await run("UPDATE requests SET status='approved',updated=? WHERE id=? AND status='pending'",now,requestId);
   if(!confirmed.changes)return;
   const request=await one('SELECT * FROM requests WHERE id=?',requestId);
   const member=await one('SELECT id,name,email FROM users WHERE id=?',request.user_id);
   const event=JSON.parse((await one('SELECT data FROM events WHERE id=?',request.event_id)).data);
   await store.audit(member.id,'attendance.payment-confirmed',requestId);
   if(!isModelCheckoutTest(event.id))return {requestId,member,event,status:'approved',amount:session.amount_total};
  });
 }

 async function webhook(payload,signature) {
  if(!webhookConfigured)fail(503,'Stripe webhooks are not enabled.');
  let event;
  try {event=stripeClient.webhooks.constructEvent(payload,signature,webhookSecret);}
  catch{fail(400,'Invalid Stripe signature.');}
  if(Number(event.livemode)!==liveMode)return;
  const object=event.data.object;
  if(event.type==='checkout.session.expired')return applySession(object,'expired');
  if(event.type==='checkout.session.completed')return applySession(object,'complete');
  if(event.type==='payment_intent.succeeded'&&object.metadata?.southwest_checkout==='native'){
   return applySession(intentSession(object),'complete');
  }
  const requestId=object.metadata?.southwest_request_id,attempt=Number(object.metadata?.southwest_attempt);
  if(event.type==='charge.refunded'&&requestId&&Number.isInteger(attempt))return recordRefund(requestId,attempt,object,new Date().toISOString());
 }

 async function refresh(requestId) {
  if(!configured)return;
  const payment=await store.withRequest(()=>one('SELECT * FROM event_payments WHERE request_id=? AND live_mode=?',requestId,liveMode));
  if(!payment?.session_id||payment.status==='expired')return;
  let session=await retrieveCheckout(payment.session_id,true);
  if(session.id!==payment.session_id||Number(session.livemode)!==liveMode||session.metadata?.southwest_request_id!==requestId||Number(session.metadata?.southwest_attempt)!==payment.attempt)return;
  if(nativeReference(session.id)&&session.status==='open'&&payment.status==='pending'&&
     Date.now()-Date.parse(payment.updated)>=40*60_000&&await store.withRequest(()=>isAutomatic(requestId))){
   // A concurrent confirmation will make Stripe reject the cancellation. The next refresh reconciles it.
   session=await expireCheckout(session.id).catch(()=>session);
  }
  return store.withRequest(()=>applySession(session,session.status));
 }

 let pendingCursor='';
 async function pendingCheckouts() {
  if(!configured)return [];
  return store.withRequest(async()=>{
   const now=new Date(),stale=new Date(now.getTime()-45*60_000).toISOString();
   // An attempt without a saved session never had its Checkout URL released.
   await run(`UPDATE event_payments SET status='expired',updated=? WHERE status='pending' AND live_mode=? AND session_id IS NULL AND updated<?
    AND request_id IN (SELECT request_id FROM event_booking_intents)
    AND (?=0 OR EXISTS (SELECT 1 FROM event_checkout_channels c WHERE c.request_id=event_payments.request_id
     AND c.attempt=event_payments.attempt AND c.mode='native'))`,now.toISOString(),liveMode,stale,Number(webhookConfigured));
   const rows=await all(`SELECT p.request_id FROM event_payments p WHERE p.live_mode=? AND p.session_id IS NOT NULL
    AND p.request_id>? AND (
     (p.status='pending' AND (?=0 OR substr(p.session_id,1,3)='pi_')) OR
     (p.status='paid' AND p.refunded_cents<p.amount_cents AND EXISTS (
      SELECT 1 FROM requests r JOIN event_booking_intents b ON b.request_id=r.id
      WHERE r.id=p.request_id AND r.status='pending'
     ))
    ) ORDER BY p.request_id LIMIT 20`,liveMode,pendingCursor,Number(webhookConfigured));
   pendingCursor=rows.length===20?rows.at(-1).request_id:'';
   return rows.map(row=>row.request_id);
  });
 }

 async function attendingMembers(eventId,role,admission,{includeTests=false}={}) {
  const members=await all(`SELECT u.id,u.name,u.profile,CASE WHEN p.status='paid' THEN p.live_mode END AS live_mode FROM requests r
   JOIN users u ON u.id=r.user_id LEFT JOIN event_payments p ON p.request_id=r.id
   LEFT JOIN event_invoices i ON i.request_id=r.id LEFT JOIN event_villa_bookings v ON v.request_id=r.id
   WHERE r.event_id=? AND r.status='approved' AND u.role=? AND u.status='approved'
    AND NOT EXISTS (SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)
    AND ((p.request_id IS NULL AND (?=0 OR COALESCE(i.amount_cents,?)=0))
      OR (p.status='expired' AND i.amount_cents=0 AND COALESCE(v.amount_cents,0)=0)
      OR ((p.live_mode=1 OR ?=1) AND p.status='paid' AND p.refunded_cents<p.amount_cents))
   ORDER BY r.created,r.id`,eventId,role,Number(admission!==undefined),admission??0,Number(includeTests));
  return members.flatMap(member=>{
   const profile=JSON.parse(member.profile);
   return profile.published?[{id:member.id,name:member.name,avatar:profile.avatar,...(member.live_mode===0?{testPayment:true}:{})}]:[];
  });
 }

 return {
  configured,
  testMode:configured&&!liveMode,
  checkConnection,
  embeddedCheckoutKey,
  savePublishableKey,
  publishableKeyInEnvironment:Boolean(environmentKey),
  startTestCheckout,
  refresh,
  managePayment,
  reconcileAdminRefunds,
  liveMode:configured?liveMode:null,
  pendingCheckouts,
  reserve,
  isAutomatic,
  amountForRequest,
  feeSettings,
  createInvoice,
  attendingMembers,
  checkout,
  webhook,
  forRequest: requestId => one(
   `SELECT p.amount_cents,p.status,p.refunded_cents,p.live_mode,p.created,p.updated,
    COALESCE(f.amount_cents,0) AS service_fee_cents,pf.amount_cents AS processing_fee_cents,
    d.code AS discount_code,COALESCE(d.amount_cents,0) AS discount_cents
    FROM event_payments p LEFT JOIN event_service_fees f ON f.request_id=p.request_id
    LEFT JOIN event_processing_fees pf ON pf.request_id=p.request_id
    LEFT JOIN event_checkout_discounts d ON d.request_id=p.request_id WHERE p.request_id=?`, requestId),
  list: () => all(`SELECT p.*,r.event_id,u.id AS user_id,u.role AS user_role,u.name,u.email,ar.status AS refund_status,ca.attempt AS cancelled_attempt,c.refund_total_cents,c.refund_percent FROM event_payments p
   JOIN requests r ON r.id=p.request_id JOIN users u ON u.id=r.user_id
   LEFT JOIN event_admin_refunds ar ON ar.request_id=p.request_id
   LEFT JOIN event_member_cancellations c ON c.request_id=p.request_id
   LEFT JOIN event_admin_checkout_cancellations ca ON ca.request_id=p.request_id AND ca.attempt=p.attempt ORDER BY p.created DESC`)
 };
}
