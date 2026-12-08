import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Radio, 
  RefreshCw, 
  Key, 
  Send, 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle,
  ShieldAlert, 
  Lock, 
  Copy, 
  Check, 
  Search, 
  UserCheck, 
  Clock, 
  MessageSquare, 
  Code, 
  Terminal, 
  Zap, 
  Database, 
  Download, 
  FileSpreadsheet, 
  UserPlus, 
  Users, 
  User,
  Shield, 
  ShieldCheck, 
  Eye, 
  EyeOff,
  FileText, 
  Upload, 
  X, 
  Trash2, 
  Edit3, 
  LogOut,
  ImageIcon,
  BarChart3,
  Flame,
  ArrowRight,
  Filter,
  Paperclip,
  Film,
  HeartHandshake,
  Star,
  HelpCircle,
  Smartphone,
  Phone,
  PhoneCall,
  KeyRound,
  Save,
  Bell,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import { IncidentCategory, IncidentSeverity, CaseStatus, SafeLineLinkConfig, AdminUser, UserRole, AttachedEvidenceFile, CaseMessageAttachment, CaseAuditActionType, CaseAuditFieldDiff, formatCategoryLabel, formatUserRole } from '../types/safeline';
import { StatisticsAnalyticsView } from './StatisticsAnalyticsView';
import { SearchableOfficerSelect } from './SearchableOfficerSelect';
import { UserMessagingPortal } from './UserMessagingPortal';
import { EmergencyContactsAdmin } from './EmergencyContactsAdmin';
import { NotificationCenterModal } from './NotificationCenterModal';
import { PushNotificationToast } from './PushNotificationToast';
import { CaseAuditTrailPanel } from './CaseAuditTrailPanel';
import { GlobalAuditTrailTab } from './GlobalAuditTrailTab';
import { BackupRestoreTab } from './BackupRestoreTab';
import {
  notifyIfNewIncident,
  notifyIfNewMessage,
  getUnreadCount,
  subscribeToPushNotifications,
  seedSeenIncidents,
  removeNotificationsForIncident,
  removeNotificationsForConversation,
} from '../services/pushNotificationService';
import { cleanDeduplicateCaseMessages } from '../utils/caseMessages';
import { authenticatedFetch, saveSession, getRawAccessToken, getSessionId, rotateTokenNow, getCurrentUser } from '../tokenManager';
import { validateAndScanClientFile } from '../fileSecurity';
import { MfaSecurityModal } from './mfa/MfaSecurityModal';

interface SafeLineCaseManagerProps {
  currentUser?: AdminUser | null;
  onUpdateCurrentUser?: (updated: Partial<AdminUser>) => void;
  onBackToStudentPortal: () => void;
  onOpenEncryptionVault: () => void;
  onLogout: () => void;
  initialActiveTab?: 'incidents' | 'analytics' | 'users' | 'linking_hub' | 'api_docs' | 'sessions' | 'messages' | 'emergency_config' | 'audit_trail' | 'backup_restore';
  initialIncidentId?: string | null;
  initialConversationId?: string | null;
  onOpenNotifications?: () => void;
  unreadNotificationsCount?: number;
}

// Case status normalizer helpers
export const isTriage = (status?: string): boolean => {
  if (!status) return false;
  const s = status.toLowerCase().trim();
  return s === 'in_triage' || s === 'intake_triage' || s === 'triage';
};

export const isSubmitted = (status?: string): boolean => {
  if (!status) return false;
  const s = status.toLowerCase().trim();
  return s === 'submitted' || s === 'new';
};

export const isAwaitingReferral = (inc: any): boolean => {
  if (!inc) return false;
  const st = (inc.status || '').toLowerCase().trim();
  const isHelpRequest = Boolean(inc.isHelpRequest || inc.helpRequestTopic || (inc.platformOrLocation && inc.platformOrLocation.toLowerCase().includes('consultation')));

  // If a student submitted Ask for Help and has not been referred to a designated counselor yet,
  // it is awaiting intake referral by the Intake Staff!
  if (isHelpRequest) {
    const isActuallyReferredToStaff = 
      inc.referredBy && 
      !inc.referredBy.includes('Student') && 
      inc.assignedOfficer && 
      inc.assignedOfficer !== 'Mental Wellness Professional Office' &&
      inc.assignedOfficer !== 'Mental Health Professional Office' &&
      inc.assignedOfficer !== 'Intake Desk';
    if (!isActuallyReferredToStaff && st !== 'resolved') {
      return true;
    }
  }

  // Resolved, closed, or active investigation cases are not awaiting referral
  if (st === 'resolved' || st === 'investigating' || st === 'action_taken' || st === 'counselor_assigned') {
    return false;
  }
  // If explicitly referred to a specialist role, it is no longer awaiting referral
  if (
    inc.referredToRole &&
    inc.referredToRole !== '' &&
    inc.referredToRole !== 'none' &&
    inc.referredToRole !== 'unassigned'
  ) {
    return false;
  }
  // If status is submitted, new, in_triage, intake_triage, triage - it is awaiting referral!
  if (isSubmitted(st) || isTriage(st)) {
    return true;
  }
  // If not resolved and no referral role, it is awaiting referral
  return !inc.referredToRole;
};

