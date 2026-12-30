export const creativeSchema=`
 CREATE TABLE IF NOT EXISTS creative_preferences (
  member_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  marketing INTEGER NOT NULL DEFAULT 0, invite_code TEXT UNIQUE NOT NULL, updated TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS creative_verifications (
  member_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, verified_at TEXT NOT NULL, staff_id TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS creative_favorites (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(owner_id,target_id), CHECK(owner_id<>target_id)
 );
 CREATE TABLE IF NOT EXISTS creative_pairs (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_a TEXT NOT NULL, member_b TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('requested','accepted','declined','cancelled')),
  updated TEXT NOT NULL, PRIMARY KEY(event_id,member_a,member_b), CHECK(sender<>recipient)
 );
 CREATE TABLE IF NOT EXISTS creative_slots (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, location TEXT NOT NULL, note TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS creative_slot_booking ON creative_slots(request_id,starts_at);
 CREATE TABLE IF NOT EXISTS creative_withdrawals (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS creative_absences (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE, recorded TEXT NOT NULL, staff_id TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS creative_referrals (
  invitee TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, referrer TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redeemed TEXT,reward TEXT, CHECK(invitee<>referrer)
 );
 CREATE TABLE IF NOT EXISTS creative_unsubscribes (
  code TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS creative_campaigns (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, message TEXT NOT NULL, audience TEXT NOT NULL, created TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS creative_deliveries (
  campaign_id TEXT NOT NULL REFERENCES creative_campaigns(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, address_hash TEXT NOT NULL,
  state TEXT NOT NULL, PRIMARY KEY(campaign_id,member_id)
 );
`;
