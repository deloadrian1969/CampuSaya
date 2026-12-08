import { isDatabaseConnected, query } from './index.ts';

function toIso(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (value instanceof Date) return value.toISOString();
  const str = String(value).trim();
  return str || undefined;
}

function toIsoRequired(value: unknown): string {
  return toIso(value) || new Date().toISOString();
}

function toTimestampParam(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(String(value));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// ============================================================================
// 1. ADMINS REPOSITORY
// ============================================================================
export interface DbAdminUser {
  id: string;
  username: string;
  fullName: string;
  role: string;
  email: string;
  phoneNumber?: string;
  department: string;
  passkeyHash: string;
  totpSecret?: string;
  totpEnabled?: boolean;
  createdAt: string;
  lastLoginAt?: string;
  isActive: boolean;
}

function mapAdminRow(row: any): DbAdminUser {
  const normalizedRole = row.role === 'guidance_counselor' ? 'mental_health_professional' : row.role;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: normalizedRole,
    email: row.email || '',
    phoneNumber: row.phone_number || '',
    department: row.department || 'Campus Safety Directorate',
    passkeyHash: row.passkey_hash,
    totpSecret: row.totp_secret || '',
    totpEnabled: Boolean(row.totp_enabled || row.totp_secret),
    createdAt: toIsoRequired(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
    isActive: row.is_active !== false,
  };
}

export const adminsRepo = {
  async findAll(): Promise<DbAdminUser[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query('SELECT * FROM admins ORDER BY created_at ASC');
    return res.rows.map(mapAdminRow);
  },

  async findById(id: string): Promise<DbAdminUser | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM admins WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? mapAdminRow(res.rows[0]) : null;
  },

  async findByUsername(username: string): Promise<DbAdminUser | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM admins WHERE LOWER(username) = LOWER($1) LIMIT 1', [username.trim()]);
    return res.rows[0] ? mapAdminRow(res.rows[0]) : null;
  },

  async upsert(user: DbAdminUser): Promise<void> {
    if (!isDatabaseConnected()) return;
    const role = user.role === 'guidance_counselor' ? 'mental_health_professional' : user.role;
    await query(
      `INSERT INTO admins (
        id, username, full_name, role, email, phone_number, department,
        passkey_hash, totp_secret, totp_enabled, created_at, last_login_at, is_active
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, COALESCE($11::timestamptz, NOW()), $12::timestamptz, $13
      )
      ON CONFLICT (id) DO UPDATE SET
        username = EXCLUDED.username,
        full_name = EXCLUDED.full_name,
        role = EXCLUDED.role,
        email = EXCLUDED.email,
        phone_number = EXCLUDED.phone_number,
        department = EXCLUDED.department,
        passkey_hash = EXCLUDED.passkey_hash,
        totp_secret = EXCLUDED.totp_secret,
        totp_enabled = EXCLUDED.totp_enabled,
        last_login_at = COALESCE(EXCLUDED.last_login_at, admins.last_login_at),
        is_active = EXCLUDED.is_active`,
      [
        user.id,
        user.username,
        user.fullName,
        role,
        user.email || '',
        user.phoneNumber || '',
        user.department || '',
        user.passkeyHash,
        user.totpSecret || '',
        user.totpEnabled !== undefined ? Boolean(user.totpEnabled) : Boolean(user.totpSecret),
        toTimestampParam(user.createdAt),
        toTimestampParam(user.lastLoginAt),
        user.isActive !== false,
      ]
    );
  },

  async resetTotp(id: string, username?: string): Promise<void> {
    if (!isDatabaseConnected()) return;
    if (username) {
      await query(
        `UPDATE admins SET totp_secret = '', totp_enabled = FALSE
         WHERE id = $1 OR LOWER(username) = LOWER($2)`,
        [id, username.trim()]
      );
    } else {
      await query(`UPDATE admins SET totp_secret = '', totp_enabled = FALSE WHERE id = $1`, [id]);
    }
  },

  async deleteById(id: string): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query('DELETE FROM admins WHERE id = $1', [id]);
  },
};

