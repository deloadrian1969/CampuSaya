import React, { useState, useEffect } from 'react';
import { Header } from './components/Header';
import { Homepage } from './components/Homepage';
import { ReportIncidentModal } from './components/ReportIncidentModal';
import { AskForHelpModal } from './components/AskForHelpModal';
import { CheckCaseModal } from './components/CheckCaseModal';
import { EmergencyInfoModal } from './components/EmergencyInfoModal';
import { SafeLineCaseManager } from './components/SafeLineCaseManager';
import { EncryptionVaultModal } from './components/EncryptionVaultModal';
import { QuickExitOverlay } from './components/QuickExitOverlay';
import { AdminLoginModal } from './components/AdminLoginModal';
import { PushNotificationToast } from './components/PushNotificationToast';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { Shield, Lock, PhoneCall, KeyRound, ShieldCheck, Bell, Sparkles } from 'lucide-react';
import { 
  saveSession, 
  getCurrentUser, 
  getRawAccessToken,
  getValidAccessToken,
  logoutUserSession, 
  setOnSessionExpired,
  setOnSessionWarning,
  extendSession
} from './tokenManager';
import {
  subscribeToPushNotifications,
  getUnreadCount,
  notifyIfNewIncident,
  notifyIfNewMessage,
  getNotificationPermission,
  requestNotificationPermission,
  checkIsIntakeStaff,
  removeNotificationsForIncident,
  removeNotificationsForConversation,
} from './services/pushNotificationService';

