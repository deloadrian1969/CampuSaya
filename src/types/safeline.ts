export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';

export type IncidentCategory =
  // Official School Violence Categories
  | 'bullying_intimidation'
  | 'physical_violence'
  | 'cyberbullying_threats'
  | 'threats_coercion_extortion'
  | 'sexual_harassment_gbv'
  | 'weapons_dangerous_items'
  | 'gang_frat_violence'
  | 'retaliation_intimidation'
  | 'other_violence_concerns'
  // Backward compatibility for legacy data
  | 'cyberbullying'
  | 'bullying'
  | 'harassment'
  | 'mental_health'
  | 'physical_threat'
  | 'doxxing_privacy'
  | 'academic_coercion'
  | 'substance_concern'
  | 'other';

export interface CategoryDefinition {
  id: IncidentCategory;
  label: string;
  icon: string;
  desc: string;
  scope: string;
}

export const SCHOOL_VIOLENCE_CATEGORIES: CategoryDefinition[] = [
  {
    id: 'bullying_intimidation',
    label: 'Bullying & Intimidation',
    icon: '🚫',
    desc: 'Repeated verbal abuse, humiliation, threats, social exclusion, or targeted group harassment.',
    scope: 'Applicable under school anti-bullying policies & student safety standards.',
  },
  {
    id: 'physical_violence',
    label: 'Physical Violence & Fighting',
    icon: '💥',
    desc: 'Hitting, punching, kicking, pushing, student fights, physical assaults, or threats of physical harm.',
    scope: 'Direct physical safety violations requiring rapid campus triage & protection.',
  },
  {
    id: 'cyberbullying_threats',
    label: 'Cyberbullying & Online Threats',
    icon: '📱',
    desc: 'Online harassment, threatening messages, publishing humiliating content, or targeted digital attacks.',
    scope: 'Social media, chat groups, SMS, and digital platform intimidation.',
  },
  {
    id: 'threats_coercion_extortion',
    label: 'Threats, Coercion & Extortion',
    icon: '⚠️',
    desc: 'Threats to injure, forcing surrender of money or belongings, or coercion to prevent reporting.',
    scope: 'Extortion, intimidation, and coercive interference with student safety.',
  },
  {
    id: 'sexual_harassment_gbv',
    label: 'Sexual Harassment & Gender-Based Violence',
    icon: '🛡️',
    desc: 'Unwanted sexual comments, inappropriate touching, non-consensual image sharing, or sexual coercion.',
    scope: 'Protected under Safe Spaces Act (RA 11313) & child protection regulations.',
  },
  {
    id: 'weapons_dangerous_items',
    label: 'Weapons / Dangerous Items on Campus',
    icon: '🚨',
    desc: 'Bringing, concealing, displaying, or threatening use of bladed weapons, firearms, or dangerous items.',
    scope: 'Critical emergency safety breach requiring immediate liaison with safety officers.',
  },
  {
    id: 'gang_frat_violence',
    label: 'Gang, Frat & Group Violence',
    icon: '👥',
    desc: 'Clashes between student groups, fraternities, rival barkadas, forced recruitment, or group attacks.',
    scope: 'Group conflict mitigation & campus perimeter security intervention.',
  },
  {
    id: 'retaliation_intimidation',
    label: 'Retaliation & Witness Intimidation',
    icon: '👁️',
    desc: 'Threatening, stalking, cornering, or confronting a student who reported an incident or testified as witness.',
    scope: 'Zero-retaliation whistleblower protections for reporting students.',
  },
  {
    id: 'other_violence_concerns',
    label: 'Other Safety & Violence Concerns',
    icon: '🚩',
    desc: 'Urgent campus safety risks, dangerous conduct, or violence threats not covered in specific categories.',
    scope: 'Immediate intervention and referral by school safety authorities.',
  },
];

