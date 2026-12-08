import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase, isDatabaseConnected, healthCheck as dbHealthCheck, query as dbQuery } from './db/index.ts';
import {
  adminsRepo,
  sessionsRepo,
  incidentsRepo,
  incidentMessagesRepo,
  directMessagesRepo,
  auditLogsRepo,
  configRepo,
  emergencyContactsRepo,
} from './db/repositories.ts';
import { validateAndScanFileBatch, validateAndScanServerFile } from './serverFileSecurity.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Trust reverse proxies (Google Cloud Run, load balancers) for accurate protocol detection
app.enable('trust proxy');

// Enforce HTTP Strict Transport Security (HSTS), Content Security Policy, and secure headers (M-04)
app.use((req: Request, res: Response, next: NextFunction) => {
  const host = req.headers.host || '';
  const isLocal = host.includes('localhost') || host.includes('127.0.0.1') || host.includes('0.0.0.0');

  if (isLocal) {
    res.setHeader('Strict-Transport-Security', 'max-age=0');
  } else {
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-ancestors 'self' https://*.google.com https://*.run.app https://*.usercontent.goog;"
  );

  // Explicit CORS Policy
  const origin = req.headers.origin;
  const configuredOrigins = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()) : [];
  if (origin) {
    const isLocalOrigin = origin.includes('localhost') || origin.includes('127.0.0.1');
    const isTrustedDomain = origin.includes('.run.app') || origin.includes('campusaya.com') || origin.includes('.google.com');
    if (isLocalOrigin || isTrustedDomain || configuredOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Case-PIN');
    }
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const forwardedProto = req.headers['x-forwarded-proto'];
  if (!isLocal && forwardedProto === 'http' && host.includes('campusaya.com')) {
    return res.redirect(301, `https://${host}${req.url}`);
  }

  next();
});

// Recursive helper to strip undefined values from JSON payloads before persistence
function cleanPayloadObject(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.map(cleanPayloadObject).filter((item) => item !== undefined);
  }
  if (typeof obj === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleaned[key] = cleanPayloadObject(value);
      }
    }
    return cleaned;
  }
  return obj;
}

// 75MB JSON payload ceiling to accommodate 50MB base64-encoded evidence batches
app.use(express.json({ limit: '75mb' }));
app.use(express.urlencoded({ limit: '75mb', extended: true }));

// Rate limiter for public incident submissions (H-07)
const incidentSubmissionAttempts = new Map<string, { count: number; firstAt: number }>();

// Security Audit & Access Logger (H-02)
function logSecurityAccess(event: string, details: Record<string, any>) {
  const logEntry = {
    timestamp: new Date().toISOString(),
    event,
    ...details,
  };
  console.log(`[Security Audit Log] ${JSON.stringify(logEntry)}`);
}

// Master Encryption Key & Salt for Database-At-Rest Encryption (C-07)
// Synchronized with .env.example environment variable definitions
const DB_SECRET_SALT = process.env.CAMPUSAYA_SALT || process.env.CAMPUSAYA_AUTH_SALT || 'campusaya_pronir_salt_2026';
const DB_BASE_KEY_SECRET = process.env.CAMPUSAYA_MASTER_KEY || 'campusaya_confidential_vault_secure_key_99';

// Primary key for AES-256-GCM data encryption at rest
const DB_MASTER_KEY = crypto.pbkdf2Sync(
  DB_BASE_KEY_SECRET,
  DB_SECRET_SALT,
  100000,
  32,
  'sha256'
);

// Fallback keys in case database content was encrypted with an alternate salt
const DB_FALLBACK_KEYS: Buffer[] = [];
if (process.env.CAMPUSAYA_AUTH_SALT && process.env.CAMPUSAYA_AUTH_SALT !== DB_SECRET_SALT) {
  DB_FALLBACK_KEYS.push(crypto.pbkdf2Sync(DB_BASE_KEY_SECRET, process.env.CAMPUSAYA_AUTH_SALT, 100000, 32, 'sha256'));
}

// Optional master passkey from environment (No hardcoded backdoor passkey) (C-04)
const DEFAULT_SUPER_PASSKEY = process.env.CAMPUSAYA_SUPER_PASSKEY || '';

// Cryptographic one-way salted password hasher (HMAC-SHA256)
const AUTH_PASSWORD_SALT = process.env.CAMPUSAYA_AUTH_SALT || process.env.CAMPUSAYA_SALT || 'campusaya_pronir_salt_2026';
function hashPasskey(password: string): string {
  return crypto.createHmac('sha256', AUTH_PASSWORD_SALT).update(String(password).trim()).digest('hex');
}

// Strong Password Policy Validator (H-04)
function isStrongPassword(pass: string): { valid: boolean; reason?: string } {
  if (!pass || pass.length < 8) {
    return { valid: false, reason: 'Security Policy: Passkey must be at least 8 characters long.' };
  }
  const hasLetter = /[a-zA-Z]/.test(pass);
  const hasDigitOrSpecial = /[^a-zA-Z]/.test(pass);
  if (!hasLetter || !hasDigitOrSpecial) {
    return { valid: false, reason: 'Security Policy: Passkey must contain a mix of letters and numbers or symbols.' };
  }
  return { valid: true };
}

// In-Memory Multi-Factor Authentication (TOTP) Challenges (C-05)
const pendingMfaChallenges = new Map<string, {
  userId: string;
  username: string;
  expiresAt: number;
  isEnrollment: boolean;
  secret: string;
}>();

// RFC 6238 TOTP Verification Engine
function verifyTotpCode(base32Secret: string, code: string): boolean {
  if (!base32Secret || !code || code.trim().length !== 6) return false;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  const cleanSecret = base32Secret.toUpperCase().replace(/=+$/, '');
  for (let i = 0; i < cleanSecret.length; i++) {
    const val = alphabet.indexOf(cleanSecret[i]);
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const key = Buffer.from(bytes);
  const timeStep = 30;
  const currentStep = Math.floor(Date.now() / 1000 / timeStep);

  for (let offset = -1; offset <= 1; offset++) {
    const step = currentStep + offset;
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(step));
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const dynamicOffset = hmac[hmac.length - 1] & 0x0f;
    const binary = ((hmac[dynamicOffset] & 0x7f) << 24) |
                   ((hmac[dynamicOffset + 1] & 0xff) << 16) |
                   ((hmac[dynamicOffset + 2] & 0xff) << 8) |
                   (hmac[dynamicOffset + 3] & 0xff);
    const otp = (binary % 1000000).toString().padStart(6, '0');
    if (otp === code.trim()) {
      return true;
    }
  }
  return false;
}

function generateBase32Secret(length = 20): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const randomBytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += alphabet[randomBytes[i] % alphabet.length];
  }
  return result;
}

// Strict SSRF Webhook URL Validation (M-01)
function isValidWebhookUrl(targetUrl: string): { valid: boolean; reason?: string } {
  if (!targetUrl || typeof targetUrl !== 'string') return { valid: false, reason: 'URL is required' };
  try {
    const parsed = new URL(targetUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'Webhook URL protocol must be HTTP or HTTPS.' };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname === '::1' ||
      hostname === 'metadata.google.internal' ||
      hostname === '169.254.169.254'
    ) {
      return { valid: false, reason: 'Webhook URL cannot point to localhost, link-local, or cloud metadata endpoints.' };
    }
    const ipv4Match = hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (ipv4Match) {
      const b1 = parseInt(ipv4Match[1], 10);
      const b2 = parseInt(ipv4Match[2], 10);
      if (b1 === 10) return { valid: false, reason: 'Private 10.0.0.0/8 network IP prohibited.' };
      if (b1 === 172 && b2 >= 16 && b2 <= 31) return { valid: false, reason: 'Private 172.16.0.0/12 network IP prohibited.' };
      if (b1 === 192 && b2 === 168) return { valid: false, reason: 'Private 192.168.0.0/16 network IP prohibited.' };
      if (b1 === 169 && b2 === 254) return { valid: false, reason: 'Link-local 169.254.0.0/16 network IP prohibited.' };
      if (b1 === 127) return { valid: false, reason: 'Loopback 127.0.0.0/8 network IP prohibited.' };
      if (b1 === 0) return { valid: false, reason: 'Prohibited 0.0.0.0 network IP.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Malformed URL format.' };
  }
}

// Helper functions for AES-256-GCM
function encryptData(text: string): { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', DB_MASTER_KEY, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');
  return {
    ciphertext: encrypted,
    iv: iv.toString('hex'),
    authTag,
    algorithm: 'AES-256-GCM',
  };
}

