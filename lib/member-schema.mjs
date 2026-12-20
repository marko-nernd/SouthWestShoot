// Additive migrations preserve reviews created before feedback fields were introduced.
export const ratingFeedbackColumns = [
 ['shoot_ratings','comment',"TEXT NOT NULL DEFAULT ''"],
 ['shoot_peer_ratings','comment',"TEXT NOT NULL DEFAULT ''"],
 ['shoot_peer_ratings','work_again',"TEXT CHECK(work_again IN ('yes','no'))"]
];
export const memberSchema = `
 CREATE TABLE IF NOT EXISTS account_inactivity_notices (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  activity_at TEXT NOT NULL,
  warned_at TEXT,
  delete_after TEXT,
  claim_token TEXT,
  claim_until BIGINT NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS account_email_changes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  current_email TEXT NOT NULL,
  new_email TEXT NOT NULL,
  expires BIGINT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS account_email_changes_expiry ON account_email_changes(expires);
 CREATE TABLE IF NOT EXISTS shoot_ratings (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  half_stars INTEGER NOT NULL CHECK(half_stars BETWEEN 1 AND 10),
  created TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS shoot_peer_ratings (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  target_request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  half_stars INTEGER NOT NULL CHECK(half_stars BETWEEN 1 AND 10),
  created TEXT NOT NULL,
  PRIMARY KEY(request_id,target_request_id),
  CHECK(request_id<>target_request_id)
 );
 CREATE INDEX IF NOT EXISTS shoot_peer_ratings_target ON shoot_peer_ratings(target_request_id);
`;