export default function App() {
  const [currentView, setCurrentView] = useState<'student' | 'case_manager'>(() => {
    if (typeof window !== 'undefined') {
      const u = getCurrentUser();
      const t = getRawAccessToken();
      if (u && t) return 'case_manager';
    }
    return 'student';
  });
  const [isDatabaseConnected, setIsDatabaseConnected] = useState(true);
  const [currentUser, setCurrentUser] = useState<any | null>(() => getCurrentUser());
  const [sessionNotification, setSessionNotification] = useState<{ message: string; type: 'warning' | 'info' | 'error'; isWarning?: boolean } | null>(null);

  // Push Notifications Global State
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(getUnreadCount());
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>(() => getNotificationPermission());
  const [targetIncidentId, setTargetIncidentId] = useState<string | null>(null);
  const [targetConversationId, setTargetConversationId] = useState<string | null>(null);
  const [caseManagerTab, setCaseManagerTab] = useState<'incidents' | 'analytics' | 'users' | 'linking_hub' | 'api_docs' | 'sessions' | 'messages' | 'emergency_config'>('incidents');
  const [dismissedPermissionPrompt, setDismissedPermissionPrompt] = useState(false);

  // Modals state
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isCheckCaseOpen, setIsCheckCaseOpen] = useState(false);
  const [isEmergencyOpen, setIsEmergencyOpen] = useState(false);
  const [isEncryptionVaultOpen, setIsEncryptionVaultOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isQuickExit, setIsQuickExit] = useState(false);

  // Preset codes for Check Case
  const [presetCode, setPresetCode] = useState('');
  const [presetPin, setPresetPin] = useState('');

  // Subscribe to Push Notifications store & permissions
  useEffect(() => {
    const unsub = subscribeToPushNotifications(() => {
      setUnreadNotifications(getUnreadCount());
      setNotificationPermission(getNotificationPermission());
    });
    return () => unsub();
  }, []);

  // Listen for background service worker push notification clicks
  useEffect(() => {
    const handleNavNotification = (e: any) => {
      const detail = e.detail;
      if (!detail) return;
      if (detail.incidentId || detail.trackingCode) {
        setTargetIncidentId(detail.incidentId || detail.trackingCode);
        setCaseManagerTab('incidents');
        setCurrentView('case_manager');
      } else if (detail.conversationId || detail.senderUsername || detail.channelId) {
        setTargetConversationId(detail.conversationId || detail.channelId || detail.senderUsername);
        setCaseManagerTab('messages');
        setCurrentView('case_manager');
      }
    };
    window.addEventListener('campusaya_nav_notification', handleNavNotification);
    return () => window.removeEventListener('campusaya_nav_notification', handleNavNotification);
  }, []);

  // Global Realtime SSE Push Notification Listener (Active whenever an account is logged in)
  useEffect(() => {
    if (!currentUser) return;

    let sse: EventSource | null = null;
    try {
      const token = getRawAccessToken();
      if (!token) return;
      sse = new EventSource(`/api/safeline/stream?token=${encodeURIComponent(token)}`);

      sse.addEventListener('new_incident', (e: any) => {
        try {
          const payload = JSON.parse(e.data);
          // Targeted priority alert for Intake Staff & Admin
          notifyIfNewIncident(payload, currentUser, (targetInc) => {
            setTargetIncidentId(targetInc.id || targetInc.trackingCode);
            setCaseManagerTab('incidents');
            setCurrentView('case_manager');
          });
        } catch (err) {
          console.error('SSE new_incident notification error:', err);
        }
      });

      sse.addEventListener('direct_message', (e: any) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload && payload.message) {
            // Targeted alert for 1-on-1 direct message recipient or group channel members
            notifyIfNewMessage(payload.message, currentUser, (targetMsg) => {
              const target =
                targetMsg.isBroadcast || targetMsg.conversationId === 'broadcast'
                  ? 'broadcast'
                  : targetMsg.conversationId?.startsWith('channel_')
                  ? targetMsg.conversationId
                  : targetMsg.senderUsername;
              setTargetConversationId(target);
              setCaseManagerTab('messages');
              setCurrentView('case_manager');
            });
          }
        } catch (err) {
          console.error('SSE direct_message notification error:', err);
        }
      });

      sse.onerror = () => {
        // Handled natively by browser EventSource reconnect
      };
    } catch (e) {
      console.warn('Global SSE notification listener error:', e);
    }

    return () => {
      sse?.close();
    };
  }, [currentUser]);

  // Restore existing authenticated session if present
  useEffect(() => {
    async function restoreSession() {
      const existing = getCurrentUser();
      if (!existing) return;
      const validToken = await getValidAccessToken();
      if (validToken) {
        setCurrentUser({ ...existing, token: validToken, accessToken: validToken });
        setCurrentView('case_manager');
      }
    }
    restoreSession();

    setOnSessionExpired((evt) => {
      setCurrentUser(null);
      setCurrentView('student');
      setSessionNotification({
        message: evt.message || 'Your authentication session has ended.',
        type: 'warning',
      });
      setTimeout(() => setSessionNotification(null), 9000);
    });

    setOnSessionWarning((warn) => {
      setSessionNotification({
        message: `Security Notice: Session timing out in ${warn.remainingSeconds}s due to ${warn.reason === 'inactivity' ? 'inactivity' : 'token lifetime'}.`,
        type: 'warning',
        isWarning: true,
      });
    });
  }, []);

  // Validate backend API & PostgreSQL connectivity on boot
  useEffect(() => {
    fetch('/api/health')
      .then((res) => setIsDatabaseConnected(res.ok))
      .catch(() => setIsDatabaseConnected(false));
  }, []);

  // Quick escape ESC listener: double press Esc triggers quick exit
  useEffect(() => {
    let lastEscTime = 0;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const now = Date.now();
        if (now - lastEscTime < 500) {
          setIsQuickExit(true);
        }
        lastEscTime = now;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);


  const handleOpenCheckCase = () => {
    setPresetCode('');
    setPresetPin('');
    setIsCheckCaseOpen(true);
  };

  const handleSuccessCheckCase = (code: string, pin: string) => {
    setPresetCode(code);
    setPresetPin(pin);
    setIsCheckCaseOpen(true);
  };

  const handleAdminLoginSuccess = (user: any) => {
    setCurrentUser(user);
    setCurrentView('case_manager');
  };

  const handleLogout = async () => {
    try {
      await logoutUserSession();
    } catch {}
    setCurrentUser(null);
    setCurrentView('student');
  };

  const isStudentView = currentView === 'student';

  return (
    <div
      className={`min-h-screen flex flex-col font-sans transition-colors ${
        isStudentView
          ? 'bg-gradient-to-b from-sky-50/70 via-slate-50 to-amber-50/20 text-slate-800 selection:bg-amber-400 selection:text-slate-900'
          : 'bg-slate-950 text-slate-100 selection:bg-amber-500/30 selection:text-amber-200'
      }`}
    >
      
      {/* Quick Exit Disguise Screen */}
      <QuickExitOverlay
        isActive={isQuickExit}
        onRestore={() => setIsQuickExit(false)}
      />

      {/* Session Security & Timeout Notification Toast */}
      {sessionNotification && (
        <div className="fixed top-20 right-4 z-50 max-w-md p-4 rounded-2xl bg-slate-900/95 border-2 border-amber-500/70 text-amber-200 text-xs shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-bounce-once">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping shrink-0" />
            <p className="font-semibold leading-relaxed text-slate-100">{sessionNotification.message}</p>
          </div>
          {sessionNotification.isWarning ? (
            <button
              onClick={() => {
                extendSession();
                setSessionNotification(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition-colors shrink-0 text-xs shadow-md"
            >
              Keep Session Active
            </button>
          ) : (
            <button
              onClick={() => setSessionNotification(null)}
              className="w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center shrink-0 font-bold text-xs"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {/* Main App Bar */}
      <Header
        onOpenEncryptionVault={() => setIsEncryptionVaultOpen(true)}
        onQuickExit={() => setIsQuickExit(true)}
        onOpenAdminAccess={() => setIsAdminModalOpen(true)}
        onSignOut={handleLogout}
        isDatabaseConnected={isDatabaseConnected}
      />

      {/* Push Notification Opt-in Prompt Banner */}
      {currentUser && notificationPermission === 'default' && !dismissedPermissionPrompt && (
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border-b border-indigo-500/40 text-slate-100 text-xs px-4 py-2.5 flex items-center justify-between gap-3 shadow-lg z-40">
          <div className="flex items-center gap-2.5 max-w-4xl">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping shrink-0" />
            <p className="font-semibold leading-relaxed text-slate-200">
              <span className="font-extrabold uppercase tracking-wide bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full text-[10px] mr-2">
                {checkIsIntakeStaff(currentUser) ? '⚡ Intake Staff Priority' : 'Staff Live Alerts'}
              </span>
              Enable desktop push notifications to get audio chimes and screen alerts for newly submitted incidents and incoming direct/group messages even when the app is in the background.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={async () => {
                const res = await requestNotificationPermission();
                setNotificationPermission(res);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold transition-all shadow-md text-xs cursor-pointer flex items-center gap-1.5"
            >
              <span>Enable Push Alerts</span>
            </button>
            <button
              onClick={() => setDismissedPermissionPrompt(true)}
              className="text-slate-400 hover:text-white text-xs px-2 py-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              title="Dismiss"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Body View */}
      <main className="flex-1">
        {currentView === 'student' ? (
          <Homepage
            onOpenReport={() => setIsReportOpen(true)}
            onOpenHelp={() => setIsHelpOpen(true)}
            onOpenCheckCase={handleOpenCheckCase}
            onOpenEmergency={() => setIsEmergencyOpen(true)}
            onOpenEncryptionVault={() => setIsEncryptionVaultOpen(true)}
          />
        ) : (
          <SafeLineCaseManager
            currentUser={currentUser}
            onUpdateCurrentUser={(updated) => setCurrentUser((prev: any) => ({ ...prev, ...updated }))}
            onBackToStudentPortal={() => setCurrentView('student')}
            onOpenEncryptionVault={() => setIsEncryptionVaultOpen(true)}
            onLogout={handleLogout}
            initialActiveTab={caseManagerTab}
            initialIncidentId={targetIncidentId}
            initialConversationId={targetConversationId}
            onOpenNotifications={() => setIsNotificationCenterOpen(true)}
            unreadNotificationsCount={unreadNotifications}
          />
        )}
      </main>

      {/* Footer */}
      <footer
        className={`mt-auto border-t text-xs py-6 px-4 transition-colors ${
          isStudentView
            ? 'border-slate-200 bg-white/90 text-slate-600 shadow-sm'
            : 'border-slate-900 bg-slate-950/80 text-slate-500'
        }`}
      >
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-2.5">
            <img
              src="/campusaya_logo.jpg"
              alt="CampuSaya"
              className="w-7 h-7 rounded-full object-cover border-2 border-amber-400 shrink-0 shadow-xs"
            />
            <div>
              <span className={`font-extrabold ${isStudentView ? 'text-slate-900' : 'text-slate-200'}`}>
                CampuSaya
              </span>
              <span className={isStudentView ? 'text-slate-500' : 'text-slate-400'}>
                {' '}— Student Digital Safety & Incident Reporting Portal
              </span>
            </div>
          </div>

          <div className={`flex flex-wrap items-center justify-center gap-4 ${isStudentView ? 'text-slate-600' : 'text-slate-400'}`}>
            {/* Commented out: AES-256-GCM Encrypted DB button */}
            {/*
            <button
              onClick={() => setIsEncryptionVaultOpen(true)}
              className="hover:text-emerald-600 flex items-center gap-1.5 transition-colors font-medium"
            >
              <Lock className="w-3.5 h-3.5 text-emerald-500" />
              <span>AES-256-GCM Encrypted DB</span>
            </button>
            <span>•</span>
            */}
            {/* Commented out for now: Emergency Information */}
            {/*
            <button
              onClick={() => setIsEmergencyOpen(true)}
              className="hover:text-amber-600 flex items-center gap-1.5 transition-colors font-medium"
            >
              <PhoneCall className="w-3.5 h-3.5 text-amber-500" />
              <span>Emergency 911</span>
            </button>
            <span>•</span>
            */}
            <button
              onClick={() => setIsAdminModalOpen(true)}
              className="hover:text-blue-700 flex items-center gap-1.5 transition-colors font-semibold"
              title="Authorized Staff & Officer Portal — Protected with Google Authenticator Two-Factor Authentication"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>Staff & Officer Portal</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Action Modals */}
      <ReportIncidentModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        onSuccessCheckCase={handleSuccessCheckCase}
      />

      <AskForHelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onOpenReport={() => {
          setIsHelpOpen(false);
          setIsReportOpen(true);
        }}
        onOpenEmergency={() => {
          setIsHelpOpen(false);
          setIsEmergencyOpen(true);
        }}
        onSuccessCheckCase={handleSuccessCheckCase}
      />

      <CheckCaseModal
        isOpen={isCheckCaseOpen}
        onClose={() => setIsCheckCaseOpen(false)}
        presetCode={presetCode}
        presetPin={presetPin}
      />

      {/* Emergency Information Modal (Commented out for now) */}
      {/*
      <EmergencyInfoModal
        isOpen={isEmergencyOpen}
        onClose={() => setIsEmergencyOpen(false)}
        onQuickExit={() => {
          setIsEmergencyOpen(false);
          setIsQuickExit(true);
        }}
      />
      */}

      <EncryptionVaultModal
        isOpen={isEncryptionVaultOpen}
        onClose={() => setIsEncryptionVaultOpen(false)}
      />

      {/* Admin Passkey Login Modal with Google Authenticator MFA */}
      <AdminLoginModal
        isOpen={isAdminModalOpen}
        onClose={() => setIsAdminModalOpen(false)}
        onLoginSuccess={handleAdminLoginSuccess}
      />

      {/* Global Push Notification Center Modal */}
      <NotificationCenterModal
        isOpen={isNotificationCenterOpen}
        onClose={() => setIsNotificationCenterOpen(false)}
        currentUser={currentUser}
        onSelectIncident={(incidentId) => {
          if (incidentId) removeNotificationsForIncident(incidentId);
          setTargetIncidentId(incidentId);
          setCaseManagerTab('incidents');
          setCurrentView('case_manager');
        }}
        onSelectConversation={(convId, channelId, senderUsername) => {
          const target = channelId || convId || senderUsername || 'broadcast';
          if (target) removeNotificationsForConversation(target);
          setTargetConversationId(target);
          setCaseManagerTab('messages');
          setCurrentView('case_manager');
        }}
      />

      {/* Global In-App Floating Push Notification Toast */}
      <PushNotificationToast />

    </div>
  );
}