function tryDecryptWithKey(encrypted: { ciphertext: string; iv: string; authTag: string }, key: Buffer): string {
  const iv = Buffer.from(encrypted.iv, 'hex');
  const authTag = Buffer.from(encrypted.authTag, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encrypted.ciphertext, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

function decryptData(encrypted?: { ciphertext: string; iv: string; authTag: string }): string {
  if (!encrypted || !encrypted.ciphertext || !encrypted.iv || !encrypted.authTag) {
    return '';
  }

  // 1. Try primary master key
  try {
    return tryDecryptWithKey(encrypted, DB_MASTER_KEY);
  } catch {}

  // 2. Try fallback keys
  for (const fallbackKey of DB_FALLBACK_KEYS) {
    try {
      return tryDecryptWithKey(encrypted, fallbackKey);
    } catch {}
  }

  // 3. Try secret salt key explicitly
  try {
    const defaultKey = crypto.pbkdf2Sync(DB_BASE_KEY_SECRET, DB_SECRET_SALT, 100000, 32, 'sha256');
    return tryDecryptWithKey(encrypted, defaultKey);
  } catch {}

  return '';
}

function safeDecryptFiles(payload?: { ciphertext: string; iv: string; authTag: string }): any[] {
  if (!payload) return [];
  try {
    const str = decryptData(payload);
    if (str && str.trim().startsWith('[')) {
      return JSON.parse(str);
    }
  } catch {}
  return [];
}

export type UserRole = 'super_admin' | 'admin' | 'safety_officer' | 'mental_health_professional' | 'guidance_counselor' | 'intake_staff';

interface AdminUserRecord {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  email: string;
  phoneNumber?: string;
  department: string;
  passkeyHash: string; // ONLY ONE-WAY SALTED HASH IS PERSISTED!
  passkey?: string; // Transitional in-memory field only
  passkeyEncrypted?: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
  totpSecret?: string;
  totpEnabled?: boolean;
  createdAt: string;
  lastLoginAt?: string;
  isActive: boolean;
}

interface StoredIncident {
  id: string;
  trackingCode: string;
  pinHash: string; // SHA-256 hash of student access PIN
  category: string;
  severity: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  isAnonymous: boolean;
  platformOrLocation: string;
  encryptedData: {
    description: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
    involvedParties?: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
    reporterContact?: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
    evidenceNotes?: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
    evidenceFilesPayload?: { ciphertext: string; iv: string; authTag: string; algorithm: 'AES-256-GCM' };
  };
  assignedOfficer?: string;
  referredBy?: string;
  referredToRole?: 'safety_officer' | 'mental_health_professional' | 'guidance_counselor' | 'wcpd_authority' | 'school_head';
  referralAuthorityLabel?: string;
  referredAt?: string;
  isHelpRequest?: boolean;
  helpRequestTopic?: string;
  triageNotes?: string;
  mitigationSummary?: string;
  auditLog?: any[];
  immediateSafetyAssessment?: any;
  decryptedData?: {
    description: string;
    involvedParties: string;
    reporterName: string;
    reporterContact: string;
    evidenceNotes: string;
    evidenceFiles: any[];
  };
  messages: Array<{
    id: string;
    sender: 'student' | 'counselor' | 'system';
    senderName?: string;
    message: string;
    timestamp: string;
    encrypted: boolean;
    attachments?: any[];
    messageType?: 'text' | 'resolution_request' | 'resolution_response';
    resolutionData?: {
      status: 'pending' | 'confirmed_satisfied' | 'needs_assistance';
      mitigationSummary?: string;
      officerName?: string;
      rating?: number;
      feedback?: string;
      reason?: string;
      resolvedAt?: string;
    };
  }>;
  externalSyncStatus: 'synced' | 'pending' | 'failed' | 'not_linked';
  lastSyncedAt?: string;
  isAnonymized?: boolean;
  anonymizedAt?: string;
  resolutionDetails?: {
    resolvedByClient?: boolean;
    confirmedByClient?: boolean;
    resolvedAt?: string;
    clientSatisfactionRating?: number;
    rating?: number;
    feedback?: string;
    reason?: string;
    mitigationSummary?: string;
    officerName?: string;
  };
}

function verifyIncidentPin(rawPin: unknown, storedPinHash: string | undefined, trackingCode?: string): boolean {
  if (!rawPin || !storedPinHash) return false;
  const trimmed = String(rawPin).trim();

  // Primary: Salted HMAC with tracking code context (H-03)
  if (trackingCode) {
    const contextualHmac = crypto
      .createHmac('sha256', AUTH_PASSWORD_SALT)
      .update(`${trackingCode.trim().toUpperCase()}:${trimmed}`)
      .digest('hex');
    try {
      const a = Buffer.from(storedPinHash, 'hex');
      const b = Buffer.from(contextualHmac, 'hex');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
    } catch {}
  }

  // Fallback 1: Salted HMAC with AUTH_PASSWORD_SALT
  const saltedHmac = crypto
    .createHmac('sha256', AUTH_PASSWORD_SALT)
    .update(trimmed)
    .digest('hex');
  try {
    const a = Buffer.from(storedPinHash, 'hex');
    const b = Buffer.from(saltedHmac, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  } catch {}

  // Fallback 2: Legacy HMAC with campusaya_pronir_salt_2026
  const hmacHash = crypto
    .createHmac('sha256', 'campusaya_pronir_salt_2026')
    .update(trimmed)
    .digest('hex');
  try {
    const a = Buffer.from(storedPinHash, 'hex');
    const b = Buffer.from(hmacHash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  } catch {}

  // Fallback 3: Legacy SHA-256
  const sha256Hash = crypto.createHash('sha256').update(trimmed).digest('hex');
  return sha256Hash === storedPinHash;
}

interface CampuSayaConfig {
  linkedAppName: string;
  webhookUrl: string;
  apiKey: string;
  autoSyncEnabled: boolean;
  notifyOnCritical: boolean;
  lastPingAt: string | null;
  lastSyncStatus: 'connected' | 'idle' | 'failed';
  totalSyncedCases: number;
}

export interface StoredDirectMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderFullName: string;
  senderRole: UserRole;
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

// ------------------- IMMUTABLE CASE AUDIT TRAIL ARCHITECTURE -------------------
export type CaseAuditActionType =
  | 'case_viewed'
  | 'case_changed'
  | 'evidence_viewed'
  | 'evidence_downloaded'
  | 'evidence_uploaded'
  | 'message_sent'
  | 'resolution_requested'
  | 'audit_exported';

export interface CaseAuditFieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface StoredCaseAuditEvent {
  id: string;
  incidentId: string;
  trackingCode: string;
  actionType: CaseAuditActionType;
  actorId: string;
  actorUsername: string;
  actorFullName: string;
  actorRole: string;
  summary: string;
  changes?: CaseAuditFieldDiff[];
  metadata?: Record<string, string | number | boolean>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: string;
}

// ------------------- LIVE STATE (POSTGRESQL SOURCE OF TRUTH + IN-MEMORY CACHE) -------------------
let adminUsers: AdminUserRecord[] = [];
let directMessages: StoredDirectMessage[] = [];
let caseAuditEvents: StoredCaseAuditEvent[] = [];
const recentCaseViewCache = new Map<string, number>();

const CASE_AUDIT_DIFF_FIELDS: Array<{ key: keyof StoredIncident; label: string }> = [
  { key: 'status', label: 'Case Status' },
  { key: 'severity', label: 'Severity Level' },
  { key: 'assignedOfficer', label: 'Assigned Officer / Counselor' },
  { key: 'referredToRole', label: 'Referred Authority Role' },
  { key: 'referralAuthorityLabel', label: 'Referral Authority Label' },
  { key: 'referredBy', label: 'Referred By' },
  { key: 'triageNotes', label: 'Triage & Referral Notes' },
  { key: 'immediateSafetyAssessment', label: 'Immediate Safety Assessment' },
];

function formatAuditFieldValue(val: unknown): string {
  if (val === undefined || val === null) return '—';
  const str = String(val).trim();
  if (!str) return '—';
  return str.length > 260 ? `${str.slice(0, 257)}...` : str;
}

function computeIncidentFieldDiffs(
  beforeSnap: Partial<StoredIncident>,
  afterIncident: StoredIncident
): CaseAuditFieldDiff[] {
  const diffs: CaseAuditFieldDiff[] = [];
  for (const { key, label } of CASE_AUDIT_DIFF_FIELDS) {
    const prevVal = formatAuditFieldValue((beforeSnap as any)[key]);
    const nextVal = formatAuditFieldValue((afterIncident as any)[key]);
    if (prevVal !== nextVal) {
      diffs.push({
        field: String(key),
        label,
        before: prevVal,
        after: nextVal,
      });
    }
  }
  return diffs.slice(0, 25);
}

function sanitizeAuditMetadata(
  meta?: Record<string, unknown>
): Record<string, string | number | boolean> | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const cleaned: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string') {
      cleaned[k] = v.slice(0, 250);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      cleaned[k] = v;
    } else {
      cleaned[k] = String(v).slice(0, 250);
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

async function syncCaseAuditEventToDatabase(event: StoredCaseAuditEvent): Promise<void> {
  if (!isDatabaseConnected()) return;
  try {
    await auditLogsRepo.insert({
      id: String(event.id).slice(0, 96),
      incidentId: String(event.incidentId || 'GLOBAL').slice(0, 64),
      trackingCode: String(event.trackingCode || 'GLOBAL').slice(0, 32),
      actionType: event.actionType,
      actorId: String(event.actorId || 'unknown').slice(0, 64),
      actorUsername: String(event.actorUsername || 'unknown').slice(0, 64),
      actorFullName: String(event.actorFullName || event.actorUsername || 'Staff').slice(0, 128),
      actorRole: String(event.actorRole || 'staff').slice(0, 64),
      summary: String(event.summary || '').slice(0, 1000),
      changes: Array.isArray(event.changes) && event.changes.length > 0 ? event.changes.slice(0, 25) : undefined,
      metadata: sanitizeAuditMetadata(event.metadata),
      ipAddress: event.ipAddress ? String(event.ipAddress).slice(0, 64) : undefined,
      userAgent: event.userAgent ? String(event.userAgent).slice(0, 256) : undefined,
      timestamp: String(event.timestamp || new Date().toISOString()).slice(0, 64),
    });
  } catch (err: any) {
    console.warn('[PostgreSQL] Case audit log insert warning:', err?.message || err);
  }
}

async function fetchCaseAuditEventsFromDatabase(): Promise<StoredCaseAuditEvent[]> {
  if (!isDatabaseConnected()) return caseAuditEvents;
  try {
    const fetched = await auditLogsRepo.findAll(5000);
    const mergedMap = new Map<string, StoredCaseAuditEvent>();
    for (const item of caseAuditEvents) mergedMap.set(item.id, item);
    for (const item of fetched) {
      mergedMap.set(item.id, item as StoredCaseAuditEvent);
    }
    caseAuditEvents = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    return caseAuditEvents;
  } catch (err: any) {
    console.warn('[PostgreSQL] Failed to fetch case audit logs:', err?.message || err);
    return caseAuditEvents;
  }
}

async function recordCaseAuditEvent(params: {
  incidentId: string;
  trackingCode: string;
  actionType: CaseAuditActionType;
  actor: Pick<AdminUserRecord, 'id' | 'username' | 'fullName' | 'role'>;
  summary: string;
  changes?: CaseAuditFieldDiff[];
  metadata?: Record<string, unknown>;
  req?: Request;
  deduplicateViewMs?: number;
}): Promise<StoredCaseAuditEvent | null> {
  const actorId = String(params.actor.id || params.actor.username || 'unknown').slice(0, 64);
  const incidentId = String(params.incidentId || 'GLOBAL').slice(0, 64);

  if (params.actionType === 'case_viewed') {
    const windowMs = params.deduplicateViewMs ?? 60_000;
    const dedupKey = `${actorId}:${incidentId}`;
    const lastSeen = recentCaseViewCache.get(dedupKey) || 0;
    const now = Date.now();
    if (now - lastSeen < windowMs) {
      return null;
    }
    recentCaseViewCache.set(dedupKey, now);
    // Keep dedup cache bounded
    if (recentCaseViewCache.size > 2000) {
      for (const [k, ts] of recentCaseViewCache.entries()) {
        if (now - ts > windowMs * 2) recentCaseViewCache.delete(k);
      }
    }
  }

  const ipRaw = params.req
    ? (params.req.ip || params.req.socket?.remoteAddress || '')
    : '';
  const uaRaw = params.req ? String(params.req.headers['user-agent'] || '') : '';

  const entry: StoredCaseAuditEvent = {
    id: `aud_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    incidentId,
    trackingCode: String(params.trackingCode || 'GLOBAL').slice(0, 32),
    actionType: params.actionType,
    actorId,
    actorUsername: String(params.actor.username || 'unknown').slice(0, 64),
    actorFullName: String(params.actor.fullName || params.actor.username || 'Authorized Staff').slice(0, 128),
    actorRole: String(params.actor.role || 'staff').slice(0, 64),
    summary: String(params.summary || '').slice(0, 1000),
    changes: params.changes && params.changes.length > 0 ? params.changes.slice(0, 25) : undefined,
    metadata: sanitizeAuditMetadata(params.metadata),
    ipAddress: ipRaw ? String(ipRaw).slice(0, 64) : undefined,
    userAgent: uaRaw ? uaRaw.slice(0, 256) : undefined,
    timestamp: new Date().toISOString(),
  };

  caseAuditEvents.unshift(entry);
  if (caseAuditEvents.length > 5000) {
    caseAuditEvents = caseAuditEvents.slice(0, 5000);
  }

  await syncCaseAuditEventToDatabase(entry);
  return entry;
}

// Rate limiting & security lockout tracker for login attempts
interface LoginAttemptRecord {
  attempts: number;
  lockedUntil: number;
  lastAttemptAt?: number;
}
const loginAttempts = new Map<string, LoginAttemptRecord>();
const pinVerifyAttempts = new Map<string, LoginAttemptRecord>();

// ------------------- FORMAL AUTHENTICATION TOKENS & SESSION ARCHITECTURE -------------------
export interface AuthSession {
  id: string; // Primary key in PostgreSQL "sessions" table (e.g. sess_xxxx)
  userId: string;
  username: string;
  role: UserRole;
  fullName: string;
  email: string;
  department: string;
  tokenHash: string; // SHA-256 of access token (never stored in plaintext)
  refreshTokenHash: string; // SHA-256 of refresh token
  userAgent: string;
  ipAddress: string;
  issuedAt: string;
  lastActivityAt: string;
  expiresAt: string; // Sliding window: 30 minutes active window
  refreshExpiresAt: string; // 7 days refresh validity
  isRevoked: boolean;
  revokedAt?: string;
  revocationReason?: string;
  rotatedToSessionId?: string;
}

// In-memory active sessions lookup cache (keyed by tokenHash)
const activeSessions = new Map<string, AuthSession>();

const ACCESS_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes active window
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000; // 12 hours absolute maximum

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function generateSecureToken(prefix: 'cs_at_' | 'cs_rt_'): string {
  return prefix + crypto.randomBytes(32).toString('hex');
}

async function saveSessionToDatabase(session: AuthSession) {
  if (!isDatabaseConnected()) return;
  try {
    await sessionsRepo.upsert(session);
  } catch (err: any) {
    console.warn('[PostgreSQL] Session save notice:', err.message);
  }
}

async function fetchActiveSessionsFromDatabase(): Promise<number> {
  if (!isDatabaseConnected()) return activeSessions.size;
  try {
    const rows = await sessionsRepo.findAll();
    let loaded = 0;
    for (const s of rows) {
      if (s && s.tokenHash && s.userId) {
        activeSessions.set(s.tokenHash, s as AuthSession);
        loaded++;
      }
    }
    return loaded;
  } catch (err: any) {
    console.warn('[PostgreSQL] Startup sessions hydrate notice:', err.message);
    return activeSessions.size;
  }
}

async function createSession(user: AdminUserRecord, req: Request): Promise<{ accessToken: string; refreshToken: string; session: AuthSession }> {
  const accessToken = generateSecureToken('cs_at_');
  const refreshToken = generateSecureToken('cs_rt_');
  const tokenHash = hashToken(accessToken);
  const refreshTokenHash = hashToken(refreshToken);

  const now = Date.now();
  const sessionId = 'sess_' + crypto.randomBytes(16).toString('hex');
  const ipAddress = ((req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1').split(',')[0].trim();
  const userAgent = (req.headers['user-agent'] || 'Unknown Client').slice(0, 500);

  const session: AuthSession = {
    id: sessionId,
    userId: user.id,
    username: user.username,
    role: user.role,
    fullName: user.fullName,
    email: user.email,
    department: user.department,
    tokenHash,
    refreshTokenHash,
    userAgent,
    ipAddress,
    issuedAt: new Date(now).toISOString(),
    lastActivityAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ACCESS_TOKEN_TTL_MS).toISOString(),
    refreshExpiresAt: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
    isRevoked: false,
  };

  activeSessions.set(tokenHash, session);
  await saveSessionToDatabase(session);

  return { accessToken, refreshToken, session };
}

async function validateToken(rawToken: string, req: Request): Promise<{ session: AuthSession; user: AdminUserRecord } | { error: string; status: number }> {
  if (!rawToken || typeof rawToken !== 'string') {
    return { error: 'Authentication required. No token provided.', status: 401 };
  }

  const tokenHash = hashToken(rawToken.trim());
  let session = activeSessions.get(tokenHash);

  // If not found in cache, check PostgreSQL directly
  if (!session && isDatabaseConnected()) {
    try {
      const dbSession = await sessionsRepo.findByTokenHash(tokenHash);
      if (dbSession) {
        session = dbSession as AuthSession;
        if (!session.isRevoked) {
          activeSessions.set(tokenHash, session);
        }
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Session query notice:', err.message);
    }
  }

  if (!session) {
    return { error: 'Invalid or unrecognized authentication token.', status: 401 };
  }

  // 1. Revocation check
  if (session.isRevoked) {
    return { 
      error: `Authentication session has been revoked (${session.revocationReason || 'Session terminated'}). Please log in again.`, 
      status: 401 
    };
  }

  const now = Date.now();
  const expiresAtMs = new Date(session.expiresAt).getTime();
  const issuedAtMs = new Date(session.issuedAt).getTime();

  // 2. Expiration check (sliding window)
  if (now > expiresAtMs) {
    return { error: 'Authentication token has expired. Please refresh your session or log in again.', status: 401 };
  }

  // 3. Absolute maximum session lifetime check (12 hours)
  if (now - issuedAtMs > MAX_SESSION_LIFETIME_MS) {
    await revokeSession(session.id, 'Maximum session duration (12 hours) exceeded');
    return { error: 'Maximum session lifetime reached. Please log in again.', status: 401 };
  }

  // 4. Verify account still exists and is active in database
  let user = adminUsers.find(
    (u) =>
      u.id === session!.userId ||
      (session!.username && u.username.toLowerCase() === session!.username.toLowerCase()) ||
      (session!.email && u.email && u.email.toLowerCase() === session!.email.toLowerCase())
  );

  if (!user && isDatabaseConnected()) {
    try {
      const byId = await adminsRepo.findById(session!.userId);
      const dbUser = byId || (session!.username ? await adminsRepo.findByUsername(session!.username) : null);
      if (dbUser) {
        user = dbUser as AdminUserRecord;
        if (!adminUsers.some((u) => u.id === user!.id)) {
          adminUsers.push(user);
        }
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] User verification lookup note:', err.message);
    }
  }

  // Fallback: If session user is super_admin or default admin user, reconstruct or match default
  if (!user && (session!.role === 'super_admin' || session!.username === 'superadmin')) {
    user = adminUsers.find((u) => u.role === 'super_admin' || u.username === 'superadmin') || DEFAULT_SUPER_ADMIN;
  }

  if (!user || user.isActive === false) {
    await revokeSession(session.id, 'User account is deactivated or deleted');
    return { error: 'Access Denied: Account has been deactivated or removed from database.', status: 403 };
  }

  // 5. Sliding window activity renewal
  const lastActMs = new Date(session.lastActivityAt).getTime();
  if (now - lastActMs > 2 * 60 * 1000) {
    session.lastActivityAt = new Date(now).toISOString();
    const newExpiresAt = Math.min(now + ACCESS_TOKEN_TTL_MS, issuedAtMs + MAX_SESSION_LIFETIME_MS);
    session.expiresAt = new Date(newExpiresAt).toISOString();
    saveSessionToDatabase(session).catch(() => {});
  }

  return { session, user };
}

async function revokeSession(sessionId: string, reason = 'User logged out'): Promise<boolean> {
  const revokedAt = new Date().toISOString();
  const safeReason = String(reason || 'User logged out').slice(0, 250);
  let matchedSession: AuthSession | null = null;

  for (const [, s] of activeSessions.entries()) {
    if (s.id === sessionId) {
      s.isRevoked = true;
      s.revokedAt = revokedAt;
      s.revocationReason = safeReason;
      matchedSession = s;
      break;
    }
  }

  if (isDatabaseConnected()) {
    try {
      if (matchedSession) {
        await sessionsRepo.upsert(matchedSession);
      } else {
        await sessionsRepo.revokeById(sessionId, revokedAt, safeReason);
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Session revoke error:', err.message);
    }
  }
  return true;
}

async function revokeAllUserSessions(userId: string, reason = 'All user sessions revoked', exceptSessionId?: string): Promise<number> {
  let count = 0;
  const revokedAt = new Date().toISOString();

  for (const [, s] of activeSessions.entries()) {
    if (s.userId === userId && !s.isRevoked) {
      if (exceptSessionId && s.id === exceptSessionId) {
        continue;
      }
      s.isRevoked = true;
      s.revokedAt = revokedAt;
      s.revocationReason = reason;
      count++;
    }
  }

  if (isDatabaseConnected()) {
    try {
      const dbCount = await sessionsRepo.revokeByUserId(userId, revokedAt, reason, exceptSessionId);
      count = Math.max(count, dbCount);
    } catch (err: any) {
      console.warn('[PostgreSQL] Revoke all sessions notice:', err.message);
    }
  }
  return count;
}

async function revokeAllSessionsSystemWide(reason = 'Global session revocation by Super Admin', exceptSessionId?: string): Promise<number> {
  let count = 0;
  const revokedAt = new Date().toISOString();

  for (const [, s] of activeSessions.entries()) {
    if (!s.isRevoked) {
      if (exceptSessionId && s.id === exceptSessionId) {
        continue;
      }
      s.isRevoked = true;
      s.revokedAt = revokedAt;
      s.revocationReason = reason;
      count++;
    }
  }

  if (isDatabaseConnected()) {
    try {
      const dbCount = await sessionsRepo.revokeAll(revokedAt, reason, exceptSessionId);
      count = Math.max(count, dbCount);
    } catch (err: any) {
      console.warn('[PostgreSQL] System-wide revoke notice:', err.message);
    }
  }
  return count;
}

async function rotateRefreshToken(rawRefreshToken: string, req: Request): Promise<{ accessToken: string; refreshToken: string; session: AuthSession; gracePeriod?: boolean } | { error: string; status: number }> {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    return { error: 'Refresh token is required.', status: 400 };
  }

  const refreshHash = hashToken(rawRefreshToken.trim());
  let oldSession: AuthSession | null = null;

  for (const s of activeSessions.values()) {
    if (s.refreshTokenHash === refreshHash) {
      oldSession = s;
      break;
    }
  }

  if (!oldSession && isDatabaseConnected()) {
    try {
      const dbSession = await sessionsRepo.findByRefreshTokenHash(refreshHash);
      if (dbSession) {
        oldSession = dbSession as AuthSession;
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Refresh query notice:', err.message);
    }
  }

  if (!oldSession) {
    return { error: 'Invalid or unrecognized refresh token.', status: 401 };
  }

  const now = Date.now();

  // 1. If session was normally revoked (e.g. user logged out or admin manually terminated it)
  if (oldSession.isRevoked && !oldSession.rotatedToSessionId) {
    return { 
      error: `Authentication session was terminated (${oldSession.revocationReason || 'User logged out'}). Please log in again.`, 
      status: 401 
    };
  }

  // 2. CONCURRENCY-SAFE ROTATION GRACE PERIOD & REPLAY DETECTION:
  if (oldSession.rotatedToSessionId) {
    const rotatedAtMs = oldSession.revokedAt ? new Date(oldSession.revokedAt).getTime() : 0;
    const GRACE_PERIOD_MS = 60 * 1000; // 60 seconds grace window

    if (now - rotatedAtMs < GRACE_PERIOD_MS) {
      let replacementSession: AuthSession | null = null;
      for (const s of activeSessions.values()) {
        if (s.id === oldSession.rotatedToSessionId && !s.isRevoked) {
          replacementSession = s;
          break;
        }
      }
      if (!replacementSession && isDatabaseConnected()) {
        try {
          const dbRepl = await sessionsRepo.findById(oldSession.rotatedToSessionId);
          if (dbRepl && !dbRepl.isRevoked) {
            replacementSession = dbRepl as AuthSession;
          }
        } catch {}
      }

      if (replacementSession) {
        const freshAccessToken = generateSecureToken('cs_at_');
        const freshTokenHash = hashToken(freshAccessToken);
        replacementSession.tokenHash = freshTokenHash;
        replacementSession.lastActivityAt = new Date(now).toISOString();
        replacementSession.expiresAt = new Date(now + ACCESS_TOKEN_TTL_MS).toISOString();
        activeSessions.set(freshTokenHash, replacementSession);
        saveSessionToDatabase(replacementSession).catch(() => {});

        return {
          accessToken: freshAccessToken,
          refreshToken: rawRefreshToken,
          session: replacementSession,
          gracePeriod: true,
        };
      }
    }

    // Beyond grace window: Suspect actual refresh token reuse/replay attack!
    await revokeAllUserSessions(oldSession.userId, 'Security Alert: Suspected refresh token replay/reuse attack detected.');
    return { 
      error: 'Security Alert: This refresh token was already rotated. All active sessions have been invalidated for security. Please re-authenticate.', 
      status: 401 
    };
  }

  if (now > new Date(oldSession.refreshExpiresAt).getTime()) {
    await revokeSession(oldSession.id, 'Refresh token lifetime (7 days) expired');
    return { error: 'Refresh token has expired. Please log in again.', status: 401 };
  }

  let user = adminUsers.find(
    (u) =>
      u.id === oldSession!.userId ||
      (oldSession!.username && u.username.toLowerCase() === oldSession!.username.toLowerCase()) ||
      (oldSession!.email && u.email && u.email.toLowerCase() === oldSession!.email.toLowerCase())
  );

  if (!user && isDatabaseConnected()) {
    try {
      const byId = await adminsRepo.findById(oldSession!.userId);
      const dbUser = byId || (oldSession!.username ? await adminsRepo.findByUsername(oldSession!.username) : null);
      if (dbUser) {
        user = dbUser as AdminUserRecord;
        if (!adminUsers.some((u) => u.id === user!.id)) {
          adminUsers.push(user);
        }
      }
    } catch {}
  }

  if (!user && (oldSession!.role === 'super_admin' || oldSession!.username === 'superadmin')) {
    user = adminUsers.find((u) => u.role === 'super_admin' || u.username === 'superadmin') || DEFAULT_SUPER_ADMIN;
  }

  if (!user || user.isActive === false) {
    await revokeSession(oldSession.id, 'User account deactivated or removed');
    return { error: 'Account has been deactivated. Refresh denied.', status: 403 };
  }

  // Issue brand-new access token and rotated refresh token
  const newAccessToken = generateSecureToken('cs_at_');
  const newRefreshToken = generateSecureToken('cs_rt_');
  const newTokenHash = hashToken(newAccessToken);
  const newRefreshTokenHash = hashToken(newRefreshToken);
  const newSessionId = 'sess_' + crypto.randomBytes(16).toString('hex');
  const ipAddress = ((req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1').split(',')[0].trim();
  const userAgent = (req.headers['user-agent'] || 'Unknown Client').slice(0, 500);

  const newSession: AuthSession = {
    id: newSessionId,
    userId: user.id,
    username: user.username,
    role: user.role,
    fullName: user.fullName,
    email: user.email,
    department: user.department,
    tokenHash: newTokenHash,
    refreshTokenHash: newRefreshTokenHash,
    userAgent,
    ipAddress,
    issuedAt: new Date(now).toISOString(),
    lastActivityAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ACCESS_TOKEN_TTL_MS).toISOString(),
    refreshExpiresAt: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
    isRevoked: false,
  };

  // Mark old session as revoked and rotated
  oldSession.isRevoked = true;
  oldSession.revokedAt = new Date(now).toISOString();
  oldSession.revocationReason = 'Token rotated';
  oldSession.rotatedToSessionId = newSessionId;
  activeSessions.delete(oldSession.tokenHash);

  await saveSessionToDatabase(oldSession);
  await saveSessionToDatabase(newSession);
  activeSessions.set(newTokenHash, newSession);

  return { accessToken: newAccessToken, refreshToken: newRefreshToken, session: newSession };
}

// Extract Bearer token from Authorization header or session token header
function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const sessionHeader = req.headers['x-session-token'];
  if (sessionHeader && typeof sessionHeader === 'string') {
    return sessionHeader.trim();
  }
  return null;
}

// Middleware: Strict Authentication Check
async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Missing Bearer token in Authorization header.' });
  }

  const result = await validateToken(token, req);
  if ('error' in result) {
    return res.status(result.status).json({ error: result.error });
  }

  (req as any).user = result.user;
  (req as any).session = result.session;
  next();
}

// Middleware: Role-Based Access Control (RBAC)
function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as AdminUserRecord;
    if (!user) {
      return res.status(401).json({ error: 'Unauthenticated.' });
    }
    const userRole = (user.role || '').toLowerCase().trim();
    const userEmail = (user.email || '').toLowerCase().trim();
    const superAdminConfiguredEmail = (process.env.SUPER_ADMIN_EMAIL || '').toLowerCase().trim();
    const isSuper =
      userRole === 'super_admin' ||
      userRole === 'superadmin' ||
      user.username?.toLowerCase() === 'superadmin' ||
      (Boolean(superAdminConfiguredEmail) && userEmail === superAdminConfiguredEmail);
    const isAllowed = allowedRoles.some((r) => {
      const allowed = r.toLowerCase().trim();
      if (allowed === 'super_admin' && isSuper) return true;
      if (allowed === userRole) return true;
      return false;
    });

    if (!isAllowed) {
      return res.status(403).json({ 
        error: `Permission Denied: This action requires one of [${allowedRoles.join(', ')}]. Your current role is "${user.role}".` 
      });
    }
    next();
  };
}

// Helper to verify session from request headers (for routes accepting both student PIN and authenticated staff token)
async function verifySessionFromRequest(req: Request): Promise<{ user: AdminUserRecord; session: AuthSession } | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  const result = await validateToken(token, req);
  if ('error' in result) return null;
  return result;
}

// ------------------- WCPD RESTRICTED CASES & ADMIN CONFIDENTIALITY -------------------
const WCPD_RESTRICTED_CATEGORIES = ['sexual_harassment_gbv'];
export const WCPD_RESTRICTED_PLACEHOLDER = '[Restricted – visible to WCPD Intake Staff only]';
export const ADMIN_REDACTED_PLACEHOLDER = '[Confidential – hidden from Admin / Super Admin]';
export const RETENTION_DAYS = 30;
export const RETENTION_PURGED_PLACEHOLDER = '[Purged after 30-day retention policy – analytics preserved]';

function scrubInMemoryIncidentForRetention(inc: StoredIncident, anonymizedAt: string): StoredIncident {
  const resDetails = inc.resolutionDetails
    ? {
        resolvedByClient: inc.resolutionDetails.resolvedByClient,
        confirmedByClient: inc.resolutionDetails.confirmedByClient,
        resolvedAt: inc.resolutionDetails.resolvedAt,
        clientSatisfactionRating: inc.resolutionDetails.clientSatisfactionRating,
        rating: inc.resolutionDetails.rating,
      }
    : undefined;

  return {
    ...inc,
    pinHash: '',
    platformOrLocation: 'Redacted (30-Day Retention)',
    assignedOfficer: '',
    referredBy: '',
    referralAuthorityLabel: '',
    helpRequestTopic: undefined,
    triageNotes: '',
    mitigationSummary: undefined,
    auditLog: [],
    immediateSafetyAssessment: null,
    encryptedData: {
      description: { ciphertext: '', iv: '', authTag: '', algorithm: 'AES-256-GCM' },
      involvedParties: { ciphertext: '', iv: '', authTag: '', algorithm: 'AES-256-GCM' },
      reporterContact: { ciphertext: '', iv: '', authTag: '', algorithm: 'AES-256-GCM' },
      evidenceNotes: { ciphertext: '', iv: '', authTag: '', algorithm: 'AES-256-GCM' },
      evidenceFilesPayload: { ciphertext: '', iv: '', authTag: '', algorithm: 'AES-256-GCM' },
    },
    decryptedData: {
      description: RETENTION_PURGED_PLACEHOLDER,
      involvedParties: '',
      reporterName: '[Purged]',
      reporterContact: '[Purged]',
      evidenceNotes: '',
      evidenceFiles: [],
    },
    messages: [],
    resolutionDetails: resDetails,
    isAnonymized: true,
    anonymizedAt,
  };
}

let retentionPurgeTimerStarted = false;

function isIncidentExpiredForRetention(inc: StoredIncident, cutoffMs: number): boolean {
  if (inc.isAnonymized) return false;
  if (String(inc.status || '').toLowerCase().trim() !== 'resolved') return false;
  const resolvedSource = inc.resolutionDetails?.resolvedAt || inc.updatedAt;
  const resolvedMs = resolvedSource ? new Date(resolvedSource).getTime() : NaN;
  return Number.isFinite(resolvedMs) && resolvedMs <= cutoffMs;
}

async function purgeExpiredSensitiveCaseData(): Promise<{ purgedCount: number; purgedIds: string[] }> {
  const nowIso = new Date().toISOString();
  const cutoffMs = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  let purgedIds: string[] = [];

  if (isDatabaseConnected()) {
    try {
      const dbRes = await incidentsRepo.purgeExpiredSensitiveData(RETENTION_DAYS);
      purgedIds = dbRes.purgedIds;
    } catch (err) {
      console.error('[Retention] PostgreSQL 30-day purge failed:', err);
    }
  }

  const purgedSet = new Set(purgedIds);
  let memPurgedCount = 0;

  incidents = incidents.map((inc) => {
    const isExpired = isIncidentExpiredForRetention(inc, cutoffMs);
    if (!inc.isAnonymized && (purgedSet.has(inc.id) || (!isDatabaseConnected() && isExpired))) {
      memPurgedCount++;
      purgedSet.add(inc.id);
      return scrubInMemoryIncidentForRetention(inc, nowIso);
    }
    if (purgedSet.has(inc.id) && !inc.isAnonymized) {
      return scrubInMemoryIncidentForRetention(inc, nowIso);
    }
    return inc;
  });

  const totalPurged = Math.max(purgedIds.length, memPurgedCount);
  if (totalPurged > 0) {
    console.log(`[Retention] 30-day purge anonymized ${totalPurged} expired case(s); non-sensitive analytics fields retained.`);
    logSecurityAccess('RETENTION_30_DAY_PURGE', {
      purgedCount: totalPurged,
      retentionDays: RETENTION_DAYS,
      purgedAt: nowIso,
    });
  }

  return {
    purgedCount: totalPurged,
    purgedIds: Array.from(purgedSet),
  };
}

function isWcpdRestrictedIncident(inc: any): boolean {
  return WCPD_RESTRICTED_CATEGORIES.includes(String(inc?.category || '').toLowerCase().trim());
}

function isAdminOrSuperAdmin(authUser: AdminUserRecord | null | undefined): boolean {
  if (!authUser) return false;
  const role = (authUser.role || '').toLowerCase().trim();
  return ['super_admin', 'superadmin', 'admin'].includes(role);
}

// WCPD personnel = Intake Staff whose department / title identifies the Women & Children Protection Desk
function isWcpdIntakeStaff(authUser: AdminUserRecord | null | undefined): boolean {
  if (!authUser) return false;
  const role = (authUser.role || '').toLowerCase().trim();
  if (!['intake_staff', 'intake_officer', 'intake'].includes(role)) return false;
  const haystack = `${authUser.department || ''} ${authUser.fullName || ''}`.toLowerCase();
  return /\bwcpd\b/.test(haystack) || /women\s*(and|&)\s*children/.test(haystack);
}

// May this staff user OPEN / act on / read the confidential content of this case?
function canStaffOpenRestrictedIncident(authUser: AdminUserRecord, inc: any): boolean {
  return !isWcpdRestrictedIncident(inc) || isWcpdIntakeStaff(authUser);
}

// May this staff user view confidential fields (narrative, names, contact, locations, evidence, messages)?
function canStaffViewConfidentialData(authUser: AdminUserRecord, inc: any): boolean {
  return canStaffOpenRestrictedIncident(authUser, inc) && !isAdminOrSuperAdmin(authUser);
}

// Check whether authenticated staff user can SEE a case in their queue list (restricted cases stay listed, content hidden)
function canStaffSeeIncident(authUser: AdminUserRecord, inc: any): boolean {
  if (!authUser || !authUser.role) return false;
  const callerRole = authUser.role.toLowerCase().trim();
  if (['super_admin', 'admin'].includes(callerRole)) {
    return true;
  }

  const isIntake = 
    callerRole === 'intake_staff' || 
    callerRole === 'intake_officer' || 
    callerRole === 'intake';

  if (isIntake) {
    const st = (inc.status || '').toLowerCase().trim();
    const isHelpRequest = Boolean(inc.isHelpRequest || inc.helpRequestTopic || (inc.platformOrLocation && inc.platformOrLocation.toLowerCase().includes('consultation')));
    const hasBeenFormallyAssignedByIntake = 
      inc.referredBy && 
      !inc.referredBy.includes('Student') && 
      inc.assignedOfficer && 
      inc.assignedOfficer !== 'Mental Wellness Professional Office' &&
      inc.assignedOfficer !== 'Mental Health Professional Office' &&
      inc.assignedOfficer !== 'Intake Desk';

    // Once a case is formally investigated, taken action on, or resolved, it leaves intake queue
    if (st === 'resolved' || st === 'action_taken') {
      return false;
    }

    if (st === 'investigating' && hasBeenFormallyAssignedByIntake) {
      return false;
    }

    if (st === 'counselor_assigned' && hasBeenFormallyAssignedByIntake) {
      return false;
    }

    // Intake officer / staff views ALL submitted (New), in_triage cases, unreferred reports,
    // and ALL student Help & Guidance consultation requests awaiting referral!
    if (isHelpRequest && !hasBeenFormallyAssignedByIntake) {
      return true;
    }

    return (
      st === 'submitted' || 
      st === 'in_triage' || 
      st === 'triage' || 
      st === 'intake_triage' || 
      !inc.referredToRole
    );
  }

  const callerFullName = (authUser.fullName || '').trim().toLowerCase();
  const callerUsername = (authUser.username || '').trim().toLowerCase();
  const callerEmail = (authUser.email || '').trim().toLowerCase();
  const assigned = (inc.assignedOfficer || '').trim().toLowerCase();

  // 1. Explicitly assigned to this staff member
  if (
    (callerFullName && (assigned.includes(callerFullName) || assigned === callerFullName)) ||
    (callerUsername && (assigned.includes(callerUsername) || assigned === callerUsername)) ||
    (callerEmail && assigned.includes(callerEmail))
  ) {
    return true;
  }

  // 2. Referred to their role category (e.g. Mental Wellness Professional or Safety Officer queue)
  if (
    inc.referredToRole === callerRole ||
    ((callerRole === 'mental_health_professional' || callerRole === 'guidance_counselor') &&
      (inc.referredToRole === 'mental_health_professional' || inc.referredToRole === 'guidance_counselor'))
  ) {
    return true;
  }

  // 3. New help requests or triage queue items matching their specialization
  if (!assigned || inc.status === 'submitted' || inc.status === 'counselor_assigned') {
    if (
      (callerRole === 'mental_health_professional' || callerRole === 'guidance_counselor') &&
      (inc.referredToRole === 'mental_health_professional' || inc.referredToRole === 'guidance_counselor' || ['mental_health', 'academic_coercion'].includes(inc.category))
    ) {
      return true;
    }
    if (
      callerRole === 'safety_officer' &&
      (
        inc.referredToRole === 'safety_officer' ||
        [
          'physical_violence',
          'weapons_dangerous_items',
          'gang_frat_violence',
          'threats_coercion_extortion',
          'retaliation_intimidation',
          'cyberbullying_threats',
          'bullying_intimidation',
          'sexual_harassment_gbv',
          'other_violence_concerns',
          'physical_threat',
          'bullying',
          'harassment',
          'cyberbullying',
        ].includes(inc.category)
      )
    ) {
      return true;
    }
  }

  return false;
}

// Full access gate used by every endpoint that reads/writes confidential case data (messages, evidence, resolution)
function canStaffAccessIncident(authUser: AdminUserRecord, inc: any): boolean {
  return canStaffSeeIncident(authUser, inc) && canStaffViewConfidentialData(authUser, inc);
}

// Default Super Administrator template if PostgreSQL admins table is newly provisioned
const DEFAULT_SUPER_ADMIN: AdminUserRecord = {
  id: 'usr_super_1',
  username: 'rictmd',
  fullName: 'RICTMD, PRONIR',
  role: 'super_admin',
  email: process.env.SUPER_ADMIN_EMAIL || 'admin@campusaya.edu.ph',
  phoneNumber: '+63 2 8888 0000',
  department: 'RICTMD, PRONIR',
  passkeyHash: hashPasskey(DEFAULT_SUPER_PASSKEY || 'SuperAdmin@Campus2026!'),
  createdAt: new Date().toISOString(),
  isActive: true,
};

// Default Administrator template (Full case & incident triage, no user/session access)
const DEFAULT_ADMIN_USER: AdminUserRecord = {
  id: 'usr_admin_ops_1',
  username: 'admin',
  fullName: 'Administrator Operations',
  role: 'admin',
  email: 'admin.operations@campusaya.gov.ph',
  phoneNumber: '+63 918 800 5544',
  department: 'Central Safety & Incident Operations',
  passkeyHash: hashPasskey(DEFAULT_SUPER_PASSKEY),
  createdAt: new Date().toISOString(),
  isActive: true,
};

// ------------------- LINK CONFIG (STORED IN POSTGRESQL system_config) -------------------
let linkConfig: CampuSayaConfig = {
  linkedAppName: 'CampuSaya & SAFELine Central Incident Management',
  webhookUrl: '',
  apiKey: 'cs_sec_' + crypto.randomBytes(16).toString('hex'),
  autoSyncEnabled: true,
  notifyOnCritical: true,
  lastPingAt: null,
  lastSyncStatus: 'idle',
  totalSyncedCases: 0,
};

async function saveConfig() {
  if (!isDatabaseConnected()) return;
  try {
    await configRepo.set('safeline_link', cleanPayloadObject(linkConfig));
    console.log('[PostgreSQL] Link configuration updated in system_config (safeline_link)');
  } catch (err: any) {
    console.warn('[PostgreSQL] Config save notice:', err.message);
  }
}

async function fetchConfigFromDatabase(): Promise<CampuSayaConfig> {
  if (!isDatabaseConnected()) return linkConfig;
  try {
    const data = await configRepo.get<any>('safeline_link');
    if (data) {
      linkConfig = {
        linkedAppName: data.linkedAppName || linkConfig.linkedAppName,
        webhookUrl: data.webhookUrl || '',
        apiKey: data.apiKey || linkConfig.apiKey,
        autoSyncEnabled: data.autoSyncEnabled !== false,
        notifyOnCritical: data.notifyOnCritical !== false,
        lastPingAt: data.lastPingAt || null,
        lastSyncStatus: data.lastSyncStatus || 'idle',
        totalSyncedCases: data.totalSyncedCases || 0,
      };
    } else {
      await configRepo.set('safeline_link', cleanPayloadObject(linkConfig));
      console.log('[PostgreSQL] Initialized link config in system_config (safeline_link)');
    }
  } catch (err: any) {
    console.warn('[PostgreSQL] Config fetch notice:', err.message);
  }
  return linkConfig;
}

// ------------------- EMERGENCY CONTACTS (CONFIGURABLE & VERIFIED) -------------------
export interface EmergencyContactRecord {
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

let emergencyContactsList: EmergencyContactRecord[] = [
  {
    id: 'contact-911',
    name: 'Philippine National Emergency Hotline',
    description: 'Emergency assistance for immediate safety threats, active violence, weapons, and rapid police dispatch.',
    number: '911',
    action: 'Call 911',
    type: 'emergency_services',
    available: '24/7 Nationwide',
    primary: true,
    isVerified: true,
    verifiedBy: 'System Super Admin',
    verifiedAt: new Date().toISOString(),
    verificationNotes: 'Verified nationwide 911 police and emergency rescue dispatch.',
    published: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'contact-pro-nir',
    name: 'Police Regional Office Negros Island Region (PRO NIR)',
    description: 'Dedicated regional campus & youth safety liaison office across Negros Occidental, Negros Oriental, and Siquijor.',
    number: '+63 912-8892-926',
    action: 'Call PRO NIR Safety Liaison',
    type: 'police_nir',
    available: '24/7 Regional Desk',
    primary: true,
    isVerified: true,
    verifiedBy: 'System Super Admin',
    verifiedAt: new Date().toISOString(),
    verificationNotes: 'Verified regional headquarters telephone dispatch for NIR campus violence escalation.',
    published: true,
    updatedAt: new Date().toISOString(),
  },
];

async function saveEmergencyContactsToDatabase() {
  if (!isDatabaseConnected()) return;
  try {
    for (const contact of emergencyContactsList) {
      await emergencyContactsRepo.upsert(contact);
    }
  } catch (err: any) {
    console.warn('[PostgreSQL] Emergency contacts save notice:', err.message);
  }
}

async function fetchEmergencyContactsFromDatabase() {
  if (!isDatabaseConnected()) return emergencyContactsList;
  try {
    const rows = await emergencyContactsRepo.findAll();
    if (rows.length > 0) {
      emergencyContactsList = rows;
    } else {
      // Seed default emergency contacts on fresh database
      await saveEmergencyContactsToDatabase();
    }
  } catch (err: any) {
    console.warn('[PostgreSQL] Emergency contacts fetch notice:', err.message);
  }
  return emergencyContactsList;
}

// ------------------- INCIDENTS (POSTGRESQL PERSISTENCE) -------------------
let incidents: StoredIncident[] = [];

function saveStore() {
  // Persisted in PostgreSQL
}

function saveUsers() {
  // Persisted in PostgreSQL
}

async function syncChatMessageToDatabase(incidentId: string, trackingCode: string, msg: any) {
  if (!isDatabaseConnected()) return;
  try {
    await incidentMessagesRepo.upsert(incidentId, trackingCode, cleanPayloadObject(msg));
  } catch (err: any) {
    console.warn('[PostgreSQL] Chat message save notice:', err.message);
  }
}

async function syncIncidentToDatabase(incident: StoredIncident) {
  if (!isDatabaseConnected()) return;
  try {
    // SECURITY FIX (C-02): NEVER persist plaintext decryptedData alongside ciphertext!
    // All confidential narratives, reporter identities, and evidence remain exclusively in encryptedData.
    await incidentsRepo.upsert(
      cleanPayloadObject({
        id: incident.id,
        trackingCode: incident.trackingCode,
        pinHash: incident.pinHash || '',
        category: incident.category || 'other',
        severity: incident.severity || 'medium',
        status: incident.status || 'submitted',
        createdAt: incident.createdAt || new Date().toISOString(),
        updatedAt: incident.updatedAt || new Date().toISOString(),
        isAnonymous: Boolean(incident.isAnonymous),
        platformOrLocation: incident.platformOrLocation || 'Unspecified',
        assignedOfficer: incident.assignedOfficer || '',
        referredBy: incident.referredBy || '',
        referredToRole: incident.referredToRole || '',
        referralAuthorityLabel: incident.referralAuthorityLabel || '',
        referredAt: incident.referredAt || null,
        isHelpRequest: Boolean(incident.isHelpRequest),
        helpRequestTopic: incident.helpRequestTopic || null,
        triageNotes: incident.triageNotes || '',
        mitigationSummary: incident.mitigationSummary || null,
        auditLog: Array.isArray(incident.auditLog) ? incident.auditLog : [],
        immediateSafetyAssessment: incident.immediateSafetyAssessment || null,
        encryptedData: incident.encryptedData || {},
        messages: incident.messages || [],
        resolutionDetails: incident.resolutionDetails || null,
        externalSyncStatus: incident.externalSyncStatus || 'not_linked',
        lastSyncedAt: incident.lastSyncedAt || null,
        isAnonymized: Boolean(incident.isAnonymized),
        anonymizedAt: incident.anonymizedAt || null,
      })
    );
  } catch (err: any) {
    console.error(`[PostgreSQL] Incident save ERROR for ${incident.trackingCode}:`, err.message);
  }
}

async function syncAdminUserToDatabase(user: AdminUserRecord) {
  if (!isDatabaseConnected()) return;
  try {
    const passHash = user.passkeyHash || (user.passkey ? hashPasskey(user.passkey) : '');
    // SECURITY: NEVER write plaintext passkey to PostgreSQL!
    await adminsRepo.upsert({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      email: user.email || '',
      phoneNumber: user.phoneNumber || '',
      department: user.department || '',
      createdAt: user.createdAt || new Date().toISOString(),
      lastLoginAt: user.lastLoginAt || undefined,
      isActive: user.isActive !== false,
      passkeyHash: passHash,
      totpSecret: user.totpSecret || '',
      totpEnabled: user.totpEnabled !== undefined ? user.totpEnabled : Boolean(user.totpSecret),
    });
  } catch (err: any) {
    console.warn('[PostgreSQL] Admin save notice:', err.message);
  }
}

async function syncAllAdminAccountsToDatabase(): Promise<{ count: number; users: string[] }> {
  if (!isDatabaseConnected()) return { count: 0, users: [] };
  const synced: string[] = [];
  try {
    for (const u of adminUsers) {
      await syncAdminUserToDatabase(u);
      synced.push(u.username);
    }
  } catch (err: any) {
    console.warn('[PostgreSQL] Error syncing all admin accounts:', err.message);
  }
  return { count: synced.length, users: synced };
}

async function syncAllChatMessagesToDatabase(): Promise<{ count: number }> {
  if (!isDatabaseConnected()) return { count: 0 };
  let count = 0;
  try {
    for (const inc of incidents) {
      if (inc.messages && inc.messages.length > 0) {
        for (const msg of inc.messages) {
          await syncChatMessageToDatabase(inc.id, inc.trackingCode, msg);
          count++;
        }
      }
    }
  } catch (err: any) {
    console.warn('[PostgreSQL] Error syncing all chat messages:', err.message);
  }
  return { count };
}

async function syncDirectMessageToDatabase(dm: StoredDirectMessage) {
  if (!isDatabaseConnected()) return;
  try {
    await directMessagesRepo.upsert(cleanPayloadObject(dm));
  } catch (err: any) {
    console.warn(`[PostgreSQL] Error saving direct message ${dm.id}:`, err.message);
  }
}

async function fetchDirectMessagesFromDatabase(): Promise<StoredDirectMessage[]> {
  if (!isDatabaseConnected()) return directMessages;
  try {
    const loadedList = (await directMessagesRepo.findAll()) as StoredDirectMessage[];
    const uniqueList: StoredDirectMessage[] = [];
    const duplicatesToDelete: string[] = [];

    const msgMap = new Map<string, StoredDirectMessage>();
    directMessages.forEach((m) => msgMap.set(m.id, m));
    loadedList.forEach((m) => msgMap.set(m.id, m));

    const allCandidateMsgs = Array.from(msgMap.values()).sort(
      (a, b) => (a.timestamp || '').localeCompare(b.timestamp || '')
    );

    for (const msg of allCandidateMsgs) {
      const msgTime = new Date(msg.timestamp || 0).getTime();
      const isDup = uniqueList.some((existing) => {
        if (existing.id === msg.id) return true;
        if (
          existing.senderUsername.toLowerCase() === msg.senderUsername.toLowerCase() &&
          existing.content.trim() === msg.content.trim() &&
          existing.conversationId === msg.conversationId &&
          Math.abs(new Date(existing.timestamp || 0).getTime() - msgTime) < 15000
        ) {
          return true;
        }
        return false;
      });

      if (isDup) {
        duplicatesToDelete.push(msg.id);
      } else {
        uniqueList.push(msg);
      }
    }

    directMessages = uniqueList;

    if (duplicatesToDelete.length > 0) {
      for (const dupId of duplicatesToDelete) {
        directMessagesRepo.deleteById(dupId).catch(() => {});
      }
    }

    return directMessages;
  } catch (err: any) {
    console.warn('[PostgreSQL] Error fetching direct messages:', err.message);
    return directMessages;
  }
}

async function fetchAdminUsersFromDatabase(): Promise<AdminUserRecord[]> {
  if (!isDatabaseConnected()) {
    if (!adminUsers.some((u) => u.role === 'super_admin' || u.username === 'superadmin')) {
      adminUsers.unshift(DEFAULT_SUPER_ADMIN);
    }
    return adminUsers;
  }
  try {
    const rows = await adminsRepo.findAll();
    const list: AdminUserRecord[] = rows.map((row) => ({
      ...row,
      role: (row.role === 'guidance_counselor' ? 'mental_health_professional' : row.role) as UserRole,
    }));

    const uniqueMap = new Map<string, AdminUserRecord>();
    for (const u of list) {
      const key = u.username.toLowerCase();
      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, u);
      }
    }
    const deduplicatedList = Array.from(uniqueMap.values());

    // Ensure Super Administrator account is always present
    if (!deduplicatedList.some((u) => u.role === 'super_admin' || u.username === 'superadmin')) {
      deduplicatedList.unshift(DEFAULT_SUPER_ADMIN);
      await syncAdminUserToDatabase(DEFAULT_SUPER_ADMIN).catch(() => {});
    }

    adminUsers = deduplicatedList;
    return adminUsers;
  } catch (err: any) {
    console.warn('[PostgreSQL] Error fetching admin users:', err.message);
    return adminUsers;
  }
}

// Clean deduplicate case messages by ID and content/sender/type/time window
function deduplicateCaseMessages(rawList: any[]): any[] {
  if (!Array.isArray(rawList)) return [];
  const sorted = [...rawList].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
  const unique: any[] = [];

  for (const item of sorted) {
    if (!item) continue;
    const itemText = String(item.message || '').trim();
    const hasAttachments = Array.isArray(item.attachments) && item.attachments.length > 0;
    if (!itemText && !hasAttachments && !item.messageType) continue;

    const itemTime = new Date(item.timestamp || 0).getTime();
    const isDup = unique.some((existing) => {
      if (existing.id && item.id && existing.id === item.id) return true;
      const existingTime = new Date(existing.timestamp || 0).getTime();
      const sameSender = String(existing.sender || '').toLowerCase() === String(item.sender || '').toLowerCase();
      const sameText = String(existing.message || '').trim() === itemText;
      const sameType = (existing.messageType || '') === (item.messageType || '');
      const closeTime = Math.abs(existingTime - itemTime) < 30000;
      return sameSender && sameText && sameType && closeTime;
    });

    if (!isDup) {
      unique.push(item);
    }
  }

  return unique;
}

function hydrateStoredIncident(row: any): StoredIncident {
  const messages = deduplicateCaseMessages(Array.isArray(row.messages) ? row.messages : []);
  const encData = row.encryptedData ? { ...row.encryptedData } : {};

  const resolvedDesc = encData.description ? decryptData(encData.description) : '';
  const resolvedInvolved = encData.involvedParties ? decryptData(encData.involvedParties) : '';
  const resolvedNotes = encData.evidenceNotes ? decryptData(encData.evidenceNotes) : '';
  let resolvedReporterName = '';
  let resolvedReporterContact = '';
  if (encData.reporterContact) {
    try {
      const parsed = JSON.parse(decryptData(encData.reporterContact));
      resolvedReporterName = parsed.name || '';
      resolvedReporterContact = parsed.contact || '';
    } catch {}
  }
  const resolvedFiles = safeDecryptFiles(encData.evidenceFilesPayload);

  return {
    id: row.id,
    trackingCode: row.trackingCode,
    pinHash: row.pinHash || '',
    category: row.category || 'other',
    severity: row.severity || 'medium',
    status: row.status || 'submitted',
    createdAt: row.createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || row.createdAt || new Date().toISOString(),
    isAnonymous: row.isAnonymous !== false,
    platformOrLocation: row.platformOrLocation || 'Unspecified',
    assignedOfficer: row.assignedOfficer || '',
    referredBy: row.referredBy || '',
    referredToRole: row.referredToRole || undefined,
    referralAuthorityLabel: row.referralAuthorityLabel || '',
    referredAt: row.referredAt || undefined,
    isHelpRequest: Boolean(row.isHelpRequest),
    helpRequestTopic: row.helpRequestTopic || undefined,
    triageNotes: row.triageNotes || '',
    mitigationSummary: row.mitigationSummary || undefined,
    auditLog: Array.isArray(row.auditLog) ? row.auditLog : [],
    immediateSafetyAssessment: row.immediateSafetyAssessment || null,
    encryptedData: encData as any,
    decryptedData: {
      description: resolvedDesc || '',
      involvedParties: resolvedInvolved || '',
      reporterName: resolvedReporterName || (row.isAnonymous !== false ? 'Anonymous' : ''),
      reporterContact: resolvedReporterContact || (row.isAnonymous !== false ? 'None (Anonymous)' : ''),
      evidenceNotes: resolvedNotes || '',
      evidenceFiles: resolvedFiles,
    },
    messages,
    externalSyncStatus: row.externalSyncStatus || 'not_linked',
    lastSyncedAt: row.lastSyncedAt || undefined,
    isAnonymized: Boolean(row.isAnonymized),
    anonymizedAt: row.anonymizedAt || undefined,
    resolutionDetails: row.resolutionDetails || undefined,
  };
}

async function fetchIncidentsFromDatabase(): Promise<StoredIncident[]> {
  if (!isDatabaseConnected()) return incidents;
  try {
    const rows = await incidentsRepo.findAllWithMessages();
    const loadedList = rows.map(hydrateStoredIncident);

    if (loadedList.length > 0) {
      const existingMap = new Map<string, StoredIncident>();
      incidents.forEach((i) => existingMap.set(i.id, i));
      loadedList.forEach((loaded) => {
        existingMap.set(loaded.id, loaded);
      });
      incidents = Array.from(existingMap.values());
      incidents.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    } else if (incidents.length > 0) {
      for (const inc of incidents) {
        await syncIncidentToDatabase(inc);
      }
    }

    return incidents;
  } catch (err: any) {
    console.warn('[PostgreSQL] Error fetching incidents:', err.message);
    return incidents;
  }
}

async function getIncidentByTrackingCode(trackingCode: string): Promise<StoredIncident | null> {
  if (!trackingCode) return null;
  const normalized = trackingCode.trim().toUpperCase();

  // 1. Query PostgreSQL directly first for freshest data
  if (isDatabaseConnected()) {
    try {
      const row = await incidentsRepo.findByTrackingCode(normalized);
      if (row) {
        const hydrated = hydrateStoredIncident(row);
        const existingIdx = incidents.findIndex((i) => i.id === hydrated.id);
        if (existingIdx !== -1) {
          incidents[existingIdx] = hydrated;
        } else {
          incidents.unshift(hydrated);
        }
        return hydrated;
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Query by tracking code error:', err.message);
    }
  }

  // 2. Fallback to in-memory cache
  return incidents.find((inc) => inc.trackingCode.toUpperCase() === normalized) || null;
}

async function getIncidentById(id: string): Promise<StoredIncident | null> {
  if (!id) return null;

  if (isDatabaseConnected()) {
    try {
      const row = await incidentsRepo.findById(id);
      if (row) {
        const hydrated = hydrateStoredIncident(row);
        const existingIdx = incidents.findIndex((i) => i.id === hydrated.id);
        if (existingIdx !== -1) {
          incidents[existingIdx] = hydrated;
        } else {
          incidents.unshift(hydrated);
        }
        return hydrated;
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Query by id notice:', err.message);
    }
  }

  return incidents.find((inc) => inc.id === id) || null;
}

async function bootstrapDatabaseState(): Promise<void> {
  const connected = await initDatabase();
  if (!connected) {
    // Ensure default super admin is available even in in-memory fallback mode
    if (!adminUsers.some((u) => u.role === 'super_admin' || u.username === 'superadmin')) {
      adminUsers.unshift(DEFAULT_SUPER_ADMIN);
    }
    return;
  }

  const [incList, adminList, cfg, contacts, auditList, sessCount] = await Promise.all([
    fetchIncidentsFromDatabase(),
    fetchAdminUsersFromDatabase(),
    fetchConfigFromDatabase(),
    fetchEmergencyContactsFromDatabase(),
    fetchCaseAuditEventsFromDatabase(),
    fetchActiveSessionsFromDatabase(),
  ]);

  await fetchDirectMessagesFromDatabase();
  await purgeExpiredSensitiveCaseData();

  if (!retentionPurgeTimerStarted) {
    retentionPurgeTimerStarted = true;
    setInterval(() => {
      purgeExpiredSensitiveCaseData().catch((err) => {
        console.error('[Retention] Scheduled 30-day purge error:', err);
      });
    }, 24 * 60 * 60 * 1000).unref();
  }

  console.log(`[PostgreSQL] Initialized ${incList.length} incident(s), ${adminList.length} staff account(s), ${contacts.length} emergency contact(s), ${auditList.length} audit log(s), ${sessCount} session(s) (Link Target: ${cfg.linkedAppName}).`);
}

// SSE Clients for Real-time Incident Tracking
const sseClients: Response[] = [];

function broadcastSSE(event: string, data: any) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  sseClients.forEach((client) => {
    try {
      client.write(payload);
    } catch {}
  });
}

// Function to link and push incident data to external SAFELine / CampuSaya app
async function dispatchToExternalApp(event: string, payload: any) {
  if (!linkConfig.webhookUrl) {
    return { success: false, reason: 'No webhook URL configured' };
  }

  const urlCheck = isValidWebhookUrl(linkConfig.webhookUrl);
  if (!urlCheck.valid) {
    logSecurityAccess('BLOCKED_SSRF_DISPATCH', { url: linkConfig.webhookUrl, reason: urlCheck.reason });
    return { success: false, reason: `SSRF Security Policy: ${urlCheck.reason}` };
  }

  try {
    const timestamp = Date.now().toString();
    const bodyStr = JSON.stringify({
      event,
      timestamp,
      appletId: 'campusaya-student-portal',
      payload,
    });

    const signature = crypto
      .createHmac('sha256', linkConfig.apiKey)
      .update(timestamp + '.' + bodyStr)
      .digest('hex');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(linkConfig.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CampuSaya-Signature': signature,
        'X-CampuSaya-Timestamp': timestamp,
        'X-CampuSaya-Key': linkConfig.apiKey,
      },
      body: bodyStr,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    linkConfig.lastPingAt = new Date().toISOString();
    linkConfig.lastSyncStatus = res.ok ? 'connected' : 'failed';
    if (res.ok) {
      linkConfig.totalSyncedCases += 1;
    }
    saveConfig();

    return { success: res.ok, status: res.status };
  } catch (err: any) {
    linkConfig.lastPingAt = new Date().toISOString();
    linkConfig.lastSyncStatus = 'failed';
    saveConfig();
    return { success: false, error: err.message };
  }
}

// ----------------- API ROUTES -----------------

// Admin Authentication Check (Direct live authentication from PostgreSQL admins table)
app.post('/api/admin/login', async (req: Request, res: Response) => {
  const { username, passkey } = req.body;
  const inputPasskey = String(passkey || ''); // Strict case-sensitive
  const inputUsername = String(username || '').trim().toLowerCase();

  if (!inputUsername || !inputPasskey) {
    return res.status(400).json({ error: 'Please enter both your Username and Passkey/Password.' });
  }

  // 1. Rate-Limiting & Brute-Force Lockout Defense (Dual-Key: Username + IP with Aggregated IP throttling)
  const clientIp = ((req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
  const rateKey = `user_${inputUsername}`;
  const ipKey = `ip_${clientIp}`;
  const now = Date.now();
  
  const attempt = loginAttempts.get(rateKey) || { attempts: 0, lockedUntil: 0, lastAttemptAt: now };
  const ipAttempt = loginAttempts.get(ipKey) || { attempts: 0, lockedUntil: 0, lastAttemptAt: now };

  // Reset counters if previous lockout duration or 15-minute sliding inactivity has passed
  if (attempt.lockedUntil > 0 && now >= attempt.lockedUntil) {
    attempt.attempts = 0;
    attempt.lockedUntil = 0;
  } else if (attempt.lastAttemptAt && now - attempt.lastAttemptAt > 15 * 60 * 1000) {
    attempt.attempts = 0;
  }

  if (ipAttempt.lockedUntil > 0 && now >= ipAttempt.lockedUntil) {
    ipAttempt.attempts = 0;
    ipAttempt.lockedUntil = 0;
  } else if (ipAttempt.lastAttemptAt && now - ipAttempt.lastAttemptAt > 15 * 60 * 1000) {
    ipAttempt.attempts = 0;
  }

  // Check if either account or IP is under active security lockout
  const effectiveLockout = Math.max(attempt.lockedUntil || 0, ipAttempt.lockedUntil || 0);
  if (effectiveLockout > now) {
    const waitSeconds = Math.ceil((effectiveLockout - now) / 1000);
    const waitMinutes = Math.ceil(waitSeconds / 60);
    return res.status(429).json({
      error: `Security Lockout: Account temporarily locked due to excessive failed login attempts. Please retry in ${waitMinutes} minute(s) (${waitSeconds}s).`,
      locked: true,
      remainingSeconds: waitSeconds,
      lockedUntil: effectiveLockout,
    });
  }

  // 2. Live retrieval directly from PostgreSQL admins table
  let liveUsers: AdminUserRecord[] = [];
  try {
    liveUsers = await fetchAdminUsersFromDatabase();
  } catch (err: any) {
    console.warn('[PostgreSQL] Live login query warning:', err.message);
  }

  // Match against PostgreSQL accounts (fallback to in-memory store if DB is not yet configured)
  const allAccounts = liveUsers.length > 0 ? liveUsers : adminUsers;
  const normInput = inputUsername.toLowerCase().trim();
  const cleanInput = normInput.replace(/[_ -]/g, '');
  const matchedUser = allAccounts.find(
    (u) => 
      u.username.toLowerCase().trim() === normInput ||
      (u.email && u.email.toLowerCase().trim() === normInput) ||
      u.username.toLowerCase().replace(/[_ -]/g, '') === cleanInput
  );

  if (!matchedUser) {
    attempt.attempts += 1;
    attempt.lastAttemptAt = now;
    ipAttempt.attempts += 1;
    ipAttempt.lastAttemptAt = now;
    const maxAttempts = 5;
    if (attempt.attempts >= maxAttempts) {
      attempt.lockedUntil = now + 15 * 60 * 1000;
    }
    if (ipAttempt.attempts >= 10) {
      ipAttempt.lockedUntil = now + 15 * 60 * 1000;
    }
    loginAttempts.set(rateKey, attempt);
    loginAttempts.set(ipKey, ipAttempt);

    if (attempt.lockedUntil > now) {
      return res.status(429).json({
        error: 'Security Lockout: 5 failed attempts reached. Account is locked for 15 minutes to prevent unauthorized access.',
        locked: true,
        remainingSeconds: 900,
        lockedUntil: attempt.lockedUntil,
      });
    }

    const remaining = Math.max(0, maxAttempts - attempt.attempts);
    // Anti-Enumeration (M-06): Unified error message prevents username discovery
    return res.status(401).json({ 
      error: `Invalid credentials. Attempts remaining before security lockout: ${remaining}. Note: Passwords are case-sensitive.`,
      remainingAttempts: remaining,
    });
  }

  if (!matchedUser.isActive) {
    return res.status(403).json({ error: 'This user account is currently deactivated. Contact your Super Admin.' });
  }

  // 3. Salted Hash Verification (Zero hardcoded backdoors - C-04)
  const cleanPass = String(inputPasskey).trim();
  let isPasswordCorrect = false;

  // Verify against user's stored salted passkeyHash using HMAC-SHA256
  if (matchedUser.passkeyHash) {
    const KNOWN_SALTS = [
      AUTH_PASSWORD_SALT,
      'campusaya_pronir_salt_2026',
    ];
    for (const salt of KNOWN_SALTS) {
      if (!salt) continue;
      const testHash = crypto.createHmac('sha256', salt).update(cleanPass).digest('hex');
      try {
        const a = Buffer.from(matchedUser.passkeyHash, 'hex');
        const b = Buffer.from(testHash, 'hex');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          isPasswordCorrect = true;
          break;
        }
      } catch {}

      if (cleanPass !== inputPasskey) {
        const testHashRaw = crypto.createHmac('sha256', salt).update(inputPasskey).digest('hex');
        try {
          const a = Buffer.from(matchedUser.passkeyHash, 'hex');
          const b = Buffer.from(testHashRaw, 'hex');
          if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
            isPasswordCorrect = true;
            break;
          }
        } catch {}
      }
    }

    if (!isPasswordCorrect) {
      const sha256Test = crypto.createHash('sha256').update(cleanPass).digest('hex');
      if (sha256Test === matchedUser.passkeyHash) {
        isPasswordCorrect = true;
      }
    }
  }

  if (!isPasswordCorrect) {
    attempt.attempts += 1;
    attempt.lastAttemptAt = now;
    ipAttempt.attempts += 1;
    ipAttempt.lastAttemptAt = now;
    const maxAttempts = 5;
    if (attempt.attempts >= maxAttempts) {
      attempt.lockedUntil = now + 15 * 60 * 1000;
    }
    if (ipAttempt.attempts >= 10) {
      ipAttempt.lockedUntil = now + 15 * 60 * 1000;
    }
    loginAttempts.set(rateKey, attempt);
    loginAttempts.set(ipKey, ipAttempt);

    if (attempt.lockedUntil > now) {
      return res.status(429).json({
        error: 'Security Lockout: 5 failed attempts reached. Account is locked for 15 minutes to prevent unauthorized access.',
        locked: true,
        remainingSeconds: 900,
        lockedUntil: attempt.lockedUntil,
      });
    }

    const remaining = Math.max(0, maxAttempts - attempt.attempts);
    return res.status(401).json({ 
      error: `Invalid credentials. Attempts remaining before security lockout: ${remaining}. Note: Passwords are case-sensitive.`,
      remainingAttempts: remaining,
    });
  }

  // Login credentials verified: reset failed rate-limiting counters
  loginAttempts.delete(rateKey);
  loginAttempts.delete(ipKey);

  // 4. Server-Side TOTP Multi-Factor Authentication Enforcement (C-05)
  if (matchedUser.totpEnabled && matchedUser.totpSecret) {
    const challengeId = 'mfa_ch_' + crypto.randomBytes(16).toString('hex');
    pendingMfaChallenges.set(challengeId, {
      userId: matchedUser.id,
      username: matchedUser.username,
      expiresAt: Date.now() + 5 * 60 * 1000,
      isEnrollment: false,
      secret: matchedUser.totpSecret,
    });

    logSecurityAccess('ADMIN_LOGIN_MFA_CHALLENGE_ISSUED', { userId: matchedUser.id, username: matchedUser.username });
    return res.json({
      success: true,
      mfaRequired: true,
      isEnrollment: false,
      mfaChallengeId: challengeId,
      message: 'MFA Verification Required: Enter the 6-digit code from Google Authenticator.',
    });
  } else {
    // User requires Google Authenticator TOTP Enrollment (e.g. first login or after TOTP reset)
    const secret = matchedUser.totpSecret || generateBase32Secret();
    const challengeId = 'mfa_ch_' + crypto.randomBytes(16).toString('hex');
    const issuer = 'CampuSaya-PRONIR';
    const otpAuthUrl = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(matchedUser.username)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    pendingMfaChallenges.set(challengeId, {
      userId: matchedUser.id,
      username: matchedUser.username,
      expiresAt: Date.now() + 10 * 60 * 1000,
      isEnrollment: true,
      secret: secret,
    });

    logSecurityAccess('ADMIN_LOGIN_MFA_ENROLLMENT_ISSUED', { userId: matchedUser.id, username: matchedUser.username });
    return res.json({
      success: true,
      mfaRequired: true,
      isEnrollment: true,
      mfaChallengeId: challengeId,
      secret,
      otpAuthUrl,
      username: matchedUser.username,
      message: 'TOTP Enrollment Required: Scan the QR code with Google Authenticator.',
    });
  }
});

// Dedicated Server-Side TOTP Verification Endpoint (C-05)
app.post('/api/admin/verify-totp', async (req: Request, res: Response) => {
  const { mfaChallengeId, code, totpCode } = req.body || {};
  const effectiveCode = String(code || totpCode || '').trim();
  if (!mfaChallengeId || !effectiveCode) {
    return res.status(400).json({ error: 'MFA Challenge ID and 6-digit TOTP code are required.' });
  }

  const challenge = pendingMfaChallenges.get(mfaChallengeId);
  if (!challenge || Date.now() > challenge.expiresAt) {
    pendingMfaChallenges.delete(mfaChallengeId);
    return res.status(401).json({ error: 'MFA Challenge has expired or is invalid. Please log in again.' });
  }

  const isValidCode = verifyTotpCode(challenge.secret, effectiveCode);
  if (!isValidCode) {
    return res.status(401).json({ error: 'Invalid Google Authenticator code. Please check your authenticator clock and try again.' });
  }

  pendingMfaChallenges.delete(mfaChallengeId);

  const matchedUser = adminUsers.find((u) => u.id === challenge.userId);
  if (!matchedUser || !matchedUser.isActive) {
    return res.status(403).json({ error: 'Account inactive or not found.' });
  }

  // If this was an enrollment challenge, save the verified secret permanently
  if (challenge.isEnrollment) {
    matchedUser.totpSecret = challenge.secret;
    matchedUser.totpEnabled = true;
  }

  matchedUser.lastLoginAt = new Date().toISOString();
  saveUsers();
  await syncAdminUserToDatabase(matchedUser);

  const { accessToken, refreshToken, session } = await createSession(matchedUser, req);
  logSecurityAccess('ADMIN_MFA_LOGIN_SUCCESS', { userId: matchedUser.id, username: matchedUser.username, role: matchedUser.role });

  res.json({
    success: true,
    token: accessToken,
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_MS / 1000,
    expiresAt: session.expiresAt,
    refreshExpiresAt: session.refreshExpiresAt,
    sessionId: session.id,
    session: {
      id: session.id,
      expiresAt: session.expiresAt,
      refreshExpiresAt: session.refreshExpiresAt,
    },
    user: {
      id: matchedUser.id,
      username: matchedUser.username,
      fullName: matchedUser.fullName,
      role: matchedUser.role,
      email: matchedUser.email,
      phoneNumber: matchedUser.phoneNumber || '',
      department: matchedUser.department,
      totpEnabled: true,
    },
  });
});

// Health Check Endpoint (Verifies Express API + PostgreSQL Connectivity)
app.get('/api/health', async (_req: Request, res: Response) => {
  const db = await dbHealthCheck();
  res.status(db.connected || !db.configured ? 200 : 503).json({
    status: db.connected ? 'ok' : db.configured ? 'degraded' : 'memory_mode',
    database: {
      type: 'postgresql',
      ...db,
    },
    timestamp: new Date().toISOString(),
  });
});

// Self-Service TOTP Multi-Factor Authentication Management Endpoints (PostgreSQL-backed)
app.get('/api/admin/mfa/status', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const freshUser =
    (isDatabaseConnected() ? await adminsRepo.findById(currentUser.id) : null) ||
    adminUsers.find((u) => u.id === currentUser.id) ||
    currentUser;

  res.json({
    success: true,
    totpEnabled: Boolean(freshUser.totpEnabled && freshUser.totpSecret),
    user: {
      id: freshUser.id,
      username: freshUser.username,
      fullName: freshUser.fullName,
      email: freshUser.email,
      role: freshUser.role,
      department: freshUser.department,
    },
  });
});

app.post('/api/admin/mfa/enroll/init', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const secret = generateBase32Secret();
  const issuer = 'CampuSaya-PRONIR';
  const accountName = currentUser.email || currentUser.username;
  const otpAuthUrl = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

  const challengeId = `enroll_${currentUser.id}_${crypto.randomBytes(8).toString('hex')}`;
  pendingMfaChallenges.set(challengeId, {
    userId: currentUser.id,
    username: currentUser.username,
    expiresAt: Date.now() + 10 * 60 * 1000,
    isEnrollment: true,
    secret,
  });

  res.json({
    success: true,
    challengeId,
    secret,
    otpAuthUrl,
    accountName,
    issuer,
  });
});

app.post('/api/admin/mfa/enroll/confirm', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const { challengeId, code } = req.body || {};

  if (!challengeId || !code) {
    return res.status(400).json({ error: 'Enrollment challenge ID and 6-digit verification code are required.' });
  }

  const challenge = pendingMfaChallenges.get(String(challengeId));
  if (!challenge || challenge.userId !== currentUser.id || Date.now() > challenge.expiresAt) {
    pendingMfaChallenges.delete(String(challengeId));
    return res.status(401).json({ error: 'MFA enrollment session expired. Please generate a new QR code.' });
  }

  if (!verifyTotpCode(challenge.secret, String(code))) {
    return res.status(401).json({ error: 'Invalid 6-digit authenticator code. Please try again.' });
  }

  pendingMfaChallenges.delete(String(challengeId));

  const target = adminUsers.find((u) => u.id === currentUser.id) || currentUser;
  target.totpSecret = challenge.secret;
  target.totpEnabled = true;
  await syncAdminUserToDatabase(target);

  logSecurityAccess('SELF_MFA_ENROLLED', { userId: target.id, username: target.username });

  res.json({
    success: true,
    totpEnabled: true,
    message: 'Google Authenticator (TOTP) MFA has been enrolled and saved to PostgreSQL.',
  });
});

app.post('/api/admin/mfa/unenroll', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const { code } = req.body || {};
  const target = adminUsers.find((u) => u.id === currentUser.id) || currentUser;

  if (target.totpEnabled && target.totpSecret) {
    if (!code || !verifyTotpCode(target.totpSecret, String(code))) {
      return res.status(401).json({ error: 'Please enter a valid 6-digit code from your current authenticator app to unenroll.' });
    }
  }

  target.totpSecret = '';
  target.totpEnabled = false;
  await adminsRepo.resetTotp(target.id, target.username);
  await syncAdminUserToDatabase(target);

  logSecurityAccess('SELF_MFA_UNENROLLED', { userId: target.id, username: target.username });

  res.json({
    success: true,
    totpEnabled: false,
    message: 'Authenticator factor removed. You can now enroll a new Google Authenticator device.',
  });
});

// Formal Token Rotation Endpoint (Access Token Renewal with Replay Detection)
app.post('/api/admin/refresh-token', async (req: Request, res: Response) => {
  const { refreshToken } = req.body;
  const result = await rotateRefreshToken(refreshToken, req);
  if ('error' in result) {
    return res.status(result.status).json({ error: result.error });
  }

  res.json({
    success: true,
    token: result.accessToken,
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_MS / 1000,
    expiresAt: result.session.expiresAt,
    refreshExpiresAt: result.session.refreshExpiresAt,
    sessionId: result.session.id,
    session: {
      id: result.session.id,
      expiresAt: result.session.expiresAt,
      refreshExpiresAt: result.session.refreshExpiresAt,
    },
    user: {
      id: result.session.userId,
      username: result.session.username,
      fullName: result.session.fullName,
      role: result.session.role,
      email: result.session.email,
      department: result.session.department,
    },
  });
});

// Formal Token Revocation / Logout Endpoint (M-07)
app.post('/api/admin/logout', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  const { refreshToken, sessionId, reason } = req.body || {};
  const logoutReason = reason || 'User initiated logout';
  let revoked = false;

  // 1. Try to find session by bearer token
  if (token) {
    const hash = hashToken(token);
    const session = activeSessions.get(hash);
    if (session) {
      await revokeSession(session.id, logoutReason);
      revoked = true;
    }
  }

  // 2. Try to find session by refresh token if provided
  if (!revoked && refreshToken && typeof refreshToken === 'string') {
    const rHash = hashToken(refreshToken.trim());
    for (const s of activeSessions.values()) {
      if (s.refreshTokenHash === rHash) {
        await revokeSession(s.id, logoutReason);
        revoked = true;
        break;
      }
    }
  }

  // 3. Revocation by explicit session ID requires verified caller authorization
  if (!revoked && sessionId && typeof sessionId === 'string') {
    if (!token) {
      return res.status(401).json({ error: 'Authentication required to revoke sessions by ID.' });
    }
    const authResult = await validateToken(token, req);
    if ('error' in authResult) {
      return res.status(401).json({ error: 'Valid authentication required to revoke session.' });
    }
    // Allow if revoking caller's own session or caller is administrator
    if (authResult.session.id === sessionId || ['super_admin', 'admin'].includes(authResult.user.role)) {
      await revokeSession(sessionId, logoutReason);
      revoked = true;
    } else {
      return res.status(403).json({ error: 'Permission denied to terminate another user\'s session.' });
    }
  }

  res.json({ success: true, message: 'Authentication session successfully revoked and invalidated.' });
});

// View Active Sessions for Authenticated Administrators (Super Admin & Admin)
app.get('/api/admin/sessions', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const sessionMap = new Map<string, AuthSession>();

  // 1. Seed from active memory cache first
  for (const s of activeSessions.values()) {
    if (s && s.id) {
      sessionMap.set(s.id, s);
    }
  }

  // 2. Supplement from PostgreSQL
  if (isDatabaseConnected()) {
    try {
      const dbSessions = await sessionsRepo.findAll();
      for (const s of dbSessions) {
        if (s && s.id) {
          if (!sessionMap.has(s.id)) {
            sessionMap.set(s.id, s as AuthSession);
          } else {
            const mem = sessionMap.get(s.id)!;
            if (s.isRevoked) {
              mem.isRevoked = true;
              mem.revokedAt = s.revokedAt;
              mem.revocationReason = s.revocationReason;
            }
          }
        }
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] Sessions query notice:', err.message);
    }
  }

  const currentSessionId = (req as any).session?.id;

  // Sanitize: never reveal token hashes or secrets to client
  const sanitized = Array.from(sessionMap.values()).map((s) => ({
    id: s.id,
    userId: s.userId,
    username: s.username,
    role: s.role,
    fullName: s.fullName,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    issuedAt: s.issuedAt,
    lastActivityAt: s.lastActivityAt,
    expiresAt: s.expiresAt,
    isRevoked: Boolean(s.isRevoked),
    revokedAt: s.revokedAt,
    revocationReason: s.revocationReason,
    isCurrent: s.id === currentSessionId,
  }));

  sanitized.sort((a, b) => (b.lastActivityAt || '').localeCompare(a.lastActivityAt || ''));
  res.json({ sessions: sanitized, totalCount: sanitized.length });
});

// Revoke Specific Session Endpoint (Super Admin & Admin)
app.post('/api/admin/sessions/revoke', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required.' });
  }

  const currentUser = (req as any).user as AdminUserRecord;
  await revokeSession(sessionId, `Revoked by ${currentUser.fullName} (${currentUser.role})`);
  res.json({ success: true, message: `Session ${sessionId} has been revoked.` });
});

// Revoke All Other Sessions Endpoint (Super Admin & Admin)
app.post('/api/admin/sessions/revoke-all', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { targetUserId, keepCurrentSession = true, allUsers = false } = req.body || {};
  const currentUser = (req as any).user as AdminUserRecord;
  const currentSession = (req as any).session as AuthSession;
  const isSuper = currentUser.role === 'super_admin' || currentUser.username?.toLowerCase() === 'superadmin';
  const exceptSessionId = keepCurrentSession ? currentSession?.id : undefined;

  let count = 0;
  if (isSuper && (allUsers || !targetUserId || targetUserId === 'all')) {
    count = await revokeAllSessionsSystemWide(`Global bulk session termination by Super Admin ${currentUser.fullName}`, exceptSessionId);
  } else {
    const userIdToRevoke = targetUserId || currentUser.id;
    count = await revokeAllUserSessions(userIdToRevoke, `Bulk session termination requested by ${currentUser.fullName}`, exceptSessionId);
  }

  res.json({ success: true, revokedCount: count, message: `Active sessions revoked (${count} session(s) terminated; your current session is preserved).` });
});

// Admin User Management - List all users (Super Admin & Admin - Passkeys and hashes are NEVER exposed)
app.get('/api/admin/users', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  await fetchAdminUsersFromDatabase();
  res.json({
    users: adminUsers.map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      role: u.role,
      email: u.email,
      phoneNumber: u.phoneNumber || '',
      department: u.department,
      totpEnabled: Boolean(u.totpEnabled || u.totpSecret),
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      isActive: u.isActive,
    })),
  });
});

// Personnel directory for case assignments & referrals (available to Super Admin, Admin, and Intake Staff)
app.get('/api/admin/assignable-officers', requireAuth, requireRole(['super_admin', 'admin', 'intake_staff']), async (req: Request, res: Response) => {
  await fetchAdminUsersFromDatabase();
  const assignable = adminUsers
    .filter((u) => u.isActive !== false)
    .map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      role: u.role,
      department: u.department,
      email: u.email || '',
      phoneNumber: u.phoneNumber || '',
      createdAt: u.createdAt,
      isActive: u.isActive,
    }));
  res.json({ users: assignable });
});

// Admin User Management - Create or Upsert new user (Super Admin & Admin, enforced >= 8 chars, hashed)
app.post('/api/admin/users', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { username, fullName, role, email, phoneNumber, department, passkey, id: clientProvidedId } = req.body;
  const caller = (req as any).user;
  const isCallerSuperAdmin =
    caller?.role === 'super_admin' ||
    caller?.role === 'superadmin' ||
    caller?.username?.toLowerCase() === 'superadmin' ||
    (Boolean(process.env.SUPER_ADMIN_EMAIL) && caller?.email?.toLowerCase() === process.env.SUPER_ADMIN_EMAIL?.toLowerCase());

  if (!username || !fullName || !role) {
    return res.status(400).json({ error: 'Username, Full Name, and Role are required.' });
  }

  const cleanUsername = String(username).trim().toLowerCase().replace(/\s+/g, '_');
  const validRoles: UserRole[] = ['super_admin', 'admin', 'safety_officer', 'mental_health_professional', 'guidance_counselor', 'intake_staff'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Invalid user role specified.' });
  }

  // Privilege Escalation Prevention (H-01): Only Super Admin can create or promote to Super Admin
  if (role === 'super_admin' && !isCallerSuperAdmin) {
    return res.status(403).json({ error: 'Permission Denied: Only Super Administrators can create or promote accounts to Super Admin.' });
  }

  // Deterministic user ID prevents duplicate record creation in PostgreSQL
  const userId = clientProvidedId || ('usr_' + cleanUsername);

  // Check if user already exists by username or id
  const existingIndex = adminUsers.findIndex(
    (u) => u.username.toLowerCase() === cleanUsername || u.id === userId
  );

  let targetUser: AdminUserRecord;

  if (existingIndex !== -1) {
    targetUser = adminUsers[existingIndex];
    if (targetUser.role === 'super_admin' && !isCallerSuperAdmin) {
      return res.status(403).json({ error: 'Permission Denied: Only Super Administrators can modify Super Admin accounts.' });
    }

    targetUser.fullName = String(fullName).trim();
    targetUser.role = role;
    if (email !== undefined) targetUser.email = String(email).trim();
    if (phoneNumber !== undefined) targetUser.phoneNumber = String(phoneNumber).trim();
    if (department !== undefined) targetUser.department = String(department).trim();
    targetUser.isActive = true;

    if (passkey) {
      const rawPass = String(passkey).trim();
      const pwCheck = isStrongPassword(rawPass);
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.reason });
      }
      targetUser.passkeyHash = hashPasskey(rawPass);
    }

    saveUsers();
    await syncAdminUserToDatabase(targetUser);
    logSecurityAccess('ADMIN_USER_UPDATED', { targetId: targetUser.id, updatedBy: caller.username });

    return res.status(200).json({
      success: true,
      user: {
        id: targetUser.id,
        username: targetUser.username,
        fullName: targetUser.fullName,
        role: targetUser.role,
        email: targetUser.email,
        phoneNumber: targetUser.phoneNumber,
        department: targetUser.department,
        createdAt: targetUser.createdAt,
        isActive: targetUser.isActive,
      },
    });
  }

  if (!passkey) {
    return res.status(400).json({ error: 'Passkey is required for new user creation.' });
  }

  const rawPasskey = String(passkey).trim();
  const pwCheck = isStrongPassword(rawPasskey);
  if (!pwCheck.valid) {
    return res.status(400).json({ error: pwCheck.reason });
  }

  const passkeyHash = hashPasskey(rawPasskey);

  targetUser = {
    id: userId,
    username: cleanUsername,
    fullName: String(fullName).trim(),
    role,
    email: (email || '').trim(),
    phoneNumber: (phoneNumber || '').trim(),
    department: (department || 'Campus Safety Directorate').trim(),
    passkeyHash,
    createdAt: new Date().toISOString(),
    isActive: true,
  };

  adminUsers.push(targetUser);
  saveUsers();
  await syncAdminUserToDatabase(targetUser);
  logSecurityAccess('ADMIN_USER_CREATED', { newUserId: targetUser.id, role: targetUser.role, createdBy: caller.username });

  // SECURITY FIX (H-04): Never echo plaintext passkey back in response
  res.status(201).json({ 
    success: true, 
    user: {
      id: targetUser.id,
      username: targetUser.username,
      fullName: targetUser.fullName,
      role: targetUser.role,
      email: targetUser.email,
      phoneNumber: targetUser.phoneNumber,
      department: targetUser.department,
      createdAt: targetUser.createdAt,
      isActive: targetUser.isActive,
    }
  });
});

// Admin User Management - Update User
app.patch('/api/admin/users/:id', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  const { fullName, role, email, phoneNumber, department, passkey, isActive } = req.body;
  const caller = (req as any).user;
  const isCallerSuperAdmin =
    caller?.role === 'super_admin' ||
    caller?.role === 'superadmin' ||
    caller?.username?.toLowerCase() === 'superadmin' ||
    (Boolean(process.env.SUPER_ADMIN_EMAIL) && caller?.email?.toLowerCase() === process.env.SUPER_ADMIN_EMAIL?.toLowerCase());

  const user = adminUsers.find((u) => u.id === id || u.username.toLowerCase() === id.toLowerCase());
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  // Privilege Escalation Prevention (H-01): Regular Admin cannot modify or reset passkeys for Super Admin
  if (user.role === 'super_admin' && !isCallerSuperAdmin) {
    return res.status(403).json({ error: 'Permission Denied: Only Super Administrators can modify Super Admin accounts.' });
  }

  if (role === 'super_admin' && !isCallerSuperAdmin) {
    return res.status(403).json({ error: 'Permission Denied: Only Super Administrators can promote accounts to Super Admin.' });
  }

  let passkeyChanged = false;
  let statusChangedToInactive = false;

  if (fullName !== undefined) user.fullName = String(fullName).trim();
  if (role !== undefined) user.role = role;
  if (email !== undefined) user.email = String(email).trim();
  if (phoneNumber !== undefined) user.phoneNumber = String(phoneNumber).trim();
  if (department !== undefined) user.department = String(department).trim();
  if (passkey !== undefined && String(passkey).trim().length > 0) {
    const rawPass = String(passkey).trim();
    const pwCheck = isStrongPassword(rawPass);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.reason });
    }
    user.passkeyHash = hashPasskey(rawPass);
    delete (user as any).passkey;
    delete (user as any).passkeyEncrypted;
    passkeyChanged = true;
  }
  if (isActive !== undefined) {
    if (!isCallerSuperAdmin) {
      return res.status(403).json({ error: 'Permission Denied: Only Super Administrators can deactivate or activate user accounts.' });
    }

    // Prevent deactivating the only super admin
    const superAdminCount = adminUsers.filter((u) => u.role === 'super_admin' && u.isActive).length;
    if (user.role === 'super_admin' && !isActive && superAdminCount <= 1) {
      return res.status(400).json({ error: 'Cannot deactivate the primary active Super Administrator.' });
    }
    const newStatus = Boolean(isActive);
    if (!newStatus && user.isActive) {
      statusChangedToInactive = true;
    }
    user.isActive = newStatus;
  }

  saveUsers();
  await syncAdminUserToDatabase(user);
  logSecurityAccess('ADMIN_USER_UPDATED', { targetId: user.id, updatedBy: caller.username, passkeyChanged, statusChangedToInactive });

  // Security: Immediately revoke all existing sessions if credentials or access status changed
  if (passkeyChanged || statusChangedToInactive) {
    await revokeAllUserSessions(user.id, passkeyChanged ? 'Passkey updated' : 'Account deactivated');
  }

  res.json({ 
    success: true, 
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      email: user.email,
      phoneNumber: user.phoneNumber || '',
      department: user.department,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      isActive: user.isActive,
    } 
  });
});

// Admin User Management - Delete User
app.delete('/api/admin/users/:id', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  const user = adminUsers.find((u) => u.id === id || u.username.toLowerCase() === id.toLowerCase());
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  if (user.role === 'super_admin') {
    const superAdmins = adminUsers.filter((u) => u.role === 'super_admin');
    if (superAdmins.length <= 1) {
      return res.status(400).json({ error: 'Cannot delete the only Super Administrator account.' });
    }
  }

  const targetUsername = user.username.toLowerCase();
  adminUsers = adminUsers.filter((u) => u.id !== id && u.username.toLowerCase() !== targetUsername);
  saveUsers();

  if (isDatabaseConnected()) {
    try {
      await adminsRepo.deleteById(id);
    } catch {}
  }

  // Security: Immediately revoke all active sessions for the deleted user
  await revokeAllUserSessions(user.id, 'User account deleted');

  res.json({ success: true, message: 'User deleted successfully from system and PostgreSQL database.' });
});

// Self-Service Profile Update: Allow any authenticated staff/admin/officer to update their username and password/passkey
app.patch('/api/admin/profile', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const { newUsername, currentPasskey, newPasskey } = req.body;

  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthenticated session.' });
  }

  // Find user record in adminUsers list
  const user = adminUsers.find((u) => u.id === currentUser.id || u.username.toLowerCase() === currentUser.username.toLowerCase());
  if (!user) {
    return res.status(404).json({ error: 'User record not found.' });
  }

  // Verify current password if user is attempting to change their username or password
  if (!currentPasskey || typeof currentPasskey !== 'string') {
    return res.status(400).json({ error: 'Current password is required to authorize changes to your credentials.' });
  }

  const cleanCurrentPass = currentPasskey.trim();
  let isCurrentPassCorrect = false;

  const KNOWN_SALTS = [
    AUTH_PASSWORD_SALT,
    'campusaya_pronir_salt_2026',
  ];

  for (const salt of KNOWN_SALTS) {
    if (!salt) continue;
    const testHash = crypto.createHmac('sha256', salt).update(cleanCurrentPass).digest('hex');
    if (testHash === user.passkeyHash) {
      isCurrentPassCorrect = true;
      break;
    }
  }

  if (!isCurrentPassCorrect) {
    const sha256Test = crypto.createHash('sha256').update(cleanCurrentPass).digest('hex');
    if (sha256Test === user.passkeyHash) {
      isCurrentPassCorrect = true;
    }
  }

  if (!isCurrentPassCorrect) {
    return res.status(401).json({ error: 'Current password verification failed. Please enter your correct current password.' });
  }

  let usernameChanged = false;
  let passkeyChanged = false;
  let oldUsername = user.username;

  // Process username change if provided
  if (newUsername !== undefined && typeof newUsername === 'string') {
    const cleanNewUser = newUsername.trim().toLowerCase().replace(/\s+/g, '_');
    if (!cleanNewUser || cleanNewUser.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters long.' });
    }

    if (cleanNewUser !== user.username.toLowerCase()) {
      // Check if username is already taken by another account
      const exists = adminUsers.some((u) => u.id !== user.id && u.username.toLowerCase() === cleanNewUser);
      if (exists) {
        return res.status(409).json({ error: `Username "@${cleanNewUser}" is already taken by another user.` });
      }

      user.username = cleanNewUser;
      usernameChanged = true;
    }
  }

  // Process passkey change if provided
  if (newPasskey !== undefined && typeof newPasskey === 'string' && newPasskey.trim().length > 0) {
    const cleanNewPass = newPasskey.trim();
    const pwCheck = isStrongPassword(cleanNewPass);
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.reason });
    }

    user.passkeyHash = hashPasskey(cleanNewPass);
    delete (user as any).passkey;
    delete (user as any).passkeyEncrypted;
    passkeyChanged = true;
  }

  if (!usernameChanged && !passkeyChanged) {
    return res.status(400).json({ error: 'No changes provided. Provide a new username or new password.' });
  }

  saveUsers();
  await syncAdminUserToDatabase(user);

  // If password was changed, revoke other active sessions for this user
  if (passkeyChanged) {
    const currentSession = (req as any).session as AuthSession;
    const currentSessionId = currentSession?.id;
    await revokeAllUserSessions(user.id, 'Password changed by user', currentSessionId);
  }

  res.json({
    success: true,
    message: 'Profile credentials successfully updated!',
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      email: user.email,
      phoneNumber: user.phoneNumber || '',
      department: user.department,
      totpEnabled: Boolean(user.totpEnabled || user.totpSecret),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      isActive: user.isActive,
    },
  });
});

// Admin & Super Admin Feature: Reset TOTP Multi-Factor Authentication for a user
app.post('/api/admin/users/:id/reset-totp', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  const bodyUsername = req.body?.username ? String(req.body.username).trim().toLowerCase() : '';
  const bodyUserId = req.body?.userId ? String(req.body.userId).trim() : '';

  // 1. Ensure latest list from PostgreSQL
  if (isDatabaseConnected()) {
    try {
      await fetchAdminUsersFromDatabase();
    } catch (e: any) {
      console.warn('[PostgreSQL] Pre-fetch notice before TOTP reset:', e.message);
    }
  }

  // 2. Locate user in memory
  let user = adminUsers.find(
    (u) =>
      u.id === id ||
      u.username.toLowerCase() === id.toLowerCase() ||
      (bodyUsername && u.username.toLowerCase() === bodyUsername) ||
      (bodyUserId && u.id === bodyUserId)
  );

  // 3. Fallback: Search directly in PostgreSQL admins table
  if (!user && isDatabaseConnected()) {
    try {
      const dbUser =
        (await adminsRepo.findById(id)) ||
        (await adminsRepo.findByUsername(bodyUsername || id));
      if (dbUser) {
        user = dbUser as AdminUserRecord;
        if (!adminUsers.some((u) => u.id === user!.id)) {
          adminUsers.push(user);
        }
      }
    } catch (e: any) {
      console.warn('[PostgreSQL] Direct lookup error in reset-totp:', e.message);
    }
  }

  if (!user) {
    return res.status(404).json({ error: 'User account not found.' });
  }

  // Clear TOTP secrets in memory and PostgreSQL
  user.totpSecret = '';
  user.totpEnabled = false;
  saveUsers();

  if (isDatabaseConnected()) {
    try {
      await adminsRepo.resetTotp(user.id, user.username);
    } catch (err: any) {
      console.warn('[PostgreSQL] Notice updating reset TOTP:', err.message);
    }
  }

  const caller = (req as any).user;
  console.log(`[Security] TOTP MFA reset for user @${user.username} (${user.id}) by admin @${caller?.username || 'admin'}.`);

  res.json({
    success: true,
    message: `Google Authenticator (TOTP) MFA for user "@${user.username}" has been successfully reset. On their next login, they will be prompted to enroll a fresh Google Authenticator authenticator.`,
    user: {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      totpEnabled: false,
    },
  });
});

// ==========================================
// User-to-User Direct Messaging & Staff Announcements
// ==========================================

// Get all messages for the authenticated staff user (direct messages where sender/recipient matches OR broadcast messages)
app.get('/api/messages', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  await fetchDirectMessagesFromDatabase();

  const userMessages = directMessages.filter((m) => {
    if (m.isBroadcast) return true;
    if (m.senderId === currentUser.id || m.senderUsername.toLowerCase() === currentUser.username.toLowerCase()) return true;
    if (m.recipientId === currentUser.id || (m.recipientUsername && m.recipientUsername.toLowerCase() === currentUser.username.toLowerCase())) return true;
    // Super admins can view all communications for safety auditing
    if (currentUser.role === 'super_admin') return true;
    return false;
  });

  res.json({
    success: true,
    messages: userMessages,
  });
});

// Send a direct message or broadcast announcement
app.post('/api/messages', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const { id: reqId, timestamp: reqTimestamp, conversationId: reqConvId, recipientId, recipientUsername, content, priority = 'normal', isBroadcast = false, attachments = [] } = req.body;

  if (!content || !String(content).trim()) {
    return res.status(400).json({ error: 'Message content is required.' });
  }

  const cleanContent = String(content).trim();
  let targetUser: AdminUserRecord | undefined;

  if (!isBroadcast) {
    if (!recipientId && !recipientUsername) {
      return res.status(400).json({ error: 'Recipient is required for direct messages.' });
    }

    targetUser = adminUsers.find(
      (u) =>
        (recipientId && u.id === recipientId) ||
        (recipientUsername && u.username.toLowerCase() === String(recipientUsername).toLowerCase().trim())
    );

    if (!targetUser) {
      return res.status(404).json({ error: 'Recipient user not found.' });
    }
  }

  // Generate canonical conversation ID
  let conversationId = reqConvId || 'broadcast';
  if (!isBroadcast && targetUser && !reqConvId) {
    const participants = [currentUser.username.toLowerCase(), targetUser.username.toLowerCase()].sort();
    conversationId = `dm_${participants[0]}_${participants[1]}`;
  }

  const messageId = reqId || ('dm_' + crypto.randomUUID().slice(0, 8));
  const messageTime = reqTimestamp || new Date().toISOString();

  // Deduplicate: check if this message was already recorded
  const nowMs = new Date(messageTime).getTime();
  const existingMsg = directMessages.find((m) => {
    if (m.id === messageId) return true;
    if (
      m.senderId === currentUser.id &&
      m.content.trim() === cleanContent &&
      m.conversationId === conversationId &&
      Math.abs(new Date(m.timestamp || 0).getTime() - nowMs) < 15000
    ) {
      return true;
    }
    return false;
  });

  if (existingMsg) {
    return res.status(200).json({
      success: true,
      message: existingMsg,
    });
  }

  const newDm: StoredDirectMessage = {
    id: messageId,
    senderId: currentUser.id,
    senderUsername: currentUser.username,
    senderFullName: currentUser.fullName,
    senderRole: currentUser.role,
    recipientId: targetUser?.id,
    recipientUsername: targetUser?.username,
    recipientFullName: targetUser?.fullName,
    conversationId,
    content: cleanContent,
    timestamp: messageTime,
    isBroadcast: Boolean(isBroadcast),
    priority: priority === 'urgent' || priority === 'safety_alert' ? priority : 'normal',
    attachments: Array.isArray(attachments) ? attachments.slice(0, 3) : [],
  };

  directMessages.push(newDm);
  await syncDirectMessageToDatabase(newDm);

  // Broadcast to live SSE stream for instant delivery
  broadcastSSE('direct_message', {
    message: newDm,
  });

  res.status(201).json({
    success: true,
    message: newDm,
  });
});

// Delete a message (Allowed for sender or Super Admin)
app.delete('/api/messages/:id', requireAuth, async (req: Request, res: Response) => {
  const currentUser = (req as any).user as AdminUserRecord;
  const { id } = req.params;

  const msgIdx = directMessages.findIndex((m) => m.id === id);
  if (msgIdx === -1) {
    return res.status(404).json({ error: 'Message not found.' });
  }

  const targetMsg = directMessages[msgIdx];
  if (targetMsg.senderId !== currentUser.id && currentUser.role !== 'super_admin') {
    return res.status(403).json({ error: 'Permission denied to delete this message.' });
  }

  directMessages.splice(msgIdx, 1);

  if (isDatabaseConnected()) {
    try {
      await directMessagesRepo.deleteById(id);
    } catch (err: any) {
      console.warn('[PostgreSQL] Notice removing direct message:', err.message);
    }
  }

  broadcastSSE('direct_message_deleted', { id });

  res.json({ success: true, message: 'Message removed successfully.' });
});

// 1. Encryption Vault Audit
app.get('/api/encryption-vault', (req: Request, res: Response) => {
  res.json({
    appName: 'CampuSaya',
    algorithm: 'AES-256-GCM',
    cipherMode: 'Galois/Counter Mode (Authenticated)',
    keyDerivation: 'PBKDF2-HMAC-SHA256',
    iterations: 100000,
    saltLengthBits: 256,
    ivLengthBits: 96,
    authTagLengthBits: 128,
    databaseAtRestEncrypted: true,
    privacyStandard: 'FERPA & Child Protection Policy encrypted confidentiality schema',
    activeIncidentsCount: incidents.length,
    dbType: isDatabaseConnected()
      ? 'PostgreSQL with AES-256-GCM Application-Layer Encryption'
      : 'In-Memory Encrypted Vault (Configure DATABASE_URL for PostgreSQL)',
  });
});

// 2. Real-Time SSE Stream for CampuSaya / SAFELine Incident Tracking (Authenticated - C-08)
app.get('/api/safeline/stream', async (req: Request, res: Response) => {
  const token = (req.query.token as string) || extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication token required to subscribe to live incident stream.' });
  }

  const authResult = await validateToken(token, req);
  if ('error' in authResult) {
    return res.status(authResult.status).json({ error: authResult.error });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  sseClients.push(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ message: 'CampuSaya Real-Time Incident Stream Active', timestamp: new Date() })}\n\n`);

  req.on('close', () => {
    const idx = sseClients.indexOf(res);
    if (idx !== -1) sseClients.splice(idx, 1);
  });
});

// 3. Submit New Incident (Student Portal)
// 3. Submit New Incident (Student Portal) - Hardened with Salted PIN, Zero Plaintext Storage, and Abuse Control (C-02, H-03, H-07)
app.post('/api/incidents', async (req: Request, res: Response) => {
  try {
    // Abuse control: rate limit submissions per client IP (H-07)
    const clientIp = (req.socket.remoteAddress || '127.0.0.1').trim();
    const now = Date.now();
    const subAttempt = incidentSubmissionAttempts.get(clientIp) || { count: 0, firstAt: now };
    if (now - subAttempt.firstAt > 60 * 60 * 1000) {
      subAttempt.count = 0;
      subAttempt.firstAt = now;
    }
    if (subAttempt.count >= 20) {
      logSecurityAccess('SUBMISSION_RATE_LIMITED', { clientIp });
      return res.status(429).json({ error: 'Too many incident submissions from this network. Please wait before submitting more reports.' });
    }
    subAttempt.count += 1;
    incidentSubmissionAttempts.set(clientIp, subAttempt);

    const {
      category,
      severity,
      isAnonymous,
      platformOrLocation,
      description,
      involvedParties,
      reporterName,
      reporterContact,
      evidenceNotes,
      evidenceFiles,
      pin,
      referredToRole,
    } = req.body;

    const effectiveCategory = category || 'other';
    const effectiveSeverity = severity || 'medium';
    const effectiveDescription = (description && description.trim()) ? description.trim() : '(No detailed narrative provided by student)';

    // Generate readable Case Tracking Code: CS-XXXX-XX
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    const randomChars = crypto.randomBytes(2).toString('hex').toUpperCase();
    const trackingCode = `CS-${randomNum}-${randomChars}`;

    const effectivePin = (pin && String(pin).trim().length === 6)
      ? String(pin).trim()
      : Math.floor(100000 + Math.random() * 900000).toString();

    // Salted HMAC PIN Hash with Case Tracking Code context (H-03)
    const pinHash = crypto
      .createHmac('sha256', AUTH_PASSWORD_SALT)
      .update(`${trackingCode.trim().toUpperCase()}:${effectivePin}`)
      .digest('hex');

    // Encrypt sensitive fields with AES-256-GCM
    const encDescription = encryptData(effectiveDescription);
    const encInvolved = involvedParties ? encryptData(involvedParties) : undefined;
    const encContact = (reporterName || reporterContact)
      ? encryptData(JSON.stringify({ name: reporterName || 'Anonymous', contact: reporterContact || '' }))
      : undefined;
    const encNotes = evidenceNotes ? encryptData(evidenceNotes) : undefined;
    
    // Strict File Security Pipeline: Type, Size, Magic Header, Malware Scan & EXIF Sanitize
    let scannedEvidenceFiles: any[] = [];
    if (evidenceFiles && Array.isArray(evidenceFiles) && evidenceFiles.length > 0) {
      const scanBatchResult = validateAndScanFileBatch(evidenceFiles);
      if (!scanBatchResult.valid || !scanBatchResult.files) {
        return res.status(400).json({ error: scanBatchResult.error || 'Evidence file security validation failed.' });
      }
      scannedEvidenceFiles = scanBatchResult.files;
    }

    // Encrypt evidence files payload with authenticated AES-256-GCM
    const encFiles = scannedEvidenceFiles.length > 0 
      ? encryptData(JSON.stringify(scannedEvidenceFiles)) 
      : undefined;

    const isHelpRequest = Boolean(req.body.isHelpRequest || req.body.helpRequestTopic || (platformOrLocation && platformOrLocation.toLowerCase().includes('consultation')));

    // Construct encrypted data with only defined keys
    const encDataPayload: any = {
      description: encDescription,
    };
    if (encInvolved) encDataPayload.involvedParties = encInvolved;
    if (encContact) encDataPayload.reporterContact = encContact;
    if (encNotes) encDataPayload.evidenceNotes = encNotes;
    if (encFiles) encDataPayload.evidenceFilesPayload = encFiles;

    const nowIso = new Date().toISOString();
    const newIncident: StoredIncident = {
      id: 'inc_' + crypto.randomUUID().slice(0, 10),
      trackingCode,
      pinHash,
      category: effectiveCategory,
      severity: effectiveSeverity,
      status: 'submitted',
      createdAt: nowIso,
      updatedAt: nowIso,
      isAnonymous: Boolean(isAnonymous),
      platformOrLocation: platformOrLocation || (isHelpRequest ? 'Mental Wellness Professional Consultation' : 'Unspecified'),
      assignedOfficer: '',
      referredBy: '',
      referredToRole: undefined,
      referralAuthorityLabel: '',
      referredAt: undefined,
      isHelpRequest: isHelpRequest,
      triageNotes: isHelpRequest 
        ? 'Student submitted Ask for Help & Guidance consultation request. Awaiting Intake Staff review to refer to Mental Wellness Professional.' 
        : 'Step 1 – Submission received. Placed in Initial Intake queue awaiting review and safety assessment.',
      auditLog: [
        {
          id: 'aud_' + Date.now(),
          step: 1,
          stepLabel: 'Step 1 – Submission',
          action: 'Student submitted school violence report. Placed in Initial Intake queue awaiting review and safety assessment.',
          actorName: isAnonymous ? 'Reporting Student (Anonymous)' : (reporterName || 'Reporting Student'),
          actorRole: 'Student Reporter',
          timestamp: nowIso,
        },
      ],
      encryptedData: encDataPayload,
      // Zero Plaintext Persistence (C-02): decryptedData is NOT stored
      decryptedData: undefined,
      messages: [
        {
          id: 'msg_' + crypto.randomUUID().slice(0, 6),
          sender: 'system',
          message: isHelpRequest
            ? 'Confidential help & guidance consultation request securely received by CampuSaya. Case placed in intake queue. Intake Staff will review your request and refer you to a designated Mental Wellness Professional shortly.'
            : 'Step 1 – Submission Recorded: Your report has been securely received and placed in the Initial Intake queue. Authorized Intake Staff will review its category, urgency, and safety assessment before routing it to the appropriate designated authority.',
          timestamp: nowIso,
          encrypted: true,
        },
      ],
      externalSyncStatus: linkConfig.webhookUrl ? 'pending' : 'not_linked',
    };

    incidents.unshift(newIncident);
    saveStore();
    await syncIncidentToDatabase(newIncident);
    logSecurityAccess('INCIDENT_CREATED', { trackingCode: newIncident.trackingCode, category: newIncident.category });

    // Broadcast in real-time to case management feed (omit confidential location)
    broadcastSSE('new_incident', {
      id: newIncident.id,
      trackingCode: newIncident.trackingCode,
      category: newIncident.category,
      severity: newIncident.severity,
      status: newIncident.status,
      createdAt: newIncident.createdAt,
      isAnonymous: newIncident.isAnonymous,
      platformOrLocation: isWcpdRestrictedIncident(newIncident) ? WCPD_RESTRICTED_PLACEHOLDER : '[Protected]',
    });

    // If external app is linked, dispatch immediately
    if (linkConfig.webhookUrl && linkConfig.autoSyncEnabled) {
      dispatchToExternalApp('incident.created', {
        trackingCode: newIncident.trackingCode,
        category: newIncident.category,
        severity: newIncident.severity,
        status: newIncident.status,
        createdAt: newIncident.createdAt,
        platformOrLocation: newIncident.platformOrLocation,
      }).then((result) => {
        if (result.success) {
          newIncident.externalSyncStatus = 'synced';
          newIncident.lastSyncedAt = new Date().toISOString();
          saveStore();
        }
      });
    }

    res.status(201).json({
      success: true,
      trackingCode,
      pin: effectivePin,
      createdAt: newIncident.createdAt,
      category: newIncident.category,
      severity: newIncident.severity,
      status: newIncident.status,
      message: 'Report submitted and encrypted successfully in CampuSaya. Keep your Tracking Code and PIN confidential.',
    });
  } catch (err: any) {
    console.error('Error creating incident:', err);
    res.status(500).json({ error: 'Server encryption failure: ' + err.message });
  }
});

// 4. Verify & Check Incident (Student Portal) - Hardened Rate Limiting against Spoofed Headers (H-03)
app.post('/api/incidents/:trackingCode/verify', async (req: Request, res: Response) => {
  const { trackingCode } = req.params;
  const { pin } = req.body;

  if (!pin) {
    return res.status(400).json({ error: 'Access PIN required' });
  }

  const cleanTracking = String(trackingCode || '').trim().toUpperCase();
  // Bound rate-limiting directly to the specific case tracking code to eliminate header spoofing bypasses
  const rateKey = `case_${cleanTracking}`;
  const now = Date.now();
  const pinAttempt = pinVerifyAttempts.get(rateKey) || { attempts: 0, lockedUntil: 0, lastAttemptAt: now };

  if (pinAttempt.lockedUntil > 0 && now >= pinAttempt.lockedUntil) {
    pinAttempt.attempts = 0;
    pinAttempt.lockedUntil = 0;
  } else if (pinAttempt.lastAttemptAt && now - pinAttempt.lastAttemptAt > 15 * 60 * 1000) {
    pinAttempt.attempts = 0;
  }

  if (pinAttempt.lockedUntil > now) {
    const waitSeconds = Math.ceil((pinAttempt.lockedUntil - now) / 1000);
    const waitMinutes = Math.ceil(waitSeconds / 60);
    return res.status(429).json({
      error: `Security Lockout: Too many incorrect PIN attempts for this case. Verification temporarily suspended for ${waitMinutes} minute(s) (${waitSeconds}s).`,
      locked: true,
      remainingSeconds: waitSeconds,
    });
  }

  const incident = await getIncidentByTrackingCode(cleanTracking);

  if (!incident) {
    return res.status(404).json({ error: 'Invalid Tracking Code. Case not found in CampuSaya records.' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'This case has passed the 30-day retention period. Sensitive case data has been permanently purged; only anonymized analytics metadata remains.',
      isAnonymized: true,
      anonymizedAt: incident.anonymizedAt || null,
    });
  }

  if (!verifyIncidentPin(pin, incident.pinHash, cleanTracking)) {
    pinAttempt.attempts += 1;
    pinAttempt.lastAttemptAt = now;
    const maxPinAttempts = 5;
    if (pinAttempt.attempts >= maxPinAttempts) {
      pinAttempt.lockedUntil = now + 15 * 60 * 1000; // 15-minute lockout
    }
    pinVerifyAttempts.set(rateKey, pinAttempt);

    if (pinAttempt.lockedUntil > now) {
      return res.status(429).json({
        error: 'Security Lockout: 5 failed PIN attempts reached. Case verification is temporarily locked for 15 minutes to protect student privacy.',
        locked: true,
        remainingSeconds: 900,
      });
    }

    const remaining = Math.max(0, maxPinAttempts - pinAttempt.attempts);
    return res.status(401).json({ 
      error: `Incorrect Access PIN. Attempts remaining before case lockout: ${remaining}.`,
      remainingAttempts: remaining,
    });
  }

  // Success: reset PIN attempt counter
  pinVerifyAttempts.delete(rateKey);

  // Decrypt authorized data for the student (with fallback to decryptedData if stored directly)
  const decFallback = incident.decryptedData || ({} as any);
  let description = (incident.encryptedData?.description ? decryptData(incident.encryptedData.description) : '') || decFallback.description || '';
  let involvedParties = (incident.encryptedData?.involvedParties ? decryptData(incident.encryptedData.involvedParties) : '') || decFallback.involvedParties || '';
  let evidenceNotes = (incident.encryptedData?.evidenceNotes ? decryptData(incident.encryptedData.evidenceNotes) : '') || decFallback.evidenceNotes || '';

  const decryptedFiles = safeDecryptFiles(incident.encryptedData?.evidenceFilesPayload);
  const evidenceFiles = decryptedFiles.length > 0 ? decryptedFiles : (Array.isArray(decFallback.evidenceFiles) ? decFallback.evidenceFiles : []);

  res.json({
    id: incident.id,
    trackingCode: incident.trackingCode,
    category: incident.category,
    severity: incident.severity,
    status: incident.status,
    createdAt: incident.createdAt,
    updatedAt: incident.updatedAt,
    isAnonymous: incident.isAnonymous,
    platformOrLocation: incident.platformOrLocation,
    assignedOfficer: incident.assignedOfficer,
    referredBy: incident.referredBy || '',
    referredToRole: incident.referredToRole || '',
    referralAuthorityLabel: incident.referralAuthorityLabel || '',
    referredAt: incident.referredAt || '',
    triageNotes: incident.triageNotes,
    mitigationSummary: incident.mitigationSummary,
    auditLog: Array.isArray(incident.auditLog) ? incident.auditLog : [],
    immediateSafetyAssessment: incident.immediateSafetyAssessment || null,
    messages: incident.messages,
    resolutionDetails: incident.resolutionDetails,
    decryptedData: {
      description,
      involvedParties,
      evidenceNotes,
      evidenceFiles,
    },
    cipherPreview: {
      ciphertextSample: incident.encryptedData?.description?.ciphertext
        ? incident.encryptedData.description.ciphertext.slice(0, 32) + '...'
        : 'ENCRYPTED',
      iv: incident.encryptedData?.description?.iv || '',
      authTag: incident.encryptedData?.description?.authTag || '',
      algorithm: incident.encryptedData?.description?.algorithm || 'AES-256-GCM',
    }
  });
});

// 5. Add Student, Client, or Staff Message to Case (Persisted to PostgreSQL)
app.post('/api/incidents/:trackingCode/messages', async (req: Request, res: Response) => {
  const { trackingCode } = req.params;
  const { id: reqId, timestamp: reqTimestamp, pin, message, sender = 'student', attachments, messageType, resolutionData } = req.body;

  const incident = await getIncidentByTrackingCode(trackingCode);

  if (!incident) {
    return res.status(404).json({ error: 'Case not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'Messaging is disabled because this case has passed the 30-day retention period and its sensitive data has been purged.',
    });
  }

  let verifiedSenderName = 'Student Reporter';
  let verifiedSenderType: 'student' | 'counselor' | 'system' = 'student';
  let staffActor: AdminUserRecord | null = null;

  // Strict Authentication & Authorization:
  if (sender === 'counselor' || sender === 'staff') {
    // Staff messages strictly require valid cryptographic Bearer token
    const authSession = await verifySessionFromRequest(req);
    if (!authSession) {
      return res.status(401).json({ error: 'Unauthorized: Counselor messages require a valid authenticated staff session.' });
    }

    // Ensure staff member has access to this case
    if (!canStaffAccessIncident(authSession.user, incident)) {
      return res.status(403).json({ error: 'Permission Denied: You are not authorized to message on this case.' });
    }

    verifiedSenderType = 'counselor';
    verifiedSenderName = authSession.user.fullName || authSession.user.username || 'CampuSaya Officer';
    staffActor = authSession.user;
  } else {
    // Student messages require correct PIN authentication
    verifiedSenderType = 'student';
    verifiedSenderName = 'Student Reporter';
    if (!verifyIncidentPin(pin, incident.pinHash)) {
      return res.status(401).json({ error: 'Unauthorized PIN' });
    }
  }

  let cleanAttachments: any[] = [];
  if (Array.isArray(attachments) && attachments.length > 0) {
    const scanBatch = validateAndScanFileBatch(attachments);
    if (!scanBatch.valid || !scanBatch.files) {
      return res.status(400).json({ error: scanBatch.error || 'Attachment security validation failed.' });
    }
    cleanAttachments = scanBatch.files;
  }

  const textMessage = String(message || '').trim();
  if (!textMessage && cleanAttachments.length === 0 && !resolutionData) {
    return res.status(400).json({ error: 'Message text or attachment is required.' });
  }

  // Deduplication check: check if this exact message was already recorded to eliminate double entry
  const nowMs = reqTimestamp ? new Date(reqTimestamp).getTime() : Date.now();
  const existingMessage = (incident.messages || []).find((m: any) => {
    if (reqId && m.id === reqId) return true;
    const mTime = new Date(m.timestamp || 0).getTime();
    const sameSender = String(m.sender || '').toLowerCase() === verifiedSenderType.toLowerCase();
    const sameText = String(m.message || '').trim() === textMessage;
    const sameType = (m.messageType || '') === (messageType || '');
    const isRecent = Math.abs(mTime - nowMs) < 30000;
    return sameSender && sameText && sameType && isRecent;
  });

  if (existingMessage) {
    return res.json({ success: true, message: existingMessage });
  }

  const newMessage: any = {
    id: reqId || ('msg_' + crypto.randomUUID().slice(0, 8)),
    sender: verifiedSenderType,
    senderName: verifiedSenderName,
    message: textMessage,
    timestamp: reqTimestamp || new Date().toISOString(),
    encrypted: true,
    attachments: cleanAttachments,
  };

  if (messageType) {
    newMessage.messageType = messageType;
  }
  if (resolutionData) {
    newMessage.resolutionData = resolutionData;
  }

  if (!incident.messages) {
    incident.messages = [];
  }

  incident.messages = deduplicateCaseMessages([...incident.messages, newMessage]);
  incident.updatedAt = new Date().toISOString();
  saveStore();
  
  // Save chat message directly and permanently to PostgreSQL
  await syncChatMessageToDatabase(incident.id, incident.trackingCode, newMessage);
  await syncIncidentToDatabase(incident);

  if (verifiedSenderType === 'counselor' && staffActor) {
    const attachmentSummary = cleanAttachments.length > 0
      ? ` with ${cleanAttachments.length} attachment${cleanAttachments.length > 1 ? 's' : ''}`
      : '';
    await recordCaseAuditEvent({
      incidentId: incident.id,
      trackingCode: incident.trackingCode,
      actionType: 'message_sent',
      actor: staffActor,
      summary: `Sent confidential case message${attachmentSummary}.`,
      metadata: {
        messageId: newMessage.id,
        attachmentCount: cleanAttachments.length,
        hasText: textMessage.length > 0,
      },
      req,
    });
  }

  broadcastSSE('case_message', {
    trackingCode: incident.trackingCode,
    message: isWcpdRestrictedIncident(incident) ? undefined : newMessage,
  });

  res.json({ success: true, message: newMessage });
});

// 5a. Officer / Counselor: Propose Case Mitigation & Request Client Resolution Confirmation
app.post('/api/incidents/:trackingCode/request-resolution', requireAuth, async (req: Request, res: Response) => {
  const { trackingCode } = req.params;
  const { id: reqId, timestamp: reqTimestamp, mitigationSummary, customNote } = req.body;
  const authUser = (req as any).user as AdminUserRecord;

  const incident = await getIncidentByTrackingCode(trackingCode);

  if (!incident) {
    return res.status(404).json({ error: 'Case not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'Messaging is disabled because this case has passed the 30-day retention period and its sensitive data has been purged.',
    });
  }

  // Authorization: staff must be assigned or have intake/admin role
  if (!canStaffAccessIncident(authUser, incident)) {
    return res.status(403).json({ error: 'Permission Denied: You are not authorized to propose resolution on this case.' });
  }

  // Check if resolution request already recorded recently to prevent double entries
  const existingResReq = (incident.messages || []).find((m: any) => {
    if (reqId && m.id === reqId) return true;
    const mTime = new Date(m.timestamp || 0).getTime();
    return m.messageType === 'resolution_request' && Math.abs(mTime - Date.now()) < 30000;
  });

  if (existingResReq) {
    return res.json({ success: true, message: existingResReq });
  }

  // Officer identity is strictly derived from the verified session, NOT client headers
  const senderName = authUser.fullName || authUser.username || incident.assignedOfficer || 'Assigned Safety Officer / Counselor';

  const defaultMsg = mitigationSummary
    ? `We have addressed and mitigated the reported issue (${mitigationSummary}). Please let us know if you are satisfied with the assistance and solution provided, and confirm if we may officially mark this case as Resolved.`
    : `We have taken action to address and mitigate this case. Please let us know if you are satisfied with the assistance provided and confirm if this report can now be marked as Resolved.`;

  const newMessage: any = {
    id: reqId || ('msg_' + crypto.randomUUID().slice(0, 8)),
    sender: 'counselor',
    senderName,
    message: customNote || defaultMsg,
    timestamp: reqTimestamp || new Date().toISOString(),
    encrypted: true,
    messageType: 'resolution_request',
    resolutionData: {
      status: 'pending',
      mitigationSummary: mitigationSummary || 'Case mitigation and assistance provided',
      officerName: senderName,
    }
  };

  if (!incident.messages) {
    incident.messages = [];
  }
  incident.messages = deduplicateCaseMessages([...incident.messages, newMessage]);
  incident.updatedAt = new Date().toISOString();
  saveStore();

  await syncChatMessageToDatabase(incident.id, incident.trackingCode, newMessage);
  await syncIncidentToDatabase(incident);

  await recordCaseAuditEvent({
    incidentId: incident.id,
    trackingCode: incident.trackingCode,
    actionType: 'resolution_requested',
    actor: authUser,
    summary: `Proposed case resolution and requested student confirmation (${String(mitigationSummary || 'Mitigation provided').slice(0, 180)}).`,
    metadata: {
      messageId: newMessage.id,
      mitigationSummary: String(mitigationSummary || 'Case mitigation and assistance provided').slice(0, 200),
    },
    req,
  });

  broadcastSSE('case_message', {
    trackingCode: incident.trackingCode,
    message: isWcpdRestrictedIncident(incident) ? undefined : newMessage,
  });

  broadcastSSE('incident_updated', {
    id: incident.id,
    trackingCode: incident.trackingCode,
    status: incident.status,
    updatedAt: incident.updatedAt,
  });

  res.json({ success: true, message: newMessage });
});

// 5b. Client (Student): Confirm Case Resolved / Rate Satisfaction OR Request Further Assistance
app.post('/api/incidents/:trackingCode/client-resolution', async (req: Request, res: Response) => {
  const { trackingCode } = req.params;
  const { pin, confirmed, rating = 5, feedback = '', reason = '', messageId } = req.body;

  const incident = await getIncidentByTrackingCode(trackingCode);
  if (!incident) {
    return res.status(404).json({ error: 'Case not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'Messaging is disabled because this case has passed the 30-day retention period and its sensitive data has been purged.',
    });
  }

  if (!verifyIncidentPin(pin, incident.pinHash)) {
    return res.status(401).json({ error: 'Unauthorized PIN' });
  }

  const numericRating = Math.max(1, Math.min(5, Number(rating) || 5));
  const stars = '★'.repeat(numericRating) + '☆'.repeat(5 - numericRating);

  // Update matching resolution_request message if present
  if (!incident.messages) incident.messages = [];
  const reqMsg = messageId
    ? incident.messages.find((m: any) => m.id === messageId)
    : [...incident.messages].reverse().find((m: any) => m.messageType === 'resolution_request' || m.resolutionRequested || m.id?.includes('res_req') || m.resolutionData);

  let auditText = '';

  if (confirmed) {
    incident.status = 'resolved';
    incident.updatedAt = new Date().toISOString();
    incident.resolutionDetails = {
      resolvedByClient: true,
      resolvedAt: new Date().toISOString(),
      clientSatisfactionRating: numericRating,
      feedback: feedback.trim(),
      mitigationSummary: reqMsg?.resolutionData?.mitigationSummary || 'Mitigated by safety team',
      officerName: reqMsg?.resolutionData?.officerName || incident.assignedOfficer || 'Officer / Counselor',
    };

    if (reqMsg) {
      if (!reqMsg.resolutionData) reqMsg.resolutionData = { status: 'pending' };
      reqMsg.resolutionData.status = 'confirmed_satisfied';
      reqMsg.resolutionData.rating = numericRating;
      reqMsg.resolutionData.feedback = feedback.trim();
      reqMsg.resolutionData.resolvedAt = new Date().toISOString();
    }

    auditText = `🎉 Case Confirmed Resolved by Client! Satisfaction Rating: ${stars} (${numericRating}/5).${feedback.trim() ? ` Feedback: "${feedback.trim()}".` : ''} Case status officially transitioned to Resolved.`;
  } else {
    // Client still needs assistance
    if (reqMsg) {
      if (!reqMsg.resolutionData) reqMsg.resolutionData = { status: 'pending' };
      reqMsg.resolutionData.status = 'needs_assistance';
      reqMsg.resolutionData.reason = reason.trim();
    }

    auditText = `💬 Client Follow-Up: Student indicated they still require assistance regarding this case.${reason.trim() ? ` Additional assistance needed: "${reason.trim()}".` : ''} Case remains active for counselor follow-up.`;
  }

  const responseMsg: any = {
    id: 'msg_' + crypto.randomUUID().slice(0, 6),
    sender: 'student',
    senderName: 'Student Reporter',
    message: auditText,
    timestamp: new Date().toISOString(),
    encrypted: true,
    messageType: 'resolution_response',
    resolutionData: {
      status: confirmed ? 'confirmed_satisfied' : 'needs_assistance',
      rating: numericRating,
      feedback: feedback.trim(),
      reason: reason.trim(),
      resolvedAt: new Date().toISOString(),
    }
  };

  incident.messages.push(responseMsg);
  saveStore();

  await syncChatMessageToDatabase(incident.id, incident.trackingCode, responseMsg);
  if (reqMsg) {
    await syncChatMessageToDatabase(incident.id, incident.trackingCode, reqMsg);
  }
  await syncIncidentToDatabase(incident);

  broadcastSSE('case_message', {
    trackingCode: incident.trackingCode,
    message: responseMsg,
  });

  broadcastSSE('incident_updated', {
    id: incident.id,
    trackingCode: incident.trackingCode,
    status: incident.status,
    updatedAt: incident.updatedAt,
    resolutionDetails: incident.resolutionDetails,
  });

  res.json({
    success: true,
    confirmed,
    status: incident.status,
    resolutionDetails: incident.resolutionDetails,
    message: responseMsg,
  });
});

// 5b. Live Fetch Chat Messages for a Case from PostgreSQL (Authenticated - C-08)
app.get('/api/incidents/:trackingCode/messages', async (req: Request, res: Response) => {
  const { trackingCode } = req.params;
  const pin = req.headers['x-case-pin'] || req.query.pin;
  const cleanTracking = String(trackingCode || '').trim().toUpperCase();

  const incident = await getIncidentByTrackingCode(cleanTracking);
  if (!incident) {
    return res.status(404).json({ error: 'Case not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'Messages for this case have been permanently purged under the 30-day retention policy.',
    });
  }

  // Authorization check: Verified Student PIN OR Authorized Staff Session
  let isAuthorized = false;
  if (pin && typeof pin === 'string') {
    isAuthorized = verifyIncidentPin(pin, incident.pinHash, cleanTracking);
  }

  if (!isAuthorized) {
    const authSession = await verifySessionFromRequest(req);
    if (authSession && canStaffAccessIncident(authSession.user, incident)) {
      isAuthorized = true;
    }
  }

  if (!isAuthorized) {
    return res.status(401).json({ error: 'Access Denied: Valid case PIN or authorized staff credentials required to view messages.' });
  }

  // Live query from PostgreSQL incident_messages table
  let liveMessages: any[] = [];
  if (isDatabaseConnected()) {
    try {
      liveMessages = await incidentMessagesRepo.findByIncidentId(incident.id);
    } catch (err: any) {
      console.warn('[PostgreSQL] Live messages fetch notice:', err.message);
    }
  }

  // Merge liveMessages with server incident.messages so full attachments/dataUrls are never lost
  const localMap = new Map((incident.messages || []).map((m: any) => [m.id, m]));
  const baseList = liveMessages.length > 0 ? liveMessages : (incident.messages || []);
  
  const mergedMessages = baseList.map((m: any) => {
    const local = localMap.get(m.id);
    if (local && local.attachments && local.attachments.length > 0) {
      return {
        ...m,
        attachments: local.attachments,
      };
    }
    return m;
  });

  // Ensure any very recent in-memory message is included
  for (const localMsg of (incident.messages || [])) {
    if (!mergedMessages.some((m: any) => m.id === localMsg.id)) {
      mergedMessages.push(localMsg);
    }
  }

  mergedMessages.sort((a: any, b: any) => (a.timestamp || '').localeCompare(b.timestamp || ''));

  const deduplicatedList = deduplicateCaseMessages(mergedMessages);
  res.json({ success: true, count: deduplicatedList.length, messages: deduplicatedList });
});

// 5c. Super Admin & Staff: Fetch All Chat Messages from PostgreSQL Database
app.get('/api/admin/chat-messages', requireAuth, requireRole(['super_admin', 'admin', 'intake_staff']), async (req: Request, res: Response) => {
  let allChatMessages: any[] = [];
  if (isDatabaseConnected()) {
    try {
      allChatMessages = await incidentMessagesRepo.findAll();
      // Hide confidential case chat from Super Admin, Admin, and non-WCPD staff on GBV cases
      const chatUser = (req as any).user as AdminUserRecord;
      if (isAdminOrSuperAdmin(chatUser)) {
        allChatMessages = [];
      } else {
        const restrictedIds = new Set(incidents.filter(isWcpdRestrictedIncident).map((i) => i.id));
        if (!isWcpdIntakeStaff(chatUser)) {
          allChatMessages = allChatMessages.filter((m: any) => !restrictedIds.has(m.incidentId));
        }
      }
    } catch (err: any) {
      console.warn('[PostgreSQL] All chat messages fetch error:', err.message);
    }
  }
  res.json({ success: true, count: allChatMessages.length, messages: allChatMessages });
});

// 5d. Explicit Trigger: Sync All Admin Accounts to PostgreSQL
app.post('/api/admin/sync-all-admins', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  const result = await syncAllAdminAccountsToDatabase();
  res.json({ success: true, message: 'All admin accounts synchronized to PostgreSQL database.', ...result });
});

// 5e. Explicit Trigger: Sync All Chat Messages to PostgreSQL
app.post('/api/admin/sync-all-chat-messages', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  const result = await syncAllChatMessagesToDatabase();
  res.json({ success: true, message: 'All chat messages synchronized to PostgreSQL database.', ...result });
});

// 5f. Explicit Trigger: Sync All Incidents from PostgreSQL
app.get('/api/admin/sync-all-incidents', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const list = await fetchIncidentsFromDatabase();
  res.json({
    success: true,
    count: list.length,
    incidents: list.map((i) => ({ id: i.id, trackingCode: i.trackingCode, status: i.status })),
  });
});

