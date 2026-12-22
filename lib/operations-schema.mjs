export const operationsColumns=[
 ['event_release_signatures','event_snapshot',"TEXT NOT NULL DEFAULT '{}'"]
];
export const operationsSchema=`
 CREATE TABLE IF NOT EXISTS operation_settings (name TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS event_waitlists (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('model','photographer')),
  status TEXT NOT NULL CHECK(status IN ('waiting','offered','booked','removed','expired')),
  joined_at TEXT NOT NULL, offer_until BIGINT, notified_at TEXT, claim_until BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(event_id,user_id)
 );
 CREATE INDEX IF NOT EXISTS event_waitlist_queue ON event_waitlists(event_id,role,status,joined_at);
 CREATE TABLE IF NOT EXISTS event_release_forms (
  event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL, version INTEGER NOT NULL, enabled INTEGER NOT NULL, updated TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_release_signatures (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  signer TEXT NOT NULL, signed_at TEXT NOT NULL, document_hash TEXT NOT NULL,
  PRIMARY KEY(request_id,version)
 );
 CREATE TABLE IF NOT EXISTS event_default_release_signatures (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('model','photographer')),
  version INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
  signer TEXT NOT NULL, signed_at TEXT NOT NULL, document_hash TEXT NOT NULL,
  event_snapshot TEXT NOT NULL,
  PRIMARY KEY(request_id,role,version)
 );
 CREATE TABLE IF NOT EXISTS event_release_documents (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK(source IN ('event','model','photographer')),
  version INTEGER NOT NULL, pdf TEXT NOT NULL, sent_at TEXT, retry_after BIGINT,
  PRIMARY KEY(request_id,source,version)
 );
 CREATE TABLE IF NOT EXISTS event_checkins (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  checked_at TEXT NOT NULL, checked_by TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS event_reminder_deliveries (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL, hours_before INTEGER NOT NULL,
  sent_at TEXT, claim_until BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY(request_id,starts_at,hours_before)
 );
 CREATE TABLE IF NOT EXISTS event_expenses (
  event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>=0)
 );
 CREATE TABLE IF NOT EXISTS account_inactivity_holds (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  created TEXT NOT NULL
 );
`;
