/**
 * CampuSaya Push Notification Engine
 * Provides:
 * - Desktop Browser Push Notifications (Web Notification API)
 * - Zero-dependency Audio Chimes (Web Audio API Synthesizer)
 * - In-App Floating Push Notification Toasts
 * - Notification Center & History Management
 * - Targeted Routing for Intake Staff (new submissions) and Users (DMs & Group Channels)
 */

import { AdminUser, DirectMessage, IncidentReport, formatCategoryLabel } from '../types/safeline';

export type NotificationType = 'incident' | 'direct_message' | 'group_message';

export interface PushNotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  priority?: 'normal' | 'urgent' | 'critical';
  data?: {
    trackingCode?: string;
    incidentId?: string;
    senderUsername?: string;
    senderFullName?: string;
    channelId?: string;
    conversationId?: string;
    category?: string;
    severity?: string;
  };
  onClick?: () => void;
}

const STORAGE_KEY_NOTIFS = 'campusaya_push_notifications_v1';
const STORAGE_KEY_SOUND = 'campusaya_push_sound_enabled';
const STORAGE_KEY_SEEN_INCIDENTS = 'campusaya_seen_incident_ids';
const STORAGE_KEY_SEEN_MESSAGES = 'campusaya_seen_message_ids';

// Persistent Seen Sets to prevent duplicate notifications (stored in localStorage to survive page reloads)
const seenIncidentIds = new Set<string>();
const seenMessageIds = new Set<string>();

// Hydrate seen IDs from localStorage (or fallback to sessionStorage)
try {
  const storedIncidents = localStorage.getItem(STORAGE_KEY_SEEN_INCIDENTS) || sessionStorage.getItem(STORAGE_KEY_SEEN_INCIDENTS);
  if (storedIncidents) {
    JSON.parse(storedIncidents).forEach((id: string) => seenIncidentIds.add(id));
  }
  const storedMessages = localStorage.getItem(STORAGE_KEY_SEEN_MESSAGES) || sessionStorage.getItem(STORAGE_KEY_SEEN_MESSAGES);
  if (storedMessages) {
    JSON.parse(storedMessages).forEach((id: string) => seenMessageIds.add(id));
  }
} catch {}

function persistSeenSets() {
  try {
    const incJson = JSON.stringify(Array.from(seenIncidentIds).slice(-300));
    localStorage.setItem(STORAGE_KEY_SEEN_INCIDENTS, incJson);
    sessionStorage.setItem(STORAGE_KEY_SEEN_INCIDENTS, incJson);

    const msgJson = JSON.stringify(Array.from(seenMessageIds).slice(-400));
    localStorage.setItem(STORAGE_KEY_SEEN_MESSAGES, msgJson);
    sessionStorage.setItem(STORAGE_KEY_SEEN_MESSAGES, msgJson);
  } catch {}
}

// In-Memory Notification Store & Listeners
let notificationsList: PushNotificationItem[] = [];
let activeToast: PushNotificationItem | null = null;
const listeners = new Set<() => void>();
const toastListeners = new Set<(toast: PushNotificationItem | null) => void>();

// Load initial notifications from localStorage
try {
  const saved = localStorage.getItem(STORAGE_KEY_NOTIFS);
  if (saved) {
    notificationsList = JSON.parse(saved).slice(0, 50);
  }
} catch {}

function notifyListeners() {
  try {
    localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(notificationsList.slice(0, 50)));
  } catch {}
  listeners.forEach((cb) => cb());
}