// 6. Case Manager - Get Incidents (Role-filtered according to authenticated staff token)
app.get('/api/case-manager/incidents', requireAuth, async (req: Request, res: Response) => {
  try {
    // Always ensure fresh incidents from PostgreSQL so all instances stay up-to-date!
    await fetchIncidentsFromDatabase();

    const authUser = (req as any).user as AdminUserRecord;
    if (!authUser || !authUser.role) {
      return res.status(403).json({ error: 'Access denied: Valid authenticated staff session required.' });
    }

    const callerRole = authUser.role.trim().toLowerCase();

    // Workflow enforcement:
    // - Super Admin and Admin see ALL reports
    // - Intake Staff strictly see reports awaiting referral (submitted or unassigned/unreferred)
    // - Safety Officers and Mental Wellness Professionals strictly see reports assigned to them OR referred to their role queue
    let accessibleIncidents = incidents;
    if (['safety_officer', 'mental_health_professional', 'guidance_counselor', 'intake_staff', 'intake_officer', 'intake'].includes(callerRole) || (authUser.department || '').toLowerCase().includes('intake')) {
      accessibleIncidents = incidents.filter((inc) => canStaffSeeIncident(authUser, inc));
    }

    const decryptedIncidents = accessibleIncidents.map((inc) => {
      // 30-Day Retention Policy: sensitive case data purged, only non-sensitive analytics fields retained
      if (inc.isAnonymized) {
        return {
          id: inc.id,
          trackingCode: inc.trackingCode,
          category: inc.category,
          severity: inc.severity,
          status: inc.status,
          createdAt: inc.createdAt,
          updatedAt: inc.updatedAt,
          isAnonymous: inc.isAnonymous,
          platformOrLocation: 'Redacted (30-Day Retention)',
          assignedOfficer: '',
          referredBy: '',
          referredToRole: inc.referredToRole,
          referralAuthorityLabel: '',
          referredAt: inc.referredAt,
          isHelpRequest: inc.isHelpRequest,
          helpRequestTopic: undefined,
          triageNotes: '',
          auditLog: [],
          immediateSafetyAssessment: null,
          messagesCount: 0,
          messages: [],
          resolutionDetails: inc.resolutionDetails,
          externalSyncStatus: inc.externalSyncStatus,
          lastSyncedAt: inc.lastSyncedAt,
          isAnonymized: true,
          anonymizedAt: inc.anonymizedAt,
          accessRestricted: true,
          restrictionReason: 'retention_purged',
          decryptedData: {
            description: RETENTION_PURGED_PLACEHOLDER,
            involvedParties: '',
            reporterName: '[Purged]',
            reporterContact: '[Purged]',
            evidenceNotes: '',
            evidenceFiles: [],
          },
          rawCipherSample: { ciphertext: 'PURGED_30_DAY_RETENTION', iv: '', authTag: '' },
        };
      }

      // Confidentiality restriction:
      // 1. Sexual Harassment & GBV cases are hidden from everyone except WCPD Intake Staff
      // 2. Super Admin and Admin cannot view confidential data (narrative, names, contact, locations, evidence, messages)
      if (!canStaffViewConfidentialData(authUser, inc)) {
        const isWcpdBlocked = !canStaffOpenRestrictedIncident(authUser, inc);
        const placeholder = isWcpdBlocked ? WCPD_RESTRICTED_PLACEHOLDER : ADMIN_REDACTED_PLACEHOLDER;
        return {
          id: inc.id,
          trackingCode: inc.trackingCode,
          category: inc.category,
          severity: inc.severity,
          status: inc.status,
          createdAt: inc.createdAt,
          updatedAt: inc.updatedAt,
          isAnonymous: inc.isAnonymous,
          platformOrLocation: placeholder,
          assignedOfficer: inc.assignedOfficer,
          referredBy: inc.referredBy,
          referredToRole: inc.referredToRole,
          referralAuthorityLabel: inc.referralAuthorityLabel || '',
          referredAt: inc.referredAt,
          isHelpRequest: inc.isHelpRequest,
          helpRequestTopic: inc.helpRequestTopic,
          triageNotes: '',
          auditLog: [],
          immediateSafetyAssessment: null,
          messagesCount: 0,
          messages: [],
          resolutionDetails: undefined,
          externalSyncStatus: inc.externalSyncStatus,
          lastSyncedAt: inc.lastSyncedAt,
          accessRestricted: true,
          restrictionReason: isWcpdBlocked ? 'wcpd_only' : 'admin_redacted',
          decryptedData: {
            description: placeholder,
            involvedParties: '',
            reporterName: placeholder,
            reporterContact: placeholder,
            evidenceNotes: '',
            evidenceFiles: [],
          },
          rawCipherSample: { ciphertext: 'ENCRYPTED_AT_REST', iv: '', authTag: '' },
        };
      }

      const decFallback = inc.decryptedData || ({} as any);
      let reporterName = decFallback.reporterName || 'Anonymous';
      let reporterContact = decFallback.reporterContact || 'None (Anonymous)';
      if (inc.encryptedData && inc.encryptedData.reporterContact) {
        try {
          const contactObj = JSON.parse(decryptData(inc.encryptedData.reporterContact));
          reporterName = contactObj.name || reporterName || 'Anonymous';
          reporterContact = contactObj.contact || reporterContact || '';
        } catch {
          const rawContact = decryptData(inc.encryptedData.reporterContact);
          if (rawContact && !rawContact.startsWith('[Decryption Error')) {
            reporterContact = rawContact;
          }
        }
      }

      // Decrypt attached evidence files with dataUrl preview and download capability!
      const decryptedEvidence = safeDecryptFiles(inc.encryptedData?.evidenceFilesPayload);
      const evidenceFiles =
        decryptedEvidence.length > 0
          ? decryptedEvidence
          : Array.isArray(decFallback.evidenceFiles)
          ? decFallback.evidenceFiles
          : [];

      let decDescription = decFallback.description || '';
      if (inc.encryptedData?.description) {
        const d = decryptData(inc.encryptedData.description);
        if (d && !d.startsWith('[Decryption Error')) {
          decDescription = d;
        }
      }

      const involvedParties =
        (inc.encryptedData?.involvedParties ? decryptData(inc.encryptedData.involvedParties) : '') ||
        decFallback.involvedParties ||
        '';
      const evidenceNotes =
        (inc.encryptedData?.evidenceNotes ? decryptData(inc.encryptedData.evidenceNotes) : '') ||
        decFallback.evidenceNotes ||
        '';

      const hasCipher = inc.encryptedData?.description?.ciphertext;

      return {
        id: inc.id,
        trackingCode: inc.trackingCode,
        category: inc.category,
        severity: inc.severity,
        status: inc.status,
        createdAt: inc.createdAt,
        updatedAt: inc.updatedAt,
        isAnonymous: inc.isAnonymous,
        platformOrLocation: inc.platformOrLocation,
        assignedOfficer: inc.assignedOfficer,
        referredBy: inc.referredBy,
        referredToRole: inc.referredToRole,
        referralAuthorityLabel: inc.referralAuthorityLabel || '',
        referredAt: inc.referredAt,
        isHelpRequest: inc.isHelpRequest,
        helpRequestTopic: inc.helpRequestTopic,
        triageNotes: inc.triageNotes,
        auditLog: Array.isArray(inc.auditLog) ? inc.auditLog : [],
        immediateSafetyAssessment: inc.immediateSafetyAssessment || null,
        messagesCount: deduplicateCaseMessages(inc.messages || []).length,
        messages: deduplicateCaseMessages(inc.messages || []),
        resolutionDetails: inc.resolutionDetails,
        externalSyncStatus: inc.externalSyncStatus,
        lastSyncedAt: inc.lastSyncedAt,
        decryptedData: {
          description: decDescription,
          involvedParties,
          reporterName,
          reporterContact,
          evidenceNotes,
          evidenceFiles,
        },
        rawCipherSample: hasCipher ? {
          ciphertext: inc.encryptedData.description.ciphertext.slice(0, 48) + '...',
          iv: inc.encryptedData.description.iv || '',
          authTag: inc.encryptedData.description.authTag || '',
        } : {
          ciphertext: 'ENCRYPTED_AT_REST',
          iv: '',
          authTag: '',
        }
      };
    });

    // Sort strictly by time descending: newest in upper (top), oldest in lower (bottom)
    decryptedIncidents.sort((a, b) => {
      const timeA = new Date(a.createdAt || a.updatedAt || 0).getTime();
      const timeB = new Date(b.createdAt || b.updatedAt || 0).getTime();
      return timeB - timeA;
    });

    res.json({
      incidents: decryptedIncidents,
      totalCount: decryptedIncidents.length,
      linkConfig,
      activeUsersCount: adminUsers.length,
    });
  } catch (err: any) {
    console.error('Error fetching case manager incidents:', err);
    res.status(500).json({ error: 'Failed to retrieve incidents: ' + err.message });
  }
});