// ============================================================================
// 2. SESSIONS REPOSITORY
// ============================================================================
export interface DbAuthSession {
  id: string;
  userId: string;
  username: string;
  role: string;
  fullName: string;
  email: string;
  department: string;
  tokenHash: string;
  refreshTokenHash: string;
  userAgent: string;
  ipAddress: string;
  issuedAt: string;
  lastActivityAt: string;
  expiresAt: string;
  refreshExpiresAt: string;
  isRevoked: boolean;
  revokedAt?: string;
  revocationReason?: string;
  rotatedToSessionId?: string;
}

function mapSessionRow(row: any): DbAuthSession {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username || '',
    role: row.role || '',
    fullName: row.full_name || '',
    email: row.email || '',
    department: row.department || '',
    tokenHash: row.token_hash,
    refreshTokenHash: row.refresh_token_hash || '',
    userAgent: row.user_agent || 'Unknown Client',
    ipAddress: row.ip_address || '127.0.0.1',
    issuedAt: toIsoRequired(row.issued_at),
    lastActivityAt: toIsoRequired(row.last_activity_at),
    expiresAt: toIsoRequired(row.expires_at),
    refreshExpiresAt: toIsoRequired(row.refresh_expires_at),
    isRevoked: Boolean(row.is_revoked),
    revokedAt: toIso(row.revoked_at),
    revocationReason: row.revocation_reason || undefined,
    rotatedToSessionId: row.rotated_to_session_id || undefined,
  };
}