export function subscribeToPushNotifications(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function subscribeToPushToast(callback: (toast: PushNotificationItem | null) => void): () => void {
  toastListeners.add(callback);
  callback(activeToast);
  return () => {
    toastListeners.delete(callback);
  };
}

export function getNotifications(): PushNotificationItem[] {
  return [...notificationsList];
}

export function getUnreadCount(): number {
  return notificationsList.filter((n) => !n.read).length;
}

/**
 * Removes an individual notification completely from storage and UI.
 * When opened or dismissed, the notification is gone!
 */
export function removeNotification(id: string) {
  notificationsList = notificationsList.filter((n) => n.id !== id);
  if (activeToast && activeToast.id === id) {
    dismissToast();
  }
  notifyListeners();
}

/**
 * Marks notification as read. By default, it removes/clears the notification
 * so it is completely gone as requested.
 */
export function markNotificationAsRead(id: string, removeFromList: boolean = true) {
  if (removeFromList) {
    notificationsList = notificationsList.filter((n) => n.id !== id);
  } else {
    notificationsList = notificationsList.map((n) => (n.id === id ? { ...n, read: true } : n));
  }
  if (activeToast && activeToast.id === id) {
    dismissToast();
  }
  notifyListeners();
}

/**
 * Marks all notifications as read. By default, clears all notifications from the list
 * so they are immediately gone.
 */
export function markAllNotificationsAsRead(removeFromList: boolean = true) {
  if (removeFromList) {
    notificationsList = [];
  } else {
    notificationsList = notificationsList.map((n) => ({ ...n, read: true }));
  }
  dismissToast();
  notifyListeners();
}

/**
 * Automatically removes any notification tied to a specific incident ID or tracking code.
 * (e.g. when staff selects/opens that incident in the Case Manager).
 */
export function removeNotificationsForIncident(incidentIdOrTrackingCode: string) {
  if (!incidentIdOrTrackingCode) return;
  const target = String(incidentIdOrTrackingCode).trim().toLowerCase();
  const prevLen = notificationsList.length;
  notificationsList = notificationsList.filter((n) => {
    const incId = String(n.data?.incidentId || '').trim().toLowerCase();
    const tracking = String(n.data?.trackingCode || '').trim().toLowerCase();
    return incId !== target && tracking !== target;
  });
  if (activeToast) {
    const toastIncId = String(activeToast.data?.incidentId || '').trim().toLowerCase();
    const toastTracking = String(activeToast.data?.trackingCode || '').trim().toLowerCase();
    if (toastIncId === target || toastTracking === target) {
      dismissToast();
    }
  }
  if (notificationsList.length !== prevLen) {
    notifyListeners();
  }
}

/**
 * Automatically removes any notifications tied to a specific conversation or channel.
 */
export function removeNotificationsForConversation(conversationIdOrUsername: string) {
  if (!conversationIdOrUsername) return;
  const target = String(conversationIdOrUsername).trim().toLowerCase();
  const prevLen = notificationsList.length;
  notificationsList = notificationsList.filter((n) => {
    const convId = String(n.data?.conversationId || '').trim().toLowerCase();
    const chanId = String(n.data?.channelId || '').trim().toLowerCase();
    const sender = String(n.data?.senderUsername || '').trim().toLowerCase();
    return convId !== target && chanId !== target && sender !== target;
  });
  if (notificationsList.length !== prevLen) {
    notifyListeners();
  }
}

export function clearAllNotifications() {
  notificationsList = [];
  dismissToast();
  notifyListeners();
}

export function dismissToast() {
  activeToast = null;
  toastListeners.forEach((cb) => cb(null));
}

// Sound preferences
export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const val = localStorage.getItem(STORAGE_KEY_SOUND);
  return val !== 'false';
}

export function setSoundEnabled(enabled: boolean) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY_SOUND, enabled ? 'true' : 'false');
  notifyListeners();
}

/**
 * Web Audio API synthesized audio alerts (guaranteed to work offline, no external assets needed)
 */
export function playNotificationSound(type: NotificationType) {
  if (!isSoundEnabled()) return;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);

    if (type === 'incident') {
      // High-priority dual-tone alert chime: 587Hz (D5) -> 880Hz (A5)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      osc1.frequency.exponentialRampToValueAtTime(880, now + 0.15);

      masterGain.gain.setValueAtTime(0.35, now);
      masterGain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

      osc1.connect(masterGain);
      osc1.start(now);
      osc1.stop(now + 0.5);

      // Secondary alert ping for attention
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(880, now + 0.18);
      osc2.frequency.exponentialRampToValueAtTime(1174.66, now + 0.35);

      const gain2 = ctx.createGain();
      gain2.gain.setValueAtTime(0.25, now + 0.18);
      gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.6);

      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.18);
      osc2.stop(now + 0.6);
    } else if (type === 'direct_message') {
      // Friendly message ping: 440Hz (A4) -> 659.25Hz (E5)
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.14);

      masterGain.gain.setValueAtTime(0.3, now);
      masterGain.gain.exponentialRampToValueAtTime(0.01, now + 0.4);

      osc.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.4);
    } else {
      // Subdued group channel pop: 523.25Hz (C5) -> 659.25Hz (E5)
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.1);

      masterGain.gain.setValueAtTime(0.22, now);
      masterGain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);

      osc.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  } catch (e) {
    // AudioContext blocked by browser policy prior to user interaction
  }
}

/**
 * Checks Browser Native Notification Permission
 */
export function getNotificationPermission(): NotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  return Notification.permission;
}