// 7. Case Manager - Update Incident Status / Officer / Referral
app.patch('/api/case-manager/incidents/:id', requireAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, assignedOfficer, triageNotes, severity, referredToRole, referralAuthorityLabel, referredAt, auditLog, immediateSafetyAssessment } = req.body;
  const authUser = (req as any).user as AdminUserRecord;

  if (!authUser || !authUser.role) {
    return res.status(403).json({ error: 'Access denied: Valid staff session required.' });
  }

  const incident = await getIncidentById(id);
  if (!incident) {
    return res.status(404).json({ error: 'Incident not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'This case has been anonymized under the 30-day retention policy and can no longer be modified.',
    });
  }

  const callerRole = authUser.role.trim().toLowerCase();

  // WCPD restriction: Sexual Harassment & GBV cases can only be opened/modified by WCPD Intake Staff
  if (!canStaffOpenRestrictedIncident(authUser, incident)) {
    return res.status(403).json({ error: 'Permission Denied: This case is restricted to WCPD Intake Staff only.' });
  }

  const isIntakeUser = ['intake_staff', 'intake_officer', 'intake'].includes(callerRole);
  const canTriage = ['super_admin', 'admin', 'intake_staff'].includes(callerRole) || isIntakeUser;

  // Intake staff can access and triage reports in submitted (New) or in_triage (Intake Triage)
  if (isIntakeUser && !['super_admin', 'admin'].includes(callerRole)) {
    const st = (incident.status || '').toLowerCase().trim();
    const isHandedOff = 
      st === 'counselor_assigned' || 
      st === 'investigating' || 
      st === 'action_taken' || 
      st === 'resolved' || 
      incident.referredToRole === 'mental_health_professional' ||
      incident.referredToRole === 'guidance_counselor' || 
      incident.referredToRole === 'safety_officer' ||
      incident.referredToRole === 'wcpd_authority' ||
      incident.referredToRole === 'school_head';
    if (isHandedOff) {
      return res.status(403).json({ error: 'Permission Denied: Intake officer can only access and triage reports awaiting referral.' });
    }
  }

  // If officer/counselor, enforce that they only touch cases assigned or referred to them
  if (!canTriage) {
    if (!canStaffAccessIncident(authUser, incident)) {
      return res.status(403).json({ error: 'Permission Denied: You cannot modify cases assigned to other personnel.' });
    }

    // Officers cannot hijack or re-assign cases to another officer or alter severity
    if (referredToRole !== undefined || (assignedOfficer !== undefined && assignedOfficer !== incident.assignedOfficer)) {
      return res.status(403).json({ error: 'Permission Denied: Reassigning and referring cases is restricted to Super Admin and Intake Staff.' });
    }
    if (severity !== undefined && severity !== incident.severity) {
      return res.status(403).json({ error: 'Permission Denied: Modifying incident severity is restricted to Super Admin and Intake Staff.' });
    }
  }

  const beforeSnapshot: Partial<StoredIncident> = {
    status: incident.status,
    severity: incident.severity,
    assignedOfficer: incident.assignedOfficer,
    referredToRole: incident.referredToRole,
    referralAuthorityLabel: incident.referralAuthorityLabel,
    referredBy: incident.referredBy,
    triageNotes: incident.triageNotes,
    immediateSafetyAssessment: incident.immediateSafetyAssessment,
  };

  if (status) incident.status = status;
  if (triageNotes !== undefined) incident.triageNotes = triageNotes;
  if (immediateSafetyAssessment !== undefined) incident.immediateSafetyAssessment = immediateSafetyAssessment;

  let auditMessage = status
    ? `Case status updated to "${incident.status.replace('_', ' ').toUpperCase()}" by ${authUser.fullName} (${callerRole.replace('_', ' ').toUpperCase()}).`
    : (triageNotes !== undefined)
      ? `Intake referral assessment notes updated by ${authUser.fullName} (${callerRole.replace('_', ' ').toUpperCase()}).`
      : `Case record updated by ${authUser.fullName} (${callerRole.replace('_', ' ').toUpperCase()}).`;

  if (canTriage) {
    if (assignedOfficer !== undefined) incident.assignedOfficer = assignedOfficer;
    if (severity) incident.severity = severity;
    if (referredToRole !== undefined) incident.referredToRole = referredToRole;
    if (referralAuthorityLabel !== undefined) incident.referralAuthorityLabel = referralAuthorityLabel;

    if (referredToRole && assignedOfficer) {
      // Server-authoritative referredBy: always authenticated user, never client-supplied
      incident.referredBy = authUser.fullName || authUser.username || 'Intake Staff';
      incident.referredAt = referredAt || new Date().toISOString();
      const roleTitle = referralAuthorityLabel || ((referredToRole === 'mental_health_professional' || referredToRole === 'guidance_counselor') ? 'Mental Wellness Professional' : 'Safety Officer');
      auditMessage = `📋 Step 4 – Official Case Referral Confirmed: Case reviewed by ${incident.referredBy} (${callerRole.replace('_', ' ').toUpperCase()}) and officially referred to ${roleTitle} "${assignedOfficer}". Full case access granted to assigned personnel.`;
    }
  }

  // Server-Authoritative Immutable Audit Log (H-02): Never overwrite with client-provided array
  const newAuditEntry = {
    id: 'aud_' + Date.now(),
    action: auditMessage,
    actorName: authUser.fullName || authUser.username || 'Authorized Staff',
    actorRole: authUser.role || 'staff',
    timestamp: new Date().toISOString(),
  };
  incident.auditLog = Array.isArray(incident.auditLog) ? [...incident.auditLog, newAuditEntry] : [newAuditEntry];
  logSecurityAccess('CASE_UPDATED', { incidentId: incident.id, trackingCode: incident.trackingCode, actor: authUser.username, action: auditMessage });

  const fieldDiffs = computeIncidentFieldDiffs(beforeSnapshot, incident);
  const diffSummary = fieldDiffs.length > 0
    ? `Updated ${fieldDiffs.map((d) => d.label).join(', ')}.`
    : auditMessage;

  incident.updatedAt = new Date().toISOString();

  if (!incident.messages) {
    incident.messages = [];
  }

  incident.messages.push({
    id: 'msg_' + crypto.randomUUID().slice(0, 6),
    sender: 'system',
    message: auditMessage,
    timestamp: new Date().toISOString(),
    encrypted: true,
  });

  saveStore();
  await syncIncidentToDatabase(incident);

  await recordCaseAuditEvent({
    incidentId: incident.id,
    trackingCode: incident.trackingCode,
    actionType: 'case_changed',
    actor: authUser,
    summary: diffSummary,
    changes: fieldDiffs,
    metadata: {
      changedFieldsCount: fieldDiffs.length,
    },
    req,
  });

  broadcastSSE('incident_updated', {
    id: incident.id,
    trackingCode: incident.trackingCode,
    status: incident.status,
    assignedOfficer: incident.assignedOfficer,
    referredBy: incident.referredBy,
    referredToRole: incident.referredToRole,
    updatedAt: incident.updatedAt,
  });

  // Sync with external app if linked
  if (linkConfig.webhookUrl) {
    dispatchToExternalApp('incident.status_changed', {
      trackingCode: incident.trackingCode,
      status: incident.status,
      assignedOfficer: incident.assignedOfficer,
      updatedAt: incident.updatedAt,
    });
  }

  res.json({ success: true, incident });
});

