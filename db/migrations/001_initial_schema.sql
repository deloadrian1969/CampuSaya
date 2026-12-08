-- CampuSaya SAFELine PostgreSQL Initial Schema
-- Replaces all Firebase Firestore collections with normalized PostgreSQL tables.

-- 1. Authorized Staff & Administrators (replaces Firestore 'admins' & legacy 'users')
CREATE TABLE IF NOT EXISTS admins (
  id VARCHAR(64) PRIMARY KEY,
  username VARCHAR(64) NOT NULL,
  full_name VARCHAR(128) NOT NULL,
  role VARCHAR(64) NOT NULL CHECK (
    role IN (
      'super_admin',
      'admin',
      'safety_officer',
      'mental_health_professional',
      'guidance_counselor',
      'intake_staff'
    )
  ),
  email VARCHAR(128) NOT NULL DEFAULT '',
  phone_number VARCHAR(32) NOT NULL DEFAULT '',
  department VARCHAR(128) NOT NULL DEFAULT '',
  passkey_hash VARCHAR(128) NOT NULL,
  totp_secret VARCHAR(128) NOT NULL DEFAULT '',
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_username_lower
  ON admins (LOWER(username));

CREATE INDEX IF NOT EXISTS idx_admins_email_lower
  ON admins (LOWER(email))
  WHERE email <> '';

CREATE INDEX IF NOT EXISTS idx_admins_role_active
  ON admins (role, is_active);

-- 2. Authenticated Sessions (replaces Firestore 'sessions')
-- Stores ONLY SHA-256 hashes of access and refresh tokens (never raw tokens).
CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  username VARCHAR(64) NOT NULL DEFAULT '',
  role VARCHAR(64) NOT NULL DEFAULT '',
  full_name VARCHAR(128) NOT NULL DEFAULT '',
  email VARCHAR(128) NOT NULL DEFAULT '',
  department VARCHAR(128) NOT NULL DEFAULT '',
  token_hash VARCHAR(128) NOT NULL,
  refresh_token_hash VARCHAR(128) NOT NULL DEFAULT '',
  user_agent VARCHAR(512) NOT NULL DEFAULT 'Unknown Client',
  ip_address VARCHAR(128) NOT NULL DEFAULT '127.0.0.1',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ NOT NULL,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  revoked_at TIMESTAMPTZ,
  revocation_reason VARCHAR(256),
  rotated_to_session_id VARCHAR(64)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_token_hash
  ON sessions (token_hash);

CREATE INDEX IF NOT EXISTS idx_sessions_refresh_token_hash
  ON sessions (refresh_token_hash)
  WHERE refresh_token_hash <> '';

CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions (user_id, is_revoked);

CREATE INDEX IF NOT EXISTS idx_sessions_issued_at
  ON sessions (issued_at DESC);

-- 3. Student Safety Incidents (replaces Firestore 'incidents')
-- Confidential narratives, reporter identity, and evidence remain exclusively AES-256-GCM encrypted in encrypted_data.
CREATE TABLE IF NOT EXISTS incidents (
  id VARCHAR(64) PRIMARY KEY,
  tracking_code VARCHAR(32) NOT NULL UNIQUE,
  pin_hash VARCHAR(128) NOT NULL DEFAULT '',
  category VARCHAR(64) NOT NULL DEFAULT 'other',
  severity VARCHAR(16) NOT NULL DEFAULT 'medium',
  status VARCHAR(32) NOT NULL DEFAULT 'submitted',
  is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
  platform_or_location VARCHAR(256) NOT NULL DEFAULT 'Unspecified',
  assigned_officer VARCHAR(128) NOT NULL DEFAULT '',
  referred_by VARCHAR(128) NOT NULL DEFAULT '',
  referred_to_role VARCHAR(64) NOT NULL DEFAULT '',
  referral_authority_label VARCHAR(128) NOT NULL DEFAULT '',
  referred_at TIMESTAMPTZ,
  is_help_request BOOLEAN NOT NULL DEFAULT FALSE,
  help_request_topic VARCHAR(256),
  triage_notes TEXT NOT NULL DEFAULT '',
  mitigation_summary TEXT,
  encrypted_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  audit_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  immediate_safety_assessment JSONB,
  resolution_details JSONB,
  external_sync_status VARCHAR(32) NOT NULL DEFAULT 'not_linked',
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_incidents_tracking_code_upper
  ON incidents (UPPER(tracking_code));

CREATE INDEX IF NOT EXISTS idx_incidents_status_created
  ON incidents (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_created_at
  ON incidents (created_at DESC);

-- 4. Incident / Case Chat Messages (replaces Firestore 'incidents/{id}/messages' & 'chat_messages')
CREATE TABLE IF NOT EXISTS incident_messages (
  id VARCHAR(64) PRIMARY KEY,
  incident_id VARCHAR(64) NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  tracking_code VARCHAR(32) NOT NULL,
  sender VARCHAR(32) NOT NULL,
  sender_name VARCHAR(128) NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  encrypted BOOLEAN NOT NULL DEFAULT TRUE,
  message_type VARCHAR(32),
  resolution_data JSONB,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_incident_messages_incident_ts
  ON incident_messages (incident_id, timestamp ASC);

CREATE INDEX IF NOT EXISTS idx_incident_messages_tracking_ts
  ON incident_messages (UPPER(tracking_code), timestamp ASC);

CREATE INDEX IF NOT EXISTS idx_incident_messages_ts
  ON incident_messages (timestamp DESC);

-- 5. Staff Direct & Channel Messages (replaces Firestore 'direct_messages')
CREATE TABLE IF NOT EXISTS direct_messages (
  id VARCHAR(64) PRIMARY KEY,
  sender_id VARCHAR(64) NOT NULL,
  sender_username VARCHAR(64) NOT NULL,
  sender_full_name VARCHAR(128) NOT NULL DEFAULT '',
  sender_role VARCHAR(64) NOT NULL DEFAULT 'safety_officer',
  recipient_id VARCHAR(64) NOT NULL DEFAULT '',
  recipient_username VARCHAR(64) NOT NULL DEFAULT '',
  recipient_full_name VARCHAR(128) NOT NULL DEFAULT '',
  conversation_id VARCHAR(128) NOT NULL DEFAULT 'broadcast',
  content TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_broadcast BOOLEAN NOT NULL DEFAULT FALSE,
  priority VARCHAR(32) NOT NULL DEFAULT 'normal',
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_direct_messages_conv_ts
  ON direct_messages (conversation_id, timestamp ASC);

CREATE INDEX IF NOT EXISTS idx_direct_messages_ts
  ON direct_messages (timestamp ASC);

-- 6. Immutable Append-Only Case Audit Logs (replaces Firestore 'case_audit_logs')
CREATE TABLE IF NOT EXISTS case_audit_logs (
  id VARCHAR(96) PRIMARY KEY,
  incident_id VARCHAR(64) NOT NULL,
  tracking_code VARCHAR(32) NOT NULL,
  action_type VARCHAR(32) NOT NULL CHECK (
    action_type IN (
      'case_viewed',
      'case_changed',
      'evidence_viewed',
      'evidence_downloaded',
      'evidence_uploaded',
      'message_sent',
      'resolution_requested',
      'audit_exported'
    )
  ),
  actor_id VARCHAR(64) NOT NULL,
  actor_username VARCHAR(64) NOT NULL,
  actor_full_name VARCHAR(128) NOT NULL,
  actor_role VARCHAR(64) NOT NULL,
  summary TEXT NOT NULL,
  changes JSONB,
  metadata JSONB,
  ip_address VARCHAR(64),
  user_agent VARCHAR(256),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_case_audit_logs_incident_ts
  ON case_audit_logs (incident_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_case_audit_logs_tracking_ts
  ON case_audit_logs (UPPER(tracking_code), timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_case_audit_logs_actor_ts
  ON case_audit_logs (actor_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_case_audit_logs_action_ts
  ON case_audit_logs (action_type, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_case_audit_logs_ts
  ON case_audit_logs (timestamp DESC);

-- Enforce DB-level immutability on case_audit_logs (mirrors Firestore allow update, delete: if false)
CREATE OR REPLACE FUNCTION prevent_case_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'case_audit_logs is strictly append-only; UPDATE and DELETE operations are prohibited.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_case_audit_logs_immutable ON case_audit_logs;
CREATE TRIGGER trg_case_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON case_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_case_audit_log_mutation();

-- 7. System Configuration Key-Value Store (replaces Firestore 'config/safeline_link' & 'portal_config')
CREATE TABLE IF NOT EXISTS system_config (
  key VARCHAR(64) PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Configurable & Verified Emergency Contacts (replaces Firestore 'config/emergency_contacts')
CREATE TABLE IF NOT EXISTS emergency_contacts (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(256) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  number VARCHAR(64) NOT NULL,
  action VARCHAR(128) NOT NULL DEFAULT '',
  type VARCHAR(64) NOT NULL DEFAULT 'emergency_services',
  available VARCHAR(128) NOT NULL DEFAULT '24/7',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by VARCHAR(128),
  verified_at TIMESTAMPTZ,
  verification_notes TEXT,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emergency_contacts_published
  ON emergency_contacts (published, is_verified, is_primary DESC);