export const SafeLineCaseManager: React.FC<SafeLineCaseManagerProps> = ({
  currentUser,
  onUpdateCurrentUser,
  onBackToStudentPortal,
  onOpenEncryptionVault,
  onLogout,
  initialActiveTab,
  initialIncidentId,
  initialConversationId,
  onOpenNotifications,
  unreadNotificationsCount,
}) => {
  const [activeTab, setActiveTab] = useState<'incidents' | 'analytics' | 'users' | 'linking_hub' | 'api_docs' | 'sessions' | 'messages' | 'emergency_config' | 'audit_trail' | 'backup_restore'>(initialActiveTab || 'incidents');
  const [incidents, setIncidents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedIncident, setSelectedIncident] = useState<any | null>(null);
  const [caseAuditRefreshSignal, setCaseAuditRefreshSignal] = useState(0);
  const recentClientViewMapRef = useRef<Map<string, number>>(new Map());

  // Sync external push notification navigation
  useEffect(() => {
    if (initialActiveTab) {
      setActiveTab(initialActiveTab);
    }
  }, [initialActiveTab]);

  useEffect(() => {
    if (initialIncidentId && incidents.length > 0) {
      const match = incidents.find((i) => i.id === initialIncidentId || i.trackingCode === initialIncidentId);
      if (match) {
        setSelectedIncident(match);
        setActiveTab('incidents');
        logCaseAccessEvent(match, 'case_viewed');
      }
    }
  }, [initialIncidentId, incidents]);

  useEffect(() => {
    if (initialConversationId) {
      setMessagingInitialRecipient(initialConversationId);
      setActiveTab('messages');
    }
  }, [initialConversationId]);
  
  // Filter & Search
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // File Preview Lightbox Modal
  const [activePreviewFile, setActivePreviewFile] = useState<AttachedEvidenceFile | null>(null);
  const [isMfaSecurityOpen, setIsMfaSecurityOpen] = useState(false);

  // Link Config state
  const [linkConfig, setLinkConfig] = useState<SafeLineLinkConfig>({
    linkedAppName: 'CampuSaya & SAFELine Central Incident Management',
    webhookUrl: '',
    apiKey: '',
    autoSyncEnabled: true,
    notifyOnCritical: true,
    lastPingAt: null,
    lastSyncStatus: 'idle',
    totalSyncedCases: 0,
  });
  
  const [targetWebhookUrl, setTargetWebhookUrl] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingPing, setTestingPing] = useState(false);
  const [pingResult, setPingResult] = useState<any | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  // Counselor updates
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [counselorReply, setCounselorReply] = useState('');
  const [counselorAttachments, setCounselorAttachments] = useState<CaseMessageAttachment[]>([]);
  const [counselorAttachError, setCounselorAttachError] = useState<string | null>(null);
  const [isReadingCounselorAttach, setIsReadingCounselorAttach] = useState(false);
  const counselorFileInputRef = useRef<HTMLInputElement>(null);
  const [officerName, setOfficerName] = useState(currentUser?.fullName || 'Officer Sarah Chen');
  const [triageNoteInput, setTriageNoteInput] = useState('');
  const [savingTriageNotes, setSavingTriageNotes] = useState(false);
  const [triageNotesSuccess, setTriageNotesSuccess] = useState<string | null>(null);
  const [isEditingExistingNotes, setIsEditingExistingNotes] = useState(false);

  // Sync triage notes input whenever selected incident changes
  useEffect(() => {
    if (selectedIncident) {
      setTriageNoteInput(selectedIncident.triageNotes || '');
      setTriageNotesSuccess(null);
      setIsEditingExistingNotes(false);
    }
  }, [selectedIncident?.id]);

  // Deduplicate users list by canonical ID and normalized username to prevent double data
  const deduplicateUsers = (users: AdminUser[]): AdminUser[] => {
    const seenIds = new Set<string>();
    const seenUsernames = new Set<string>();
    const result: AdminUser[] = [];

    for (const u of users) {
      if (!u || !u.username) continue;
      const cleanId = String(u.id || '').trim();
      const cleanUsername = String(u.username).trim().toLowerCase();

      if ((cleanId && seenIds.has(cleanId)) || seenUsernames.has(cleanUsername)) {
        continue;
      }
      if (cleanId) seenIds.add(cleanId);
      seenUsernames.add(cleanUsername);
      result.push(u);
    }

    return result;
  };

  // Helper to extract timestamp for chronological sorting: newest on upper (top), oldest on lower (bottom)
  const getIncidentTimestamp = (inc: any): number => {
    if (!inc) return 0;
    if (inc.timestamp && typeof inc.timestamp.toMillis === 'function') {
      return inc.timestamp.toMillis();
    }
    if (inc.timestamp && typeof inc.timestamp.seconds === 'number') {
      return inc.timestamp.seconds * 1000;
    }
    if (inc.createdAt && typeof inc.createdAt.toMillis === 'function') {
      return inc.createdAt.toMillis();
    }
    if (inc.createdAt && typeof inc.createdAt.seconds === 'number') {
      return inc.createdAt.seconds * 1000;
    }
    if (inc.updatedAt && typeof inc.updatedAt.seconds === 'number') {
      return inc.updatedAt.seconds * 1000;
    }
    const dateStr = inc.createdAt || inc.timestamp || inc.updatedAt || inc.submittedAt;
    if (dateStr) {
      const parsed = new Date(dateStr).getTime();
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
    if (typeof inc.id === 'string' && inc.id.startsWith('inc_')) {
      const parts = inc.id.split('_');
      if (parts[1]) {
        const ts = Number(parts[1]);
        if (!isNaN(ts) && ts > 0) return ts;
      }
    }
    return 0;
  };

  // User Management State (Super User feature)
  const [usersList, setUsersList] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('safety_officer');
  const [newEmail, setNewEmail] = useState('');
  const [newPhoneNumber, setNewPhoneNumber] = useState('');
  const [newDepartment, setNewDepartment] = useState('Campus Safety & Police Office');
  const [newPasskey, setNewPasskey] = useState('');
  const [showNewPasskey, setShowNewPasskey] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [userSuccess, setUserSuccess] = useState<string | null>(null);

  // Edit User State (Super User feature)
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('safety_officer');
  const [editEmail, setEditEmail] = useState('');
  const [editPhoneNumber, setEditPhoneNumber] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editPasskey, setEditPasskey] = useState('');
  const [showEditPasskey, setShowEditPasskey] = useState(false);
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Real-time alert
  const [realtimeNotification, setRealtimeNotification] = useState<string | null>(null);

  // Admin User Management Search & Pagination State
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userPageSize, setUserPageSize] = useState<number>(10);
  const [userCurrentPage, setUserCurrentPage] = useState<number>(1);

  // Push Notification & Messaging Selection State
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(getUnreadCount());
  const [messagingInitialRecipient, setMessagingInitialRecipient] = useState<string>('broadcast');

  useEffect(() => {
    const unsub = subscribeToPushNotifications(() => {
      setUnreadNotifications(getUnreadCount());
    });
    return () => unsub();
  }, []);

  // Officer additional evidence upload
  const [uploadingOfficerFile, setUploadingOfficerFile] = useState(false);

  // Intake Referral & Triage Workflow State
  const [referralSuccess, setReferralSuccess] = useState<string | null>(null);
  const [selectedSafetyOfficer, setSelectedSafetyOfficer] = useState<string>('');
  const [selectedGuidanceCounselor, setSelectedGuidanceCounselor] = useState<string>('');
  const [referralTypeTab, setReferralTypeTab] = useState<'safety_officer' | 'mental_health_professional' | 'guidance_counselor'>('safety_officer');
  const [isReassigning, setIsReassigning] = useState(false);
  const [intakeFilterTab, setIntakeFilterTab] = useState<'all' | 'needs_referral' | 'safety_officer' | 'mental_health_professional' | 'guidance_counselor' | 'resolved'>('all');

  // Resolution & Client Satisfaction Request State
  const [showResolutionModal, setShowResolutionModal] = useState(false);
  const [mitigationSummaryInput, setMitigationSummaryInput] = useState('');
  const [customResolutionNote, setCustomResolutionNote] = useState('');
  const [submittingResolutionRequest, setSubmittingResolutionRequest] = useState(false);
  const [resolutionSuccessNotice, setResolutionSuccessNotice] = useState<string | null>(null);

  // Assigned Staff Direct Name Update State
  const [showEditStaffModal, setShowEditStaffModal] = useState(false);
  const [staffNameInput, setStaffNameInput] = useState('');
  const [updatingStaffName, setUpdatingStaffName] = useState(false);
  const [staffNameSuccess, setStaffNameSuccess] = useState<string | null>(null);

  // Self-Service Profile Credentials Update Modal State (Change Username & Password)
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileUsername, setProfileUsername] = useState('');
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');
  const [profileNewPassword, setProfileNewPassword] = useState('');
  const [profileConfirmPassword, setProfileConfirmPassword] = useState('');
  const [showProfileCurrentPass, setShowProfileCurrentPass] = useState(false);
  const [showProfileNewPass, setShowProfileNewPass] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Super Admin TOTP Reset State
  const [resettingTotpUser, setResettingTotpUser] = useState<AdminUser | null>(null);
  const [isResettingTotp, setIsResettingTotp] = useState(false);
  const [totpResetSuccess, setTotpResetSuccess] = useState<string | null>(null);
  const [totpResetError, setTotpResetError] = useState<string | null>(null);

  const isSuperAdmin = 
    currentUser?.role === 'super_admin' || 
    (currentUser?.role as string) === 'superadmin' || 
    currentUser?.username?.toLowerCase() === 'superadmin' ||
    currentUser?.email?.toLowerCase() === 'deloadrian1969@gmail.com';
  const isAdmin = isSuperAdmin || currentUser?.role === 'admin';
  const isIntakeStaff = 
    currentUser?.role === 'intake_staff' || 
    (currentUser?.role as string) === 'intake_officer' ||
    (currentUser?.role as string) === 'intake' ||
    (currentUser?.department || '').toLowerCase().includes('intake') ||
    (currentUser?.fullName || '').toLowerCase().includes('intake') ||
    (currentUser?.username || '').toLowerCase().includes('intake');
  const isSafetyOfficer = currentUser?.role === 'safety_officer';
  const isGuidanceCounselor = currentUser?.role === 'mental_health_professional' || currentUser?.role === 'guidance_counselor';
  const isMentalHealthProfessional = isGuidanceCounselor;
  const canTriageAndRefer = isSuperAdmin || isAdmin || isIntakeStaff;
  const isSuperUser = isSuperAdmin || isAdmin;

  // Enforce access control: Restrict Admin-only and Super-Admin-only tabs
  useEffect(() => {
    if (!isAdmin && (activeTab === 'sessions' || activeTab === 'users' || activeTab === 'audit_trail' || activeTab === 'backup_restore')) {
      setActiveTab('incidents');
    } else if (!isSuperAdmin && activeTab === 'backup_restore') {
      setActiveTab('incidents');
    }
  }, [isAdmin, isSuperAdmin, activeTab]);

  // Immutable Case Audit Trail client recorder (Case Views & Evidence Preview/Download)
  const logCaseAccessEvent = async (
    incident: { id?: string; trackingCode?: string } | null | undefined,
    actionType: 'case_viewed' | 'evidence_viewed' | 'evidence_downloaded',
    details?: { fileName?: string; fileType?: string }
  ) => {
    if (!incident?.id || !incident?.trackingCode || !currentUser) return;

    if (actionType === 'case_viewed') {
      const dedupKey = `${currentUser.id || currentUser.username}:${incident.id}`;
      const last = recentClientViewMapRef.current.get(dedupKey) || 0;
      if (Date.now() - last < 60_000) return;
      recentClientViewMapRef.current.set(dedupKey, Date.now());
    }

    try {
      const res = await authenticatedFetch('/api/audit/case-view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incidentId: incident.id,
          trackingCode: incident.trackingCode,
          actionType,
          fileName: details?.fileName,
          fileType: details?.fileType,
        }),
      });
      if (res.ok) {
        setCaseAuditRefreshSignal((n) => n + 1);
      }
    } catch {}
  };

  // Strictly do NOT automatically select an incident upon newly logging in or switching accounts.
  // The right column starts empty with "No Incident Selected", prompting the user to select from the queue.
  useEffect(() => {
    setSelectedIncident(null);
  }, [currentUser?.username, currentUser?.role]);

  // Automatically clear and remove notifications when staff opens/selects an incident
  useEffect(() => {
    if (selectedIncident) {
      if (selectedIncident.id) {
        removeNotificationsForIncident(selectedIncident.id);
      }
      if (selectedIncident.trackingCode) {
        removeNotificationsForIncident(selectedIncident.trackingCode);
      }
    }
  }, [selectedIncident?.id, selectedIncident?.trackingCode]);

  // Automatically clear conversation notifications when viewing messages tab
  useEffect(() => {
    if (activeTab === 'messages' && messagingInitialRecipient) {
      removeNotificationsForConversation(messagingInitialRecipient);
    }
  }, [activeTab, messagingInitialRecipient]);

  // Load Incidents, Link Config, and Staff Directory from PostgreSQL Backend API
  const fetchData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);

      let loadedIncidents: any[] = [];
      let uList: any[] = [];
      let dataConfig: any = null;

      const [resInc, resConfig, resUsers] = await Promise.allSettled([
        authenticatedFetch('/api/case-manager/incidents'),
        authenticatedFetch('/api/safeline/link-config'),
        authenticatedFetch(isAdmin ? '/api/admin/users' : '/api/admin/assignable-officers'),
      ]);

      if (resInc.status === 'fulfilled' && resInc.value.ok) {
        const ct = resInc.value.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const dataInc = await resInc.value.json();
          loadedIncidents = dataInc.incidents || [];
        }
      }

      if (resConfig.status === 'fulfilled' && resConfig.value.ok) {
        const ct = resConfig.value.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          dataConfig = await resConfig.value.json();
        }
      }

      if (resUsers.status === 'fulfilled' && resUsers.value.ok) {
        const ct = resUsers.value.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const dataUsers = await resUsers.value.json();
          uList = dataUsers.users || [];
        }
      }

      // Strictly sort by time: newest in upper (top), oldest in lower (bottom)
      loadedIncidents.sort((a: any, b: any) => getIncidentTimestamp(b) - getIncidentTimestamp(a));
      setIncidents(loadedIncidents);
      seedSeenIncidents(loadedIncidents);
      if (loadedIncidents.length > 0) {
        setSelectedIncident((prev: any) => {
          if (!prev) return null;
          const updated = loadedIncidents.find((i: any) => i.id === prev.id);
          return updated || null;
        });
      }

      if (dataConfig) {
        setLinkConfig(dataConfig);
        setTargetWebhookUrl(dataConfig.webhookUrl || '');
      }

      const dedupedUsers = deduplicateUsers(uList);
      if (dedupedUsers.length > 0) {
        setUsersList(dedupedUsers);
        const firstOfficer = dedupedUsers.find((u: any) => u.role === 'safety_officer' && u.isActive !== false);
        if (firstOfficer && !selectedSafetyOfficer) {
          setSelectedSafetyOfficer(firstOfficer.fullName);
        }
        const firstCounselor = dedupedUsers.find((u: any) => (u.role === 'mental_health_professional' || u.role === 'guidance_counselor') && u.isActive !== false);
        if (firstCounselor && !selectedGuidanceCounselor) {
          setSelectedGuidanceCounselor(firstCounselor.fullName);
        }
      }
    } catch (err) {
      console.error('Error fetching case manager data:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Periodic background refresh from PostgreSQL backend
    const pollInterval = setInterval(() => {
      fetchData(true);
    }, 15_000);

    // Connect Server-Sent Events (SSE) for real-time updates
    let sse: EventSource | null = null;
    try {
      const streamToken = getRawAccessToken();
      sse = new EventSource(`/api/safeline/stream?token=${encodeURIComponent(streamToken || '')}`);

      sse.onerror = () => {
        sse?.close();
      };

      sse.addEventListener('new_incident', (e: any) => {
        try {
          const payload = JSON.parse(e.data);
          setRealtimeNotification(`🚨 New Incident Reported: ${payload.trackingCode} (${payload.category})`);
          setTimeout(() => setRealtimeNotification(null), 6000);
          notifyIfNewIncident(payload, currentUser, (targetInc) => {
            setSelectedIncident(targetInc);
            setActiveTab('incidents');
          });
          fetchData(true);
        } catch (err) {
          console.error(err);
        }
      });

      sse.addEventListener('direct_message', (e: any) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload && payload.message) {
            notifyIfNewMessage(payload.message, currentUser, (targetMsg) => {
              setActiveTab('messages');
              if (targetMsg.isBroadcast || targetMsg.conversationId === 'broadcast') {
                setMessagingInitialRecipient('broadcast');
              } else if (targetMsg.conversationId?.startsWith('channel_')) {
                setMessagingInitialRecipient(targetMsg.conversationId);
              } else {
                setMessagingInitialRecipient(targetMsg.senderUsername);
              }
            });
          }
        } catch (err) {
          console.error(err);
        }
      });

      sse.addEventListener('case_message', () => {
        fetchData(true);
      });

      sse.addEventListener('incident_updated', () => {
        fetchData(true);
      });
    } catch {
      // Ignore SSE init errors
    }

    return () => {
      clearInterval(pollInterval);
      sse?.close();
    };
  }, []);

  const handleUpdateStatus = async (newStatus: CaseStatus) => {
    if (!selectedIncident) return;
    setUpdatingStatus(true);
    try {
      const updated = {
        ...selectedIncident,
        status: newStatus,
        assignedOfficer: officerName,
        triageNotes: triageNoteInput,
        updatedAt: new Date().toISOString(),
      };

      const res = await authenticatedFetch(`/api/case-manager/incidents/${selectedIncident.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          assignedOfficer: officerName,
          triageNotes: triageNoteInput,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update case status.');
      }

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updated);
      setIncidents((prev) => prev.map((inc) => (inc.id === updated.id ? updated : inc)));
    } catch (err) {
      console.error(err);
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Intake Staff referral handler: Dispatches case to designated Safety Officer or Mental Wellness Professional
  const handleReferCase = async (targetRole: 'safety_officer' | 'mental_health_professional' | 'guidance_counselor', targetName?: string) => {
    if (!selectedIncident) return;
    const finalOfficer = targetName || (targetRole === 'safety_officer' ? selectedSafetyOfficer : selectedGuidanceCounselor);
    if (!finalOfficer) {
      alert(`Please select an active ${targetRole === 'safety_officer' ? 'Safety Officer' : 'Mental Wellness Professional'} to refer this case.`);
      return;
    }

    setUpdatingStatus(true);
    const newStatus: CaseStatus = (targetRole === 'mental_health_professional' || targetRole === 'guidance_counselor') ? 'counselor_assigned' : 'investigating';
    const updated = {
      ...selectedIncident,
      status: newStatus,
      assignedOfficer: finalOfficer,
      referredToRole: targetRole,
      referredBy: currentUser?.fullName || (isIntakeStaff ? 'Marcus Vance (Intake Staff)' : 'Intake Desk'),
      triageNotes: triageNoteInput.trim() || `Referred to ${targetRole === 'safety_officer' ? 'Safety Officer' : 'Mental Wellness Professional'} for direct action.`,
      updatedAt: new Date().toISOString(),
    };

    try {
      const res = await authenticatedFetch(`/api/case-manager/incidents/${selectedIncident.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: newStatus,
          assignedOfficer: finalOfficer,
          referredToRole: targetRole,
          referredBy: currentUser?.fullName || (isIntakeStaff ? 'Marcus Vance (Intake Staff)' : 'Intake Desk'),
          triageNotes: triageNoteInput.trim() || `Referred to ${targetRole.replace('_', ' ')} for direct action.`,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to refer case.');
      }

      setCaseAuditRefreshSignal((n) => n + 1);
      setReferralSuccess(`Case ${selectedIncident.trackingCode} successfully referred to ${targetRole === 'safety_officer' ? 'Safety Officer' : 'Mental Wellness Professional'} "${finalOfficer}"! Case handed off to assigned personnel.`);
      setTimeout(() => setReferralSuccess(null), 5000);
      setIsReassigning(false);
      if (isIntakeStaff) {
        setSelectedIncident(null);
      } else {
        setSelectedIncident(updated);
      }
      setIncidents((prev) => prev.map((inc) => (inc.id === updated.id ? updated : inc)));
    } catch (err) {
      console.error('Referral error:', err);
    } finally {
      setUpdatingStatus(false);
    }
  };

  // Save intake referral assessment notes without requiring immediate case referral dispatch
  const handleSaveTriageNotes = async () => {
    if (!selectedIncident) return;
    setSavingTriageNotes(true);
    setTriageNotesSuccess(null);
    const trimmedNotes = triageNoteInput.trim();
    const updated = {
      ...selectedIncident,
      triageNotes: trimmedNotes,
      updatedAt: new Date().toISOString(),
    };

    try {
      const res = await authenticatedFetch(`/api/case-manager/incidents/${selectedIncident.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          triageNotes: trimmedNotes,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save assessment notes.');
      }

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updated);
      setIncidents((prev) => prev.map((inc) => (inc.id === updated.id ? updated : inc)));

      setTriageNotesSuccess('Intake referral assessment notes saved successfully!');
      setTimeout(() => setTriageNotesSuccess(null), 4000);
      setIsEditingExistingNotes(false);
    } catch (err: any) {
      console.error('Error saving intake assessment notes:', err);
      alert(`Error saving assessment notes: ${err.message || 'Unknown error'}`);
    } finally {
      setSavingTriageNotes(false);
    }
  };

  // Direct Assigned Staff Name Update: Allows Admin or Intake Staff to set or edit the exact staff personnel name
  const handleSaveAssignedStaffName = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedIncident) return;
    const trimmed = staffNameInput.trim();
    if (!trimmed) {
      alert('Please enter or select a valid staff name.');
      return;
    }

    setUpdatingStaffName(true);
    const updated = {
      ...selectedIncident,
      assignedOfficer: trimmed,
      updatedAt: new Date().toISOString(),
    };

    try {
      const res = await authenticatedFetch(`/api/case-manager/incidents/${selectedIncident.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignedOfficer: trimmed,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update assigned staff.');
      }

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updated);
      setIncidents((prev) => prev.map((inc) => (inc.id === updated.id ? updated : inc)));

      setStaffNameSuccess(`Assigned staff successfully updated to "${trimmed}"!`);
      setTimeout(() => setStaffNameSuccess(null), 4000);
      setShowEditStaffModal(false);
    } catch (err: any) {
      alert(`Error updating assigned staff: ${err.message}`);
    } finally {
      setUpdatingStaffName(false);
    }
  };

  const handleCounselorAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    setCounselorAttachError(null);

    if (counselorAttachments.length + files.length > 4) {
      setCounselorAttachError('You can attach up to 4 media files per message.');
      if (counselorFileInputRef.current) counselorFileInputRef.current.value = '';
      return;
    }

    setIsReadingCounselorAttach(true);
    const newAttachments: CaseMessageAttachment[] = [];

    for (const file of files) {
      const scanResult = await validateAndScanClientFile(file);
      if (!scanResult.valid || !scanResult.sanitizedFile) {
        setCounselorAttachError(scanResult.error || `File "${file.name}" failed security verification.`);
        setIsReadingCounselorAttach(false);
        if (counselorFileInputRef.current) counselorFileInputRef.current.value = '';
        return;
      }
      const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name);
      newAttachments.push({
        id: scanResult.sanitizedFile.id,
        name: scanResult.sanitizedFile.name,
        size: scanResult.sanitizedFile.size,
        type: scanResult.sanitizedFile.type,
        dataUrl: scanResult.sanitizedFile.dataUrl,
        isVideo,
        securityScan: scanResult.sanitizedFile.securityScan,
      });
    }

    setCounselorAttachments((prev) => [...prev, ...newAttachments]);
    setIsReadingCounselorAttach(false);
    if (counselorFileInputRef.current) counselorFileInputRef.current.value = '';
  };

  const handleSendCounselorMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!counselorReply.trim() && counselorAttachments.length === 0) || !selectedIncident) return;

    const newMsg = {
      id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      sender: 'counselor',
      senderName: officerName || currentUser?.fullName || 'CampuSaya Officer',
      message: counselorReply.trim(),
      attachments: counselorAttachments,
      timestamp: new Date().toISOString(),
      encrypted: false,
    };

    try {
      const res = await authenticatedFetch(`/api/incidents/${selectedIncident.trackingCode}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: newMsg.id,
          timestamp: newMsg.timestamp,
          sender: 'counselor',
          senderName: officerName || currentUser?.fullName || 'CampuSaya Officer',
          message: newMsg.message,
          attachments: newMsg.attachments,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to send message.');
      }

      const updatedIncident = {
        ...selectedIncident,
        messages: cleanDeduplicateCaseMessages([...(selectedIncident.messages || []), newMsg]),
        updatedAt: new Date().toISOString(),
      };

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updatedIncident);
      setIncidents((prev) => prev.map((inc) => (inc.id === updatedIncident.id ? updatedIncident : inc)));

      setCounselorReply('');
      setCounselorAttachments([]);
      setCounselorAttachError(null);
    } catch (err) {
      console.error('Error sending counselor message:', err);
    }
  };

  // Officer / Counselor proposes mitigation & requests client resolution confirmation
  const handleSendResolutionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;
    setSubmittingResolutionRequest(true);
    try {
      const resMsg = {
        id: 'msg_' + Date.now() + '_res_req',
        sender: 'counselor',
        senderName: currentUser?.fullName || selectedIncident.assignedOfficer || 'Assigned Officer / Counselor',
        message: `📋 PROPOSED CASE RESOLUTION & MITIGATION:\n${mitigationSummaryInput.trim()}${customResolutionNote.trim() ? `\n\nOfficer Note: ${customResolutionNote.trim()}` : ''}`,
        timestamp: new Date().toISOString(),
        messageType: 'resolution_request',
        resolutionRequested: true,
        mitigationSummary: mitigationSummaryInput.trim(),
        resolutionData: {
          status: 'pending',
          mitigationSummary: mitigationSummaryInput.trim(),
          officerName: currentUser?.fullName || selectedIncident.assignedOfficer || 'Assigned Officer / Counselor',
        }
      };

      const res = await authenticatedFetch(`/api/incidents/${selectedIncident.trackingCode}/request-resolution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: resMsg.id,
          timestamp: resMsg.timestamp,
          mitigationSummary: mitigationSummaryInput.trim(),
          customNote: customResolutionNote.trim(),
          officerName: currentUser?.fullName || selectedIncident.assignedOfficer || 'Assigned Officer / Counselor',
        })
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to send resolution request.');
      }

      const updatedIncident = {
        ...selectedIncident,
        status: 'pending_client_confirmation' as CaseStatus,
        mitigationSummary: mitigationSummaryInput.trim(),
        messages: cleanDeduplicateCaseMessages([...(selectedIncident.messages || []), resMsg]),
        updatedAt: new Date().toISOString(),
      };

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updatedIncident);
      setIncidents((prev) => prev.map((inc) => (inc.id === updatedIncident.id ? updatedIncident : inc)));

      setShowResolutionModal(false);
      setMitigationSummaryInput('');
      setCustomResolutionNote('');
      setResolutionSuccessNotice(`Case resolution & satisfaction request sent to client for ${selectedIncident.trackingCode}!`);
      setTimeout(() => setResolutionSuccessNotice(null), 5000);
    } catch (err: any) {
      alert(`Error sending resolution inquiry: ${err.message}`);
    } finally {
      setSubmittingResolutionRequest(false);
    }
  };

  // Officer attaches additional file to case
  const handleOfficerFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedIncident || !e.target.files || e.target.files.length === 0) return;

    const filesArray = Array.from(e.target.files);
    setUploadingOfficerFile(true);

    const processedFiles: AttachedEvidenceFile[] = [];

    for (const file of filesArray) {
      const scanResult = await validateAndScanClientFile(file);
      if (!scanResult.valid || !scanResult.sanitizedFile) {
        alert(scanResult.error || `File "${file.name}" failed security validation.`);
        setUploadingOfficerFile(false);
        e.target.value = '';
        return;
      }
      processedFiles.push(scanResult.sanitizedFile);
    }

    try {
      const res = await authenticatedFetch(`/api/case-manager/incidents/${selectedIncident.id}/evidence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newFiles: processedFiles }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to upload evidence.');
      }

      const updatedFiles = [...(selectedIncident.evidenceFiles || []), ...processedFiles];
      const updatedIncident = {
        ...selectedIncident,
        evidenceFiles: updatedFiles,
        updatedAt: new Date().toISOString(),
      };

      setCaseAuditRefreshSignal((n) => n + 1);
      setSelectedIncident(updatedIncident);
      setIncidents((prev) => prev.map((inc) => (inc.id === updatedIncident.id ? updatedIncident : inc)));
    } catch (err: any) {
      console.error('Failed to attach officer evidence', err);
      alert(err.message || 'Error uploading evidence.');
    } finally {
      setUploadingOfficerFile(false);
      e.target.value = '';
    }
  };

  // Add new User (Super User)
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    setUserSuccess(null);

    if (!newUsername || !newFullName || !newPasskey) {
      setUserError('Please complete all required fields (Username, Name, Passkey).');
      return;
    }

    const cleanUsername = newUsername.trim().toLowerCase().replace(/\s+/g, '_');
    if (usersList.some((u) => u.username.toLowerCase() === cleanUsername)) {
      setUserError('A user with this username already exists.');
      return;
    }

    try {
      const deterministicId = 'usr_' + cleanUsername;
      const res = await authenticatedFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: deterministicId,
          username: newUsername,
          fullName: newFullName,
          role: newRole,
          email: newEmail,
          phoneNumber: newPhoneNumber.trim(),
          department: newDepartment,
          passkey: newPasskey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create user account.');
      }

      const createdUser: AdminUser = data.user || {
        id: deterministicId,
        username: cleanUsername,
        fullName: newFullName.trim(),
        role: newRole,
        email: newEmail.trim(),
        phoneNumber: newPhoneNumber.trim(),
        department: (newDepartment || 'Campus Safety Directorate').trim(),
        createdAt: new Date().toISOString(),
        isActive: true,
      };

      setUsersList((prev) => deduplicateUsers([
        ...prev.filter((u) => u.username.toLowerCase() !== cleanUsername && u.id !== deterministicId),
        createdUser
      ]));

      setUserSuccess(`User "${newFullName}" created successfully in PostgreSQL database with role ${newRole.replace('_', ' ').toUpperCase()}!`);
      setIsAddingUser(false);
      setNewUsername('');
      setNewFullName('');
      setNewPasskey('');
      setNewEmail('');
      setNewPhoneNumber('');
    } catch (err: any) {
      setUserError(err.message || 'Network error creating user');
    }
  };

  // Delete User (Super Admin Only)
  const handleDeleteUser = async (userId: string, username: string) => {
    if (!isSuperAdmin) {
      setUserError('Security Policy: Only Super Administrators have permission to delete user accounts.');
      return;
    }
    if (!confirm(`Are you sure you want to delete user "${username}" from the PostgreSQL database?`)) return;

    try {
      const res = await authenticatedFetch(`/api/admin/users/${userId}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete user.');
      }
      const targetUser = username.trim().toLowerCase();
      setUsersList((prev) => prev.filter((u) => u.id !== userId && u.username.toLowerCase() !== targetUser));
    } catch (err: any) {
      setUserError(err.message || 'Error deleting user');
    }
  };

  // Toggle user active status (Super Admin Only)
  const handleToggleUserStatus = async (user: AdminUser) => {
    if (!isSuperAdmin) {
      setUserError('Security Policy: Only Super Administrators have permission to deactivate or activate user accounts.');
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update user status.');
      }
      const updated = { ...user, isActive: !user.isActive };
      setUsersList((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
    } catch (err: any) {
      setUserError(err.message || 'Error updating user status');
    }
  };

  // Reassign or update user role (Super User capability)
  const handleUpdateUserRole = async (userId: string, newRole: UserRole) => {
    try {
      const res = await authenticatedFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update user role.');
      }
      setUsersList((prev) => prev.map((u) => (u.id === userId ? { ...u, role: newRole } : u)));
      setUserSuccess(`User role reassigned to "${newRole.replace('_', ' ').toUpperCase()}" successfully.`);
      setTimeout(() => setUserSuccess(null), 3500);
    } catch (err: any) {
      setUserError(err.message || 'Network error updating user role');
    }
  };

  // Open Edit User modal (Super User feature)
  const handleStartEditUser = (user: AdminUser) => {
    setEditingUser(user);
    setEditFullName(user.fullName || '');
    setEditRole(user.role);
    setEditEmail(user.email || '');
    setEditPhoneNumber(user.phoneNumber || '');
    setEditDepartment(user.department || '');
    setEditPasskey('');
    setShowEditPasskey(false);
    setEditIsActive(user.isActive !== false);
    setUserError(null);
  };

  // Save changes to existing user account (Super User feature)
  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (!editFullName.trim()) {
      setUserError('Full Name and Title is required.');
      return;
    }

    if (editPasskey.trim() && editPasskey.trim().length < 8) {
      setUserError('Security Requirement: Passkey must be at least 8 characters long.');
      return;
    }

    try {
      setSavingEdit(true);
      setUserError(null);

      const updatePayload: any = {
        fullName: editFullName.trim(),
        role: editRole,
        email: editEmail.trim(),
        phoneNumber: editPhoneNumber.trim(),
        department: editDepartment.trim(),
      };
      if (isSuperAdmin) {
        updatePayload.isActive = editIsActive;
      }
      if (editPasskey.trim()) updatePayload.passkey = editPasskey.trim();

      const res = await authenticatedFetch(`/api/admin/users/${editingUser.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updatePayload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Error updating user account');
      }

      const updatedUser: any = data.user || {
        ...editingUser,
        fullName: editFullName.trim(),
        role: editRole,
        email: editEmail.trim(),
        phoneNumber: editPhoneNumber.trim(),
        department: editDepartment.trim(),
        isActive: isSuperAdmin ? editIsActive : (editingUser.isActive !== false),
      };

      setUsersList((prev) => prev.map((u) => (u.id === editingUser.id ? updatedUser : u)));
      setUserSuccess(`Account @${editingUser.username} updated and saved to PostgreSQL successfully!`);
      setTimeout(() => setUserSuccess(null), 4000);
      setEditingUser(null);
    } catch (err: any) {
      setUserError(err.message || 'Error updating user account');
    } finally {
      setSavingEdit(false);
    }
  };

  // Self-Service Profile Update: Open credentials modal
  const handleOpenProfileModal = () => {
    setProfileUsername(currentUser?.username || '');
    setProfileCurrentPassword('');
    setProfileNewPassword('');
    setProfileConfirmPassword('');
    setShowProfileCurrentPass(false);
    setShowProfileNewPass(false);
    setProfileError(null);
    setProfileSuccess(null);
    setShowProfileModal(true);
  };

  // Self-Service Profile Update: Save username and/or password
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const cleanUser = profileUsername.trim().toLowerCase().replace(/\s+/g, '_');
    if (!cleanUser || cleanUser.length < 3) {
      setProfileError('Username must be at least 3 characters long.');
      return;
    }

    if (!profileCurrentPassword) {
      setProfileError('Please enter your current password to authorize this change.');
      return;
    }

    if (profileNewPassword && profileNewPassword.length < 8) {
      setProfileError('Security Requirement: New password must be at least 8 characters long.');
      return;
    }

    if (profileNewPassword && profileNewPassword !== profileConfirmPassword) {
      setProfileError('The new passwords do not match. Please re-enter.');
      return;
    }

    const usernameChanged = cleanUser !== (currentUser?.username || '').toLowerCase();
    const passwordChanged = Boolean(profileNewPassword);

    if (!usernameChanged && !passwordChanged) {
      setProfileError('No changes detected. Change your username or enter a new password.');
      return;
    }

    try {
      setSavingProfile(true);

      const res = await authenticatedFetch('/api/admin/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newUsername: usernameChanged ? cleanUser : undefined,
          currentPasskey: profileCurrentPassword,
          newPasskey: passwordChanged ? profileNewPassword : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update credentials.');
      }

      // Update local storage for TOTP if username changed
      if (usernameChanged && currentUser?.username) {
        const oldClean = currentUser.username.toLowerCase().replace(/[_ -]/g, '');
        const newClean = cleanUser.toLowerCase().replace(/[_ -]/g, '');
        const savedTotp = localStorage.getItem(`cs_totp_${oldClean}`);
        if (savedTotp) {
          localStorage.setItem(`cs_totp_${newClean}`, savedTotp);
        }
      }

      // Update state in SafeLineCaseManager and parent App
      if (data.user) {
        onUpdateCurrentUser?.(data.user);
        saveSession({ user: data.user });
        setUsersList((prev) => prev.map((u) => (u.id === data.user.id ? { ...u, ...data.user } : u)));
      }

      setProfileSuccess('Your username and password have been successfully updated!');
      setProfileCurrentPassword('');
      setProfileNewPassword('');
      setProfileConfirmPassword('');
      setTimeout(() => {
        setShowProfileModal(false);
        setProfileSuccess(null);
      }, 2000);
    } catch (err: any) {
      setProfileError(err.message || 'Error updating credentials.');
    } finally {
      setSavingProfile(false);
    }
  };

  // Admin & Super Admin Action: Reset TOTP Multi-Factor Authentication
  const handleConfirmResetTotp = async () => {
    if (!resettingTotpUser) return;
    setIsResettingTotp(true);
    setTotpResetError(null);
    setTotpResetSuccess(null);

    const targetUser = resettingTotpUser;

    try {
      const res = await authenticatedFetch(`/api/admin/users/${encodeURIComponent(targetUser.id)}/reset-totp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: targetUser.id,
          username: targetUser.username,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to reset TOTP in PostgreSQL database.');
      }

      // Clear local storage cache across all key variants for that user
      const cleanU = targetUser.username.toLowerCase().replace(/[_ -]/g, '');
      localStorage.removeItem(`cs_totp_${cleanU}`);
      localStorage.removeItem(`cs_totp_${targetUser.username.toLowerCase()}`);
      localStorage.removeItem(`cs_totp_${targetUser.id.toLowerCase()}`);

      // Update in local usersList state
      setUsersList((prev) =>
        prev.map((u) =>
          u.id === targetUser.id || u.username.toLowerCase() === targetUser.username.toLowerCase()
            ? { ...u, totpEnabled: false, totpSecret: '' }
            : u
        )
      );

      // If resetting own account, notify session
      if (
        currentUser?.id === targetUser.id ||
        currentUser?.username?.toLowerCase() === targetUser.username.toLowerCase()
      ) {
        onUpdateCurrentUser?.({ totpEnabled: false, totpSecret: '' });
      }

      setTotpResetSuccess(`Google Authenticator (TOTP) for @${targetUser.username} has been reset. The user will be required to scan a new QR code on next login.`);
      setTimeout(() => {
        setResettingTotpUser(null);
        setTotpResetSuccess(null);
      }, 3500);
    } catch (err: any) {
      setTotpResetError(err.message || 'Error resetting TOTP factor.');
    } finally {
      setIsResettingTotp(false);
    }
  };

  // Safe file download helper with Blob decoding for base64 data URLs
  const downloadEvidenceFile = async (file: AttachedEvidenceFile) => {
    if (!file) return;
    const effectiveDataUrl = file.dataUrl;

    if (!effectiveDataUrl) {
      alert('No data payload available for this file.');
      return;
    }

    if (selectedIncident) {
      logCaseAccessEvent(selectedIncident, 'evidence_downloaded', {
        fileName: file.name,
        fileType: file.type,
      });
    }

    try {
      if (effectiveDataUrl.includes(';base64,')) {
        const parts = effectiveDataUrl.split(';base64,');
        const mime = parts[0].replace('data:', '') || file.type || 'application/octet-stream';
        const bin = atob(parts[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mime });
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = file.name || 'campusaya_evidence';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
        return;
      }
    } catch (e) {
      console.warn('Fallback download using data URL', e);
    }

    const link = document.createElement('a');
    link.href = effectiveDataUrl;
    link.download = file.name || 'campusaya_evidence';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSaveLinkConfig = async () => {
    setSavingConfig(true);
    try {
      const updatedConfig = {
        ...linkConfig,
        webhookUrl: targetWebhookUrl,
      };

      const res = await authenticatedFetch('/api/safeline/link-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedConfig),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save link configuration.');
      }

      setLinkConfig(updatedConfig);
      alert('CampuSaya & SAFELine webhook settings saved successfully!');
    } catch (err: any) {
      alert(err.message || 'Error saving webhook settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestPing = async () => {
    setTestingPing(true);
    setPingResult(null);
    try {
      const res = await authenticatedFetch('/api/safeline/test-ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: targetWebhookUrl }),
      });
      const data = await res.json();
      setPingResult(data);
    } catch (err: any) {
      setPingResult({ success: false, error: err.message });
    } finally {
      setTestingPing(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await authenticatedFetch('/api/safeline/sync-all', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        alert(`Successfully synced ${data.syncedCount} of ${data.totalCases} cases to linked SAFELine application!`);
        fetchData();
      } else {
        alert(data.error || 'Failed to sync cases');
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRegenerateKey = async () => {
    if (!confirm('Are you sure you want to regenerate the API secret key? External webhook receivers will need to update their configuration.')) return;
    try {
      const res = await authenticatedFetch('/api/safeline/regenerate-key', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to regenerate API key.');
      }
      setLinkConfig((prev) => ({
        ...prev,
        apiKey: data.apiKey || prev.apiKey,
      }));
      alert('API Key regenerated successfully.');
    } catch (err: any) {
      alert(err.message || 'Error regenerating API key');
    }
  };

  // Super admin & admin can view ALL cases.
  // Intake Staff / Officer can ONLY view "submitted" (New) and "in_triage" (Intake Triage) cases.
  // All cases in counselor_assigned, action in progress (investigating), and resolved are strictly hidden from intake staff/officer.
  // Safety Officers and Counselors can ONLY view the cases that are referred / assigned to them!
  const viewableIncidents = useMemo(() => {
    let list: any[] = [];
    if (isAdmin) {
      list = incidents;
    } else if (isIntakeStaff) {
      list = incidents.filter((inc) => {
        const st = (inc.status || '').toLowerCase().trim();
        const isHelpRequest = Boolean(inc.isHelpRequest || inc.helpRequestTopic || (inc.platformOrLocation && inc.platformOrLocation.toLowerCase().includes('consultation')));
        const hasBeenFormallyAssignedByIntake = 
          inc.referredBy && 
          !inc.referredBy.includes('Student') && 
          inc.assignedOfficer && 
          inc.assignedOfficer !== 'Mental Wellness Professional Office' &&
          inc.assignedOfficer !== 'Mental Health Professional Office' &&
          inc.assignedOfficer !== 'Intake Desk';

        // Once a case is formally investigated, action taken, or resolved, it leaves intake queue
        if (st === 'resolved' || st === 'action_taken') {
          return false;
        }

        if (st === 'investigating' && hasBeenFormallyAssignedByIntake) {
          return false;
        }

        if (st === 'counselor_assigned' && hasBeenFormallyAssignedByIntake) {
          return false;
        }

        // Intake staff/officer views ALL student Help & Guidance consultation requests awaiting referral!
        if (isHelpRequest && !hasBeenFormallyAssignedByIntake) {
          return true;
        }

        // Exclude cases already referred to a specialist role with assigned personnel
        if (
          (inc.referredToRole === 'mental_health_professional' ||
           inc.referredToRole === 'guidance_counselor' ||
           inc.referredToRole === 'safety_officer') &&
          hasBeenFormallyAssignedByIntake
        ) {
          return false;
        }

        // Intake staff/officer views ALL Submitted (New) and In Intake Triage cases
        // (including cases assigned to "Intake Desk", unreferred reports, and screening items)
        return (
          st === 'submitted' || 
          st === 'in_triage' || 
          st === 'triage' || 
          st === 'intake_triage' || 
          !inc.referredToRole
        );
      });
    } else {
      list = incidents.filter((inc) => {
        const assigned = (inc.assignedOfficer || '').toLowerCase().trim();
        const myFullName = (currentUser?.fullName || '').toLowerCase().trim();
        const myUsername = (currentUser?.username || '').toLowerCase().trim();
        const myEmail = (currentUser?.email || '').toLowerCase().trim();

        if (!assigned) return false;
        return (
          (myFullName && assigned.includes(myFullName)) ||
          (myUsername && assigned.includes(myUsername)) ||
          (myEmail && assigned.includes(myEmail)) ||
          assigned === myFullName ||
          assigned === myUsername
        );
      });
    }

    // Sort queue workflow by time: newest in upper (top), oldest in lower (bottom)
    return [...list].sort((a, b) => getIncidentTimestamp(b) - getIncidentTimestamp(a));
  }, [incidents, isAdmin, isIntakeStaff, currentUser]);

  const unreferredIncidents = useMemo(() => {
    return viewableIncidents.filter((inc) => isAwaitingReferral(inc));
  }, [viewableIncidents]);

  const safetyOfficerIncidents = useMemo(() => {
    return viewableIncidents.filter((inc) => 
      inc.referredToRole === 'safety_officer' || 
      (inc.assignedOfficer && usersList.some(u => u.role === 'safety_officer' && (u.fullName === inc.assignedOfficer || u.username === inc.assignedOfficer)))
    );
  }, [viewableIncidents, usersList]);

  const counselorIncidents = useMemo(() => {
    return viewableIncidents.filter((inc) => 
      inc.referredToRole === 'mental_health_professional' || 
      inc.referredToRole === 'guidance_counselor' || 
      inc.status === 'counselor_assigned' ||
      (inc.assignedOfficer && usersList.some(u => (u.role === 'mental_health_professional' || u.role === 'guidance_counselor') && (u.fullName === inc.assignedOfficer || u.username === inc.assignedOfficer)))
    );
  }, [viewableIncidents, usersList]);

  const activeSafetyOfficersList = useMemo(() => {
    const list = usersList.filter((u) => u.role === 'safety_officer' && u.isActive);
    if (list.length === 0) {
      return [{ id: 'fallback_officer', fullName: 'Officer Sarah Chen', role: 'safety_officer' as UserRole, department: 'PRO NIR Police Safety Liaison', username: 'officer_chen', email: '', createdAt: '', isActive: true }];
    }
    return list;
  }, [usersList]);

  const activeCounselorsList = useMemo(() => {
    const list = usersList.filter((u) => (u.role === 'mental_health_professional' || u.role === 'guidance_counselor') && u.isActive);
    if (list.length === 0) {
      return [{ id: 'fallback_counselor', fullName: 'Elena Rostova, RGC', role: 'mental_health_professional' as UserRole, department: 'Mental Health & Student Wellness Office', username: 'counselor_elena', email: '', createdAt: '', isActive: true }];
    }
    return list;
  }, [usersList]);

  // On-demand preview handler for evidence files
  const handleOpenEvidencePreview = async (file: AttachedEvidenceFile) => {
    if (selectedIncident) {
      logCaseAccessEvent(selectedIncident, 'evidence_viewed', {
        fileName: file.name,
        fileType: file.type,
      });
    }
    setActivePreviewFile(file);
  };
  const [sessionsList, setSessionsList] = useState<any[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [sessionSuccess, setSessionSuccess] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // Active Authentication Sessions Search & Pagination State (5, 10, 20 per page)
  const [sessionSearchQuery, setSessionSearchQuery] = useState('');
  const [sessionPageSize, setSessionPageSize] = useState<number>(10);
  const [sessionCurrentPage, setSessionCurrentPage] = useState<number>(1);

  const fetchSessions = async () => {
    try {
      setLoadingSessions(true);
      setSessionError(null);

      // Ensure tokenManager has session if user has a token from prop
      if (!getRawAccessToken() && (currentUser as any)?.token) {
        saveSession({ 
          accessToken: (currentUser as any).token, 
          refreshToken: (currentUser as any).refreshToken,
          sessionId: (currentUser as any).sessionId,
          user: currentUser 
        });
      }

      const res = await authenticatedFetch('/api/admin/sessions');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.sessions)) {
        setSessionError(null);
        setSessionsList(data.sessions);
      } else if (res.status === 403) {
        setSessionError(data.error || 'Access Denied: Only Administrators and Super Administrators have authorization to inspect active sessions.');
      } else {
        setSessionError(data.error || 'Unable to load active authentication sessions. Please try refreshing or signing in again.');
      }
    } catch (e: any) {
      console.warn('Sessions fetch error:', e.message);
      setSessionError(e.message || 'Failed to retrieve sessions list.');
    } finally {
      setLoadingSessions(false);
    }
  };

  // Automatically load sessions whenever the Sessions & Token Security tab becomes active
  useEffect(() => {
    if (activeTab === 'sessions' && isSuperAdmin) {
      fetchSessions();
    }
  }, [activeTab, isSuperAdmin]);

  const handleRevokeSession = async (sessionId: string) => {
    const isCurrent = sessionId === getSessionId();
    const promptMsg = isCurrent 
      ? 'This is your CURRENT active device session. Terminating it will immediately log you out. Are you sure?'
      : 'Are you sure you want to terminate this active authentication session?';
    if (!confirm(promptMsg)) return;

    try {
      const res = await authenticatedFetch('/api/admin/sessions/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSessionSuccess('Session successfully revoked and cryptographic access token invalidated.');
        setTimeout(() => setSessionSuccess(null), 3000);
        if (isCurrent) {
          onLogout();
        } else {
          fetchSessions();
        }
      } else {
        setSessionError(data.error || 'Failed to revoke session. Please check your permissions.');
      }
    } catch (e: any) {
      setSessionError(e.message || 'Error revoking session');
    }
  };

  const handleRevokeAllSessions = async (targetUserId?: string) => {
    if (!confirm('Are you sure you want to revoke all other active sessions? All other logged-in clients will be logged out, while keeping your current session active.')) return;
    try {
      const res = await authenticatedFetch('/api/admin/sessions/revoke-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, allUsers: !targetUserId, keepCurrentSession: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSessionSuccess(`Successfully revoked ${data.revokedCount || 0} session(s). Your current session remains active.`);
        setTimeout(() => setSessionSuccess(null), 3500);
        fetchSessions();
      } else {
        setSessionError(data.error || 'Failed to revoke sessions.');
      }
    } catch (e: any) {
      setSessionError(e.message || 'Error revoking sessions');
    }
  };

  const handleRotateTokenNow = async () => {
    try {
      setLoadingSessions(true);
      setSessionError(null);
      const res = await rotateTokenNow();
      if (res.success && res.accessToken) {
        const updatedUser = getCurrentUser() || currentUser;
        if (onUpdateCurrentUser && updatedUser) {
          onUpdateCurrentUser({
            ...updatedUser,
            token: res.accessToken,
            accessToken: res.accessToken,
            refreshToken: res.refreshToken || (updatedUser as any).refreshToken,
          });
        }
        setSessionSuccess('Token successfully rotated! New cryptographic bearer token and refresh secret issued.');
        setTimeout(() => setSessionSuccess(null), 4000);
        await fetchSessions();
      } else {
        setSessionError(res.error || 'Failed to rotate token');
      }
    } catch (e: any) {
      setSessionError(e.message || 'Error during token rotation');
    } finally {
      setLoadingSessions(false);
    }
  };

  const filteredIncidents = useMemo(() => {
    return viewableIncidents
      .filter((inc) => {
        const incSt = (inc.status || '').toLowerCase().trim();

        // Role-specific intake workflow tabs
        if (intakeFilterTab === 'needs_referral') {
          // Shows all cases awaiting referral (new submission or intake triage not yet dispatched)
          if (!isAwaitingReferral(inc)) return false;
        } else if (intakeFilterTab === 'safety_officer') {
          const isSafety = inc.referredToRole === 'safety_officer' || 
            (inc.assignedOfficer && usersList.some(u => u.role === 'safety_officer' && (u.fullName === inc.assignedOfficer || u.username === inc.assignedOfficer)));
          if (!isSafety) return false;
        } else if (intakeFilterTab === 'mental_health_professional' || intakeFilterTab === 'guidance_counselor') {
          const isCounselor = inc.referredToRole === 'mental_health_professional' || 
            inc.referredToRole === 'guidance_counselor' || 
            incSt === 'counselor_assigned' ||
            (inc.assignedOfficer && usersList.some(u => (u.role === 'mental_health_professional' || u.role === 'guidance_counselor') && (u.fullName === inc.assignedOfficer || u.username === inc.assignedOfficer)));
          if (!isCounselor) return false;
        } else if (intakeFilterTab === 'resolved') {
          if (incSt !== 'resolved') return false;
        }

        const matchStatus = 
          intakeFilterTab === 'needs_referral' ||
          statusFilter === 'all' || 
          (statusFilter === 'submitted' && isSubmitted(inc.status)) ||
          ((statusFilter === 'in_triage' || statusFilter === 'intake_triage') && isTriage(inc.status)) ||
          incSt === statusFilter.toLowerCase().trim();
        const matchSeverity = severityFilter === 'all' || (inc.severity || '').toLowerCase().trim() === severityFilter.toLowerCase().trim();
        const matchSearch =
          searchQuery === '' ||
          inc.trackingCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
          inc.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
          (inc.assignedOfficer && inc.assignedOfficer.toLowerCase().includes(searchQuery.toLowerCase())) ||
          (inc.decryptedData?.description && inc.decryptedData.description.toLowerCase().includes(searchQuery.toLowerCase()));
        return matchStatus && matchSeverity && matchSearch;
      })
      .sort((a, b) => {
        // Incident Queue Workflow Sort: new in upper (top), old in lower (bottom)
        const timeA = getIncidentTimestamp(a);
        const timeB = getIncidentTimestamp(b);
        return timeB - timeA;
      });
  }, [viewableIncidents, isIntakeStaff, intakeFilterTab, usersList, statusFilter, severityFilter, searchQuery]);

  // Filtered and Paginated Admin Users (Role-Based Access Control directory)
  const filteredUsers = useMemo(() => {
    const rawList = deduplicateUsers(usersList);
    const q = userSearchQuery.trim().toLowerCase();
    if (!q) return rawList;
    return rawList.filter((u) => {
      const name = (u.fullName || '').toLowerCase();
      const username = (u.username || '').toLowerCase();
      const dept = (u.department || '').toLowerCase();
      const role = (u.role || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      const phone = (u.phoneNumber || '').toLowerCase();
      return (
        name.includes(q) ||
        username.includes(q) ||
        dept.includes(q) ||
        role.includes(q) ||
        email.includes(q) ||
        phone.includes(q)
      );
    });
  }, [usersList, userSearchQuery]);

  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / userPageSize));

  // Reset to page 1 if current page exceeds total pages
  useEffect(() => {
    if (userCurrentPage > totalUserPages) {
      setUserCurrentPage(1);
    }
  }, [totalUserPages, userCurrentPage]);

  // Reset to page 1 when search query or page size changes
  useEffect(() => {
    setUserCurrentPage(1);
  }, [userSearchQuery, userPageSize]);

  const paginatedUsers = useMemo(() => {
    const start = (userCurrentPage - 1) * userPageSize;
    return filteredUsers.slice(start, start + userPageSize);
  }, [filteredUsers, userCurrentPage, userPageSize]);

  // Filtered and Paginated Active Authentication Sessions
  const filteredSessions = useMemo(() => {
    const q = sessionSearchQuery.trim().toLowerCase();
    if (!q) return sessionsList;
    return sessionsList.filter((s) => {
      const id = (s.id || '').toLowerCase();
      const username = (s.username || '').toLowerCase();
      const role = (s.role || '').toLowerCase();
      const ip = (s.ipAddress || '').toLowerCase();
      const client = (s.userAgent || '').toLowerCase();
      const reason = (s.revocationReason || '').toLowerCase();
      return (
        id.includes(q) ||
        username.includes(q) ||
        role.includes(q) ||
        ip.includes(q) ||
        client.includes(q) ||
        reason.includes(q)
      );
    });
  }, [sessionsList, sessionSearchQuery]);

  const totalSessionPages = Math.max(1, Math.ceil(filteredSessions.length / sessionPageSize));

  // Reset to page 1 if current page exceeds total pages
  useEffect(() => {
    if (sessionCurrentPage > totalSessionPages) {
      setSessionCurrentPage(1);
    }
  }, [totalSessionPages, sessionCurrentPage]);

  // Reset to page 1 when search query or page size changes
  useEffect(() => {
    setSessionCurrentPage(1);
  }, [sessionSearchQuery, sessionPageSize]);

  const paginatedSessions = useMemo(() => {
    const start = (sessionCurrentPage - 1) * sessionPageSize;
    return filteredSessions.slice(start, start + sessionPageSize);
  }, [filteredSessions, sessionCurrentPage, sessionPageSize]);

  return (
    <div className="py-6 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto space-y-6">
      
      {/* Real-time incoming incident banner */}
      {realtimeNotification && (
        <div className="p-4 rounded-2xl bg-rose-500/20 border-2 border-rose-500 text-white flex items-center justify-between shadow-xl shadow-rose-950/40 animate-bounce">
          <div className="flex items-center gap-3">
            <Radio className="w-5 h-5 text-rose-400 animate-pulse" />
            <span className="font-bold text-sm">{realtimeNotification}</span>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-rose-600 text-white font-semibold">
            Real-Time Push
          </span>
        </div>
      )}

      {/* Top Banner with Logged-in Staff Info */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src="/campusaya_logo.jpg"
            alt="CampuSaya Logo"
            className="w-14 h-14 rounded-2xl object-cover border border-amber-500/40 shadow-md shrink-0"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-amber-400" />
                CampuSaya Live Case Management Console
              </span>
              {currentUser && (
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  currentUser.role === 'super_admin' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' :
                  currentUser.role === 'admin' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40' :
                  currentUser.role === 'safety_officer' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40' :
                  (currentUser.role === 'mental_health_professional' || currentUser.role === 'guidance_counselor') ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' :
                  'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                }`}>
                  {currentUser.role === 'admin' ? 'ADMINISTRATOR' : currentUser.role === 'mental_health_professional' ? 'MENTAL WELLNESS PROFESSIONAL' : currentUser.role.replace('_', ' ')}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-white">
              {currentUser ? `Welcome, ${currentUser.fullName}` : 'Live Incident Triage & Database Console'}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
              {currentUser?.department || 'Negros Island Region Student Safety Command'} • {currentUser?.role === 'admin' ? 'Full Incident & Case Control • User/Session Security Restricted' : 'Live AES-256 Encrypted Records'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => fetchData(false)}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-colors"
            title="Refresh Live Feed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleOpenProfileModal}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Change Username & Password"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Change Credentials</span>
          </button>

          <button
            onClick={() => (onOpenNotifications ? onOpenNotifications() : setIsNotificationCenterOpen(true))}
            className="relative p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Push Notification Center & Live Alerts"
          >
            <Bell className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Notifications</span>
            {(unreadNotificationsCount !== undefined ? unreadNotificationsCount : unreadNotifications) > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white animate-pulse">
                {unreadNotificationsCount !== undefined ? unreadNotificationsCount : unreadNotifications}
              </span>
            )}
          </button>

          <button
            onClick={() => setIsMfaSecurityOpen(true)}
            className="p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Google Authenticator (TOTP) Multi-Factor Security"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">MFA Security</span>
          </button>

          <button
            onClick={onLogout}
            className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-950/60 hover:text-rose-300 text-slate-400 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            title="Sign out of Admin Console"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
          
          <button
            onClick={onBackToStudentPortal}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all shadow-md"
          >
            ← Student Portal
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap border-b border-slate-800 gap-x-4 gap-y-2">
        <button
          onClick={() => setActiveTab('incidents')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 ${
            activeTab === 'incidents'
              ? 'border-amber-400 text-amber-400'
              : 'border-transparent text-slate-400 hover:text-slate-300'
          }`}
        >
          Incident Queue & Case Triage ({viewableIncidents.length})
        </button>

        {/* Peer-to-Peer & Staff Messaging Tab (Available to ALL Authenticated Roles) */}
        <button
          onClick={() => setActiveTab('messages')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'messages'
              ? 'border-amber-400 text-amber-400'
              : 'border-transparent text-slate-400 hover:text-slate-300'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
          <span>Staff Messaging Portal</span>
          <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded-full font-mono flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            Live
          </span>
        </button>

        {/* Overall View & Statistics Analytics (Only Super Admin and Admin) */}
        {isAdmin && (
          <button
            onClick={() => setActiveTab('analytics')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'analytics'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
            <span>Overall View & Statistics</span>
            <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 rounded font-mono">
              Admin Only
            </span>
          </button>
        )}

        {/* Emergency Contacts & Safety Notice Config Tab (Admin & Super Admin) */}
        {isAdmin && (
          <button
            onClick={() => setActiveTab('emergency_config')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'emergency_config'
                ? 'border-rose-400 text-rose-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5 text-rose-400" />
            <span>Emergency Hotlines & Safety Notice</span>
            <span className="text-[10px] bg-rose-500/20 text-rose-300 px-1.5 rounded font-mono">
              Admin
            </span>
          </button>
        )}

        {/* User Management Tab (Super Admin & Admin) */}
        {isAdmin && (
          <button
            onClick={() => setActiveTab('users')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'users'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-amber-400" />
            <span>User & Officer Management ({deduplicateUsers(usersList).length})</span>
            <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 rounded">{isSuperAdmin ? 'Super Admin' : 'Admin'}</span>
          </button>
        )}

        {/* Case Audit Trail Tab (Super Admin & Admin ONLY) */}
        {isAdmin && (
          <button
            onClick={() => setActiveTab('audit_trail')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'audit_trail'
                ? 'border-emerald-400 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Audit Trail</span>
          </button>
        )}

        {/* Sessions & Token Security Tab - Super Admin ONLY */}
        {isSuperAdmin && (
          <button
            onClick={() => {
              setActiveTab('sessions');
              fetchSessions();
            }}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'sessions'
                ? 'border-amber-400 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <span>Sessions & Token Security</span>
            <span className="text-[10px] bg-amber-500/20 text-amber-300 px-1.5 rounded font-mono">
              Super Admin
            </span>
          </button>
        )}

        {/* Backup & Restore Tab - Super Admin ONLY */}
        {isSuperAdmin && (
          <button
            onClick={() => setActiveTab('backup_restore')}
            className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
              activeTab === 'backup_restore'
                ? 'border-sky-400 text-sky-400'
                : 'border-transparent text-slate-400 hover:text-slate-300'
            }`}
          >
            <Database className="w-3.5 h-3.5 text-sky-400" />
            <span>Backup &amp; Restore</span>
            <span className="text-[10px] bg-sky-500/20 text-sky-300 px-1.5 rounded font-mono">
              Super Admin
            </span>
          </button>
        )}

        {/* Commented out for future use: Link to SAFELine App and API & Webhook Schema */}
        {/*
        <button
          onClick={() => setActiveTab('linking_hub')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
            activeTab === 'linking_hub'
              ? 'border-indigo-400 text-indigo-400'
              : 'border-transparent text-slate-400 hover:text-slate-300'
          }`}
        >
          <Zap className="w-3.5 h-3.5 text-indigo-400" />
          <span>Link to SAFELine App</span>
        </button>

        <button
          onClick={() => setActiveTab('api_docs')}
          className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all border-b-2 flex items-center gap-1.5 ${
            activeTab === 'api_docs'
              ? 'border-indigo-400 text-indigo-400'
              : 'border-transparent text-slate-400 hover:text-slate-300'
          }`}
        >
          <Code className="w-3.5 h-3.5" />
          <span>API & Webhook Schema</span>
        </button>
        */}
      </div>

      {/* TAB 1: INCIDENT QUEUE & TRIAGE WITH FULL EVIDENCE PREVIEW & DOWNLOAD */}
      {activeTab === 'incidents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Left Column: Incident List & Filters */}
          <div className="lg:col-span-5 space-y-4">
            
            {/* Search and Filters */}
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              
              {/* Intake Workflow Quick-Filter Pills (Admins Full System View) */}
              {isAdmin && (
                <div className="space-y-1.5 pb-2 border-b border-slate-800">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold px-0.5">
                    <span className="flex items-center gap-1 text-amber-400 font-bold uppercase tracking-wider">
                      <Filter className="w-3 h-3" />
                      Incident Queue Workflow
                    </span>
                    <span className="text-[10px] text-slate-500">Super Admin & Admin Full View</span>
                  </div>
                    <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIntakeFilterTab('all');
                        setStatusFilter('all');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        intakeFilterTab === 'all'
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                      }`}
                    >
                      All ({viewableIncidents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIntakeFilterTab('needs_referral');
                        setStatusFilter('all');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                        intakeFilterTab === 'needs_referral'
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'bg-slate-950 text-rose-400 hover:text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      <span>⏳ Awaiting Referral</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                        intakeFilterTab === 'needs_referral' ? 'bg-rose-700 text-white' : 'bg-rose-500/20 text-rose-300'
                      }`}>
                        {unreferredIncidents.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIntakeFilterTab('safety_officer');
                        setStatusFilter('all');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                        intakeFilterTab === 'safety_officer'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-950 text-blue-400 hover:text-blue-300 border border-blue-500/30'
                      }`}
                    >
                      <span>🛡️ Safety Officer ({safetyOfficerIncidents.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIntakeFilterTab('mental_health_professional');
                        setStatusFilter('all');
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                        intakeFilterTab === 'mental_health_professional' || intakeFilterTab === 'guidance_counselor'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-slate-950 text-emerald-400 hover:text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      <span>🧠 Mental Wellness Professional ({counselorIncidents.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Dedicated Intake Staff Workflow Filter Pills (Submitted New & In Intake Triage only) */}
              {isIntakeStaff && (
                <div className="space-y-1.5 pb-2 border-b border-slate-800">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold px-0.5">
                    <span className="flex items-center gap-1 text-violet-400 font-bold uppercase tracking-wider">
                      <Filter className="w-3 h-3" />
                      Intake Triage Queue
                    </span>
                    <span className="text-[10px] text-violet-300">Intake Desk Scope</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                        statusFilter === 'all'
                          ? 'bg-violet-600 text-white shadow-sm'
                          : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                      }`}
                    >
                      All Intake Queue ({viewableIncidents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('submitted')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                        statusFilter === 'submitted'
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'bg-slate-950 text-rose-400 hover:text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      <span>🆕 Submitted (New)</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                        statusFilter === 'submitted' ? 'bg-rose-700 text-white' : 'bg-rose-500/20 text-rose-300'
                      }`}>
                        {viewableIncidents.filter((i) => isSubmitted(i.status)).length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('in_triage')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all flex items-center gap-1 ${
                        isTriage(statusFilter)
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'bg-slate-950 text-amber-400 hover:text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      <span>📋 In Intake Triage</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                        isTriage(statusFilter) ? 'bg-amber-700 text-white' : 'bg-amber-500/20 text-amber-300'
                      }`}>
                        {viewableIncidents.filter((i) => isTriage(i.status)).length}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Intake Staff Dedicated Banner */}
              {isIntakeStaff && (
                <div className="p-2.5 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-violet-400 animate-pulse" />
                    <span className="font-bold text-violet-200">Intake Desk Scope</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold">
                    <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-full">
                      {viewableIncidents.filter((i) => isSubmitted(i.status)).length} New
                    </span>
                    <span className="bg-amber-500/20 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full">
                      {viewableIncidents.filter((i) => isTriage(i.status)).length} In Triage
                    </span>
                  </div>
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tracking code, narrative, officer..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <select
                  value={isTriage(statusFilter) ? 'in_triage' : statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 text-xs focus:outline-none"
                >
                  <option value="all">
                    {isIntakeStaff ? `All Intake Cases (${viewableIncidents.length})` : 'All Statuses'}
                  </option>
                  <option value="submitted">
                    Submitted (New) ({viewableIncidents.filter((i) => isSubmitted(i.status)).length})
                  </option>
                  <option value="in_triage">
                    In Intake Triage ({viewableIncidents.filter((i) => isTriage(i.status)).length})
                  </option>
                  {!isIntakeStaff && (
                    <>
                      <option value="counselor_assigned">Counselor Assigned</option>
                      <option value="investigating">Action in Progress</option>
                      <option value="resolved">Resolved</option>
                    </>
                  )}
                </select>

                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 text-xs focus:outline-none"
                >
                  <option value="all">All Severities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
            </div>

            {/* Role-Specific Queue Banner */}
            {(isSafetyOfficer || isGuidanceCounselor) && (
              <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-blue-400" />
                  <span className="font-semibold">Referred Cases for You ({viewableIncidents.length})</span>
                </div>
                <span className="text-[10px] bg-blue-500/20 text-blue-200 px-2 py-0.5 rounded-full font-mono font-bold">
                  Assigned Only
                </span>
              </div>
            )}

            {isIntakeStaff && (
              <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-500/30 text-violet-300 text-xs flex items-center justify-between shadow-sm">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-violet-400" />
                  <span className="font-semibold">Intake Screening Queue ({viewableIncidents.length} total)</span>
                </div>
                <span className="text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-full font-mono font-bold">
                  {unreferredIncidents.length} Awaiting Referral
                </span>
              </div>
            )}

            {/* Queue Workflow Sort Indicator (New in Upper, Old in Lower) */}
            <div className="flex items-center justify-between px-1.5 py-1 text-[11px] text-slate-400 font-semibold bg-slate-900/60 rounded-xl border border-slate-800/80">
              <span className="flex items-center gap-1.5 text-slate-300">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Queue Order: <strong className="text-emerald-400">Newest on Top ↑</strong> <span className="text-slate-600">•</span> <span className="text-slate-400">Oldest at Bottom ↓</span></span>
              </span>
              <span className="text-[10px] bg-slate-950 px-2 py-0.5 rounded-full text-slate-400 font-mono border border-slate-800">
                {filteredIncidents.length} {filteredIncidents.length === 1 ? 'case' : 'cases'}
              </span>
            </div>

            {/* List */}
            <div className="space-y-2.5 max-h-[650px] overflow-y-auto pr-1">
              {filteredIncidents.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-slate-900 border border-slate-800 text-slate-400 text-xs space-y-2">
                  <div className="text-2xl">{isSafetyOfficer || isGuidanceCounselor ? '📂' : '🌱'}</div>
                  <strong className="block text-white">
                    {isSafetyOfficer || isGuidanceCounselor ? 'No Cases Referred To You Yet' : 'Queue is Clear'}
                  </strong>
                  <p>
                    {isSafetyOfficer || isGuidanceCounselor
                      ? `You are logged in as "${currentUser?.fullName}" (${currentUser?.role?.replace('_', ' ')}). After report submission, only the Super Admin and Intake Staff see new reports. Once the Intake Staff identifies and refers a case to you, it will appear here in real-time.`
                      : 'No incidents match the active filters or search terms.'}
                  </p>
                </div>
              ) : (
                filteredIncidents.map((inc) => {
                  const isSelected = selectedIncident?.id === inc.id;
                  const hasEvidence = inc.decryptedData?.evidenceFiles && inc.decryptedData.evidenceFiles.length > 0;
                  const isUnassigned = !inc.assignedOfficer || inc.status === 'submitted';
                  const isCounselor = inc.referredToRole === 'mental_health_professional' || inc.referredToRole === 'guidance_counselor' || inc.status === 'counselor_assigned';

                  return (
                    <div
                      key={inc.id}
                      onClick={() => {
                        setSelectedIncident(inc);
                        setOfficerName(inc.assignedOfficer || currentUser?.fullName || '');
                        setTriageNoteInput(inc.triageNotes || '');
                        setIsReassigning(false);
                        logCaseAccessEvent(inc, 'case_viewed');
                      }}
                      className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-slate-800/90 border-amber-400 shadow-md ring-1 ring-amber-400/50'
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-sky-400">
                            {inc.trackingCode}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold ${
                            inc.severity === 'critical' ? 'bg-rose-500/20 text-rose-300' :
                            inc.severity === 'high' ? 'bg-amber-500/20 text-amber-300' :
                            'bg-sky-500/20 text-sky-300'
                          }`}>
                            {inc.severity}
                          </span>
                        </div>
                        <span 
                          className="text-[10px] text-slate-400 font-medium flex items-center gap-1 bg-slate-950/70 px-1.5 py-0.5 rounded border border-slate-800"
                          title={`Reported at: ${new Date(inc.createdAt).toLocaleString()}`}
                        >
                          <Clock className="w-3 h-3 text-slate-500" />
                          <span>
                            {new Date(inc.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}{' '}
                            {new Date(inc.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold text-white">
                          {formatCategoryLabel(inc.category)}
                        </span>
                        {hasEvidence && (
                          <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 flex items-center gap-1">
                            <ImageIcon className="w-3 h-3" />
                            <span>{inc.decryptedData.evidenceFiles.length} file(s)</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-400 line-clamp-2 mb-2 leading-relaxed">
                        {inc.decryptedData?.description || '[Encrypted Narrative]'}
                      </p>

                      {/* Referral Badge for Post-Submission Workflow */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
                        <div>
                          {inc.assignedOfficer && inc.assignedOfficer !== 'Mental Wellness Professional Office' && inc.assignedOfficer !== 'Mental Health Professional Office' ? (
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-semibold text-[10px] ${
                              isCounselor || inc.referredToRole === 'mental_health_professional' || inc.referredToRole === 'guidance_counselor'
                                ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                                : inc.referredToRole === 'safety_officer'
                                ? 'bg-blue-500/15 border border-blue-500/30 text-blue-300'
                                : 'bg-amber-500/15 border border-amber-500/30 text-amber-300'
                            }`}>
                              <User className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>Assigned Staff:</span>
                              <strong className="text-white font-bold truncate max-w-[140px]" title={inc.assignedOfficer}>
                                {inc.assignedOfficer}
                              </strong>
                            </span>
                          ) : isAwaitingReferral(inc) ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300 font-bold text-[10px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                              <span>{inc.isHelpRequest ? '💬 Help Request (Awaiting Referral)' : '⏳ Awaiting Referral'}</span>
                            </span>
                          ) : isTriage(inc.status) ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold text-[10px]">
                              <span>📋 Desk:</span>
                              <span className="font-bold truncate max-w-[120px]">{inc.assignedOfficer || 'Intake Desk'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-500/15 border border-slate-500/30 text-slate-300 font-bold text-[10px]">
                              <span>{inc.status.replace('_', ' ')}</span>
                            </span>
                          )}
                        </div>

                        <span className="capitalize font-medium text-slate-400 text-[10px]">
                          {isTriage(inc.status) ? 'Intake Triage' : inc.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

          </div>

          {/* Right Column: Selected Incident Triage & Actions */}
          <div className="lg:col-span-7">
            {selectedIncident ? (
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl">
                
                {/* Header info */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xl font-mono font-black text-white">
                        {selectedIncident.trackingCode}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-slate-800 text-amber-300 border border-slate-700">
                        {formatCategoryLabel(selectedIncident.category)}
                      </span>
                      {selectedIncident.isHelpRequest && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                          <span>💬 Ask for Help Request</span>
                        </span>
                      )}
                      {selectedIncident.assignedOfficer && selectedIncident.assignedOfficer !== 'Mental Wellness Professional Office' && selectedIncident.assignedOfficer !== 'Mental Health Professional Office' ? (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>Assigned Staff: <strong className="text-white">{selectedIncident.assignedOfficer}</strong></span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700">
                          {isAwaitingReferral(selectedIncident) ? '⏳ Awaiting Referral (Unassigned)' : 'No staff assigned'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Reported: {new Date(selectedIncident.createdAt).toLocaleString()} • Location:{' '}
                      {selectedIncident.restrictionReason === 'retention_purged'
                        ? '[Purged – 30-Day Retention]'
                        : selectedIncident.accessRestricted
                          ? '[Confidential – Hidden]'
                          : selectedIncident.platformOrLocation}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
                      <Lock className="w-3 h-3" />
                      <span>AES-GCM Authenticated</span>
                    </span>
                  </div>
                </div>

                {/* INTAKE TRIAGE & CASE REFERRAL ACTION CENTER */}
                {referralSuccess && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-2 animate-fade-in shadow-md">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{referralSuccess}</span>
                  </div>
                )}

                {canTriageAndRefer ? (
                  // Super Admin or Intake Staff View: Full screening and referral identification
                  (isAwaitingReferral(selectedIncident) || isReassigning) ? (
                    <div className="p-5 rounded-2xl bg-slate-950 border-2 border-amber-500/40 space-y-4 shadow-xl">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                            <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                              <span>📋 Intake Screening & Case Referral Action Required</span>
                            </h3>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Post-Submission Workflow: Identify whether this student report requires a <strong className="text-blue-300">Safety Officer</strong> or a <strong className="text-emerald-300">Mental Wellness Professional</strong>.
                          </p>
                        </div>
                        {isReassigning && (
                          <button
                            type="button"
                            onClick={() => setIsReassigning(false)}
                            className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                          >
                            Cancel Re-referral
                          </button>
                        )}
                      </div>

                      {/* Smart Recommendation based on incident category and request type */}
                      {selectedIncident.isHelpRequest ? (
                        <div className="p-3.5 rounded-xl bg-purple-500/15 border border-purple-500/40 text-purple-200 text-xs flex items-start gap-2.5 shadow-sm">
                          <HeartHandshake className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-purple-100 block flex items-center gap-1.5">
                              <span>Intake Action Required: Student "Ask for Help & Guidance" Request</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/30 text-purple-200 font-semibold uppercase">Counselor Care</span>
                            </strong>
                            <span className="text-[11px] text-purple-300/90 block mt-0.5 leading-relaxed">
                              The student requested confidential counselor guidance via the Ask for Help portal. As Intake Staff, review the consultation request details and homeroom/contact notes, then refer this case to Option 2: <strong>Mental Wellness Professional</strong> to assign their counselor.
                            </span>
                          </div>
                        </div>
                      ) : ['physical_violence', 'weapons_dangerous_items', 'gang_frat_violence', 'threats_coercion_extortion', 'retaliation_intimidation', 'cyberbullying_threats', 'bullying_intimidation', 'sexual_harassment_gbv', 'cyberbullying', 'bullying', 'harassment', 'physical_threat', 'doxxing_privacy', 'substance_concern'].includes(selectedIncident.category) ? (
                        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex items-start gap-2.5">
                          <ShieldAlert className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-blue-200 block">Intake Smart Recommendation: Campus Safety Officer</strong>
                            <span className="text-[11px] text-blue-300/80">
                              This report involves threats, physical safety, bullying, or illegal harassment. Referral to a Safety Officer is strongly recommended for security liaison and investigation.
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-emerald-200 block">Intake Smart Recommendation: Mental Wellness Professional (Student Wellness)</strong>
                            <span className="text-[11px] text-emerald-300/80">
                              This report involves student emotional wellness, mental health, or academic coercion. Referral to a Mental Wellness Professional is recommended for confidential student counseling.
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Intake Assessment / Triage Notes Field with Save Button */}
                      <div className="bg-slate-900/70 p-4 rounded-xl border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-amber-400" />
                            <span>Intake Referral Assessment Notes</span>
                          </label>
                          <span className="text-[10px] text-slate-400 font-normal">
                            Saved to case & included in handoff brief
                          </span>
                        </div>
                        <textarea
                          rows={3}
                          value={triageNoteInput}
                          onChange={(e) => setTriageNoteInput(e.target.value)}
                          placeholder="e.g. Student subjected to targeted harassment on Telegram. Refer to Officer Chen for investigation and campus safety coordination..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 resize-none transition-colors"
                        />
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-2 min-h-[24px]">
                            {triageNotesSuccess ? (
                              <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1.5 animate-fadeIn">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{triageNotesSuccess}</span>
                              </span>
                            ) : selectedIncident.triageNotes ? (
                              <span className="text-[10px] text-slate-400 flex items-center gap-1">
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span>Notes currently saved on case record</span>
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500">
                                Click "Save Notes" to store your intake assessment before or without referring
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            {selectedIncident.triageNotes && triageNoteInput !== selectedIncident.triageNotes && (
                              <button
                                type="button"
                                onClick={() => setTriageNoteInput(selectedIncident.triageNotes || '')}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-xs transition-colors"
                                title="Revert to last saved notes"
                              >
                                Revert
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleSaveTriageNotes}
                              disabled={savingTriageNotes}
                              className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingTriageNotes ? 'Saving Notes...' : 'Save Notes'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Dual Referral Action Paths */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        
                        {/* Option 1: Refer to Safety Officer */}
                        <div className="p-4 rounded-xl bg-slate-900 border border-blue-500/40 hover:border-blue-400 transition-all flex flex-col justify-between gap-3 shadow-md">
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                                <Shield className="w-4 h-4 text-blue-400" />
                                <span>1. Refer to Safety Officer</span>
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-mono font-bold">
                                Police / Safety
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                              Grants exclusive case access to the designated safety officer for physical threat mitigation, cyberbullying investigation, and campus security.
                            </p>

                            <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                              <span>Select Registered Safety Officer:</span>
                              <span className="text-[10px] text-blue-400 font-mono">
                                {activeSafetyOfficersList.length} registered
                              </span>
                            </label>
                            <SearchableOfficerSelect
                              value={selectedSafetyOfficer}
                              onChange={setSelectedSafetyOfficer}
                              options={activeSafetyOfficersList}
                              roleType="safety_officer"
                              placeholder="Search & select safety officer..."
                              disabled={updatingStatus}
                            />
                            <div className="mt-2 space-y-1">
                              <label className="block text-[10px] font-semibold text-slate-300">
                                Assigned Officer Full Name & Title:
                              </label>
                              <input
                                type="text"
                                value={selectedSafetyOfficer}
                                onChange={(e) => setSelectedSafetyOfficer(e.target.value)}
                                placeholder="e.g. Officer Juan Dela Cruz, PCPT"
                                disabled={updatingStatus}
                                className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-blue-400 font-medium"
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleReferCase('safety_officer', selectedSafetyOfficer)}
                            disabled={updatingStatus || !selectedSafetyOfficer}
                            className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99]"
                          >
                            <Shield className="w-4 h-4" />
                            <span>{updatingStatus ? 'Dispatching...' : `Refer to Safety Officer (${selectedSafetyOfficer.split(',')[0].split(' ')[0]})`}</span>
                          </button>
                        </div>

                        {/* Option 2: Refer to Mental Wellness Professional */}
                        <div className="p-4 rounded-xl bg-slate-900 border border-emerald-500/40 hover:border-emerald-400 transition-all flex flex-col justify-between gap-3 shadow-md">
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                                <Users className="w-4 h-4 text-emerald-400" />
                                <span>2. Refer to Mental Wellness Professional</span>
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold">
                                Wellness & Mental Health
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                              Grants exclusive case access to the designated mental wellness professional for emotional wellness, confidential crisis dialogue, and student care.
                            </p>

                            <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                              <span>Select Registered Mental Wellness Professional:</span>
                              <span className="text-[10px] text-emerald-400 font-mono">
                                {activeCounselorsList.length} registered
                              </span>
                            </label>
                            <SearchableOfficerSelect
                              value={selectedGuidanceCounselor}
                              onChange={setSelectedGuidanceCounselor}
                              options={activeCounselorsList}
                              roleType="mental_health_professional"
                              placeholder="Search & select mental wellness professional..."
                              disabled={updatingStatus}
                            />
                            <div className="mt-2 space-y-1">
                              <label className="block text-[10px] font-semibold text-slate-300">
                                Assigned Professional Full Name & Title:
                              </label>
                              <input
                                type="text"
                                value={selectedGuidanceCounselor}
                                onChange={(e) => setSelectedGuidanceCounselor(e.target.value)}
                                placeholder="e.g. Dr. Maria Santos, RPsy"
                                disabled={updatingStatus}
                                className="w-full px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-emerald-400 font-medium"
                              />
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleReferCase('mental_health_professional', selectedGuidanceCounselor)}
                            disabled={updatingStatus || !selectedGuidanceCounselor}
                            className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all active:scale-[0.99]"
                          >
                            <Users className="w-4 h-4" />
                            <span>{updatingStatus ? 'Dispatching...' : `Refer to Mental Wellness Professional (${selectedGuidanceCounselor.split(',')[0].split(' ')[0]})`}</span>
                          </button>
                        </div>

                      </div>
                    </div>
                  ) : (
                    // Already Referred View for Super Admin / Intake Staff
                    <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 shadow-lg">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                          <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                            Case Referral Status: Officially Referred
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsReassigning(true)}
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-slate-300 text-xs font-bold transition-colors border border-slate-700 flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Change / Re-refer Case</span>
                        </button>
                      </div>

                      {/* Notice Banner if Assigned Staff Name was successfully updated */}
                      {staffNameSuccess && (
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-between gap-2 animate-in fade-in">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span>{staffNameSuccess}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setStaffNameSuccess(null)}
                            className="text-emerald-400 hover:text-white p-1 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex flex-col justify-between">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Assigned Staff</span>
                            {canTriageAndRefer && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStaffNameInput(selectedIncident.assignedOfficer || '');
                                  setShowEditStaffModal(true);
                                }}
                                className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title="Add or edit assigned staff name"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{selectedIncident.assignedOfficer ? 'Edit Name' : 'Add Name'}</span>
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <div className="w-6 h-6 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shrink-0">
                              <User className="w-3.5 h-3.5 text-amber-400" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-white block truncate text-xs" title={selectedIncident.assignedOfficer}>
                                {selectedIncident.assignedOfficer || 'No staff assigned'}
                              </span>
                              {(() => {
                                const matched = usersList.find(
                                  (u) => u.fullName === selectedIncident.assignedOfficer || u.username === selectedIncident.assignedOfficer
                                );
                                if (matched && (matched.department || matched.role)) {
                                  return (
                                    <span className="text-[10px] text-slate-400 block truncate">
                                      {matched.department || matched.role.replace('_', ' ')}
                                    </span>
                                  );
                                }
                                return null;
                              })()}
                            </div>
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                          <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-0.5">Referral Designation</span>
                          <span className={`font-bold uppercase text-[10px] px-2 py-0.5 rounded inline-block ${
                            selectedIncident.referredToRole === 'mental_health_professional' || selectedIncident.referredToRole === 'guidance_counselor' || selectedIncident.status === 'counselor_assigned'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-blue-500/20 text-blue-300'
                          }`}>
                            {selectedIncident.referredToRole === 'mental_health_professional' || selectedIncident.referredToRole === 'guidance_counselor' || selectedIncident.status === 'counselor_assigned' ? 'Mental Wellness Professional' : 'Campus Safety Officer'}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                          <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-0.5">Screened & Referred By</span>
                          <span className="font-semibold text-slate-300 block truncate">{selectedIncident.referredBy || 'Intake Desk'}</span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                          <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-0.5">Referral Timestamp</span>
                          <span className="font-mono text-slate-400 text-[10px] block">
                            {new Date(selectedIncident.referredAt || selectedIncident.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>

                      {/* Intake Assessment & Guidance Notes display / editor */}
                      <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-800 text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-amber-400" />
                            <span>Intake Assessment & Guidance Notes:</span>
                          </span>
                          {!isEditingExistingNotes && (canTriageAndRefer || isSuperAdmin || isAdmin) && (
                            <button
                              type="button"
                              onClick={() => {
                                setTriageNoteInput(selectedIncident.triageNotes || '');
                                setIsEditingExistingNotes(true);
                              }}
                              className="text-[11px] text-amber-400 hover:text-amber-300 font-semibold flex items-center gap-1 hover:underline"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>{selectedIncident.triageNotes ? 'Edit Notes' : '+ Add Assessment Notes'}</span>
                            </button>
                          )}
                        </div>

                        {isEditingExistingNotes ? (
                          <div className="space-y-2 pt-1">
                            <textarea
                              rows={3}
                              value={triageNoteInput}
                              onChange={(e) => setTriageNoteInput(e.target.value)}
                              placeholder="Update intake referral assessment notes..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 resize-none"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-emerald-400">
                                {triageNotesSuccess}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTriageNoteInput(selectedIncident.triageNotes || '');
                                    setIsEditingExistingNotes(false);
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSaveTriageNotes}
                                  disabled={savingTriageNotes}
                                  className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  <span>{savingTriageNotes ? 'Saving...' : 'Save Notes'}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : selectedIncident.triageNotes ? (
                          <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {selectedIncident.triageNotes}
                          </p>
                        ) : (
                          <p className="text-slate-500 italic text-[11px]">
                            No intake assessment notes were recorded during initial intake triage.
                          </p>
                        )}
                      </div>

                      {/* Case Status Workflow dropdown */}
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                            Update Case Status:
                          </label>
                          <select
                            value={isTriage(selectedIncident.status) ? 'in_triage' : selectedIncident.status}
                            onChange={(e) => handleUpdateStatus(e.target.value as CaseStatus)}
                            disabled={updatingStatus}
                            className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-amber-400"
                          >
                            <option value="submitted">1. Submitted (New)</option>
                            <option value="in_triage">2. In Intake Triage</option>
                            <option value="counselor_assigned">3. Counselor Assigned</option>
                            <option value="investigating">4. Action In Progress</option>
                            <option value="resolved">5. Case Resolved</option>
                          </select>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {selectedIncident.externalSyncStatus === 'synced' ? '🔗 Synced to SAFELine External' : '🔒 Secured Locally in CampuSaya'}
                        </span>
                      </div>
                    </div>
                  )
                ) : (
                  // Officer / Counselor Assigned View: Direct case response controls
                  <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4 shadow-lg">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>Case Assigned to You by Intake Staff</span>
                        </span>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Referred by: <strong className="text-white">{selectedIncident.referredBy || 'Campus Intake Staff'}</strong> • Full confidential case access granted
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                          Status:
                        </label>
                        <select
                          value={selectedIncident.status}
                          onChange={(e) => handleUpdateStatus(e.target.value as CaseStatus)}
                          disabled={updatingStatus}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-amber-400"
                        >
                          <option value="counselor_assigned">Counselor Assigned</option>
                          <option value="investigating">Action In Progress / Investigating</option>
                          <option value="resolved">Case Resolved</option>
                        </select>
                      </div>
                    </div>

                    {selectedIncident.triageNotes && (
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                        <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider block mb-1">
                          Intake Staff Triage & Referral Instructions:
                        </span>
                        <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                          {selectedIncident.triageNotes}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Restricted / Admin-Redacted / 30-Day Retention Purged Case Notice */}
                {selectedIncident.accessRestricted && (
                  <div className="p-4 rounded-2xl bg-rose-950/40 border-2 border-rose-500/40 text-xs text-rose-100 flex items-start gap-3">
                    <Lock className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <strong className="block text-rose-200 text-sm">
                        {selectedIncident.restrictionReason === 'retention_purged'
                          ? '30-Day Retention Policy — Sensitive Data Purged'
                          : selectedIncident.restrictionReason === 'admin_redacted'
                            ? 'Confidential Case Data Hidden (Admin / Super Admin)'
                            : 'Restricted Case — WCPD Intake Staff Only'}
                      </strong>
                      <p className="leading-relaxed text-rose-100/90">
                        {selectedIncident.restrictionReason === 'retention_purged'
                          ? 'This case has passed the 30-day data retention window. All sensitive details (narrative, involved parties, reporter identity/contact, location, evidence files, and messages) have been permanently deleted, leaving only the case category and non-sensitive metadata for analytics.'
                          : selectedIncident.restrictionReason === 'admin_redacted'
                            ? 'To protect reporter privacy, the incident narrative, location, involved parties, reporter identity and contact details, evidence, and case messages are hidden from Admin and Super Admin accounts.'
                            : 'This Sexual Harassment & Gender-Based Violence report can only be opened by Intake Staff of the Women & Children Protection Desk (WCPD). The incident narrative, location, involved parties, reporter identity and contact details, evidence, and case messages are hidden from all other personnel.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Decrypted Narrative & Parties */}
                {!selectedIncident.accessRestricted && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Full Incident Report Narrative (Authorized Decryption)
                  </h4>
                  <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {selectedIncident.decryptedData?.description}
                  </div>

                  {selectedIncident.decryptedData?.involvedParties && (
                    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                      <strong className="text-slate-400">Reported Handles & Parties: </strong>
                      <span className="font-mono text-sky-400">{selectedIncident.decryptedData.involvedParties}</span>
                    </div>
                  )}

                  {!selectedIncident.isAnonymous && selectedIncident.decryptedData?.reporterContact && (
                    <div className="p-3 rounded-xl bg-blue-950/40 border border-blue-500/30 text-xs text-blue-200">
                      <strong className="text-blue-300 block mb-0.5">Identified Student Contact:</strong>
                      Name: {selectedIncident.decryptedData.reporterName} • Contact: {selectedIncident.decryptedData.reporterContact}
                    </div>
                  )}
                </div>
                )}

                {/* ATTACHED EVIDENCE FILES WITH PREVIEW & DOWNLOAD */}
                {!selectedIncident.accessRestricted && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <div>
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Attached Case Evidence & Screenshots</span>
                      </h4>
                      <span className="text-[10px] text-slate-400">
                        {selectedIncident.decryptedData?.evidenceFiles?.length || 0} file(s) attached
                      </span>
                    </div>

                    {/* Officer Add Evidence Button */}
                    <label className="cursor-pointer px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700 shadow-sm">
                      <Upload className="w-3.5 h-3.5 text-sky-400" />
                      <span>{uploadingOfficerFile ? 'Attaching...' : 'Add Officer Evidence'}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.heic,.heif,.zip,.rar"
                        onChange={handleOfficerFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {selectedIncident.decryptedData?.evidenceFiles && selectedIncident.decryptedData.evidenceFiles.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {selectedIncident.decryptedData.evidenceFiles.map((file: AttachedEvidenceFile, i: number) => {
                        const isImage = file.type?.startsWith('image/') || file.dataUrl?.startsWith('data:image/');
                        return (
                          <div 
                            key={i} 
                            className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 hover:border-slate-700 flex flex-col justify-between gap-3 transition-all shadow-md"
                          >
                            <div className="flex items-start gap-3">
                              {/* Thumbnail preview */}
                              {isImage && (file.thumbnailUrl || file.dataUrl) ? (
                                <div 
                                  onClick={() => handleOpenEvidencePreview(file)}
                                  className="relative w-16 h-16 rounded-xl overflow-hidden bg-slate-950 border border-slate-700 shrink-0 cursor-pointer group"
                                  title="Click to preview file"
                                >
                                  <img
                                    src={file.thumbnailUrl || file.dataUrl}
                                    alt={file.name}
                                    className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                                  />
                                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    <Eye className="w-5 h-5 text-white" />
                                  </div>
                                </div>
                              ) : (
                                <div 
                                  onClick={() => handleOpenEvidencePreview(file)}
                                  className="w-16 h-16 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center text-slate-400 shrink-0 cursor-pointer hover:border-slate-700"
                                  title="Click to preview file"
                                >
                                  <FileText className="w-7 h-7 text-sky-400" />
                                </div>
                              )}

                                <div className="overflow-hidden flex-1">
                                  <span className="font-bold text-xs text-white block truncate" title={file.name}>
                                    {file.name}
                                  </span>
                                  <span className="text-[10px] text-slate-400 block mt-0.5">{file.size} • {file.type || 'Document'}</span>
                                  
                                  <div className="flex items-center gap-1.5 text-[9px] text-slate-500 mt-1 flex-wrap">
                                    <span className="text-emerald-400 font-semibold flex items-center gap-0.5">
                                      <ShieldCheck className="w-2.5 h-2.5 text-emerald-400" />
                                      Clean
                                    </span>
                                    <span>•</span>
                                    <span className="text-blue-400">AES-256 Encrypted</span>
                                    {file.securityScan?.sha256 && (
                                      <>
                                        <span>•</span>
                                        <span className="font-mono text-slate-400">
                                          SHA: {file.securityScan.sha256.slice(0, 8)}...
                                        </span>
                                      </>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenEvidencePreview(file)}
                                    className="text-[10px] text-emerald-400 hover:text-emerald-300 font-semibold inline-flex items-center gap-1 mt-1.5"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Preview File</span>
                                  </button>
                                </div>
                            </div>

                            {/* Action Buttons: Preview & Download */}
                            <div className="flex items-center gap-2 pt-2.5 border-t border-slate-800">
                              <button
                                type="button"
                                onClick={() => handleOpenEvidencePreview(file)}
                                className="flex-1 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border border-slate-700"
                              >
                                <Eye className="w-3.5 h-3.5 text-sky-400" />
                                <span>Preview</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => downloadEvidenceFile(file)}
                                className="flex-1 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-md"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-slate-500">
                      No files or screenshots attached with this report.
                    </div>
                  )}
                </div>
                )}

                {/* Two-Way Messaging with Student */}
                {!selectedIncident.accessRestricted && (
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-amber-400" />
                      <span>Encrypted Communications with Student</span>
                    </h4>
                    <span className="text-[10px] text-slate-400">
                      Student views this in their "CHECK MY CASE" tab
                    </span>
                  </div>

                  {/* Resolution Notification Banner */}
                  {resolutionSuccessNotice && (
                    <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center justify-between animate-fade-in">
                      <span className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <span>{resolutionSuccessNotice}</span>
                      </span>
                      <button type="button" onClick={() => setResolutionSuccessNotice(null)} className="text-emerald-400 hover:text-white text-xs">✕</button>
                    </div>
                  )}

                  {/* Active Mitigation & Case Resolution Action Bar */}
                  {selectedIncident.status === 'resolved' ? (
                    <div className="p-3 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                      <div className="flex items-center gap-2.5">
                        <span className="p-1.5 rounded-xl bg-emerald-500 text-slate-950 font-bold shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="font-bold text-emerald-300 flex items-center gap-2">
                            <span>Case Confirmed Resolved by Client</span>
                            {(selectedIncident.resolutionDetails?.clientSatisfactionRating || selectedIncident.resolutionDetails?.rating) && (
                              <span className="text-amber-300 font-extrabold flex items-center gap-0.5">
                                <span>{'★'.repeat(selectedIncident.resolutionDetails.clientSatisfactionRating || selectedIncident.resolutionDetails.rating)}</span>
                                <span className="text-[11px]">({selectedIncident.resolutionDetails.clientSatisfactionRating || selectedIncident.resolutionDetails.rating}/5)</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-emerald-400/80">
                            {selectedIncident.resolutionDetails?.resolvedAt
                              ? `Confirmed on ${new Date(selectedIncident.resolutionDetails.resolvedAt).toLocaleString()}`
                              : 'Case resolution agreed and finalized.'}
                          </div>
                        </div>
                      </div>
                      {selectedIncident.resolutionDetails?.feedback && (
                        <div className="p-2 rounded-xl bg-black/30 border border-emerald-500/20 text-[11px] text-emerald-200/90 italic max-w-sm truncate">
                          "{selectedIncident.resolutionDetails.feedback}"
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/30 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="p-1.5 rounded-xl bg-emerald-500/20 text-emerald-400 font-bold shrink-0">
                          <HeartHandshake className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="text-white font-bold text-xs">Mitigation & Solution Provided?</div>
                          <div className="text-[11px] text-slate-400">Ask client if they are satisfied with the solution and confirm case resolution.</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMitigationSummaryInput(selectedIncident.triageNotes || '');
                          setCustomResolutionNote(`Hello! We have taken action to address and mitigate this case. Please let us know if you are satisfied with the assistance provided and confirm if this report can now be marked as Resolved.`);
                          setShowResolutionModal(true);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer shrink-0"
                        title="Prompt client to confirm if they are satisfied with mitigation and resolve case"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Ask Client: Confirm Resolved & Satisfied</span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {cleanDeduplicateCaseMessages(selectedIncident.messages || []).map((m: any) => {
                      const isCounselor = m.sender === 'counselor';
                      const isSystem = m.sender === 'system';

                      if (isSystem) {
                        return (
                          <div key={m.id} className="text-center text-[10px] text-slate-500 my-1">
                            🛡️ {m.message}
                          </div>
                        );
                      }

                      // Dedicated Case Resolution Request Card
                      if (m.messageType === 'resolution_request') {
                        return (
                          <div key={m.id} className="w-full my-2.5 p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/15 via-slate-900 to-emerald-500/15 border border-amber-500/40 text-xs space-y-2 shadow-sm">
                            <div className="flex items-center justify-between pb-1.5 border-b border-amber-500/20">
                              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                                <HeartHandshake className="w-4 h-4 text-amber-400" />
                                <span>Resolution & Satisfaction Inquiry Sent</span>
                              </div>
                              <span className="text-[10px] text-slate-400">
                                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">{m.message}</p>
                            {m.resolutionData?.mitigationSummary && (
                              <div className="p-2 rounded-xl bg-black/30 border border-amber-500/20 text-[11px] text-amber-200/90">
                                <span className="font-bold text-amber-300">Mitigation Summary: </span>
                                {m.resolutionData.mitigationSummary}
                              </div>
                            )}
                            <div className="pt-1 flex items-center justify-between text-[11px]">
                              {m.resolutionData?.status === 'confirmed_satisfied' ? (
                                <span className="text-emerald-400 font-bold flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Client Confirmed Case Resolved ({'★'.repeat(m.resolutionData.rating || 5)})</span>
                                </span>
                              ) : m.resolutionData?.status === 'needs_assistance' ? (
                                <span className="text-rose-400 font-bold flex items-center gap-1">
                                  <HelpCircle className="w-3.5 h-3.5" />
                                  <span>Client Requested Further Assistance</span>
                                </span>
                              ) : (
                                <span className="text-amber-400 font-medium flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 animate-pulse" />
                                  <span>Pending Client Review (Awaiting student's satisfaction rating & confirmation)</span>
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      }

                      // Dedicated Case Resolution Response Card
                      if (m.messageType === 'resolution_response') {
                        const isSatisfied = m.resolutionData?.status === 'confirmed_satisfied';
                        return (
                          <div key={m.id} className={`w-full my-2.5 p-3.5 rounded-2xl border text-xs space-y-2 shadow-sm ${
                            isSatisfied
                              ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                              : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                          }`}>
                            <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                              <div className="flex items-center gap-1.5 font-bold">
                                {isSatisfied ? (
                                  <>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                    <span className="text-emerald-300">Client Confirmed Case Resolved!</span>
                                  </>
                                ) : (
                                  <>
                                    <HelpCircle className="w-4 h-4 text-rose-400" />
                                    <span className="text-rose-300">Client Needs More Assistance</span>
                                  </>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-400">
                                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">{m.message}</p>
                            {m.resolutionData?.rating && isSatisfied && (
                              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                                <span>Client Satisfaction:</span>
                                <span>{'★'.repeat(m.resolutionData.rating)}{'☆'.repeat(5 - m.resolutionData.rating)}</span>
                                <span className="text-[11px]">({m.resolutionData.rating}/5 Stars)</span>
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col ${isCounselor ? 'items-end' : 'items-start'}`}
                        >
                          <div className="text-[10px] text-slate-400 mb-0.5">
                            {m.senderName} • {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                          <div
                            className={`p-3 rounded-2xl text-xs max-w-[85%] space-y-2 ${
                              isCounselor
                                ? 'bg-amber-500 text-slate-950 font-medium rounded-br-xs'
                                : 'bg-slate-800 text-slate-200 border border-slate-700 rounded-bl-xs'
                            }`}
                          >
                            {m.message && (
                              <p className="whitespace-pre-wrap">{m.message}</p>
                            )}

                            {/* Render Attached Media (Images or Videos) */}
                            {m.attachments && m.attachments.length > 0 && (
                              <div className="pt-1 space-y-2">
                                {m.attachments.map((att: CaseMessageAttachment, attIdx: number) => {
                                  const isVideo = att.isVideo || att.type?.startsWith('video/');
                                  const isImage = !isVideo && (att.type?.startsWith('image/') || att.dataUrl?.startsWith('data:image/'));

                                  return (
                                    <div
                                      key={attIdx}
                                      className={`rounded-xl overflow-hidden border p-2 ${
                                        isCounselor 
                                          ? 'bg-amber-600/30 border-amber-700/50 text-slate-950' 
                                          : 'bg-slate-900 border-slate-750 text-slate-200'
                                      }`}
                                    >
                                      {/* Video */}
                                      {isVideo && (
                                        <div className="space-y-1">
                                          {att.dataUrl ? (
                                            <video
                                              src={att.dataUrl}
                                              controls
                                              preload="metadata"
                                              className="w-full rounded-lg max-h-44 bg-black"
                                            />
                                          ) : (
                                            <div className="p-2 bg-black/40 rounded flex items-center gap-1.5 text-xs">
                                              <Film className="w-4 h-4 text-amber-300" />
                                              <span>{att.name}</span>
                                            </div>
                                          )}
                                          <div className="flex items-center justify-between text-[10px]">
                                            <span className="font-semibold truncate max-w-[150px]">{att.name} ({att.size})</span>
                                            {att.dataUrl && (
                                              <button
                                                type="button"
                                                onClick={() => downloadEvidenceFile({ name: att.name, size: att.size, type: att.type, dataUrl: att.dataUrl })}
                                                className="px-2 py-0.5 rounded bg-black/20 hover:bg-black/40 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                              >
                                                <Download className="w-3 h-3" />
                                                <span>Download</span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Image */}
                                      {isImage && (
                                        <div className="space-y-1">
                                          {att.dataUrl && (
                                            <div
                                              onClick={() => setActivePreviewFile({ name: att.name, size: att.size, type: att.type, dataUrl: att.dataUrl })}
                                              className="relative max-h-40 rounded-lg overflow-hidden bg-black/10 cursor-pointer group"
                                              title="Click to preview"
                                            >
                                              <img
                                                src={att.dataUrl}
                                                alt={att.name}
                                                className="w-full h-full object-cover max-h-40 group-hover:scale-105 transition-transform"
                                              />
                                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-[10px] font-bold gap-1">
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>Preview</span>
                                              </div>
                                            </div>
                                          )}
                                          <div className="flex items-center justify-between text-[10px]">
                                            <span className="font-semibold truncate max-w-[150px]">{att.name} ({att.size})</span>
                                            {att.dataUrl && (
                                              <button
                                                type="button"
                                                onClick={() => downloadEvidenceFile({ name: att.name, size: att.size, type: att.type, dataUrl: att.dataUrl })}
                                                className="px-2 py-0.5 rounded bg-black/20 hover:bg-black/40 font-bold flex items-center gap-1 cursor-pointer transition-colors"
                                              >
                                                <Download className="w-3 h-3" />
                                                <span>Download</span>
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Generic Document */}
                                      {!isVideo && !isImage && (
                                        <div className="flex items-center justify-between gap-2 text-[10px]">
                                          <span className="truncate">{att.name} ({att.size})</span>
                                          {att.dataUrl && (
                                            <button
                                              type="button"
                                              onClick={() => downloadEvidenceFile({ name: att.name, size: att.size, type: att.type, dataUrl: att.dataUrl })}
                                              className="px-2 py-0.5 rounded bg-black/20 hover:bg-black/40 font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                              <Download className="w-3 h-3" />
                                              <span>Save</span>
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Counselor Attachment Error */}
                  {counselorAttachError && (
                    <div className="p-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs flex items-center justify-between">
                      <span>{counselorAttachError}</span>
                      <button type="button" onClick={() => setCounselorAttachError(null)} className="px-1 text-xs">✕</button>
                    </div>
                  )}

                  {/* Counselor Pending Attachments Tray */}
                  {counselorAttachments.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                      <div className="text-[10px] text-amber-400 font-bold flex items-center justify-between">
                        <span>Queued Media ({counselorAttachments.length}/4) • Max 10MB</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {counselorAttachments.map((f, i) => (
                          <div key={i} className="flex items-center justify-between p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300">
                            <span className="truncate max-w-[140px]">{f.name} ({f.size})</span>
                            <button
                              type="button"
                              onClick={() => setCounselorAttachments((prev) => prev.filter((_, idx) => idx !== i))}
                              className="text-slate-500 hover:text-rose-400 p-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Counselor Reply form */}
                  <form onSubmit={handleSendCounselorMessage} className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        type="file"
                        ref={counselorFileInputRef}
                        accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.heic,.heif,.zip,.rar"
                        multiple
                        onChange={handleCounselorAttachFiles}
                        className="hidden"
                      />

                      <button
                        type="button"
                        onClick={() => counselorFileInputRef.current?.click()}
                        disabled={isReadingCounselorAttach || counselorAttachments.length >= 4}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-amber-400 border border-slate-700 text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                        title="Attach image or video (Max 10MB)"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-amber-400" />
                        <span className="hidden sm:inline text-[11px]">{isReadingCounselorAttach ? 'Loading...' : 'Media'}</span>
                      </button>

                      <input
                        type="text"
                        value={counselorReply}
                        onChange={(e) => setCounselorReply(e.target.value)}
                        placeholder="Compose confidential response to the student..."
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                      <button
                        type="submit"
                        disabled={!counselorReply.trim() && counselorAttachments.length === 0}
                        className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </button>
                    </div>
                  </form>
                </div>
                )}

                {/* Embedded Per-Case Immutable Audit Trail (Super Admin & Admin ONLY) */}
                {isAdmin && currentUser && !selectedIncident.accessRestricted && (
                  <div className="pt-2">
                    <CaseAuditTrailPanel
                      incidentId={selectedIncident.id}
                      trackingCode={selectedIncident.trackingCode}
                      currentUser={currentUser}
                      authenticatedFetch={authenticatedFetch}
                      refreshSignal={caseAuditRefreshSignal}
                    />
                  </div>
                )}

              </div>
            ) : (
              <div className="p-12 text-center rounded-3xl bg-slate-900/90 border border-slate-800 text-slate-400 flex flex-col items-center justify-center min-h-[440px] space-y-4 shadow-xl">
                <div className="w-16 h-16 rounded-2xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-3xl text-slate-400 shadow-inner">
                  📋
                </div>
                <div className="space-y-1.5 max-w-sm">
                  <h3 className="text-base font-bold text-white tracking-wide">
                    No Incident Selected
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {incidents.length === 0
                      ? 'No incident reports logged yet. The live database is ready to receive student reports!'
                      : 'Select a case from the incident queue on the left to review its encrypted details, intake screening, referral status, and action workflow.'}
                  </p>
                </div>
              </div>
            )}
          </div>

        </div>
      )}

      {/* TAB 2: OVERALL VIEW & STATISTICS ANALYTICS (ONLY SUPER ADMIN AND ADMIN) */}
      {activeTab === 'analytics' && (
        <StatisticsAnalyticsView
          incidents={incidents}
          users={usersList}
          currentUser={currentUser || null}
          onSelectIncident={(inc) => {
            setSelectedIncident(inc);
            setActiveTab('incidents');
            logCaseAccessEvent(inc, 'case_viewed');
          }}
        />
      )}

      {/* TAB: GLOBAL CASE AUDIT TRAIL (SUPER ADMIN & ADMIN ONLY) */}
      {activeTab === 'audit_trail' && isAdmin && currentUser && (
        <GlobalAuditTrailTab
          currentUser={currentUser}
          authenticatedFetch={authenticatedFetch}
          onSelectCaseByTrackingCode={(code) => {
            const match = incidents.find(
              (i) => String(i.trackingCode || '').toUpperCase() === code.toUpperCase()
            );
            if (match) {
              setSelectedIncident(match);
              setOfficerName(match.assignedOfficer || currentUser?.fullName || '');
              setTriageNoteInput(match.triageNotes || '');
              setIsReassigning(false);
              setActiveTab('incidents');
              logCaseAccessEvent(match, 'case_viewed');
            }
          }}
        />
      )}

      {/* TAB 3: USER & OFFICER MANAGEMENT (ADMIN & SUPER ADMIN PRIVILEGE) */}
      {activeTab === 'users' && (
        !isAdmin ? (
          <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center max-w-2xl mx-auto space-y-4 my-12">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto">
              <Shield className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-white">Access Restricted: Administrators Only</h2>
            <p className="text-slate-400 text-sm max-w-md mx-auto">
              User and officer account management, role assignment, and security passkey rotation are strictly restricted to authorized <span className="text-amber-400 font-semibold">Administrators</span>.
            </p>
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-500 font-mono">
              Your active role: <span className="text-blue-400 uppercase font-semibold">{currentUser?.role?.replace('_', ' ') || 'GUEST OFFICER'}</span>
            </div>
          </div>
        ) : (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl text-xs">
          
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-amber-400" />
                  CampuSaya Role-Based Access Control (RBAC)
                </span>
              </div>
              <h2 className="text-xl font-bold text-white">
                Admin User Management & Role Assignment
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Authorized administrators can manage officer directory details. Only <strong className="text-amber-400 font-semibold">Super Administrators</strong> can deactivate or delete user accounts.
              </p>
            </div>

            {/* Super User Add User Button */}
            {isSuperUser && (
              <button
                onClick={() => setIsAddingUser(!isAddingUser)}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 transition-colors shadow-md"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isAddingUser ? 'Close Form' : 'Add New Admin User'}</span>
              </button>
            )}
          </div>

          {userSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{userSuccess}</span>
            </div>
          )}

          {userError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{userError}</span>
            </div>
          )}

          {/* ADD USER FORM (SUPER USER ONLY) */}
          {isAddingUser && isSuperUser && (
            <form onSubmit={handleCreateUser} className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-amber-400" />
                <span>Create New User & Assign Role</span>
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Full Name & Title *
                  </label>
                  <input
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="e.g. Major Roberto Reyes"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Username *
                  </label>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="e.g. officer_reyes"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Assign User Role *
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-amber-400"
                  >
                    <option value="safety_officer">Police / Safety Officer</option>
                    <option value="mental_health_professional">🧠 Mental Wellness Professional (Student Wellness)</option>
                    <option value="admin">Administrator (Full Case & Incident Control, No User/Session Access)</option>
                    <option value="super_admin">Super Administrator (Full System Control)</option>
                    <option value="intake_staff">Intake Staff (Screening Clerk)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="Enter official email address"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                      <span>Phone Number (SMS OTP)</span>
                    </span>
                    <span className="text-[10px] text-amber-400 font-normal">SMS 2FA Ready</span>
                  </label>
                  <input
                    type="tel"
                    value={newPhoneNumber}
                    onChange={(e) => setNewPhoneNumber(e.target.value)}
                    placeholder="e.g. +63 917 123 4567 or 09171234567"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Stored for upcoming SMS OTP authentication & emergency dispatch.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Department / Unit
                  </label>
                  <input
                    type="text"
                    value={newDepartment}
                    onChange={(e) => setNewDepartment(e.target.value)}
                    placeholder="e.g. PRO NIR Youth Protection"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-semibold text-slate-300">
                      Passkey / Password *
                    </label>
                    <span className="text-[10px] text-amber-400 font-semibold">
                      Case-Sensitive
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type={showNewPasskey ? 'text' : 'password'}
                      value={newPasskey}
                      onChange={(e) => setNewPasskey(e.target.value)}
                      placeholder="e.g. Reyes2026! (exact case)"
                      className="w-full pl-3 pr-10 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPasskey(!showNewPasskey)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      title={showNewPasskey ? "Hide password" : "Show password"}
                    >
                      {showNewPasskey ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Hashed with salted HMAC-SHA256 in PostgreSQL. Passwords are case-sensitive.
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingUser(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md"
                >
                  Create User & Grant Role
                </button>
              </div>
            </form>
          )}

          {/* Admin User Management Controls Toolbar (Search & Per-Page Selector) */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-md">
            {/* Search Input with Clear Button */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search personnel by name, @username, role, department, phone, email..."
                className="w-full pl-9 pr-9 py-2 rounded-xl bg-slate-950 border border-slate-700/80 text-white text-xs placeholder-slate-400 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all shadow-inner"
              />
              {userSearchQuery && (
                <button
                  type="button"
                  onClick={() => setUserSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Count & Per-Page Controls */}
            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs">
              <span className="text-[11px] text-slate-400 font-medium">
                {userSearchQuery ? (
                  <span>
                    Found <strong className="text-amber-400 font-bold">{filteredUsers.length}</strong> of {deduplicateUsers(usersList).length}
                  </span>
                ) : (
                  <span>
                    Total: <strong className="text-slate-200 font-bold">{filteredUsers.length}</strong> personnel
                  </span>
                )}
              </span>

              {/* Rows Per Page Toggle (5 or 10) */}
              <div className="flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded-xl border border-slate-800">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Per page:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setUserPageSize(5)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      userPageSize === 5
                        ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 font-extrabold'
                        : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    5
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserPageSize(10)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      userPageSize === 10
                        ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 font-extrabold'
                        : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    10
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Users Directory Table with Vertical Scroll & Sticky Header */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 shadow-xl overflow-hidden flex flex-col">
            <div className="max-h-[520px] overflow-y-auto overflow-x-auto scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-900 text-slate-300 border-b border-slate-800 uppercase text-[10px] tracking-wider shadow-sm backdrop-blur-md">
                  <tr>
                    <th className="p-3 font-bold">User & Name</th>
                    <th className="p-3 font-bold">Assigned Role</th>
                    <th className="p-3 font-bold">Department</th>
                    <th className="p-3 font-bold">Contact & Mobile (SMS OTP)</th>
                    <th className="p-3 font-bold">Passkey</th>
                    <th className="p-3 font-bold">MFA (TOTP)</th>
                    <th className="p-3 font-bold">Status</th>
                    {isSuperUser && <th className="p-3 text-right font-bold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {paginatedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={isSuperUser ? 8 : 7} className="p-10 text-center">
                        <div className="max-w-sm mx-auto space-y-2">
                          <Users className="w-8 h-8 text-slate-600 mx-auto" />
                          <p className="text-sm font-semibold text-slate-300">No personnel match your search</p>
                          <p className="text-xs text-slate-500">
                            {userSearchQuery 
                              ? `No user records found matching "${userSearchQuery}". Try clearing your search term.` 
                              : 'No admin users have been registered yet.'}
                          </p>
                          {userSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setUserSearchQuery('')}
                              className="mt-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors border border-slate-700"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Clear search filter</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedUsers.map((user) => (
                      <tr key={user.id} className="hover:bg-slate-900/40 transition-colors">
                        <td className="p-3">
                          <div className="font-bold text-white">{user.fullName}</div>
                          <div className="text-[10px] text-slate-400 font-mono">@{user.username}</div>
                        </td>
                        <td className="p-3">
                          {isSuperUser && user.role !== 'super_admin' ? (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={user.role}
                                onChange={(e) => handleUpdateUserRole(user.id, e.target.value as UserRole)}
                                className="bg-slate-900 border border-slate-700 text-white text-xs font-semibold rounded-lg px-2.5 py-1 focus:outline-none focus:border-amber-400 cursor-pointer shadow-sm hover:border-slate-600"
                                title="Super User: Click to assign or change user role"
                              >
                                <option value="safety_officer">👮 Police / Safety Officer</option>
                                <option value="mental_health_professional">🧠 Mental Wellness Professional (Student Wellness)</option>
                                <option value="admin">⚡ Administrator (Full Case Control)</option>
                                <option value="intake_staff">📋 Intake Staff (Screening Clerk)</option>
                                <option value="super_admin">👑 Super Administrator</option>
                              </select>
                            </div>
                          ) : (
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              user.role === 'super_admin' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' :
                              user.role === 'admin' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40' :
                              user.role === 'safety_officer' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40' :
                              (user.role === 'mental_health_professional' || user.role === 'guidance_counselor') ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' :
                              'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                            }`}>
                              {user.role === 'admin' ? 'ADMINISTRATOR' : (user.role === 'mental_health_professional' || user.role === 'guidance_counselor') ? 'MENTAL WELLNESS PROFESSIONAL' : user.role.replace('_', ' ')}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-slate-300">{user.department}</td>
                        <td className="p-3 text-slate-300">
                          <div className="text-slate-300">{user.email || '—'}</div>
                          {user.phoneNumber ? (
                            <div className="flex items-center gap-1.5 mt-1 text-[11px] text-amber-300 font-mono">
                              <Smartphone className="w-3 h-3 text-amber-400 shrink-0" />
                              <span>{user.phoneNumber}</span>
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-sans font-bold">
                                SMS OTP Ready
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-500 italic">
                              <Smartphone className="w-3 h-3 shrink-0" />
                              <span>No phone set (SMS OTP pending)</span>
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-mono text-slate-400">
                          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400 flex items-center gap-1.5 w-fit font-sans">
                            <Lock className="w-3 h-3 text-emerald-400 shrink-0" />
                            <span>Salted Hash (Protected)</span>
                          </span>
                        </td>
                        <td className="p-3">
                          {user.totpEnabled || Boolean(localStorage.getItem(`cs_totp_${user.username.toLowerCase().replace(/[_ -]/g, '')}`)) ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              <ShieldCheck className="w-3 h-3 text-emerald-400" />
                              <span>Enrolled</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              <Clock className="w-3 h-3 text-amber-400" />
                              <span>Pending First Login</span>
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            user.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}>
                            {user.isActive ? 'Active' : 'Disabled'}
                          </span>
                        </td>
                        {isSuperUser && (
                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => {
                                  setResettingTotpUser(user);
                                  setTotpResetError(null);
                                  setTotpResetSuccess(null);
                                }}
                                className="px-2 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 hover:text-indigo-200 text-[10px] font-bold flex items-center gap-1 border border-indigo-500/40 transition-colors shadow-xs"
                                title="Reset Google Authenticator (TOTP) for this user"
                              >
                                <ShieldAlert className="w-3 h-3 text-indigo-400" />
                                <span>Reset TOTP</span>
                              </button>

                              <button
                                onClick={() => handleStartEditUser(user)}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 hover:text-amber-200 text-[10px] font-bold flex items-center gap-1 border border-amber-500/40 transition-colors shadow-xs"
                                title="Edit user account details, role & passkey"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>

                              {isSuperAdmin && (
                                <button
                                  onClick={() => handleToggleUserStatus(user)}
                                  className={`px-2 py-1 rounded text-[10px] font-semibold transition-colors shadow-xs ${
                                    user.isActive
                                      ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40'
                                      : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40'
                                  }`}
                                  title={user.isActive ? 'Super Admin: Deactivate user' : 'Super Admin: Activate user'}
                                >
                                  {user.isActive ? 'Deactivate' : 'Activate'}
                                </button>
                              )}
                              {isSuperAdmin && user.role !== 'super_admin' && (
                                <button
                                  onClick={() => handleDeleteUser(user.id, user.username)}
                                  className="p-1 rounded bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-400 border border-slate-700/80 transition-colors shadow-xs"
                                  title="Super Admin: Delete user"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls Bar */}
            <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="text-slate-400 text-xs">
                {filteredUsers.length > 0 ? (
                  <span>
                    Showing <strong className="text-white font-semibold">{(userCurrentPage - 1) * userPageSize + 1}</strong> to{' '}
                    <strong className="text-white font-semibold">
                      {Math.min(userCurrentPage * userPageSize, filteredUsers.length)}
                    </strong>{' '}
                    of <strong className="text-amber-400 font-bold">{filteredUsers.length}</strong> personnel
                    {filteredUsers.length !== deduplicateUsers(usersList).length && (
                      <span className="text-slate-500 text-[11px] ml-1">
                        (filtered from {deduplicateUsers(usersList).length} total)
                      </span>
                    )}
                  </span>
                ) : (
                  <span>No entries to display</span>
                )}
              </div>

              {/* Page Buttons */}
              {totalUserPages > 1 && (
                <div className="flex items-center gap-1">
                  {/* First Page */}
                  <button
                    type="button"
                    onClick={() => setUserCurrentPage(1)}
                    disabled={userCurrentPage === 1}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="First page"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>

                  {/* Previous Page */}
                  <button
                    type="button"
                    onClick={() => setUserCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={userCurrentPage === 1}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>

                  {/* Numeric Page Buttons */}
                  <div className="flex items-center gap-1 px-1">
                    {Array.from({ length: totalUserPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setUserCurrentPage(pageNum)}
                        className={`w-7 h-7 rounded-lg text-xs font-bold transition-all ${
                          userCurrentPage === pageNum
                            ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 shadow-sm'
                            : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                  </div>

                  {/* Next Page */}
                  <button
                    type="button"
                    onClick={() => setUserCurrentPage((prev) => Math.min(totalUserPages, prev + 1))}
                    disabled={userCurrentPage === totalUserPages}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  {/* Last Page */}
                  <button
                    type="button"
                    onClick={() => setUserCurrentPage(totalUserPages)}
                    disabled={userCurrentPage === totalUserPages}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Last page"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Super Admin Edit Account Modal */}
          {editingUser && isSuperUser && (
            <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-md p-4 sm:p-6 flex items-center justify-center min-h-screen">
              <div className="relative w-full max-w-xl bg-slate-900 border-2 border-amber-500/40 rounded-3xl shadow-2xl overflow-hidden my-4">
                
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-5 border-b border-slate-800 bg-gradient-to-r from-amber-500/10 via-slate-900 to-slate-900">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-xl shrink-0">
                      <Edit3 className="w-5 h-5 text-amber-400" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                        Edit Account: <span className="text-amber-400 font-mono">@{editingUser.username}</span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Update profile, role permissions, department, and passkey
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleSaveEditUser} className="p-6 space-y-4">
                  {userError && (
                    <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                      <span>{userError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Full Name & Title <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={editFullName}
                        onChange={(e) => setEditFullName(e.target.value)}
                        placeholder="e.g. PCPT. RACU PRO-NIR Cyber Response Officer"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-medium"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Username
                      </label>
                      <input
                        type="text"
                        value={editingUser.username}
                        disabled
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-slate-400 text-xs font-mono cursor-not-allowed"
                        title="Usernames cannot be changed once established"
                      />
                      <span className="text-[10px] text-slate-500 mt-1 block">
                        Permanent system handle
                      </span>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Assigned Role <span className="text-rose-400">*</span>
                      </label>
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.target.value as UserRole)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-amber-400 cursor-pointer"
                      >
                        <option value="safety_officer">👮 Police / Safety Officer</option>
                        <option value="mental_health_professional">🧠 Mental Wellness Professional (Student Wellness)</option>
                        <option value="admin">⚡ Administrator (Full Case & Incident Control, No User/Session Access)</option>
                        <option value="intake_staff">📋 Intake Staff (Screening Clerk)</option>
                        <option value="super_admin">👑 Super Administrator (Full Control)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Email Address
                      </label>
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        placeholder="Enter official email address"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                          <span>Phone Number (SMS OTP)</span>
                        </span>
                        <span className="text-[10px] text-amber-400 font-normal">SMS 2FA</span>
                      </label>
                      <input
                        type="tel"
                        value={editPhoneNumber}
                        onChange={(e) => setEditPhoneNumber(e.target.value)}
                        placeholder="e.g. +63 917 123 4567"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                        Department / Unit
                      </label>
                      <input
                        type="text"
                        value={editDepartment}
                        onChange={(e) => setEditDepartment(e.target.value)}
                        placeholder="e.g. Regional Anti-Cybercrime Unit (RACU NIR)"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                          Passkey / Password
                        </label>
                        <span className="text-[10px] text-amber-400 font-semibold">
                          Leave blank to keep existing passkey
                        </span>
                      </div>
                      <div className="relative">
                        <input
                          type={showEditPasskey ? 'text' : 'password'}
                          value={editPasskey}
                          onChange={(e) => setEditPasskey(e.target.value)}
                          placeholder="Enter new passkey to update or reset"
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEditPasskey(!showEditPasskey)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                          title={showEditPasskey ? 'Hide passkey' : 'Show passkey'}
                        >
                          {showEditPasskey ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-2 pt-2 border-t border-slate-800 flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-white block">Account Status</span>
                        <span className="text-[11px] text-slate-400">
                          {isSuperAdmin 
                            ? 'Controls whether this user can log into the portal' 
                            : 'Only Super Administrators can activate or deactivate accounts'}
                        </span>
                      </div>
                      {isSuperAdmin ? (
                        <button
                          type="button"
                          onClick={() => setEditIsActive(!editIsActive)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                            editIsActive
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          }`}
                        >
                          {editIsActive ? 'Active (Enabled)' : 'Disabled (Blocked)'}
                        </button>
                      ) : (
                        <span
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                            editIsActive
                              ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-300 border border-rose-500/30'
                          }`}
                          title="Only Super Administrators can change account status"
                        >
                          {editIsActive ? 'Active' : 'Disabled'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setEditingUser(null)}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50 cursor-pointer"
                    >
                      {savingEdit ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Saving Changes...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Save to Database</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>

              </div>
            </div>
          )}

        </div>
        )
      )}

      {/* TAB: SESSIONS & TOKEN SECURITY - Super Admin Only */}
      {activeTab === 'sessions' && (
        !isSuperAdmin ? (
          <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center max-w-2xl mx-auto space-y-4 my-12">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto">
              <Lock className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold text-white">Access Restricted: Super Administrator Only</h2>
            <p className="text-slate-400 text-sm max-w-md mx-auto">
              Active sessions monitoring, token revocation, and cryptographic security architecture are strictly reserved for the <span className="text-amber-400 font-semibold">Super Administrator</span>.
            </p>
            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-500 font-mono">
              Your active role: <span className="text-indigo-400 uppercase font-semibold">{currentUser?.role?.replace('_', ' ') || 'ADMINISTRATOR'}</span>
            </div>
          </div>
        ) : (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl text-xs">
          
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Cryptographic Token & Session Management
                </span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold">
                  PostgreSQL Protected
                </span>
              </div>
              <h2 className="text-xl font-bold text-white">
                Active Authentication Sessions
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Formal token architecture featuring sliding expiration, SHA-256 hashed PostgreSQL storage, refresh token rotation with replay detection, and instant revocation.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={handleRotateTokenNow}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold flex items-center gap-1.5 transition-colors border border-slate-700 text-xs"
                title="Rotate access token and receive fresh token with reset expiration"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                <span>Rotate My Token</span>
              </button>

              <button
                onClick={() => handleRevokeAllSessions()}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold flex items-center gap-1.5 transition-colors border border-rose-500/30 text-xs"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                <span>Revoke All Other Sessions</span>
              </button>

              <button
                onClick={fetchSessions}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors border border-slate-700"
                title="Refresh sessions list"
              >
                <RefreshCw className={`w-4 h-4 ${loadingSessions ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {sessionSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{sessionSuccess}</span>
            </div>
          )}

          {sessionError && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{sessionError}</span>
              </div>
              <button
                onClick={handleRotateTokenNow}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 text-xs font-semibold shrink-0 transition-colors"
              >
                Attempt Token Renewal
              </button>
            </div>
          )}

          {/* Architecture Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-bold uppercase tracking-wider">Expiration Policy</span>
                <Clock className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-lg font-bold text-white">30 Min Window</div>
              <p className="text-[11px] text-slate-500">Sliding activity window (max 12h absolute limit)</p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-bold uppercase tracking-wider">Secure Storage</span>
                <Lock className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-lg font-bold text-emerald-400">SHA-256 Hashed</div>
              <p className="text-[11px] text-slate-500">No raw tokens stored in PostgreSQL sessions</p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-bold uppercase tracking-wider">Rotation & Replay</span>
                <Zap className="w-4 h-4 text-blue-400" />
              </div>
              <div className="text-lg font-bold text-blue-400">Replay Detection</div>
              <p className="text-[11px] text-slate-500">Automatic reuse detection invalidates compromised trees</p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[11px] font-bold uppercase tracking-wider">Authorization</span>
                <Shield className="w-4 h-4 text-purple-400" />
              </div>
              <div className="text-lg font-bold text-purple-400">Bearer RBAC</div>
              <p className="text-[11px] text-slate-500">Authenticated user identity validated per request</p>
            </div>
          </div>

          {/* Active Authentication Sessions Controls Toolbar (Search & Per-Page Selector) */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 shadow-md">
            {/* Search Input with Clear Button */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={sessionSearchQuery}
                onChange={(e) => setSessionSearchQuery(e.target.value)}
                placeholder="Search sessions by session ID, @username, IP address, device..."
                className="w-full pl-9 pr-9 py-2 rounded-xl bg-slate-950 border border-slate-700/80 text-white text-xs placeholder-slate-400 focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 transition-all shadow-inner"
              />
              {sessionSearchQuery && (
                <button
                  type="button"
                  onClick={() => setSessionSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Count & Per-Page Controls (5, 10, 20) */}
            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs">
              <span className="text-[11px] text-slate-400 font-medium">
                {sessionSearchQuery ? (
                  <span>
                    Found <strong className="text-amber-400 font-bold">{filteredSessions.length}</strong> of {sessionsList.length}
                  </span>
                ) : (
                  <span>
                    Total: <strong className="text-slate-200 font-bold">{filteredSessions.length}</strong> sessions
                  </span>
                )}
              </span>

              {/* Rows Per Page Toggle (5, 10, 20) */}
              <div className="flex items-center gap-1.5 bg-slate-950 px-2 py-1 rounded-xl border border-slate-800">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Per page:</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSessionPageSize(5)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      sessionPageSize === 5
                        ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 font-extrabold'
                        : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    5
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionPageSize(10)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      sessionPageSize === 10
                        ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 font-extrabold'
                        : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    10
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionPageSize(20)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shadow-xs ${
                      sessionPageSize === 20
                        ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 font-extrabold'
                        : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    20
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Sessions List Container with Vertical Scroll */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 shadow-xl overflow-hidden flex flex-col">
            <div className="max-h-[520px] overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-slate-900">
              {loadingSessions ? (
                <div className="p-12 text-center text-slate-500 space-y-2">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-400" />
                  <p className="text-xs">Retrieving active cryptographic sessions from PostgreSQL...</p>
                </div>
              ) : filteredSessions.length === 0 ? (
                <div className="p-10 text-center">
                  <div className="max-w-sm mx-auto space-y-2">
                    <ShieldCheck className="w-8 h-8 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">No active sessions found</p>
                    <p className="text-xs text-slate-500">
                      {sessionSearchQuery 
                        ? `No sessions match "${sessionSearchQuery}". Try clearing your search filter.`
                        : 'No active authentication sessions are currently registered in PostgreSQL.'}
                    </p>
                    {sessionSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setSessionSearchQuery('')}
                        className="mt-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors border border-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Clear search filter</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                paginatedSessions.map((sess) => {
                  const expiresMs = sess.expiresAt ? new Date(sess.expiresAt).getTime() : 0;
                  const isExpired = Boolean(sess.isRevoked) || (expiresMs > 0 && expiresMs < Date.now());
                  const remainingMinutes = expiresMs > Date.now() ? Math.round((expiresMs - Date.now()) / 60000) : 0;
                  return (
                    <div
                      key={sess.id}
                      className={`p-4 rounded-2xl border transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                        sess.isCurrent
                          ? 'bg-amber-500/5 border-amber-500/30'
                          : sess.isRevoked || isExpired
                          ? 'bg-slate-950/40 border-slate-800/80 opacity-60'
                          : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-slate-300 font-semibold text-xs">
                            {sess.id}
                          </span>
                          {sess.isCurrent && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                              Current Device
                            </span>
                          )}
                          {sess.isRevoked ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
                              Revoked: {sess.revocationReason || 'Revoked'}
                            </span>
                          ) : isExpired ? (
                            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 text-[10px] font-bold">
                              Expired
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                              Active ({remainingMinutes}m window remaining)
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400 font-medium">
                            @{sess.username} ({sess.role?.replace('_', ' ')})
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] text-slate-400 pt-1">
                          <div>
                            <span className="text-slate-500">IP Address:</span>{' '}
                            <span className="font-mono text-slate-300">{sess.ipAddress || '127.0.0.1'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Issued:</span>{' '}
                            <span className="text-slate-300">{sess.issuedAt ? new Date(sess.issuedAt).toLocaleTimeString() : 'N/A'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Last Active:</span>{' '}
                            <span className="text-slate-300">{sess.lastActivityAt ? new Date(sess.lastActivityAt).toLocaleTimeString() : 'N/A'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500">Expires:</span>{' '}
                            <span className="text-slate-300">{sess.expiresAt ? new Date(sess.expiresAt).toLocaleTimeString() : 'N/A'}</span>
                          </div>
                        </div>

                        <div className="text-[10px] text-slate-500 truncate pt-0.5">
                          <span className="text-slate-600">Client:</span> {sess.userAgent || 'Unknown Browser'}
                        </div>
                      </div>

                      {!sess.isRevoked && !isExpired && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleRevokeSession(sess.id)}
                            className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Pagination Controls Bar */}
            <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="text-slate-400 text-xs">
                {filteredSessions.length > 0 ? (
                  <span>
                    Showing <strong className="text-white font-semibold">{(sessionCurrentPage - 1) * sessionPageSize + 1}</strong> to{' '}
                    <strong className="text-white font-semibold">
                      {Math.min(sessionCurrentPage * sessionPageSize, filteredSessions.length)}
                    </strong>{' '}
                    of <strong className="text-amber-400 font-bold">{filteredSessions.length}</strong> sessions
                    {filteredSessions.length !== sessionsList.length && (
                      <span className="text-slate-500 text-[11px] ml-1">
                        (filtered from {sessionsList.length} total)
                      </span>
                    )}
                  </span>
                ) : (
                  <span>No entries to display</span>
                )}
              </div>

              {/* Page Buttons */}
              {totalSessionPages > 1 && (
                <div className="flex items-center gap-1">
                  {/* First Page */}
                  <button
                    type="button"
                    onClick={() => setSessionCurrentPage(1)}
                    disabled={sessionCurrentPage === 1}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="First page"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>

                  {/* Previous Page */}
                  <button
                    type="button"
                    onClick={() => setSessionCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={sessionCurrentPage === 1}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Previous page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>

                  {/* Numeric Page Buttons */}
                  <div className="flex items-center gap-1 px-1">
                    {Array.from({ length: totalSessionPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setSessionCurrentPage(pageNum)}
                        className={`w-7 h-7 rounded-lg text-xs font-bold transition-all ${
                          sessionCurrentPage === pageNum
                            ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-400 shadow-sm'
                            : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}
                  </div>

                  {/* Next Page */}
                  <button
                    type="button"
                    onClick={() => setSessionCurrentPage((prev) => Math.min(totalSessionPages, prev + 1))}
                    disabled={sessionCurrentPage === totalSessionPages}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Next page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>

                  {/* Last Page */}
                  <button
                    type="button"
                    onClick={() => setSessionCurrentPage(totalSessionPages)}
                    disabled={sessionCurrentPage === totalSessionPages}
                    className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    title="Last page"
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        )
      )}

      {/* TAB: BACKUP & RESTORE (SUPER ADMIN ONLY) */}
      {activeTab === 'backup_restore' && isSuperAdmin && (
        <BackupRestoreTab onRestoreComplete={() => fetchData(false)} />
      )}

      {/* TAB: EMERGENCY CONTACTS & SAFETY NOTICE CONFIGURATION */}
      {activeTab === 'emergency_config' && (
        <EmergencyContactsAdmin
          currentUser={currentUser}
          getAuthHeaders={() => ({
            'Authorization': `Bearer ${getRawAccessToken() || ''}`,
            'x-session-id': getSessionId() || '',
          })}
        />
      )}

      {/* TAB 4: LINK TO SAFELINE APP */}
      {activeTab === 'linking_hub' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl">
          
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
            <div>
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Zap className="w-5 h-5 text-indigo-400" />
                <span>Seamless SAFELine Cross-App Link</span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Configure bidirectional real-time incident pushing to your external SAFELine application.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                linkConfig.lastSyncStatus === 'connected'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}>
                <span className={`w-2 h-2 rounded-full ${linkConfig.lastSyncStatus === 'connected' ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'}`} />
                <span>Status: {linkConfig.lastSyncStatus}</span>
              </span>
            </div>
          </div>

          {/* Webhook Configuration Form */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                  Target SAFELine App Webhook Endpoint URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={targetWebhookUrl}
                    onChange={(e) => setTargetWebhookUrl(e.target.value)}
                    placeholder="https://my-safeline-dashboard.com/api/webhooks/incidents"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-mono placeholder-slate-600 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    onClick={handleSaveLinkConfig}
                    disabled={savingConfig}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold whitespace-nowrap"
                  >
                    {savingConfig ? 'Saving...' : 'Save URL'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  When students file new reports or cases update, CampuSaya dispatches an HTTP POST request with an HMAC signature.
                </p>
              </div>

              {/* Handshake Ping Test */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    Connection Handshake Ping
                  </span>
                  <button
                    onClick={handleTestPing}
                    disabled={testingPing}
                    className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingPing ? 'Pinging App...' : 'Send Test Ping'}</span>
                  </button>
                </div>

                {pingResult && (
                  <div className={`p-3 rounded-xl border text-xs font-mono ${
                    pingResult.success
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}>
                    {pingResult.success ? (
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Connected! External SAFELine replied with HTTP status: {pingResult.status || 200}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>Ping failed: {pingResult.reason || pingResult.error || 'Connection refused or invalid URL'}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Batch Sync */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                    Push All Cases to Linked App
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Syncs existing database records to the external SAFELine instance.
                  </p>
                </div>
                <button
                  onClick={handleSyncAll}
                  disabled={syncingAll}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium"
                >
                  {syncingAll ? 'Syncing...' : 'Batch Push Now'}
                </button>
              </div>
            </div>

            {/* Right Column: Security Keys & Link Telemetry */}
            <div className="space-y-4">
              
              {/* API Key */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Cross-App API Secret Key
                  </label>
                  <button
                    onClick={handleRegenerateKey}
                    className="text-[10px] text-amber-400 hover:text-amber-300 underline"
                  >
                    Regenerate Key
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    readOnly
                    value={linkConfig.apiKey}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white font-mono text-xs"
                  />
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(linkConfig.apiKey);
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 2500);
                    }}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
                    title="Copy API Key"
                  >
                    {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">
                  Passed in header <code className="text-amber-300">X-CampuSaya-Key</code> and used for HMAC signature verification.
                </p>
              </div>

              {/* Real-time SSE Stream Endpoint */}
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Live SSE Event Stream Endpoint
                </label>
                <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-mono text-emerald-400 truncate">
                  GET /api/safeline/stream
                </div>
                <p className="text-[10px] text-slate-500">
                  Connect your other SAFELine frontend directly via standard browser <code className="text-emerald-300">EventSource('/api/safeline/stream')</code> for sub-millisecond incident notifications.
                </p>
              </div>

            </div>

          </div>

        </div>
      )}

      {/* TAB 5: API & WEBHOOK DOCS */}
      {activeTab === 'api_docs' && (
        <div className="p-6 sm:p-8 rounded-3xl bg-slate-900 border border-slate-800 space-y-6 shadow-xl text-xs">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Terminal className="w-5 h-5 text-amber-400" />
              <span>CampuSaya & SAFELine Integration Protocol</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Use these endpoints and code snippets in your another SAFELine app to ingest incidents in real time.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-amber-400 mb-1">1. Outgoing Webhook Event Payload Schema</h3>
              <p className="text-slate-400 mb-2">When a student reports an incident, this JSON is sent to your webhook URL:</p>
              <pre className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-sky-300 overflow-x-auto">
{`{
  "event": "incident.created",
  "timestamp": "1774780000000",
  "appletId": "campusaya-student-portal",
  "payload": {
    "trackingCode": "CS-8419-KR",
    "category": "cyberbullying",
    "severity": "high",
    "status": "submitted",
    "platformOrLocation": "Facebook Messenger & Classroom",
    "createdAt": "2026-09-27T08:30:00.000Z"
  }
}`}
              </pre>
            </div>

            <div>
              <h3 className="text-sm font-bold text-amber-400 mb-1">2. Node.js / Express Webhook Receiver Example for Your SAFELine App</h3>
              <pre className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-x-auto">
{`// In your other SAFELine application:
import express from 'express';
import crypto from 'crypto';

const app = express();
app.use(express.json());

const CAMPUSAYA_SECRET_KEY = "${linkConfig.apiKey}";

app.post('/api/webhooks/incidents', (req, res) => {
  const signature = req.headers['x-campusaya-signature'];
  const timestamp = req.headers['x-campusaya-timestamp'];
  const expectedSig = crypto
    .createHmac('sha256', CAMPUSAYA_SECRET_KEY)
    .update(timestamp + '.' + JSON.stringify(req.body))
    .digest('hex');

  console.log('🚨 Incoming CampuSaya Incident:', req.body.payload);
  // Seamlessly register into your other app's case queue!
  res.status(200).json({ received: true });
});`}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* TAB: PEER-TO-PEER & STAFF MESSAGING PORTAL */}
      {activeTab === 'messages' && (
        <UserMessagingPortal
          currentUser={currentUser}
          usersList={usersList}
          incidents={incidents}
          initialRecipientId={messagingInitialRecipient}
          onSelectRecipientId={(id) => setMessagingInitialRecipient(id)}
        />
      )}

      {/* INTERACTIVE EVIDENCE FILE PREVIEW & DOWNLOAD LIGHTBOX MODAL */}
      {activePreviewFile && (
        <div 
          className="fixed inset-0 z-50 overflow-y-auto bg-black/90 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-12 flex justify-center items-center"
          onClick={() => setActivePreviewFile(null)}
        >
          <div 
            className="relative w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            
            {/* Lightbox Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/90">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  {activePreviewFile.type?.startsWith('image/') || activePreviewFile.dataUrl?.startsWith('data:image/') ? (
                    <ImageIcon className="w-5 h-5" />
                  ) : (
                    <FileText className="w-5 h-5" />
                  )}
                </div>
                <div className="overflow-hidden">
                  <h3 className="text-sm font-bold text-white truncate" title={activePreviewFile.name}>
                    {activePreviewFile.name}
                  </h3>
                  <span className="text-[11px] text-slate-400">
                    {activePreviewFile.size} • {activePreviewFile.type || 'Document'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activePreviewFile.dataUrl && (
                  <button
                    type="button"
                    onClick={() => downloadEvidenceFile(activePreviewFile)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-md"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download File</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActivePreviewFile(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Lightbox Body / File Preview */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 flex items-center justify-center bg-slate-950/90 min-h-[320px]">
              {activePreviewFile.dataUrl && (activePreviewFile.type?.startsWith('image/') || activePreviewFile.dataUrl.startsWith('data:image/')) ? (
                <img
                  src={activePreviewFile.dataUrl}
                  alt={activePreviewFile.name}
                  className="max-h-[65vh] w-auto max-w-full object-contain rounded-xl border border-slate-800 shadow-2xl"
                />
              ) : activePreviewFile.dataUrl && activePreviewFile.type?.includes('pdf') ? (
                <div className="w-full h-[65vh] flex flex-col items-center justify-center gap-4 text-center p-6 bg-slate-900 rounded-xl border border-slate-800">
                  <FileText className="w-16 h-16 text-rose-400" />
                  <div>
                    <h4 className="text-base font-bold text-white">{activePreviewFile.name}</h4>
                    <p className="text-xs text-slate-400 mt-1">PDF Evidence Document ({activePreviewFile.size})</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadEvidenceFile(activePreviewFile)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download & Open PDF</span>
                  </button>
                </div>
              ) : (
                <div className="w-full text-center p-8 bg-slate-900 rounded-xl border border-slate-800 space-y-4">
                  <FileText className="w-16 h-16 text-sky-400 mx-auto" />
                  <div>
                    <h4 className="text-base font-bold text-white">{activePreviewFile.name}</h4>
                    <p className="text-xs text-slate-400 mt-1">Attached Case Evidence ({activePreviewFile.size})</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadEvidenceFile(activePreviewFile)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 mx-auto"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download File</span>
                  </button>
                </div>
              )}
            </div>

            {/* Security Verification & Integrity Report Footer */}
            <div className="p-4 bg-slate-900 border-t border-slate-800 rounded-b-3xl flex flex-wrap items-center justify-between gap-3 text-[11px]">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Malware Scan: Clean</span>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300 font-semibold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>AES-256-GCM Storage</span>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1.5 font-mono text-[10px]">
                  <span>SHA-256:</span>
                  <span className="truncate max-w-[180px]">{activePreviewFile.securityScan?.sha256 || 'Calculated on ingest'}</span>
                </span>
              </div>
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <UserCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>Strict Access: Verified Reporter & Assigned Staff Only</span>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ASSIGN / EDIT STAFF NAME MODAL */}
      {showEditStaffModal && selectedIncident && (
        <div 
          className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4 flex justify-center items-center"
          onClick={() => setShowEditStaffModal(false)}
        >
          <div 
            className="relative w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl p-6 space-y-4 my-auto animate-in fade-in-0 zoom-in-95 duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-xl shrink-0">
                  <User className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <span>Assign Staff to Case</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono">
                      {selectedIncident.trackingCode}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Add or edit the name of the assigned staff personnel
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditStaffModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveAssignedStaffName} className="space-y-4 pt-1">
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Quick Select From Registered Staff:
                </label>
                <select
                  value={staffNameInput}
                  onChange={(e) => setStaffNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-semibold focus:outline-none focus:border-amber-400 cursor-pointer mb-2"
                >
                  <option value="">-- Choose registered personnel (or enter name below) --</option>
                  {usersList.filter(u => u.isActive).map((u) => (
                    <option key={u.id} value={u.fullName}>
                      {u.fullName} ({u.role.replace('_', ' ')}{u.department ? ` • ${u.department}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Assigned Staff Full Name & Title <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={staffNameInput}
                  onChange={(e) => setStaffNameInput(e.target.value)}
                  placeholder="e.g. Officer Juan Dela Cruz, PCPT / Dr. Maria Santos, RPsy"
                  required
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-medium"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  This name will display under <strong>ASSIGNED STAFF</strong> on the case details and the left incident queue.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEditStaffModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingStaffName || !staffNameInput.trim()}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                >
                  <Check className="w-4 h-4" />
                  <span>{updatingStaffName ? 'Saving...' : 'Save Assigned Staff'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PROPOSE CASE RESOLUTION & REQUEST CLIENT SATISFACTION MODAL */}
      {showResolutionModal && selectedIncident && (
        <div 
          className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4 flex justify-center items-center"
          onClick={() => setShowResolutionModal(false)}
        >
          <div 
            className="relative w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl p-6 space-y-4 my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <HeartHandshake className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Ask Client: Case Resolution & Satisfaction</h3>
                  <p className="text-[11px] text-slate-400">Case Tracking Code: {selectedIncident.trackingCode}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowResolutionModal(false)}
                className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              If you have already mitigated or provided a solution to the student's problem, send an interactive confirmation request to the student's confidential chat. The student will be asked to review the assistance provided, submit a satisfaction rating (1-5 stars), and confirm if the case can be marked as <strong className="text-emerald-400">Resolved</strong>.
            </p>

            <form onSubmit={handleSendResolutionRequest} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Mitigation Summary / Solution Provided <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={mitigationSummaryInput}
                  onChange={(e) => setMitigationSummaryInput(e.target.value)}
                  placeholder="e.g. Conducted counseling session, coordinated with platform administrators to take down abusive posts, and established safety check-in schedule."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Confidential Message Prompt to Student
                </label>
                <textarea
                  rows={2}
                  value={customResolutionNote}
                  onChange={(e) => setCustomResolutionNote(e.target.value)}
                  placeholder="Hello! We have taken action to address and mitigate this case. Please let us know if you are satisfied with the assistance provided and confirm if this report can now be marked as Resolved."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  The student will receive an interactive satisfaction card in their <strong>"CHECK MY CASE"</strong> tab to confirm resolution with a 1-5 star rating.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowResolutionModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingResolutionRequest || !mitigationSummaryInput.trim()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingResolutionRequest ? 'Sending Inquiry...' : 'Send Resolution Request to Client'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SELF-SERVICE CHANGE USERNAME & PASSWORD MODAL */}
      {showProfileModal && (
        <div 
          className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4 flex justify-center items-center"
          onClick={() => setShowProfileModal(false)}
        >
          <div 
            className="relative w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl p-6 space-y-4 my-auto animate-in fade-in-0 zoom-in-95 duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-xl shrink-0">
                  <KeyRound className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <span>Change Username & Password</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Update your account credentials for <span className="text-amber-400 font-mono">@{currentUser?.username}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {profileError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{profileError}</span>
              </div>
            )}

            {profileSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{profileSuccess}</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Username Field */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Username Handle <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-mono text-xs">@</span>
                  <input
                    type="text"
                    value={profileUsername}
                    onChange={(e) => setProfileUsername(e.target.value)}
                    placeholder="new_username"
                    className="w-full pl-7 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs font-mono placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    required
                  />
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  At least 3 characters. Letters, numbers, and underscores only.
                </p>
              </div>

              {/* Current Password Field */}
              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                  Current Password <span className="text-rose-400">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showProfileCurrentPass ? 'text' : 'password'}
                    value={profileCurrentPassword}
                    onChange={(e) => setProfileCurrentPassword(e.target.value)}
                    placeholder="Enter current password to verify"
                    className="w-full pl-3 pr-10 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowProfileCurrentPass(!showProfileCurrentPass)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                  >
                    {showProfileCurrentPass ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Required to authorize credential modifications.
                </p>
              </div>

              {/* New Password Field */}
              <div className="pt-2 border-t border-slate-800">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider">
                    New Password
                  </label>
                  <span className="text-[10px] text-amber-400 font-semibold">
                    Leave blank to keep current password
                  </span>
                </div>
                <div className="relative">
                  <input
                    type={showProfileNewPass ? 'text' : 'password'}
                    value={profileNewPassword}
                    onChange={(e) => setProfileNewPassword(e.target.value)}
                    placeholder="Enter new password (min. 8 characters)"
                    className="w-full pl-3 pr-10 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowProfileNewPass(!showProfileNewPass)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                  >
                    {showProfileNewPass ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Confirm New Password Field */}
              {profileNewPassword && (
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                    Confirm New Password <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type={showProfileNewPass ? 'text' : 'password'}
                    value={profileConfirmPassword}
                    onChange={(e) => setProfileConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 font-mono"
                    required={Boolean(profileNewPassword)}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-md transition-colors cursor-pointer"
                >
                  {savingProfile ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Credentials...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Update Credentials</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUPER ADMIN: RESET TOTP CONFIRMATION MODAL */}
      {resettingTotpUser && (
        <div 
          className="fixed inset-0 z-50 overflow-y-auto bg-black/80 backdrop-blur-sm p-4 flex justify-center items-center"
          onClick={() => !isResettingTotp && setResettingTotpUser(null)}
        >
          <div 
            className="relative w-full max-w-md bg-slate-900 border-2 border-indigo-500/50 rounded-3xl shadow-2xl p-6 space-y-4 my-auto animate-in fade-in-0 zoom-in-95 duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-xl shrink-0">
                  <ShieldAlert className="w-5 h-5 text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <span>Reset TOTP Multi-Factor Auth</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Administrator Security Reset Command
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isResettingTotp}
                onClick={() => setResettingTotpUser(null)}
                className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {totpResetError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{totpResetError}</span>
              </div>
            )}

            {totpResetSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{totpResetSuccess}</span>
              </div>
            )}

            <div className="space-y-3 text-xs text-slate-300">
              <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Target User:</span>
                  <span className="font-bold text-white">{resettingTotpUser.fullName}</span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Username:</span>
                  <span className="font-mono text-amber-400">@{resettingTotpUser.username}</span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <span>Assigned Role:</span>
                  <span className="uppercase text-[10px] font-bold text-indigo-300">{resettingTotpUser.role.replace('_', ' ')}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  Resetting TOTP clears this user's Google Authenticator key secret from PostgreSQL storage. On their next login attempt, they will be given a brand-new QR code to re-enroll in Google Authenticator.
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                disabled={isResettingTotp}
                onClick={() => setResettingTotpUser(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResettingTotp}
                onClick={handleConfirmResetTotp}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/30 transition-colors cursor-pointer"
              >
                {isResettingTotp ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Resetting TOTP Secret...</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Confirm TOTP Reset</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Authenticator (TOTP) Multi-Factor Security Modal */}
      <MfaSecurityModal
        isOpen={isMfaSecurityOpen}
        onClose={() => setIsMfaSecurityOpen(false)}
        currentUser={currentUser}
        onStatusChanged={(totpEnabled) => {
          onUpdateCurrentUser?.({ totpEnabled });
        }}
      />

      {/* Push Notification Center & Live Alert Drawer (when not handled globally by App root) */}
      {!onOpenNotifications && (
        <NotificationCenterModal
          isOpen={isNotificationCenterOpen}
          onClose={() => setIsNotificationCenterOpen(false)}
          currentUser={currentUser}
          onSelectIncident={(incidentId) => {
            const found = incidents.find((i) => i.id === incidentId);
            if (found) {
              setSelectedIncident(found);
              setActiveTab('incidents');
              logCaseAccessEvent(found, 'case_viewed');
            }
          }}
          onSelectConversation={(convId, channelId, senderUsername) => {
            setActiveTab('messages');
            if (channelId) {
              setMessagingInitialRecipient(channelId);
            } else if (senderUsername) {
              setMessagingInitialRecipient(senderUsername);
            } else if (convId) {
              setMessagingInitialRecipient(convId);
            }
          }}
        />
      )}

      {/* In-App Floating Push Notification Toast (when not handled globally by App root) */}
      {!onOpenNotifications && <PushNotificationToast />}

    </div>
  );
};