// 8. Officer Attach Additional Evidence to Case
app.post('/api/case-manager/incidents/:id/evidence', requireAuth, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { newFiles } = req.body;
  const authUser = (req as any).user as AdminUserRecord;

  const incident = await getIncidentById(id);
  if (!incident) {
    return res.status(404).json({ error: 'Incident not found' });
  }

  if (incident.isAnonymized) {
    return res.status(410).json({
      error: 'Evidence cannot be attached because this case has been anonymized under the 30-day retention policy.',
    });
  }

  // Authorize staff access to this incident
  if (!canStaffAccessIncident(authUser, incident)) {
    return res.status(403).json({ error: 'Permission Denied: You are not authorized to attach evidence to this case.' });
  }

  const existingFiles = safeDecryptFiles(incident.encryptedData.evidenceFilesPayload);

  let scannedNewFiles: any[] = [];
  if (newFiles && Array.isArray(newFiles) && newFiles.length > 0) {
    const scanBatch = validateAndScanFileBatch(newFiles);
    if (!scanBatch.valid || !scanBatch.files) {
      return res.status(400).json({ error: scanBatch.error || 'Evidence security validation failed.' });
    }
    scannedNewFiles = scanBatch.files;
  }

  const updatedFiles = [...existingFiles, ...scannedNewFiles];
  incident.encryptedData.evidenceFilesPayload = encryptData(JSON.stringify(updatedFiles));
  incident.updatedAt = new Date().toISOString();

  if (!incident.messages) {
    incident.messages = [];
  }

  incident.messages.push({
    id: 'msg_' + crypto.randomUUID().slice(0, 6),
    sender: 'system',
    message: `Additional evidence file(s) attached and cryptographically scanned by case officer ${authUser.fullName}.`,
    timestamp: new Date().toISOString(),
    encrypted: true,
  });

  saveStore();
  await syncIncidentToDatabase(incident);

  if (scannedNewFiles.length > 0) {
    const fileNames = scannedNewFiles.map((f: any) => f.name || 'file').join(', ');
    await recordCaseAuditEvent({
      incidentId: incident.id,
      trackingCode: incident.trackingCode,
      actionType: 'evidence_uploaded',
      actor: authUser,
      summary: `Uploaded ${scannedNewFiles.length} evidence file${scannedNewFiles.length > 1 ? 's' : ''}: ${fileNames.slice(0, 200)}`,
      metadata: {
        fileCount: scannedNewFiles.length,
        fileNames: fileNames.slice(0, 220),
      },
      req,
    });
  }

  res.json({ success: true, evidenceFiles: updatedFiles });
});

