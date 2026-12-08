import React, { useState, useEffect } from 'react';
import {
  Bell,
  X,
  CheckCircle,
  AlertTriangle,
  MessageSquare,
  Radio,
  Volume2,
  VolumeX,
  Trash2,
  CheckCheck,
  ShieldAlert,
  ArrowRight,
  ExternalLink,
  Laptop
} from 'lucide-react';
import { AdminUser } from '../types/safeline';
import {
  PushNotificationItem,
  getNotifications,
  removeNotification,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  clearAllNotifications,
  subscribeToPushNotifications,
  isSoundEnabled,
  setSoundEnabled,
  getNotificationPermission,
  requestNotificationPermission,
  checkIsIntakeStaff,
} from '../services/pushNotificationService';

interface NotificationCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: AdminUser | null;
  onSelectIncident?: (incidentId: string) => void;
  onSelectConversation?: (conversationId?: string, channelId?: string, senderUsername?: string) => void;
}

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onSelectIncident,
  onSelectConversation,
}) => {
  const [notifications, setNotifications] = useState<PushNotificationItem[]>([]);
  const [activeTab, setActiveTab] = useState<'all' | 'incident' | 'direct_message' | 'group_message'>('all');
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [permission, setPermission] = useState<NotificationPermission>(() => getNotificationPermission());
  const [requestingPerm, setRequestingPerm] = useState(false);

  useEffect(() => {
    const update = () => {
      setNotifications(getNotifications());
      setSoundOn(isSoundEnabled());
      setPermission(getNotificationPermission());
    };
    update();
    const unsub = subscribeToPushNotifications(update);
    return () => unsub();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  const handleRequestPermission = async () => {
    setRequestingPerm(true);
    try {
      const res = await requestNotificationPermission();
      setPermission(res);
    } finally {
      setRequestingPerm(false);
    }
  };

  const handleNotificationClick = (item: PushNotificationItem) => {
    // When opened, the notification is removed immediately so it is gone!
    removeNotification(item.id);
    onClose();

    if (item.onClick) {
      item.onClick();
      return;
    }

    if (item.type === 'incident' && onSelectIncident) {
      const incId = item.data?.incidentId || item.data?.trackingCode || '';
      onSelectIncident(incId);
    } else if ((item.type === 'direct_message' || item.type === 'group_message') && onSelectConversation) {
      onSelectConversation(item.data?.conversationId, item.data?.channelId, item.data?.senderUsername);
    }
  };

  const filtered = notifications.filter((n) => {
    if (activeTab === 'all') return true;
    return n.type === activeTab;
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-400/10 border border-amber-400/30 text-amber-400 flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base text-white tracking-tight">Push Notification Center</h3>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500 text-white animate-pulse">
                    {unreadCount} NEW
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Live alerts for new submitted incidents, direct staff chats, and group channels
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Sound Toggle */}
            <button
              onClick={handleToggleSound}
              className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                soundOn
                  ? 'bg-slate-800 border-slate-700 text-slate-200 hover:text-white'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300 hover:bg-rose-500/20'
              }`}
              title={soundOn ? 'Sound Chimes Enabled' : 'Sound Chimes Muted'}
            >
              {soundOn ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-rose-400" />}
              <span className="hidden sm:inline text-[11px]">{soundOn ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Current User & Intake Role Status */}
        {currentUser && (
          <div className="px-5 pt-3 flex items-center justify-between text-xs flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-slate-400">Account:</span>
              <span className="font-bold text-white">{currentUser.fullName || currentUser.username}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide border ${
                  checkIsIntakeStaff(currentUser)
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                }`}
              >
                {checkIsIntakeStaff(currentUser) ? '📋 Intake Screening Staff' : currentUser.role?.replace('_', ' ')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {permission === 'granted' ? (
                <span className="text-[11px] font-medium text-emerald-400 flex items-center gap-1 bg-emerald-950/40 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                  Desktop Push Active
                </span>
              ) : permission === 'denied' ? (
                <span className="text-[11px] font-medium text-rose-400 flex items-center gap-1 bg-rose-950/40 border border-rose-500/30 px-2.5 py-0.5 rounded-full">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  Desktop Push Blocked in Browser
                </span>
              ) : null}
            </div>
          </div>
        )}

        {/* Desktop Notification Banner */}
        {permission !== 'granted' && (
          <div className="p-3.5 mx-5 mt-3 rounded-2xl bg-gradient-to-r from-blue-900/40 via-sky-900/30 to-slate-900 border border-blue-500/40 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Laptop className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <p className="font-bold text-white leading-tight">Enable Desktop Push Notifications</p>
                <p className="text-[11px] text-sky-200/80">
                  Receive instant alerts even when the CampuSaya tab is running in the background.
                </p>
              </div>
            </div>
            <button
              onClick={handleRequestPermission}
              disabled={requestingPerm || permission === 'denied'}
              className="px-3.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold text-xs shrink-0 transition-colors shadow-md cursor-pointer"
            >
              {permission === 'denied' ? 'Permission Denied in Browser' : requestingPerm ? 'Requesting...' : 'Enable Alerts'}
            </button>
          </div>
        )}


        {/* Filter Tabs & Bulk Actions */}
        <div className="px-5 pt-3 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-2 scrollbar-none">
            <button
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              onClick={() => setActiveTab('incident')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'incident'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Intake Submissions ({notifications.filter((n) => n.type === 'incident').length})
            </button>
            <button
              onClick={() => setActiveTab('direct_message')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'direct_message'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Direct Messages ({notifications.filter((n) => n.type === 'direct_message').length})
            </button>
            <button
              onClick={() => setActiveTab('group_message')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'group_message'
                  ? 'bg-indigo-500 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              Group Channels ({notifications.filter((n) => n.type === 'group_message').length})
            </button>
          </div>

          <div className="flex items-center gap-2 pb-2">
            {unreadCount > 0 && (
              <button
                onClick={() => {
                  markAllNotificationsAsRead(true);
                  setNotifications([]);
                }}
                className="text-[11px] text-sky-400 hover:text-sky-300 font-semibold flex items-center gap-1 transition-colors cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-800"
                title="Mark all notifications as read and clear them from the list"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
            {notifications.length > 0 && (
              <button
                onClick={() => {
                  clearAllNotifications();
                  setNotifications([]);
                }}
                className="text-[11px] text-slate-400 hover:text-rose-400 font-semibold flex items-center gap-1 transition-colors cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-800 ml-1"
                title="Clear all notifications"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-2.5 divide-y divide-slate-800/40">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-500 space-y-2">
              <CheckCircle className="w-8 h-8 mx-auto text-emerald-500/60" />
              <p className="text-xs font-semibold text-slate-300">All caught up! No active notifications.</p>
              <p className="text-[11px] text-slate-500">
                You will be automatically alerted here and via desktop push when new cases or messages arrive.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const isInc = item.type === 'incident';
              const isDm = item.type === 'direct_message';

              return (
                <div
                  key={item.id}
                  onClick={() => handleNotificationClick(item)}
                  className={`pt-2.5 first:pt-0 p-3 rounded-2xl transition-all cursor-pointer group flex items-start gap-3.5 border ${
                    !item.read
                      ? isInc
                        ? 'bg-rose-950/20 border-rose-500/30 hover:border-rose-500/60'
                        : isDm
                        ? 'bg-sky-950/20 border-sky-500/30 hover:border-sky-500/60'
                        : 'bg-amber-950/20 border-amber-500/30 hover:border-amber-500/60'
                      : 'bg-slate-900/40 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {/* Icon */}
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isInc
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        : isDm
                        ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                        : 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/30'
                    }`}
                  >
                    {isInc ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : isDm ? (
                      <MessageSquare className="w-4 h-4" />
                    ) : (
                      <Radio className="w-4 h-4" />
                    )}
                  </div>

                  {/* Body */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                            isInc
                              ? 'bg-rose-500/20 text-rose-300'
                              : isDm
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-indigo-500/20 text-indigo-300'
                          }`}
                        >
                          {isInc ? 'Intake' : isDm ? 'Direct Message' : 'Group Channel'}
                        </span>
                        {!item.read && (
                          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-500 font-mono">
                          {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeNotification(item.id);
                          }}
                          className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800 transition-colors"
                          title="Dismiss notification"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <h4 className="text-xs font-bold text-white group-hover:text-amber-300 transition-colors">
                      {item.title}
                    </h4>
                    <p className="text-[11px] text-slate-300 line-clamp-2 mt-0.5 leading-relaxed">
                      {item.body}
                    </p>

                    <div className="mt-2 flex items-center gap-1 text-[10px] font-bold text-sky-400 group-hover:translate-x-1 transition-transform">
                      <span>{isInc ? 'Open Case in Intake Queue' : 'Open in Messaging Portal'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-slate-800 bg-slate-900/90 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Real-time live push monitor active</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold transition-colors cursor-pointer text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