export const sessionsRepo = {
  async findAll(): Promise<DbAuthSession[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query('SELECT * FROM sessions ORDER BY issued_at DESC');
    return res.rows.map(mapSessionRow);
  },

  async findById(id: string): Promise<DbAuthSession | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM sessions WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  },

  async findByTokenHash(tokenHash: string): Promise<DbAuthSession | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM sessions WHERE token_hash = $1 LIMIT 1', [tokenHash]);
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  },

  async findByRefreshTokenHash(refreshTokenHash: string): Promise<DbAuthSession | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM sessions WHERE refresh_token_hash = $1 LIMIT 1', [refreshTokenHash]);
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  },

  async upsert(s: DbAuthSession): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO sessions (
        id, user_id, username, role, full_name, email, department,
        token_hash, refresh_token_hash, user_agent, ip_address,
        issued_at, last_activity_at, expires_at, refresh_expires_at,
        is_revoked, revoked_at, revocation_reason, rotated_to_session_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11,
        COALESCE($12::timestamptz, NOW()), COALESCE($13::timestamptz, NOW()),
        $14::timestamptz, $15::timestamptz,
        $16, $17::timestamptz, $18, $19
      )
      ON CONFLICT (id) DO UPDATE SET
        token_hash = EXCLUDED.token_hash,
        refresh_token_hash = EXCLUDED.refresh_token_hash,
        last_activity_at = EXCLUDED.last_activity_at,
        expires_at = EXCLUDED.expires_at,
        refresh_expires_at = EXCLUDED.refresh_expires_at,
        is_revoked = EXCLUDED.is_revoked,
        revoked_at = EXCLUDED.revoked_at,
        revocation_reason = EXCLUDED.revocation_reason,
        rotated_to_session_id = EXCLUDED.rotated_to_session_id`,
      [
        String(s.id).slice(0, 64),
        String(s.userId).slice(0, 64),
        String(s.username || '').slice(0, 64),
        String(s.role || '').slice(0, 64),
        String(s.fullName || '').slice(0, 128),
        String(s.email || '').slice(0, 128),
        String(s.department || '').slice(0, 128),
        String(s.tokenHash).slice(0, 128),
        String(s.refreshTokenHash || '').slice(0, 128),
        String(s.userAgent || 'Unknown Client').slice(0, 500),
        String(s.ipAddress || '127.0.0.1').slice(0, 120),
        toTimestampParam(s.issuedAt),
        toTimestampParam(s.lastActivityAt),
        toTimestampParam(s.expiresAt) || new Date().toISOString(),
        toTimestampParam(s.refreshExpiresAt) || new Date().toISOString(),
        Boolean(s.isRevoked),
        toTimestampParam(s.revokedAt),
        s.revocationReason ? String(s.revocationReason).slice(0, 250) : null,
        s.rotatedToSessionId ? String(s.rotatedToSessionId).slice(0, 64) : null,
      ]
    );
  },

  async revokeById(sessionId: string, revokedAt: string, reason: string): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `UPDATE sessions
       SET is_revoked = TRUE, revoked_at = $2::timestamptz, revocation_reason = $3
       WHERE id = $1`,
      [sessionId, revokedAt, reason.slice(0, 250)]
    );
  },

  async revokeByUserId(userId: string, revokedAt: string, reason: string, exceptSessionId?: string): Promise<number> {
    if (!isDatabaseConnected()) return 0;
    const res = exceptSessionId
      ? await query(
          `UPDATE sessions
           SET is_revoked = TRUE, revoked_at = $2::timestamptz, revocation_reason = $3
           WHERE user_id = $1 AND is_revoked = FALSE AND id <> $4`,
          [userId, revokedAt, reason.slice(0, 250), exceptSessionId]
        )
      : await query(
          `UPDATE sessions
           SET is_revoked = TRUE, revoked_at = $2::timestamptz, revocation_reason = $3
           WHERE user_id = $1 AND is_revoked = FALSE`,
          [userId, revokedAt, reason.slice(0, 250)]
        );
    return res.rowCount || 0;
  },

  async revokeAll(revokedAt: string, reason: string, exceptSessionId?: string): Promise<number> {
    if (!isDatabaseConnected()) return 0;
    const res = exceptSessionId
      ? await query(
          `UPDATE sessions
           SET is_revoked = TRUE, revoked_at = $1::timestamptz, revocation_reason = $2
           WHERE is_revoked = FALSE AND id <> $3`,
          [revokedAt, reason.slice(0, 250), exceptSessionId]
        )
      : await query(
          `UPDATE sessions
           SET is_revoked = TRUE, revoked_at = $1::timestamptz, revocation_reason = $2
           WHERE is_revoked = FALSE`,
          [revokedAt, reason.slice(0, 250)]
        );
    return res.rowCount || 0;
  },
};

// ============================================================================
// 3. INCIDENTS & INCIDENT MESSAGES REPOSITORIES
// ============================================================================
export interface DbIncidentMessage {
  id: string;
  incidentId: string;
  trackingCode: string;
  sender: 'student' | 'counselor' | 'system';
  senderName?: string;
  message: string;
  timestamp: string;
  encrypted: boolean;
  messageType?: 'text' | 'resolution_request' | 'resolution_response';
  resolutionData?: any;
  attachments?: any[];
}

function mapMessageRow(row: any): DbIncidentMessage {
  return {
    id: row.id,
    incidentId: row.incident_id,
    trackingCode: row.tracking_code,
    sender: row.sender,
    senderName: row.sender_name || '',
    message: row.message || '',
    timestamp: toIsoRequired(row.timestamp),
    encrypted: Boolean(row.encrypted),
    messageType: row.message_type || undefined,
    resolutionData: row.resolution_data || undefined,
    attachments: Array.isArray(row.attachments) && row.attachments.length > 0 ? row.attachments : undefined,
  };
}

export const incidentMessagesRepo = {
  async findByIncidentId(incidentId: string): Promise<DbIncidentMessage[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query(
      'SELECT * FROM incident_messages WHERE incident_id = $1 ORDER BY timestamp ASC',
      [incidentId]
    );
    return res.rows.map(mapMessageRow);
  },

  async findAll(): Promise<DbIncidentMessage[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query('SELECT * FROM incident_messages ORDER BY timestamp DESC');
    return res.rows.map(mapMessageRow);
  },

  async upsert(incidentId: string, trackingCode: string, msg: any): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO incident_messages (
        id, incident_id, tracking_code, sender, sender_name, message,
        timestamp, encrypted, message_type, resolution_data, attachments
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        COALESCE($7::timestamptz, NOW()), $8, $9, $10::jsonb, $11::jsonb
      )
      ON CONFLICT (id) DO UPDATE SET
        sender_name = EXCLUDED.sender_name,
        message = EXCLUDED.message,
        encrypted = EXCLUDED.encrypted,
        message_type = COALESCE(EXCLUDED.message_type, incident_messages.message_type),
        resolution_data = COALESCE(EXCLUDED.resolution_data, incident_messages.resolution_data),
        attachments = CASE
          WHEN jsonb_array_length(EXCLUDED.attachments) > 0 THEN EXCLUDED.attachments
          ELSE incident_messages.attachments
        END`,
      [
        String(msg.id).slice(0, 64),
        String(incidentId).slice(0, 64),
        String(trackingCode).slice(0, 32),
        String(msg.sender || 'system').slice(0, 32),
        String(msg.senderName || '').slice(0, 128),
        String(msg.message || ''),
        toTimestampParam(msg.timestamp),
        Boolean(msg.encrypted),
        msg.messageType ? String(msg.messageType).slice(0, 32) : null,
        msg.resolutionData ? JSON.stringify(msg.resolutionData) : null,
        JSON.stringify(Array.isArray(msg.attachments) ? msg.attachments : []),
      ]
    );
  },
};