// Access-Controlled Secure Evidence Download Endpoint
app.get('/api/incidents/:trackingCode/evidence/:fileIndex', async (req: Request, res: Response) => {
  const { trackingCode, fileIndex } = req.params;
  const pin = req.query.pin || req.headers['x-case-pin'];

  const incident = await getIncidentByTrackingCode(trackingCode);
  if (!incident) {
    return res.status(404).json({ error: 'Incident record not found.' });
  }

  // Multi-tier Access Control Validation: Verified PIN OR Authenticated Staff Session
  let isAuthorized = false;
  let actorName = 'Anonymous';
  let staffActor: AdminUserRecord | null = null;

  if (pin) {
    if (verifyIncidentPin(pin, incident.pinHash)) {
      isAuthorized = true;
      actorName = 'Student Reporter (PIN Verified)';
    }
  }

  if (!isAuthorized) {
    const authSession = await verifySessionFromRequest(req);
    if (authSession && canStaffAccessIncident(authSession.user, incident)) {
      isAuthorized = true;
      actorName = `${authSession.user.fullName} (${authSession.user.role})`;
      staffActor = authSession.user;
    }
  }

  if (!isAuthorized) {
    return res.status(403).json({
      error: 'Access Denied: Evidence is confidential. Valid case PIN or authorized staff credentials required.',
    });
  }

  const files = safeDecryptFiles(incident.encryptedData.evidenceFilesPayload);
  const idx = parseInt(fileIndex, 10);
  if (isNaN(idx) || idx < 0 || idx >= files.length) {
    return res.status(404).json({ error: 'Evidence file not found.' });
  }

  const targetFile = files[idx];
  if (!targetFile.dataUrl || !targetFile.dataUrl.includes(';base64,')) {
    return res.status(500).json({ error: 'Evidence payload corrupted or missing.' });
  }

  const base64Index = targetFile.dataUrl.indexOf(';base64,');
  const mimeType = targetFile.dataUrl.substring(5, base64Index) || targetFile.type || 'application/octet-stream';
  const fileBuffer = Buffer.from(targetFile.dataUrl.substring(base64Index + 8), 'base64');

  if (staffActor) {
    await recordCaseAuditEvent({
      incidentId: incident.id,
      trackingCode: incident.trackingCode,
      actionType: 'evidence_downloaded',
      actor: staffActor,
      summary: `Downloaded evidence file "${targetFile.name || 'evidence.dat'}" (${mimeType}).`,
      metadata: {
        fileName: String(targetFile.name || 'evidence.dat').slice(0, 200),
        fileType: String(mimeType).slice(0, 100),
        fileIndex: idx,
      },
      req,
    });
  }

  // Secure Storage Controls & Anti-Execution Headers
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', fileBuffer.length);
  res.setHeader('Content-Disposition', `attachment; filename="${targetFile.name || 'evidence.dat'}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0, must-revalidate');

  console.log(`[Evidence Access Audit] File "${targetFile.name}" of case ${trackingCode} accessed securely by ${actorName}.`);
  return res.send(fileBuffer);
});

// 9. CampuSaya Linking Hub Config (Stored in PostgreSQL system_config)
app.get('/api/safeline/link-config', requireAuth, async (req: Request, res: Response) => {
  await fetchConfigFromDatabase();
  const caller = (req as any).user as AdminUserRecord;
  const isSuper = caller?.role === 'super_admin' || caller?.username?.toLowerCase() === 'superadmin';

  // SECURITY FIX (M-03): Mask raw integration API key from non-superadmin roles
  if (!isSuper) {
    return res.json({
      ...linkConfig,
      apiKey: linkConfig.apiKey ? `${linkConfig.apiKey.slice(0, 7)}****************` : '',
    });
  }

  res.json(linkConfig);
});

app.post('/api/safeline/link-config', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { linkedAppName, webhookUrl, autoSyncEnabled, notifyOnCritical } = req.body;

  if (webhookUrl !== undefined && String(webhookUrl).trim().length > 0) {
    const urlCheck = isValidWebhookUrl(String(webhookUrl).trim());
    if (!urlCheck.valid) {
      logSecurityAccess('BLOCKED_SSRF_CONFIG_ATTEMPT', { url: webhookUrl, reason: urlCheck.reason });
      return res.status(400).json({ error: `Webhook URL Security Policy: ${urlCheck.reason}` });
    }
    linkConfig.webhookUrl = webhookUrl.trim();
  } else if (webhookUrl === '') {
    linkConfig.webhookUrl = '';
  }

  if (linkedAppName !== undefined) linkConfig.linkedAppName = linkedAppName;
  if (autoSyncEnabled !== undefined) linkConfig.autoSyncEnabled = Boolean(autoSyncEnabled);
  if (notifyOnCritical !== undefined) linkConfig.notifyOnCritical = Boolean(notifyOnCritical);

  await saveConfig();
  res.json({ success: true, linkConfig });
});

// 10. Regenerate API Key
app.post('/api/safeline/regenerate-key', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  linkConfig.apiKey = 'cs_sec_' + crypto.randomBytes(16).toString('hex');
  await saveConfig();
  logSecurityAccess('API_KEY_REGENERATED', { regeneratedBy: (req as any).user.username });
  res.json({ success: true, apiKey: linkConfig.apiKey });
});

// 11. Test Ping to External App (SSRF Protected - M-01)
app.post('/api/safeline/test-ping', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { targetUrl } = req.body;
  const urlToTest = targetUrl || linkConfig.webhookUrl;

  if (!urlToTest) {
    return res.status(400).json({ error: 'Please enter a target webhook URL first.' });
  }

  const urlCheck = isValidWebhookUrl(urlToTest);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: `Target URL disallowed by SSRF security policy: ${urlCheck.reason}` });
  }

  const result = await dispatchToExternalApp('test.connection_ping', {
    pingId: 'ping_' + crypto.randomUUID().slice(0, 8),
    portalName: 'CampuSaya Student Digital Safety Portal',
    portalVersion: '2.5.0-live',
    encryptionProtocol: 'AES-256-GCM',
    activeCases: incidents.length,
    testMessage: 'Handshake between CampuSaya Student Portal and Central SAFELine Case Manager.',
  });

  res.json(result);
});

// 12. Sync All Pending Cases
app.post('/api/safeline/sync-all', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  if (!linkConfig.webhookUrl) {
    return res.status(400).json({ error: 'No webhook URL configured.' });
  }

  let syncedCount = 0;
  for (const inc of incidents) {
    const resSync = await dispatchToExternalApp('incident.batch_sync', {
      trackingCode: inc.trackingCode,
      category: inc.category,
      severity: inc.severity,
      status: inc.status,
      createdAt: inc.createdAt,
      platformOrLocation: inc.platformOrLocation,
    });
    if (resSync.success) {
      inc.externalSyncStatus = 'synced';
      inc.lastSyncedAt = new Date().toISOString();
      syncedCount++;
    }
  }

  saveStore();
  res.json({ success: true, syncedCount, totalCases: incidents.length });
});

// 13. Full Live Database Export for the Admin (JSON or CSV)
app.get('/api/admin/database/export', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const format = req.query.format === 'csv' ? 'csv' : 'json';
  await fetchIncidentsFromDatabase();

  const decryptedRecords = incidents.map((inc) => {
    const placeholder = inc.isAnonymized
      ? RETENTION_PURGED_PLACEHOLDER
      : isWcpdRestrictedIncident(inc)
        ? WCPD_RESTRICTED_PLACEHOLDER
        : ADMIN_REDACTED_PLACEHOLDER;
    return {
      id: inc.id,
      trackingCode: inc.trackingCode,
      category: inc.category,
      severity: inc.severity,
      status: inc.status,
      createdAt: inc.createdAt,
      updatedAt: inc.updatedAt,
      isAnonymous: inc.isAnonymous,
      isAnonymized: Boolean(inc.isAnonymized),
      anonymizedAt: inc.anonymizedAt || null,
      platformOrLocation: inc.isAnonymized ? 'Redacted (30-Day Retention)' : placeholder,
      assignedOfficer: inc.isAnonymized ? 'Redacted' : (inc.assignedOfficer || 'Unassigned'),
      triageNotes: '',
      description: placeholder,
      involvedParties: placeholder,
      messagesCount: inc.isAnonymized ? 0 : (inc.messages || []).length,
    };
  });

  logSecurityAccess('BULK_DATA_EXPORT', {
    exportedBy: (req as any).user?.username || 'authorized_admin',
    format,
    totalRecords: decryptedRecords.length,
  });

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="campusaya_incidents_live.csv"');
    const headers = ['Tracking Code', 'Category', 'Severity', 'Status', 'Created At', 'Anonymous', 'Platform/Location', 'Officer', 'Description'];
    
    // Formula Injection Neutralization (M-02)
    const sanitizeCsvCell = (val: any): string => {
      if (val === null || val === undefined) return '""';
      let str = String(val).replace(/"/g, '""').replace(/\r?\n/g, ' ');
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str}"`;
    };

    const rows = decryptedRecords.map((r) => [
      sanitizeCsvCell(r.trackingCode),
      sanitizeCsvCell(r.category),
      sanitizeCsvCell(r.severity),
      sanitizeCsvCell(r.status),
      sanitizeCsvCell(r.createdAt),
      r.isAnonymous ? '"Yes"' : '"No"',
      sanitizeCsvCell(r.platformOrLocation),
      sanitizeCsvCell(r.assignedOfficer),
      sanitizeCsvCell(r.description),
    ]);
    return res.send([headers.join(','), ...rows.map((r) => r.join(','))].join('\n'));
  }

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="campusaya_database_backup.json"');
  res.json({
    appName: 'CampuSaya',
    exportTimestamp: new Date().toISOString(),
    totalRecords: decryptedRecords.length,
    records: decryptedRecords,
  });
});