/**
 * Requests browser permission for desktop push notifications
 */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  try {
    const result = await Notification.requestPermission();
    notifyListeners();
    return result;
  } catch {
    return 'denied';
  }
}

/**
 * Triggers full push notification pipeline:
 * 1. Desktop Browser Notification (if permission granted)
 * 2. Web Audio synthesized chime
 * 3. In-App Floating Push Toast
 * 4. Stored Notification Center entry
 */
export function dispatchPushNotification(item: Omit<PushNotificationItem, 'id' | 'timestamp' | 'read'>) {
  const fullItem: PushNotificationItem = {
    ...item,
    id: 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    timestamp: new Date().toISOString(),
    read: false,
  };

  // Add to internal history
  notificationsList = [fullItem, ...notificationsList].slice(0, 50);
  notifyListeners();

  // Play audio chime
  playNotificationSound(fullItem.type);

  // Show In-App Push Toast
  activeToast = fullItem;
  toastListeners.forEach((cb) => cb(fullItem));

  // Native Browser Push Notification (via Service Worker or Notification API)
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    const notifOptions: any = {
      body: fullItem.body,
      icon: '/campusaya_logo.jpg',
      badge: '/campusaya_logo.jpg',
      tag: fullItem.data?.trackingCode || fullItem.id,
      vibrate: [250, 100, 250, 100, 250],
      requireInteraction: fullItem.type === 'incident' || fullItem.priority === 'urgent' || fullItem.priority === 'critical',
      data: fullItem.data,
    };

    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.showNotification(fullItem.title, notifOptions);
        })
        .catch(() => {
          fallbackNotification(fullItem, notifOptions);
        });
    } else {
      fallbackNotification(fullItem, notifOptions);
    }
  }
}

function fallbackNotification(fullItem: PushNotificationItem, options: NotificationOptions) {
  try {
    const nativeNotif = new Notification(fullItem.title, options);
    nativeNotif.onclick = () => {
      window.focus();
      nativeNotif.close();
      if (fullItem.onClick) fullItem.onClick();
    };
  } catch (e) {
    // Catch browser native notification restrictions
  }
}

/**
 * Helper to check if a user is an Intake Staff member
 */
export function checkIsIntakeStaff(user?: AdminUser | null): boolean {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  const dept = String(user.department || '').toLowerCase();
  const name = String(user.fullName || '').toLowerCase();
  const uname = String(user.username || '').toLowerCase();

  return (
    role === 'intake_staff' ||
    role === 'intake_officer' ||
    role === 'intake' ||
    role === 'super_admin' ||
    role === 'admin' ||
    dept.includes('intake') ||
    name.includes('intake') ||
    uname.includes('intake')
  );
}

/**
 * Monitors and notifies for New Incident Submissions (specifically targeting Intake Staff)
 */
export function notifyIfNewIncident(
  incident: IncidentReport | any,
  currentUser?: AdminUser | null,
  onOpenIncident?: (incident: any) => void
) {
  if (!incident || !incident.id || !currentUser) return;

  const incidentId = String(incident.id).trim();
  const code = String(incident.trackingCode || incidentId.substring(0, 8)).trim();

  // If already seen by either id or trackingCode, skip immediately
  if ((incidentId && seenIncidentIds.has(incidentId)) || (code && seenIncidentIds.has(code))) {
    return;
  }

  // Mark as seen immediately to prevent duplicate alerts
  if (incidentId) seenIncidentIds.add(incidentId);
  if (code) seenIncidentIds.add(code);
  persistSeenSets();

  // Check if status is submitted or in triage (newly received)
  const status = String(incident.status || 'submitted').toLowerCase();
  const isFresh = status === 'submitted' || status === 'new' || status === 'in_triage' || status === 'intake_triage';
  if (!isFresh) return;

  // Ignore old historical records (e.g. created > 20 minutes ago) from re-triggering notifications
  if (incident.createdAt) {
    const createdMs = new Date(incident.createdAt).getTime();
    if (createdMs > 0 && Date.now() - createdMs > 20 * 60 * 1000) {
      return;
    }
  }

  // Verify recipient eligibility: Intake staff, Super Admin, and Admin get priority alerts
  const isIntake = checkIsIntakeStaff(currentUser);
  const isSuperOrAdmin = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  if (!isIntake && !isSuperOrAdmin) {
    return; // Non-intake roles do not get initial intake screening alerts
  }

  const categoryLabel = formatCategoryLabel(incident.category);
  const severityLabel = (incident.severity || 'Moderate').toUpperCase();

  dispatchPushNotification({
    type: 'incident',
    priority: incident.severity === 'critical' ? 'critical' : 'urgent',
    title: isIntake ? '🚨 New Incident Submitted — Intake Review Required' : '🚨 New Incident Received',
    body: `Case #${code} • ${categoryLabel} • Severity: ${severityLabel}. Awaiting initial intake screening and authority referral.`,
    data: {
      trackingCode: code,
      incidentId,
      category: incident.category,
      severity: incident.severity,
    },
    onClick: () => {
      if (onOpenIncident) onOpenIncident(incident);
    },
  });
}