export interface DbIncidentRow {
  id: string;
  trackingCode: string;
  pinHash: string;
  category: string;
  severity: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  isAnonymous: boolean;
  platformOrLocation: string;
  assignedOfficer: string;
  referredBy: string;
  referredToRole?: string;
  referralAuthorityLabel: string;
  referredAt?: string;
  isHelpRequest: boolean;
  helpRequestTopic?: string;
  triageNotes: string;
  mitigationSummary?: string;
  encryptedData: any;
  auditLog: any[];
  immediateSafetyAssessment: any;
  resolutionDetails?: any;
  externalSyncStatus: 'synced' | 'pending' | 'failed' | 'not_linked';
  lastSyncedAt?: string;
  isAnonymized?: boolean;
  anonymizedAt?: string;
  messages: DbIncidentMessage[];
}

function mapIncidentRow(row: any, messages: DbIncidentMessage[]): DbIncidentRow {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    pinHash: row.pin_hash || '',
    category: row.category || 'other',
    severity: row.severity || 'medium',
    status: row.status || 'submitted',
    createdAt: toIsoRequired(row.created_at),
    updatedAt: toIsoRequired(row.updated_at),
    isAnonymous: row.is_anonymous !== false,
    platformOrLocation: row.platform_or_location || 'Unspecified',
    assignedOfficer: row.assigned_officer || '',
    referredBy: row.referred_by || '',
    referredToRole: row.referred_to_role || undefined,
    referralAuthorityLabel: row.referral_authority_label || '',
    referredAt: toIso(row.referred_at),
    isHelpRequest: Boolean(row.is_help_request),
    helpRequestTopic: row.help_request_topic || undefined,
    triageNotes: row.triage_notes || '',
    mitigationSummary: row.mitigation_summary || undefined,
    encryptedData: row.encrypted_data || {},
    auditLog: Array.isArray(row.audit_log) ? row.audit_log : [],
    immediateSafetyAssessment: row.immediate_safety_assessment || null,
    resolutionDetails: row.resolution_details || undefined,
    externalSyncStatus: row.external_sync_status || 'not_linked',
    lastSyncedAt: toIso(row.last_synced_at),
    isAnonymized: Boolean(row.is_anonymized),
    anonymizedAt: toIso(row.anonymized_at),
    messages,
  };
}