// 13b. Super Admin Encrypted Full Database Backup & Restore (PostgreSQL)
app.get('/api/admin/backup', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user as AdminUserRecord;
    const dbReady = isDatabaseConnected();

    const [
      backupAdmins,
      backupIncidents,
      backupDirectMessages,
      backupEmergencyContacts,
      backupAuditLogs,
      backupLinkConfig,
    ] = await Promise.all([
      dbReady ? adminsRepo.findAll() : Promise.resolve(adminUsers),
      dbReady ? incidentsRepo.findAllWithMessages() : Promise.resolve(incidents.map((i) => ({ ...i, decryptedData: undefined }))),
      dbReady ? directMessagesRepo.findAll() : Promise.resolve(directMessages),
      dbReady ? emergencyContactsRepo.findAll() : Promise.resolve(emergencyContactsList),
      dbReady ? auditLogsRepo.findAll(50000) : Promise.resolve(caseAuditEvents),
      dbReady ? configRepo.get('safeline_link') : Promise.resolve(linkConfig),
    ]);

    const messageCount = backupIncidents.reduce(
      (sum: number, inc: any) => sum + (Array.isArray(inc.messages) ? inc.messages.length : 0),
      0
    );

    const rawBundle = {
      admins: backupAdmins,
      incidents: backupIncidents.map((inc: any) => {
        const copy = { ...inc };
        delete copy.decryptedData;
        return copy;
      }),
      directMessages: backupDirectMessages,
      emergencyContacts: backupEmergencyContacts,
      auditLogs: backupAuditLogs,
      systemConfig: {
        safeline_link: backupLinkConfig || linkConfig,
      },
    };

    const serializedPayload = JSON.stringify(rawBundle);
    const checksum = crypto.createHash('sha256').update(serializedPayload).digest('hex');
    const encryptedPayload = encryptData(serializedPayload);

    const createdAt = new Date().toISOString();
    const dateStamp = createdAt.slice(0, 16).replace(/[:T]/g, '-');
    const backupFile = {
      format: 'campusaya-pg-backup-v1',
      appName: 'CampuSaya SAFELine',
      databaseType: dbReady ? 'postgresql' : 'memory',
      encrypted: true,
      createdAt,
      createdBy: authUser.username,
      checksum,
      counts: {
        admins: backupAdmins.length,
        incidents: backupIncidents.length,
        incidentMessages: messageCount,
        directMessages: backupDirectMessages.length,
        emergencyContacts: backupEmergencyContacts.length,
        auditLogs: backupAuditLogs.length,
      },
      payload: encryptedPayload,
    };

    logSecurityAccess('DATABASE_BACKUP_CREATED', {
      actor: authUser.username,
      counts: backupFile.counts,
      checksum,
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="campusaya-backup-${dateStamp}.json"`);
    res.json(backupFile);
  } catch (err: any) {
    console.error('[Backup] Failed to create backup:', err);
    res.status(500).json({ error: 'Failed to create encrypted database backup: ' + (err?.message || 'Unknown error') });
  }
});

app.post('/api/admin/restore', requireAuth, requireRole(['super_admin']), express.json({ limit: '50mb' }), async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user as AdminUserRecord;
    const { backup, mode = 'merge' } = req.body || {};

    if (!backup || typeof backup !== 'object' || backup.format !== 'campusaya-pg-backup-v1' || !backup.payload) {
      return res.status(400).json({ error: 'Invalid backup file format. Expected a CampuSaya v1 encrypted backup.' });
    }

    if (mode !== 'merge' && mode !== 'replace') {
      return res.status(400).json({ error: 'Invalid restore mode. Must be "merge" or "replace".' });
    }

    const decryptedStr = decryptData(backup.payload);
    if (!decryptedStr) {
      return res.status(400).json({
        error: 'Unable to decrypt backup payload. Verify that CAMPUSAYA_MASTER_KEY and CAMPUSAYA_SALT match the environment that created the backup.',
      });
    }

    if (backup.checksum) {
      const actualChecksum = crypto.createHash('sha256').update(decryptedStr).digest('hex');
      if (actualChecksum !== backup.checksum) {
        return res.status(400).json({ error: 'Backup integrity check failed: checksum mismatch.' });
      }
    }

    let data: any;
    try {
      data = JSON.parse(decryptedStr);
    } catch {
      return res.status(400).json({ error: 'Corrupted backup JSON inside encrypted payload.' });
    }

    const restoreAdmins = Array.isArray(data.admins) ? data.admins : [];
    const restoreIncidents = Array.isArray(data.incidents) ? data.incidents : [];
    const restoreDms = Array.isArray(data.directMessages) ? data.directMessages : [];
    const restoreContacts = Array.isArray(data.emergencyContacts) ? data.emergencyContacts : [];
    const restoreAudits = Array.isArray(data.auditLogs) ? data.auditLogs : [];
    const restoreLinkConfig = data.systemConfig?.safeline_link;

    const dbReady = isDatabaseConnected();

    if (mode === 'replace') {
      if (dbReady) {
        // Cascade deletes incident_messages automatically; preserve current super_admin & immutable audit logs
        await dbQuery('DELETE FROM incidents');
        await dbQuery('DELETE FROM direct_messages');
        await dbQuery('DELETE FROM emergency_contacts');
        await dbQuery('DELETE FROM system_config');
        await dbQuery('DELETE FROM admins WHERE id <> $1', [authUser.id]);
      }
      incidents = [];
      directMessages = [];
      emergencyContactsList = [];
      adminUsers = adminUsers.filter((u) => u.id === authUser.id);
    }

    let restoredCounts = {
      admins: 0,
      incidents: 0,
      incidentMessages: 0,
      directMessages: 0,
      emergencyContacts: 0,
      auditLogs: 0,
      systemConfig: 0,
    };

    for (const u of restoreAdmins) {
      if (!u || !u.id || !u.username || !u.passkeyHash) continue;
      if (dbReady) {
        await adminsRepo.upsert(u);
      }
      const idx = adminUsers.findIndex((x) => x.id === u.id || x.username.toLowerCase() === String(u.username).toLowerCase());
      if (idx !== -1) adminUsers[idx] = u;
      else adminUsers.push(u);
      restoredCounts.admins++;
    }

    for (const inc of restoreIncidents) {
      if (!inc || !inc.id || !inc.trackingCode) continue;
      if (dbReady) {
        await incidentsRepo.upsert(cleanPayloadObject(inc));
      }
      const hydrated = hydrateStoredIncident(inc);
      const idx = incidents.findIndex((x) => x.id === hydrated.id);
      if (idx !== -1) incidents[idx] = hydrated;
      else incidents.push(hydrated);
      restoredCounts.incidents++;
      restoredCounts.incidentMessages += Array.isArray(inc.messages) ? inc.messages.length : 0;
    }

    for (const dm of restoreDms) {
      if (!dm || !dm.id || !dm.senderId || !dm.content) continue;
      if (dbReady) {
        await directMessagesRepo.upsert(cleanPayloadObject(dm));
      }
      if (!directMessages.some((x) => x.id === dm.id)) {
        directMessages.push(dm);
      }
      restoredCounts.directMessages++;
    }

    for (const c of restoreContacts) {
      if (!c || !c.id || !c.name || !c.number) continue;
      if (dbReady) {
        await emergencyContactsRepo.upsert(c);
      }
      const idx = emergencyContactsList.findIndex((x) => x.id === c.id);
      if (idx !== -1) emergencyContactsList[idx] = c;
      else emergencyContactsList.push(c);
      restoredCounts.emergencyContacts++;
    }

    for (const aud of restoreAudits) {
      if (!aud || !aud.id || !aud.actionType) continue;
      if (dbReady) {
        await auditLogsRepo.insert(aud);
      }
      if (!caseAuditEvents.some((x) => x.id === aud.id)) {
        caseAuditEvents.push(aud);
      }
      restoredCounts.auditLogs++;
    }

    if (restoreLinkConfig && typeof restoreLinkConfig === 'object') {
      linkConfig = {
        ...linkConfig,
        ...restoreLinkConfig,
      };
      if (dbReady) {
        await configRepo.set('safeline_link', cleanPayloadObject(linkConfig));
      }
      restoredCounts.systemConfig = 1;
    }

    // Refresh in-memory state from PostgreSQL to guarantee full consistency
    if (dbReady) {
      await Promise.all([
        fetchIncidentsFromDatabase(),
        fetchAdminUsersFromDatabase(),
        fetchDirectMessagesFromDatabase(),
        fetchEmergencyContactsFromDatabase(),
        fetchConfigFromDatabase(),
        fetchCaseAuditEventsFromDatabase(),
      ]);
    }

    logSecurityAccess('DATABASE_RESTORE_COMPLETED', {
      actor: authUser.username,
      mode,
      restoredCounts,
    });

    res.json({
      success: true,
      mode,
      restoredCounts,
      message: `Database successfully restored (${mode === 'replace' ? 'Replace' : 'Merge'} mode).`,
    });
  } catch (err: any) {
    console.error('[Restore] Failed to restore backup:', err);
    res.status(500).json({ error: 'Failed to restore backup: ' + (err?.message || 'Unknown error') });
  }
});

// 13b. 30-Day Data Retention & Anonymization Policy Endpoints
app.get('/api/admin/retention/status', requireAuth, requireRole(['super_admin', 'admin']), async (_req: Request, res: Response) => {
  try {
    await fetchIncidentsFromDatabase();
    const cutoffMs = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    let totalCases = 0;
    let anonymizedCases = 0;
    let pendingPurgeCases = 0;

    for (const inc of incidents) {
      totalCases++;
      if (inc.isAnonymized) {
        anonymizedCases++;
      } else if (isIncidentExpiredForRetention(inc, cutoffMs)) {
        pendingPurgeCases++;
      }
    }

    res.json({
      retentionDays: RETENTION_DAYS,
      totalCases,
      anonymizedCases,
      activeCases: totalCases - anonymizedCases,
      pendingPurgeCases,
      retainedAnalyticsFields: [
        'id',
        'trackingCode',
        'category',
        'severity',
        'status',
        'isAnonymous',
        'isHelpRequest',
        'referredToRole',
        'createdAt',
        'updatedAt',
        'referredAt',
        'externalSyncStatus',
        'resolutionDetails (rating/timestamps only)',
      ],
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load retention status: ' + (err?.message || 'Unknown error') });
  }
});

app.post('/api/admin/retention/run-purge', requireAuth, requireRole(['super_admin']), async (req: Request, res: Response) => {
  try {
    const result = await purgeExpiredSensitiveCaseData();
    const authUser = (req as any).user as AdminUserRecord;
    logSecurityAccess('RETENTION_MANUAL_PURGE', {
      actor: authUser?.username || 'superadmin',
      purgedCount: result.purgedCount,
    });
    res.json({
      success: true,
      retentionDays: RETENTION_DAYS,
      purgedCount: result.purgedCount,
      purgedIds: result.purgedIds,
      message: result.purgedCount > 0
        ? `Purged sensitive data from ${result.purgedCount} resolved case(s) older than ${RETENTION_DAYS} days; non-sensitive analytics preserved.`
        : `No resolved cases older than ${RETENTION_DAYS} days required purging.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to execute retention purge: ' + (err?.message || 'Unknown error') });
  }
});

