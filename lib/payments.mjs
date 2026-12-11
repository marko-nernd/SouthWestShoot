import Stripe from 'stripe';

const currency = 'usd';

export function admissionPrice(event, role) {
 const rolePrice = role === 'photographer' ? event.photographerPriceCents : event.modelPriceCents;
 return rolePrice ?? event.priceCents ?? 0;
}

function fail(status, message) {
 throw Object.assign(new Error(message), {status});
}

export function createPayments(store, {origin, stripeKey, webhookSecret, stripe}) {
 const {one, all, run, db} = store;
 const configured = Boolean(stripeKey && webhookSecret && origin);
 const liveMode = Number(/^(sk|rk)_live_/.test(stripeKey || ''));
 const stripeClient = stripe || (stripeKey && new Stripe(stripeKey, {timeout: 8000, maxNetworkRetries: 1}));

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

 async function checkout(user, requestId) {
  if (!configured) fail(503, 'Online payments are not configured yet.');
  const payment = await transaction(async () => {
   const request = await one('SELECT * FROM requests WHERE id=? AND user_id=?', requestId, user.id);
   if (!request || request.status !== 'approved' || user.status !== 'approved') {
    fail(404, 'An approved shoot request is required.');
   }
   const event = JSON.parse((await one('SELECT data FROM events WHERE id=?', request.event_id)).data);
   if (event.status !== 'published' || Date.parse(event.startsAt) <= Date.now()) {
    fail(409, 'This shoot is closed to payments.');
   }
   let payment = await one('SELECT * FROM event_payments WHERE request_id=?', requestId);
   const amount = payment?.amount_cents ?? await amountForRequest(requestId,event,user.role);
   if (!payment && !amount) fail(400, 'This shoot is free.');
   if (payment && payment.live_mode !== liveMode) fail(409, 'Contact the team about this payment.');
   const now = new Date().toISOString();
   if (!payment) {
    await run('INSERT INTO event_payments(request_id,amount_cents,live_mode,created,updated) VALUES(?,?,?,?,?)',
     requestId, amount, liveMode, now, now);
   } else if (payment.status === 'paid') {
    fail(409, 'This request already has a payment. Contact the team for help.');
   } else if (payment.status === 'expired') {
    await run("UPDATE event_payments SET attempt=attempt+1,status='pending',session_id=NULL,updated=? WHERE request_id=?", now, requestId);
   }
   return one('SELECT * FROM event_payments WHERE request_id=?', requestId);
  });

  const existing = payment.session_id && await stripeClient.checkout.sessions.retrieve(payment.session_id);
  if (existing) {
   if (existing.status !== 'open' || !existing.url) fail(409, 'Stripe is updating this payment. Refresh your requests shortly.');
   return existing.url;
  }
  // Stripe may discard idempotency keys after 24 hours. Do not recreate an
  // unresolved session once its key is close to that limit.
  if (Date.now() - Date.parse(payment.updated) >= 23 * 60 * 60 * 1000) {
   fail(409, 'Contact the team to reconcile this checkout.');
  }
  const metadata = {southwest_request_id: requestId, southwest_attempt: String(payment.attempt)};
  const session = await stripeClient.checkout.sessions.create({
   mode: 'payment',
   payment_method_types: ['card'],
   customer_email: user.email,
   metadata,
   payment_intent_data: {metadata},
   line_items: [{quantity: 1, price_data: {
    currency, unit_amount: payment.amount_cents, product_data: {name: 'Southwest Shoot event admission'}
   }}],
   success_url: new URL(`/?checkout=returned#invoice/${requestId}`, origin).href,
   cancel_url: new URL(`/#invoice/${requestId}`, origin).href,
  }, {idempotencyKey: `southwest-shoot-${requestId}-${payment.attempt}`}).catch(() => {
   fail(502, 'Stripe Checkout is temporarily unavailable. Please try again.');
  });
  await run('UPDATE event_payments SET session_id=? WHERE request_id=? AND attempt=?', session.id, requestId, payment.attempt);
  if (!session.url || session.status !== 'open') fail(409, 'Stripe is updating this payment. Refresh your requests shortly.');
  return session.url;
 }

 async function webhook(payload, signature) {
  if (!configured) fail(503, 'Stripe is not configured.');
  let event;
  try {
   event = stripeClient.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
   fail(400, 'Invalid Stripe signature.');
  }
  if (Number(event.livemode) !== liveMode) return;
  const object = event.data.object;
  const requestId = object.metadata?.southwest_request_id;
  const attempt = Number(object.metadata?.southwest_attempt);
  if (!requestId || !Number.isInteger(attempt)) return;
  const now = new Date().toISOString();
  if (event.type === 'checkout.session.expired') {
   await run("UPDATE event_payments SET status='expired',updated=? WHERE request_id=? AND attempt=? AND live_mode=? AND status='pending'",
    now, requestId, attempt, liveMode);
  }
  if (event.type === 'checkout.session.completed' && object.payment_status === 'paid'
      && typeof object.payment_intent === 'string' && object.currency === currency) {
   await run(`UPDATE event_payments SET status='paid',session_id=?,payment_intent=?,updated=?
     WHERE request_id=? AND attempt=? AND live_mode=? AND status!='paid' AND amount_cents=?`,
    object.id, object.payment_intent, now, requestId, attempt, liveMode, object.amount_total);
  }
  if (event.type === 'charge.refunded' && object.currency === currency && typeof object.payment_intent === 'string') {
   await run(`UPDATE event_payments SET refunded_cents=?,payment_intent=?,updated=?
     WHERE request_id=? AND attempt=? AND live_mode=? AND amount_cents=? AND refunded_cents<?
     AND (payment_intent IS NULL OR payment_intent=?)`,
    object.amount_refunded, object.payment_intent, now, requestId, attempt, liveMode,
    object.amount, object.amount_refunded, object.payment_intent);
  }
 }

 async function confirmedModels(eventId) {
  const models = await all(`SELECT u.id,u.name,u.profile FROM event_payments p
   JOIN requests r ON r.id=p.request_id JOIN users u ON u.id=r.user_id
   WHERE r.event_id=? AND r.status='approved' AND u.role='model' AND u.status='approved'
    AND p.live_mode=1 AND p.status='paid' AND p.refunded_cents<p.amount_cents
   ORDER BY p.created,r.id LIMIT 6`, eventId);
  if (models.length < 6) return [];
  return models.map(model => {
   const profile = JSON.parse(model.profile);
   return profile.published ? {id:model.id,name:model.name,avatar:profile.avatar} : null;
  });
 }

 return {
  configured,
  amountForRequest,
  createInvoice,
  confirmedModels,
  checkout,
  webhook,
  forRequest: requestId => one(
   'SELECT amount_cents,status,refunded_cents FROM event_payments WHERE request_id=?', requestId),
  list: () => all(`SELECT p.*,r.event_id,u.name,u.email FROM event_payments p
   JOIN requests r ON r.id=p.request_id JOIN users u ON u.id=r.user_id ORDER BY p.created DESC`)
 };
}