export const incidentsRepo = {
  async findAllWithMessages(): Promise<DbIncidentRow[]> {
    if (!isDatabaseConnected()) return [];
    const [incRes, msgRes] = await Promise.all([
      query('SELECT * FROM incidents ORDER BY created_at DESC'),
      query('SELECT * FROM incident_messages ORDER BY timestamp ASC'),
    ]);

    const msgByIncident = new Map<string, DbIncidentMessage[]>();
    for (const row of msgRes.rows) {
      const m = mapMessageRow(row);
      const list = msgByIncident.get(m.incidentId) || [];
      list.push(m);
      msgByIncident.set(m.incidentId, list);
    }

    return incRes.rows.map((r) => mapIncidentRow(r, msgByIncident.get(r.id) || []));
  },

  async findByTrackingCode(trackingCode: string): Promise<DbIncidentRow | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query(
      'SELECT * FROM incidents WHERE UPPER(tracking_code) = UPPER($1) LIMIT 1',
      [trackingCode.trim()]
    );
    if (!res.rows[0]) return null;
    const messages = await incidentMessagesRepo.findByIncidentId(res.rows[0].id);
    return mapIncidentRow(res.rows[0], messages);
  },

  async findById(id: string): Promise<DbIncidentRow | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query('SELECT * FROM incidents WHERE id = $1 LIMIT 1', [id]);
    if (!res.rows[0]) return null;
    const messages = await incidentMessagesRepo.findByIncidentId(id);
    return mapIncidentRow(res.rows[0], messages);
  },

  async upsert(incident: any): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO incidents (
        id, tracking_code, pin_hash, category, severity, status,
        is_anonymous, platform_or_location, assigned_officer, referred_by,
        referred_to_role, referral_authority_label, referred_at,
        is_help_request, help_request_topic, triage_notes, mitigation_summary,
        encrypted_data, audit_log, immediate_safety_assessment, resolution_details,
        external_sync_status, last_synced_at, is_anonymized, anonymized_at, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13::timestamptz,
        $14, $15, $16, $17,
        $18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb,
        $22, $23::timestamptz, $24, $25::timestamptz, COALESCE($26::timestamptz, NOW()), COALESCE($27::timestamptz, NOW())
      )
      ON CONFLICT (id) DO UPDATE SET
        pin_hash = EXCLUDED.pin_hash,
        category = EXCLUDED.category,
        severity = EXCLUDED.severity,
        status = EXCLUDED.status,
        is_anonymous = EXCLUDED.is_anonymous,
        platform_or_location = EXCLUDED.platform_or_location,
        assigned_officer = EXCLUDED.assigned_officer,
        referred_by = EXCLUDED.referred_by,
        referred_to_role = EXCLUDED.referred_to_role,
        referral_authority_label = EXCLUDED.referral_authority_label,
        referred_at = EXCLUDED.referred_at,
        is_help_request = EXCLUDED.is_help_request,
        help_request_topic = EXCLUDED.help_request_topic,
        triage_notes = EXCLUDED.triage_notes,
        mitigation_summary = EXCLUDED.mitigation_summary,
        encrypted_data = EXCLUDED.encrypted_data,
        audit_log = EXCLUDED.audit_log,
        immediate_safety_assessment = EXCLUDED.immediate_safety_assessment,
        resolution_details = EXCLUDED.resolution_details,
        external_sync_status = EXCLUDED.external_sync_status,
        last_synced_at = EXCLUDED.last_synced_at,
        is_anonymized = EXCLUDED.is_anonymized,
        anonymized_at = EXCLUDED.anonymized_at,
        updated_at = EXCLUDED.updated_at`,
      [
        incident.id,
        incident.trackingCode,
        incident.pinHash || '',
        incident.category || 'other',
        incident.severity || 'medium',
        incident.status || 'submitted',
        Boolean(incident.isAnonymous),
        incident.platformOrLocation || 'Unspecified',
        incident.assignedOfficer || '',
        incident.referredBy || '',
        incident.referredToRole || '',
        incident.referralAuthorityLabel || '',
        toTimestampParam(incident.referredAt),
        Boolean(incident.isHelpRequest),
        incident.helpRequestTopic || null,
        incident.triageNotes || '',
        incident.mitigationSummary || null,
        JSON.stringify(incident.encryptedData || {}),
        JSON.stringify(Array.isArray(incident.auditLog) ? incident.auditLog : []),
        incident.immediateSafetyAssessment ? JSON.stringify(incident.immediateSafetyAssessment) : null,
        incident.resolutionDetails ? JSON.stringify(incident.resolutionDetails) : null,
        incident.externalSyncStatus || 'not_linked',
        toTimestampParam(incident.lastSyncedAt),
        Boolean(incident.isAnonymized),
        toTimestampParam(incident.anonymizedAt),
        toTimestampParam(incident.createdAt),
        toTimestampParam(incident.updatedAt),
      ]
    );

    if (Array.isArray(incident.messages) && incident.messages.length > 0) {
      for (const msg of incident.messages) {
        await incidentMessagesRepo.upsert(incident.id, incident.trackingCode, msg);
      }
    }
  },

  async purgeExpiredSensitiveData(retentionDays = 30): Promise<{ purgedCount: number; purgedIds: string[] }> {
    if (!isDatabaseConnected()) return { purgedCount: 0, purgedIds: [] };

    const targetRes = await query<{ id: string }>(
      `SELECT id FROM incidents
       WHERE is_anonymized = FALSE
         AND LOWER(TRIM(status)) = 'resolved'
         AND COALESCE(
           CASE
             WHEN resolution_details->>'resolvedAt' ~ '^\\d{4}-\\d{2}-\\d{2}'
               THEN (resolution_details->>'resolvedAt')::timestamptz
             ELSE NULL
           END,
           updated_at
         ) <= NOW() - ($1::int * INTERVAL '1 day')`,
      [retentionDays]
    );

    const purgedIds = targetRes.rows.map((r) => r.id);
    if (purgedIds.length === 0) {
      return { purgedCount: 0, purgedIds: [] };
    }

    await query('DELETE FROM incident_messages WHERE incident_id = ANY($1::varchar[])', [purgedIds]);

    await query(
      `UPDATE incidents
       SET pin_hash = '',
           platform_or_location = 'Redacted (30-Day Retention)',
           assigned_officer = '',
           referred_by = '',
           referral_authority_label = '',
           help_request_topic = NULL,
           triage_notes = '',
           mitigation_summary = NULL,
           encrypted_data = '{}'::jsonb,
           audit_log = '[]'::jsonb,
           immediate_safety_assessment = NULL,
           resolution_details = CASE
             WHEN resolution_details IS NULL THEN NULL
             ELSE jsonb_strip_nulls(
               jsonb_build_object(
                 'resolvedByClient', resolution_details->'resolvedByClient',
                 'confirmedByClient', resolution_details->'confirmedByClient',
                 'resolvedAt', resolution_details->'resolvedAt',
                 'clientSatisfactionRating', resolution_details->'clientSatisfactionRating',
                 'rating', resolution_details->'rating'
               )
             )
           END,
           is_anonymized = TRUE,
           anonymized_at = NOW()
       WHERE id = ANY($1::varchar[])`,
      [purgedIds]
    );

    return { purgedCount: purgedIds.length, purgedIds };
  },
};

// ============================================================================
// 4. DIRECT MESSAGES REPOSITORY
// ============================================================================
export interface DbDirectMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderFullName: string;
  senderRole: string;
  recipientId?: string;
  recipientUsername?: string;
  recipientFullName?: string;
  conversationId: string;
  content: string;
  timestamp: string;
  isBroadcast?: boolean;
  priority?: 'normal' | 'urgent' | 'safety_alert';
  attachments?: any[];
}

function mapDirectMessageRow(row: any): DbDirectMessage {
  return {
    id: row.id,
    senderId: row.sender_id,
    senderUsername: row.sender_username,
    senderFullName: row.sender_full_name || row.sender_username,
    senderRole: row.sender_role || 'safety_officer',
    recipientId: row.recipient_id || '',
    recipientUsername: row.recipient_username || '',
    recipientFullName: row.recipient_full_name || '',
    conversationId: row.conversation_id || 'broadcast',
    content: row.content,
    timestamp: toIsoRequired(row.timestamp),
    isBroadcast: Boolean(row.is_broadcast),
    priority: row.priority || 'normal',
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
  };
}

export const directMessagesRepo = {
  async findAll(): Promise<DbDirectMessage[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query('SELECT * FROM direct_messages ORDER BY timestamp ASC');
    return res.rows.map(mapDirectMessageRow);
  },

  async upsert(dm: DbDirectMessage): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO direct_messages (
        id, sender_id, sender_username, sender_full_name, sender_role,
        recipient_id, recipient_username, recipient_full_name, conversation_id,
        content, timestamp, is_broadcast, priority, attachments
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, COALESCE($11::timestamptz, NOW()), $12, $13, $14::jsonb
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        dm.id,
        dm.senderId,
        dm.senderUsername,
        dm.senderFullName || dm.senderUsername,
        dm.senderRole || 'safety_officer',
        dm.recipientId || '',
        dm.recipientUsername || '',
        dm.recipientFullName || '',
        dm.conversationId || 'broadcast',
        dm.content,
        toTimestampParam(dm.timestamp),
        Boolean(dm.isBroadcast),
        dm.priority || 'normal',
        JSON.stringify(Array.isArray(dm.attachments) ? dm.attachments : []),
      ]
    );
  },

  async deleteById(id: string): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query('DELETE FROM direct_messages WHERE id = $1', [id]);
  },
};

// ============================================================================
// 5. IMMUTABLE CASE AUDIT LOGS REPOSITORY
// ============================================================================
export interface DbCaseAuditEvent {
  id: string;
  incidentId: string;
  trackingCode: string;
  actionType: string;
  actorId: string;
  actorUsername: string;
  actorFullName: string;
  actorRole: string;
  summary: string;
  changes?: any[];
  metadata?: Record<string, string | number | boolean>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: string;
}

function mapAuditRow(row: any): DbCaseAuditEvent {
  return {
    id: row.id,
    incidentId: row.incident_id,
    trackingCode: row.tracking_code,
    actionType: row.action_type,
    actorId: row.actor_id,
    actorUsername: row.actor_username,
    actorFullName: row.actor_full_name,
    actorRole: row.actor_role,
    summary: row.summary,
    changes: Array.isArray(row.changes) ? row.changes : undefined,
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : undefined,
    ipAddress: row.ip_address || undefined,
    userAgent: row.user_agent || undefined,
    timestamp: toIsoRequired(row.timestamp),
  };
}

export const auditLogsRepo = {
  async insert(event: DbCaseAuditEvent): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO case_audit_logs (
        id, incident_id, tracking_code, action_type,
        actor_id, actor_username, actor_full_name, actor_role,
        summary, changes, metadata, ip_address, user_agent, timestamp
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8,
        $9, $10::jsonb, $11::jsonb, $12, $13, COALESCE($14::timestamptz, NOW())
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        String(event.id).slice(0, 96),
        String(event.incidentId || 'GLOBAL').slice(0, 64),
        String(event.trackingCode || 'GLOBAL').slice(0, 32),
        String(event.actionType).slice(0, 32),
        String(event.actorId || 'unknown').slice(0, 64),
        String(event.actorUsername || 'unknown').slice(0, 64),
        String(event.actorFullName || event.actorUsername || 'Staff').slice(0, 128),
        String(event.actorRole || 'staff').slice(0, 64),
        String(event.summary || '').slice(0, 1000),
        Array.isArray(event.changes) && event.changes.length > 0 ? JSON.stringify(event.changes.slice(0, 25)) : null,
        event.metadata ? JSON.stringify(event.metadata) : null,
        event.ipAddress ? String(event.ipAddress).slice(0, 64) : null,
        event.userAgent ? String(event.userAgent).slice(0, 256) : null,
        toTimestampParam(event.timestamp),
      ]
    );
  },

  async findAll(limit = 5000): Promise<DbCaseAuditEvent[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query(
      'SELECT * FROM case_audit_logs ORDER BY timestamp DESC LIMIT $1',
      [limit]
    );
    return res.rows.map(mapAuditRow);
  },
};

// ============================================================================
// 6. SYSTEM CONFIG & EMERGENCY CONTACTS REPOSITORIES
// ============================================================================
export const configRepo = {
  async get<T = any>(key: string): Promise<T | null> {
    if (!isDatabaseConnected()) return null;
    const res = await query<{ value: T }>('SELECT value FROM system_config WHERE key = $1 LIMIT 1', [key]);
    return res.rows[0] ? res.rows[0].value : null;
  },

  async set(key: string, value: any): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO system_config (key, value, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         updated_at = NOW()`,
      [key, JSON.stringify(value)]
    );
  },
};