/**
 * Monitors and notifies for Direct Messages & Group Messages
 */
export function notifyIfNewMessage(
  msg: DirectMessage,
  currentUser?: AdminUser | null,
  onOpenMessage?: (msg: DirectMessage) => void
) {
  if (!msg || !msg.id || !currentUser) return;

  const msgId = String(msg.id);
  if (seenMessageIds.has(msgId)) return;

  seenMessageIds.add(msgId);
  persistSeenSets();

  const senderUname = String(msg.senderUsername || '').toLowerCase().trim();
  const currentUname = String(currentUser.username || '').toLowerCase().trim();

  // Never notify self for outgoing messages
  if (senderUname === currentUname) return;

  // 1. Check Direct Message (1-on-1 to current user)
  const isDirectToMe =
    !msg.isBroadcast &&
    msg.conversationId !== 'broadcast' &&
    !msg.conversationId?.startsWith('channel_') &&
    String(msg.recipientUsername || '').toLowerCase().trim() === currentUname;

  if (isDirectToMe) {
    const senderTitle = msg.senderFullName || msg.senderUsername;
    const preview = msg.content ? (msg.content.length > 90 ? msg.content.substring(0, 90) + '...' : msg.content) : 'Sent you an attachment.';

    dispatchPushNotification({
      type: 'direct_message',
      priority: msg.priority === 'urgent' || msg.priority === 'safety_alert' ? 'urgent' : 'normal',
      title: `💬 Direct Message from ${senderTitle}`,
      body: preview,
      data: {
        senderUsername: msg.senderUsername,
        senderFullName: msg.senderFullName,
        conversationId: msg.conversationId,
      },
      onClick: () => {
        if (onOpenMessage) onOpenMessage(msg);
      },
    });
    return;
  }

  // 2. Check Group Channels & Broadcasts
  const isGroupMessage =
    msg.isBroadcast ||
    msg.conversationId === 'broadcast' ||
    msg.conversationId?.startsWith('channel_');

  if (isGroupMessage) {
    const channelId = msg.conversationId || 'broadcast';
    let channelLabel = 'All-Staff Broadcast';
    let shouldNotify = false;

    const role = currentUser.role;
    const isIntake = checkIsIntakeStaff(currentUser);

    if (channelId === 'broadcast') {
      channelLabel = 'All-Staff Broadcast';
      shouldNotify = true; // All staff get broadcast alerts
    } else if (channelId === 'channel_intake') {
      channelLabel = 'Intake & Case Screening';
      shouldNotify = isIntake || role === 'super_admin' || role === 'admin';
    } else if (channelId === 'channel_safety') {
      channelLabel = 'Safety & Campus Officers';
      shouldNotify = role === 'safety_officer' || role === 'super_admin' || role === 'admin';
    } else if (channelId === 'channel_counseling') {
      channelLabel = 'Counseling & Mental Health';
      shouldNotify = role === 'mental_health_professional' || role === 'guidance_counselor' || role === 'super_admin' || role === 'admin';
    } else {
      channelLabel = 'Group Channel';
      shouldNotify = true;
    }

    if (shouldNotify) {
      const senderTitle = msg.senderFullName || msg.senderUsername;
      const preview = msg.content ? (msg.content.length > 90 ? msg.content.substring(0, 90) + '...' : msg.content) : 'Sent a group attachment.';

      dispatchPushNotification({
        type: 'group_message',
        priority: msg.priority === 'urgent' || msg.priority === 'safety_alert' ? 'urgent' : 'normal',
        title: `📢 ${channelLabel} • ${senderTitle}`,
        body: preview,
        data: {
          channelId,
          senderUsername: msg.senderUsername,
          senderFullName: msg.senderFullName,
          conversationId: msg.conversationId,
        },
        onClick: () => {
          if (onOpenMessage) onOpenMessage(msg);
        },
      });
    }
  }
}

/**
 * Seeds existing incident IDs so initial batch fetch doesn't trigger alerts for past records
 */
