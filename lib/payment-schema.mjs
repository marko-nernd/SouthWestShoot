export const paymentSchema = `
 CREATE TABLE IF NOT EXISTS event_booking_intents (
  request_id TEXT PRIMARY KEY REFERENCES requests(id)
 );
 CREATE TABLE IF NOT EXISTS event_villa_bookings (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('model','photographer')),
  amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0)
 );
 CREATE TABLE IF NOT EXISTS event_invoices (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0)
 );
 CREATE TABLE IF NOT EXISTS checkout_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  publishable_key TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS checkout_fees (
  id INTEGER PRIMARY KEY CHECK(id=1),
  service_cents INTEGER NOT NULL,
  processing_bps INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS checkout_discounts (
  code TEXT PRIMARY KEY,
  rate_bps INTEGER NOT NULL,
  enabled INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_service_fees (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0)
 );
 CREATE TABLE IF NOT EXISTS event_processing_fees (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0)
 );
 CREATE TABLE IF NOT EXISTS event_payments (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  attempt INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','expired','paid')),
  session_id TEXT UNIQUE,
  payment_intent TEXT UNIQUE,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  live_mode INTEGER NOT NULL,
  created TEXT NOT NULL,
  updated TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_checkout_modes (
  request_id TEXT NOT NULL REFERENCES event_payments(request_id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('hosted','elements')),
  PRIMARY KEY(request_id,attempt)
 );
 CREATE TABLE IF NOT EXISTS event_checkout_channels (
  request_id TEXT NOT NULL REFERENCES event_payments(request_id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('hosted','elements','native')),
  PRIMARY KEY(request_id,attempt)
 );
 CREATE TABLE IF NOT EXISTS event_checkout_discounts (
  request_id TEXT PRIMARY KEY REFERENCES event_payments(request_id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  amount_cents INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_member_cancellations (
  request_id TEXT PRIMARY KEY REFERENCES event_payments(request_id),
  refund_total_cents INTEGER NOT NULL CHECK(refund_total_cents >= 0),
  refund_percent INTEGER NOT NULL CHECK(refund_percent IN (50,75,100)),
  created TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_admin_checkout_cancellations (
  request_id TEXT NOT NULL REFERENCES event_payments(request_id),
  attempt INTEGER NOT NULL,
  PRIMARY KEY(request_id,attempt)
 );
 CREATE TABLE IF NOT EXISTS event_admin_refunds (
  request_id TEXT PRIMARY KEY REFERENCES event_payments(request_id),
  refund_id TEXT NOT NULL UNIQUE,
  amount_cents INTEGER NOT NULL,
  previously_refunded_cents INTEGER NOT NULL,
  status TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_refund_emails (
  refund_id TEXT PRIMARY KEY REFERENCES event_admin_refunds(refund_id),
  request_id TEXT NOT NULL REFERENCES requests(id),
  amount_cents INTEGER NOT NULL,
  retry_after BIGINT NOT NULL DEFAULT 0,
  sent_at TEXT
 );
`;