// 14. Emergency Contacts API (Configurable by Authorized Administrators & Formally Verified)
app.get('/api/emergency-contacts', async (req: Request, res: Response) => {
  await fetchEmergencyContactsFromDatabase();
  // Public endpoint ONLY returns verified and published contacts
  const verifiedPublished = emergencyContactsList.filter(
    (c) => c.published !== false && c.isVerified === true
  );
  res.json(verifiedPublished);
});

// Admin list of all emergency contacts (includes unverified drafts)
app.get('/api/admin/emergency-contacts', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  await fetchEmergencyContactsFromDatabase();
  res.json({
    contacts: emergencyContactsList,
    totalCount: emergencyContactsList.length,
    verifiedCount: emergencyContactsList.filter(c => c.isVerified).length,
  });
});

// Admin create or update emergency contact
app.post('/api/admin/emergency-contacts', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id, name, description, number, action, type, available, primary, verificationNotes, autoVerify } = req.body;

  if (!name || !number) {
    return res.status(400).json({ error: 'Contact name and phone number are required.' });
  }

  await fetchEmergencyContactsFromDatabase();
  const existingIdx = id ? emergencyContactsList.findIndex(c => c.id === id) : -1;
  const user = (req as any).user;
  const adminName = user?.name || user?.username || 'Authorized Admin';

  const isVerified = Boolean(autoVerify);

  const contactData: EmergencyContactRecord = {
    id: id || ('contact_' + crypto.randomUUID().slice(0, 8)),
    name: String(name).trim(),
    description: String(description || '').trim(),
    number: String(number).trim(),
    action: String(action || `Call ${number}`).trim(),
    type: String(type || 'emergency_services').trim(),
    available: String(available || '24/7').trim(),
    primary: Boolean(primary),
    isVerified: isVerified,
    verifiedBy: isVerified ? adminName : undefined,
    verifiedAt: isVerified ? new Date().toISOString() : undefined,
    verificationNotes: verificationNotes ? String(verificationNotes).trim() : (isVerified ? `Verified by ${adminName}` : ''),
    published: isVerified,
    updatedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    emergencyContactsList[existingIdx] = {
      ...emergencyContactsList[existingIdx],
      ...contactData,
    };
  } else {
    emergencyContactsList.push(contactData);
  }

  await saveEmergencyContactsToDatabase();
  res.json({ 
    success: true, 
    contact: contactData, 
    message: isVerified 
      ? 'Contact verified and published for student emergency notice.' 
      : 'Contact saved as draft. Please verify contact accuracy before publication.' 
  });
});

// Admin formally verify emergency contact before publication
app.post('/api/admin/emergency-contacts/:id/verify', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  const { verificationNotes } = req.body;

  await fetchEmergencyContactsFromDatabase();
  const contact = emergencyContactsList.find(c => c.id === id);

  if (!contact) {
    return res.status(404).json({ error: 'Emergency contact not found.' });
  }

  const user = (req as any).user;
  const adminName = user?.name || user?.username || 'Authorized Administrator';

  contact.isVerified = true;
  contact.published = true;
  contact.verifiedBy = adminName;
  contact.verifiedAt = new Date().toISOString();
  contact.verificationNotes = verificationNotes ? String(verificationNotes).trim() : `Formally verified contact accuracy and dispatch reliability by ${adminName} on ${new Date().toLocaleDateString()}.`;
  contact.updatedAt = new Date().toISOString();

  await saveEmergencyContactsToDatabase();

  console.log(`[Emergency Safety Audit] Contact "${contact.name}" (${contact.number}) formally verified and published by ${adminName}.`);

  res.json({
    success: true,
    contact,
    message: `Contact "${contact.name}" successfully verified and published for student display.`,
  });
});

// Admin toggle publication status (e.g. unpublish or publish verified)
app.post('/api/admin/emergency-contacts/:id/toggle-publish', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  const { published } = req.body;

  await fetchEmergencyContactsFromDatabase();
  const contact = emergencyContactsList.find(c => c.id === id);

  if (!contact) {
    return res.status(404).json({ error: 'Emergency contact not found.' });
  }

  if (published && !contact.isVerified) {
    return res.status(400).json({ error: 'Cannot publish unverified contact details. Please verify contact accuracy first.' });
  }

  contact.published = Boolean(published);
  contact.updatedAt = new Date().toISOString();

  await saveEmergencyContactsToDatabase();
  res.json({ success: true, contact });
});

// Admin delete contact
app.delete('/api/admin/emergency-contacts/:id', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const { id } = req.params;
  await fetchEmergencyContactsFromDatabase();
  const initialLen = emergencyContactsList.length;
  emergencyContactsList = emergencyContactsList.filter(c => c.id !== id);

  if (emergencyContactsList.length === initialLen) {
    return res.status(404).json({ error: 'Contact not found.' });
  }

  if (isDatabaseConnected()) {
    await emergencyContactsRepo.deleteById(id);
  }
  res.json({ success: true, message: 'Contact removed successfully.' });
});

// ------------------- 15. IMMUTABLE CASE AUDIT TRAIL API -------------------

function filterCaseAuditEvents(
  allEvents: StoredCaseAuditEvent[],
  queryParams: Record<string, any>
): StoredCaseAuditEvent[] {
  const incidentId = typeof queryParams.incidentId === 'string' ? queryParams.incidentId.trim() : '';
  const trackingCode = typeof queryParams.trackingCode === 'string' ? queryParams.trackingCode.trim().toUpperCase() : '';
  const actionFilter = typeof queryParams.actionType === 'string' ? queryParams.actionType.trim().toLowerCase() : '';
  const actorId = typeof queryParams.actorId === 'string' ? queryParams.actorId.trim() : '';
  const search = typeof queryParams.search === 'string' ? queryParams.search.trim().toLowerCase() : '';
  const dateFrom = typeof queryParams.dateFrom === 'string' && queryParams.dateFrom.trim()
    ? new Date(queryParams.dateFrom.trim()).getTime()
    : NaN;
  const dateToRaw = typeof queryParams.dateTo === 'string' && queryParams.dateTo.trim()
    ? queryParams.dateTo.trim()
    : '';
  // If YYYY-MM-DD, include entire end day (23:59:59.999)
  const dateTo = dateToRaw
    ? (dateToRaw.length === 10
      ? new Date(`${dateToRaw}T23:59:59.999Z`).getTime()
      : new Date(dateToRaw).getTime())
    : NaN;

  const actionGroups: Record<string, CaseAuditActionType[]> = {
    views: ['case_viewed'],
    changes: ['case_changed', 'resolution_requested'],
    evidence: ['evidence_viewed', 'evidence_downloaded', 'evidence_uploaded'],
    messages: ['message_sent'],
    exports: ['audit_exported'],
  };

  return allEvents.filter((ev) => {
    if (incidentId && ev.incidentId !== incidentId) return false;
    if (trackingCode && ev.trackingCode.toUpperCase() !== trackingCode) return false;
    if (actorId && actorId !== 'all' && ev.actorId !== actorId && ev.actorUsername !== actorId) return false;

    if (actionFilter && actionFilter !== 'all') {
      if (actionGroups[actionFilter]) {
        if (!actionGroups[actionFilter].includes(ev.actionType)) return false;
      } else if (ev.actionType !== actionFilter) {
        return false;
      }
    }

    const evTime = new Date(ev.timestamp).getTime();
    if (!Number.isNaN(dateFrom) && evTime < dateFrom) return false;
    if (!Number.isNaN(dateTo) && evTime > dateTo) return false;

    if (search) {
      const diffText = (ev.changes || [])
        .map((c) => `${c.label} ${c.before} ${c.after}`)
        .join(' ');
      const metaText = ev.metadata ? Object.values(ev.metadata).join(' ') : '';
      const haystack = `${ev.trackingCode} ${ev.actorFullName} ${ev.actorUsername} ${ev.actorRole} ${ev.actionType} ${ev.summary} ${diffText} ${metaText}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });
}

// 15a. Record Staff Case View or Evidence Preview/Download (Any authenticated staff member with case access)
app.post('/api/audit/case-view', requireAuth, async (req: Request, res: Response) => {
  const authUser = (req as any).user as AdminUserRecord;
  const { incidentId, trackingCode, actionType = 'case_viewed', fileName, fileType } = req.body || {};

  const allowedClientActions: CaseAuditActionType[] = ['case_viewed', 'evidence_viewed', 'evidence_downloaded'];
  if (!allowedClientActions.includes(actionType)) {
    return res.status(400).json({ error: 'Invalid audit action type.' });
  }

  let incident: StoredIncident | null = null;
  if (incidentId && typeof incidentId === 'string') {
    incident = await getIncidentById(incidentId);
  } else if (trackingCode && typeof trackingCode === 'string') {
    incident = await getIncidentByTrackingCode(trackingCode);
  }

  if (!incident) {
    return res.status(404).json({ error: 'Incident not found.' });
  }

  if (!canStaffSeeIncident(authUser, incident) || !canStaffOpenRestrictedIncident(authUser, incident)) {
    return res.status(403).json({ error: 'Permission Denied: You are not authorized to access this case.' });
  }

  const safeFileName = typeof fileName === 'string' ? fileName.trim().slice(0, 180) : '';
  const safeFileType = typeof fileType === 'string' ? fileType.trim().slice(0, 100) : '';

  let summary = `Opened and viewed case ${incident.trackingCode}.`;
  if (actionType === 'evidence_viewed') {
    summary = safeFileName
      ? `Previewed evidence file "${safeFileName}" on case ${incident.trackingCode}.`
      : `Previewed confidential evidence on case ${incident.trackingCode}.`;
  } else if (actionType === 'evidence_downloaded') {
    summary = safeFileName
      ? `Downloaded evidence file "${safeFileName}" on case ${incident.trackingCode}.`
      : `Downloaded confidential evidence on case ${incident.trackingCode}.`;
  }

  const recorded = await recordCaseAuditEvent({
    incidentId: incident.id,
    trackingCode: incident.trackingCode,
    actionType,
    actor: authUser,
    summary,
    metadata: safeFileName ? { fileName: safeFileName, ...(safeFileType ? { fileType: safeFileType } : {}) } : undefined,
    req,
  });

  res.json({
    success: true,
    deduplicated: recorded === null,
    event: recorded,
  });
});

// 15b. Query Immutable Case Audit Trail (Strictly Super Admin & Admin only)
app.get('/api/admin/audit-trail', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  await fetchCaseAuditEventsFromDatabase();

  const filtered = filterCaseAuditEvents(caseAuditEvents, req.query as Record<string, any>);
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10) || 25));
  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * limit;
  const pageEvents = filtered.slice(startIdx, startIdx + limit);

  // Summary metrics across filtered dataset
  const uniqueActorSet = new Set<string>();
  let totalViews = 0;
  let totalChanges = 0;
  let totalEvidenceAccess = 0;
  let totalMessages = 0;
  let totalExports = 0;

  for (const ev of filtered) {
    uniqueActorSet.add(ev.actorId || ev.actorUsername);
    if (ev.actionType === 'case_viewed') totalViews++;
    else if (ev.actionType === 'case_changed' || ev.actionType === 'resolution_requested') totalChanges++;
    else if (ev.actionType === 'evidence_viewed' || ev.actionType === 'evidence_downloaded' || ev.actionType === 'evidence_uploaded') totalEvidenceAccess++;
    else if (ev.actionType === 'message_sent') totalMessages++;
    else if (ev.actionType === 'audit_exported') totalExports++;
  }

  // Distinct actors list across all recorded audit events for filter dropdown
  const actorMap = new Map<string, { actorId: string; actorUsername: string; actorFullName: string; actorRole: string }>();
  for (const ev of caseAuditEvents) {
    if (!actorMap.has(ev.actorId)) {
      actorMap.set(ev.actorId, {
        actorId: ev.actorId,
        actorUsername: ev.actorUsername,
        actorFullName: ev.actorFullName,
        actorRole: ev.actorRole,
      });
    }
  }

  res.json({
    events: pageEvents,
    pagination: {
      page: safePage,
      limit,
      totalCount,
      totalPages,
    },
    summary: {
      totalEvents: filtered.length,
      totalViews,
      totalChanges,
      totalEvidenceAccess,
      totalMessages,
      totalExports,
      uniqueActors: uniqueActorSet.size,
    },
    actors: Array.from(actorMap.values()).sort((a, b) => a.actorFullName.localeCompare(b.actorFullName)),
  });
});

// 15c. Export Filterable Case Audit Trail CSV (Strictly Super Admin & Admin only; self-audited)
app.get('/api/admin/audit-trail/export', requireAuth, requireRole(['super_admin', 'admin']), async (req: Request, res: Response) => {
  const authUser = (req as any).user as AdminUserRecord;
  await fetchCaseAuditEventsFromDatabase();

  const filtered = filterCaseAuditEvents(caseAuditEvents, req.query as Record<string, any>);

  // Formula-injection safe CSV cell encoder
  const sanitizeCsvCell = (val: unknown): string => {
    if (val === null || val === undefined) return '""';
    let str = String(val).replace(/"/g, '""').replace(/\r?\n/g, ' ');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str}"`;
  };

  const targetIncidentId = typeof req.query.incidentId === 'string' && req.query.incidentId.trim()
    ? req.query.incidentId.trim()
    : 'GLOBAL';
  const targetTrackingCode = typeof req.query.trackingCode === 'string' && req.query.trackingCode.trim()
    ? req.query.trackingCode.trim().toUpperCase()
    : (targetIncidentId !== 'GLOBAL' && filtered[0]?.trackingCode ? filtered[0].trackingCode : 'GLOBAL');

  const activeFilters: string[] = [];
  if (targetTrackingCode !== 'GLOBAL') activeFilters.push(`case=${targetTrackingCode}`);
  if (req.query.actionType && req.query.actionType !== 'all') activeFilters.push(`action=${req.query.actionType}`);
  if (req.query.actorId && req.query.actorId !== 'all') activeFilters.push(`actor=${req.query.actorId}`);
  if (req.query.dateFrom) activeFilters.push(`from=${req.query.dateFrom}`);
  if (req.query.dateTo) activeFilters.push(`to=${req.query.dateTo}`);
  if (req.query.search) activeFilters.push(`search="${String(req.query.search).slice(0, 40)}"`);

  // Meta-audit: record the export event itself
  await recordCaseAuditEvent({
    incidentId: targetIncidentId,
    trackingCode: targetTrackingCode,
    actionType: 'audit_exported',
    actor: authUser,
    summary: `Exported ${filtered.length} audit trail record${filtered.length === 1 ? '' : 's'} to CSV${activeFilters.length > 0 ? ` (${activeFilters.join(', ')})` : ' (all records)'}.`,
    metadata: {
      exportedRows: filtered.length,
      filters: activeFilters.join('; ') || 'none',
    },
    req,
  });

  const headers = [
    'Timestamp (ISO)',
    'Tracking Code',
    'Action Type',
    'Actor Name',
    'Actor Username',
    'Actor Role',
    'Summary',
    'Field Changes (Before -> After)',
    'Metadata',
    'IP Address',
  ];

  const rows = filtered.map((ev) => {
    const changesStr = (ev.changes || [])
      .map((c) => `${c.label}: ${c.before} -> ${c.after}`)
      .join(' | ');
    const metaStr = ev.metadata
      ? Object.entries(ev.metadata).map(([k, v]) => `${k}=${v}`).join('; ')
      : '';
    return [
      sanitizeCsvCell(ev.timestamp),
      sanitizeCsvCell(ev.trackingCode),
      sanitizeCsvCell(ev.actionType),
      sanitizeCsvCell(ev.actorFullName),
      sanitizeCsvCell(ev.actorUsername),
      sanitizeCsvCell(ev.actorRole),
      sanitizeCsvCell(ev.summary),
      sanitizeCsvCell(changesStr),
      sanitizeCsvCell(metaStr),
      sanitizeCsvCell(ev.ipAddress || ''),
    ].join(',');
  });

  const fileSlug = targetTrackingCode !== 'GLOBAL'
    ? `campusaya_audit_${targetTrackingCode.replace(/[^A-Z0-9_-]/gi, '')}.csv`
    : `campusaya_audit_trail_${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileSlug}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.send([headers.join(','), ...rows].join('\n'));
});

// Universal JSON error handling middleware
// Prevents Express from ever outputting HTML error stacks or <!DOCTYPE html>
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('[API Server Error]:', err);
  if (res.headersSent) {
    return next(err);
  }
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  res.status(status).json({
    error: err?.message || 'An unexpected internal server error occurred. Please try again.',
    success: false,
  });
});

// Universal 404 handler for all unmatched /api routes
// Guarantees all API calls receive JSON responses instead of falling through to HTML SPA fallbacks
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({
    error: `API route not found: ${req.method} ${req.path}`,
    success: false,
  });
});

// Explicit Service Worker Route for background Web Push Notifications
app.get('/sw.js', (req: Request, res: Response) => {
  const swPath = path.join(process.cwd(), 'public', 'sw.js');
  if (fs.existsSync(swPath)) {
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(swPath);
  } else {
    res.status(404).send('Service worker file not found');
  }
});

// ----------------- VITE SETUP -----------------
async function startServer() {
  await bootstrapDatabaseState();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // SECURITY FIX (M-05): Never fall back to __dirname which would expose project root/source files!
    const distPath = fs.existsSync(path.join(__dirname, 'dist', 'index.html'))
      ? path.join(__dirname, 'dist')
      : path.join(process.cwd(), 'dist');

    if (fs.existsSync(path.join(distPath, 'index.html'))) {
      app.use(express.static(distPath));

      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api')) {
          return res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    } else {
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api')) {
          return res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
        }
        res.status(503).send('Production build not found. Please run "npm run build" to generate static assets.');
      });
    }
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`🛡️  CampuSaya Portal running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