export function formatCategoryLabel(category?: string | null): string {
  if (!category) return 'Unspecified Concern';
  const found = SCHOOL_VIOLENCE_CATEGORIES.find((c) => c.id === category);
  if (found) return found.label;

  const legacyMap: Record<string, string> = {
    cyberbullying: 'Cyberbullying & Online Threats',
    bullying: 'Bullying & Intimidation',
    harassment: 'Threats & Harassment',
    physical_threat: 'Physical Violence & Threats',
    doxxing_privacy: 'Doxxing & Privacy Breach',
    academic_coercion: 'Academic Coercion',
    mental_health: 'Trauma & Psychological Support',
    substance_concern: 'Substance & Campus Safety',
    other: 'General Safety Concern',
  };
  if (legacyMap[category]) return legacyMap[category];

  return category.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatUserRole(role?: string | null): string {
  if (!role) return 'Staff';
  const map: Record<string, string> = {
    super_admin: 'Super Administrator',
    admin: 'System Administrator',
    safety_officer: 'Campus Safety Officer',
    mental_health_professional: 'Mental Wellness Professional',
    guidance_counselor: 'Guidance Counselor',
    intake_staff: 'Intake Staff',
    child_protection: 'School Child-Protection Personnel',
    school_head: 'School Head / Principal',
    wcpd: 'PNP Women and Children Protection Desk (WCPD)',
    other_authority: 'Competent Referral Authority',
  };
  return map[role] || role.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export type ReferralAuthorityRole =
  | 'safety_officer'
  | 'mental_health_professional'
  | 'guidance_counselor'
  | 'child_protection'
  | 'school_head'
  | 'wcpd'
  | 'other_authority';

export interface CaseAuditLogEntry {
  id: string;
  step: number;
  stepLabel: string;
  action: string;
  actorName: string;
  actorRole: string;
  timestamp: string;
  notes?: string;
}

export interface ImmediateSafetyAssessment {
  assessed: boolean;
  imminentDanger: boolean;
  emergencyProcedureTriggered: boolean;
  assessedBy: string;
  assessedAt: string;
  assessmentNotes: string;
}

export type CaseStatus =
  | 'submitted'
  | 'in_triage'
  | 'intake_triage'
  | 'counselor_assigned'
  | 'investigating'
  | 'action_taken'
  | 'pending_client_confirmation'
  | 'resolved';

export type UserRole = 'super_admin' | 'admin' | 'safety_officer' | 'mental_health_professional' | 'guidance_counselor' | 'intake_staff';

export interface AdminUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  email: string;
  phoneNumber?: string;
  department: string;
  passkey?: string;
  passkeyHash?: string;
  createdAt: string;
  lastLoginAt?: string;
  isActive: boolean;
  photoURL?: string | null;
  totpEnabled?: boolean;
  totpSecret?: string;
}

export interface FileSecurityReport {
  status: 'clean' | 'flagged' | 'quarantined';
  sha256: string;
  scannedAt: string;
  scanner: string;
  detectedMime: string;
  sizeBytes: number;
  threats?: string[];
  sanitizedFilename: string;
  storageEncrypted?: boolean;
}

export interface AttachedEvidenceFile {
  id?: string;
  name: string;
  size: string;
  type: string;
  dataUrl?: string; // Base64 data URI for viewing and downloading
  thumbnailUrl?: string;
  isSubcollectionStored?: boolean;
  securityScan?: FileSecurityReport;
  storageEncrypted?: boolean;
}

export interface EncryptedField {
  ciphertext: string;
  iv: string;
  authTag: string;
  algorithm: 'AES-256-GCM';
}

export interface CaseMessageAttachment {
  id?: string;
  name: string;
  size: string;
  type: string;
  dataUrl?: string; // Base64 data URI for viewing and downloading
  isVideo?: boolean;
  securityScan?: FileSecurityReport;
}

export interface CaseMessage {
  id: string;
  sender: 'student' | 'counselor' | 'system';
  senderName?: string;
  message: string;
  timestamp: string;
  encrypted: boolean;
  attachments?: CaseMessageAttachment[];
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
}

export interface IncidentReport {
  id: string;
  trackingCode: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  isAnonymous: boolean;
  platformOrLocation: string;
  
  // Encrypted fields in storage
  encryptedData: {
    description: EncryptedField;
    involvedParties?: EncryptedField;
    reporterContact?: EncryptedField;
    evidenceNotes?: EncryptedField;
    evidenceFilesPayload?: EncryptedField;
  };
  
  // Decrypted fields for authorized view
  decryptedData?: {
    description: string;
    involvedParties?: string;
    reporterName?: string;
    reporterContact?: string;
    evidenceNotes?: string;
    evidenceFiles?: AttachedEvidenceFile[];
  };

  assignedOfficer?: string;
  referredBy?: string;
  referredToRole?: ReferralAuthorityRole;
  referralAuthorityLabel?: string;
  referredAt?: string;
  triageNotes?: string;
  immediateSafetyAssessment?: ImmediateSafetyAssessment;
  auditLog?: CaseAuditLogEntry[];
  messages: CaseMessage[];
  externalSyncStatus?: 'synced' | 'pending' | 'failed' | 'not_linked';
  lastSyncedAt?: string;
  resolutionDetails?: {
    resolvedByClient?: boolean;
    resolvedAt?: string;
    clientSatisfactionRating?: number;
    feedback?: string;
    reason?: string;
    mitigationSummary?: string;
    officerName?: string;
  };
}

export interface SafeLineLinkConfig {
  linkedAppName: string;
  webhookUrl: string;
  apiKey: string;
  autoSyncEnabled: boolean;
  notifyOnCritical: boolean;
  lastPingAt: string | null;
  lastSyncStatus: 'connected' | 'idle' | 'failed';
  totalSyncedCases: number;
}

export interface EncryptionAuditInfo {
  appName: string;
  algorithm: string;
  cipherMode: string;
  keyDerivation: string;
  iterations: number;
  saltLengthBits: number;
  ivLengthBits: number;
  authTagLengthBits: number;
  zeroIpLogging?: boolean;
  databaseAtRestEncrypted: boolean;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderUsername: string;
  senderFullName: string;
  senderRole: UserRole;
  recipientId?: string; // Optional if broadcast
  recipientUsername?: string;
  recipientFullName?: string;
  conversationId: string; // e.g. "dm_usrA_usrB" or "broadcast"
  content: string;
  timestamp: string;
  isBroadcast?: boolean;
  priority?: 'normal' | 'urgent' | 'safety_alert';
  attachments?: Array<{
    name: string;
    size: string;
    type: string;
    dataUrl?: string;
  }>;
}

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

export interface CaseAuditEvent {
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
  metadata?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: string;
}

export interface CaseAuditSummaryStats {
  totalEvents: number;
  totalViews: number;
  totalChanges: number;
  totalEvidenceAccess: number;
  totalMessages: number;
  totalExports: number;
  uniqueActors: number;
}