export function seedSeenIncidents(items: (string | { id?: string; trackingCode?: string } | undefined)[]) {
  items.forEach((item) => {
    if (!item) return;
    if (typeof item === 'string') {
      seenIncidentIds.add(String(item).trim());
    } else {
      if (item.id) seenIncidentIds.add(String(item.id).trim());
      if (item.trackingCode) seenIncidentIds.add(String(item.trackingCode).trim());
    }
  });
  persistSeenSets();
}

/**
 * Seeds existing message IDs so initial batch fetch doesn't trigger alerts for past records
 */
export function seedSeenMessages(ids: (string | undefined)[]) {
  ids.forEach((id) => {
    if (id) seenMessageIds.add(String(id));
  });
  persistSeenSets();
}

/**
 * Initialize Service Worker for Web Push & Background Notifications
 */
export function initPushServiceWorker() {
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Push ServiceWorker register notice:', err);
      });

      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data && event.data.type === 'CAMPUSAYA_NOTIFICATION_CLICKED') {
          window.dispatchEvent(new CustomEvent('campusaya_nav_notification', { detail: event.data.data }));
        }
      });
    } catch {}
  }
}

// Auto-run service worker registration
if (typeof window !== 'undefined') {
  initPushServiceWorker();
}

/**
 * Test Simulations for Notification Center
 */
export function simulateNewIncidentAlert(currentUser?: AdminUser | null, onOpenIncident?: (inc: any) => void) {
  const dummyTracking = 'CS-' + Math.floor(100000 + Math.random() * 900000);
  const isIntake = checkIsIntakeStaff(currentUser);
  dispatchPushNotification({
    type: 'incident',
    priority: 'urgent',
    title: isIntake ? '🚨 New Incident Submitted — Intake Review Required' : '🚨 New Incident Received',
    body: `Case #${dummyTracking} • Online Bullying / Harassment • Severity: HIGH. New student submission placed in intake screening queue.`,
    data: {
      trackingCode: dummyTracking,
      incidentId: 'sim_' + Date.now(),
      category: 'cyberbullying',
      severity: 'high',
    },
    onClick: () => {
      if (onOpenIncident) {
        onOpenIncident({ id: 'sim_' + Date.now(), trackingCode: dummyTracking });
      }
    },
  });
}

export function simulateDirectMessageAlert(currentUser?: AdminUser | null, onOpenMessage?: (msg: any) => void) {
  const sender = 'Officer Maria Santos';
  const dummyMsg: any = {
    id: 'sim_dm_' + Date.now(),
    senderUsername: 'msantos_safety',
    senderFullName: sender,
    recipientUsername: currentUser?.username || 'me',
    content: 'Good day! Please review the safety assessment notes for the latest campus triage queue.',
    timestamp: new Date().toISOString(),
    isBroadcast: false,
  };
  dispatchPushNotification({
    type: 'direct_message',
    priority: 'normal',
    title: `💬 Direct Message from ${sender}`,
    body: dummyMsg.content,
    data: {
      senderUsername: dummyMsg.senderUsername,
      senderFullName: dummyMsg.senderFullName,
      conversationId: dummyMsg.senderUsername,
    },
    onClick: () => {
      if (onOpenMessage) onOpenMessage(dummyMsg);
    },
  });
}

export function simulateGroupMessageAlert(currentUser?: AdminUser | null, onOpenMessage?: (msg: any) => void) {
  const isIntake = checkIsIntakeStaff(currentUser);
  const channelId = isIntake ? 'channel_intake' : 'broadcast';
  const channelLabel = isIntake ? 'Intake & Case Screening' : 'All-Staff Broadcast';
  const sender = 'Dean of Student Affairs';
  const dummyMsg: any = {
    id: 'sim_grp_' + Date.now(),
    senderUsername: 'dean_studentaffairs',
    senderFullName: sender,
    conversationId: channelId,
    content: 'Urgent reminder: All newly submitted reports must be triaged within 30 minutes of receipt.',
    timestamp: new Date().toISOString(),
    isBroadcast: !isIntake,
  };
  dispatchPushNotification({
    type: 'group_message',
    priority: 'urgent',
    title: `📢 ${channelLabel} • ${sender}`,
    body: dummyMsg.content,
    data: {
      channelId,
      senderUsername: dummyMsg.senderUsername,
      senderFullName: dummyMsg.senderFullName,
      conversationId: channelId,
    },
    onClick: () => {
      if (onOpenMessage) onOpenMessage(dummyMsg);
    },
  });
}