export interface DbEmergencyContact {
  id: string;
  name: string;
  description: string;
  number: string;
  action: string;
  type: string;
  available: string;
  primary: boolean;
  isVerified: boolean;
  verifiedBy?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  published: boolean;
  updatedAt: string;
}

function mapContactRow(row: any): DbEmergencyContact {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    number: row.number,
    action: row.action || '',
    type: row.type || 'emergency_services',
    available: row.available || '24/7',
    primary: Boolean(row.is_primary),
    isVerified: Boolean(row.is_verified),
    verifiedBy: row.verified_by || undefined,
    verifiedAt: toIso(row.verified_at),
    verificationNotes: row.verification_notes || undefined,
    published: Boolean(row.published),
    updatedAt: toIsoRequired(row.updated_at),
  };
}

export const emergencyContactsRepo = {
  async findAll(): Promise<DbEmergencyContact[]> {
    if (!isDatabaseConnected()) return [];
    const res = await query('SELECT * FROM emergency_contacts ORDER BY is_primary DESC, name ASC');
    return res.rows.map(mapContactRow);
  },

  async upsert(contact: DbEmergencyContact): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query(
      `INSERT INTO emergency_contacts (
        id, name, description, number, action, type, available,
        is_primary, is_verified, verified_by, verified_at, verification_notes,
        published, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11::timestamptz, $12,
        $13, COALESCE($14::timestamptz, NOW())
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        description = EXCLUDED.description,
        number = EXCLUDED.number,
        action = EXCLUDED.action,
        type = EXCLUDED.type,
        available = EXCLUDED.available,
        is_primary = EXCLUDED.is_primary,
        is_verified = EXCLUDED.is_verified,
        verified_by = EXCLUDED.verified_by,
        verified_at = EXCLUDED.verified_at,
        verification_notes = EXCLUDED.verification_notes,
        published = EXCLUDED.published,
        updated_at = EXCLUDED.updated_at`,
      [
        contact.id,
        contact.name,
        contact.description || '',
        contact.number,
        contact.action || '',
        contact.type || 'emergency_services',
        contact.available || '24/7',
        Boolean(contact.primary),
        Boolean(contact.isVerified),
        contact.verifiedBy || null,
        toTimestampParam(contact.verifiedAt),
        contact.verificationNotes || null,
        Boolean(contact.published),
        toTimestampParam(contact.updatedAt),
      ]
    );
  },

  async deleteById(id: string): Promise<void> {
    if (!isDatabaseConnected()) return;
    await query('DELETE FROM emergency_contacts WHERE id = $1', [id]);
  },
};
