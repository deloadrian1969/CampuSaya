import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Users,
  Search,
  Radio,
  Clock,
  Shield,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Bell,
  Sparkles,
  ChevronRight,
  Filter,
  CheckCircle2,
  Paperclip,
  Trash2,
  Smile,
  Info,
  Hash,
  FileText,
  Tag,
  X
} from 'lucide-react';
import { AdminUser, DirectMessage, UserRole } from '../types/safeline';
import { authenticatedFetch } from '../tokenManager';
import { notifyIfNewMessage, seedSeenMessages } from '../services/pushNotificationService';

interface UserMessagingPortalProps {
  currentUser?: AdminUser | null;
  usersList: AdminUser[];
  incidents?: any[];
  initialRecipientId?: string;
  onSelectRecipientId?: (id: string) => void;
}

interface ChannelDef {
  id: string;
  name: string;
  description: string;
  iconType: 'broadcast' | 'safety' | 'counseling' | 'intake';
  badge: string;
}

const PREDEFINED_CHANNELS: ChannelDef[] = [
  {
    id: 'broadcast',
    name: 'All-Staff Broadcast',
    description: 'General operational announcements and emergency alerts for all personnel',
    iconType: 'broadcast',
    badge: 'ALL STAFF',
  },
  {
    id: 'channel_safety',
    name: 'Safety & Campus Officers',
    description: 'Field officer coordination, patrol briefings, and physical safety actions',
    iconType: 'safety',
    badge: 'OFFICERS',
  },
  {
    id: 'channel_counseling',
    name: 'Counseling & Mental Health',
    description: 'Confidential peer-care triage, student support, and guidance referrals',
    iconType: 'counseling',
    badge: 'COUNSELORS',
  },
  {
    id: 'channel_intake',
    name: 'Intake & Case Screening',
    description: 'First-response case intake, tracking code assignment, and priority reviews',
    iconType: 'intake',
    badge: 'INTAKE',
  },
];

// Helper to deduplicate messages by ID and content/sender/conversation/time
function deduplicateMessages(msgs: DirectMessage[]): DirectMessage[] {
  const sorted = [...msgs].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''));
  const unique: DirectMessage[] = [];

  for (const msg of sorted) {
    if (!msg || !msg.content) continue;
    const msgTime = new Date(msg.timestamp || 0).getTime();
    const isDup = unique.some((existing) => {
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

    if (!isDup) {
      unique.push(msg);
    }
  }

  return unique;
}

export const UserMessagingPortal: React.FC<UserMessagingPortalProps> = ({
  currentUser,
  usersList,
  incidents = [],
  initialRecipientId,
  onSelectRecipientId,
}) => {
  // Navigation & Conversation selection
  // 'broadcast', 'channel_safety', 'channel_counseling', 'channel_intake', or user ID/username
  const [selectedRecipientId, setSelectedRecipientId] = useState<string>(initialRecipientId || 'broadcast');
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [messageInput, setMessageInput] = useState('');
  const [priorityInput, setPriorityInput] = useState<'normal' | 'urgent' | 'safety_alert'>('normal');
  const [userSearch, setUserSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [searchInChat, setSearchInChat] = useState('');
  const [showCasePicker, setShowCasePicker] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Sync external recipient ID if changed (e.g. from notification click)
  useEffect(() => {
    if (initialRecipientId) {
      setSelectedRecipientId(initialRecipientId);
    }
  }, [initialRecipientId]);

  const handleSelectConversation = (id: string) => {
    setSelectedRecipientId(id);
    if (onSelectRecipientId) onSelectRecipientId(id);
  };

  // If user is not authenticated yet
  if (!currentUser) {
    return (
      <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center max-w-xl mx-auto my-12 text-slate-400 space-y-3">
        <MessageSquare className="w-10 h-10 text-amber-400 mx-auto" />
        <h3 className="text-base font-bold text-white">Staff Messaging Portal</h3>
        <p className="text-xs">
          Please log in with your staff account credentials to access the internal peer-to-peer messaging system.
        </p>
      </div>
    );
  }

  // Filter available users for DM (excluding the current user)
  const otherUsers = useMemo(() => {
    return usersList
      .filter((u) => u && u.username && u.id !== currentUser.id && u.username.toLowerCase() !== currentUser.username.toLowerCase())
      .filter((u) => {
        if (filterRole !== 'all' && u.role !== filterRole) return false;
        if (!userSearch.trim()) return true;
        const q = userSearch.toLowerCase();
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          (u.department || '').toLowerCase().includes(q)
        );
      });
  }, [usersList, currentUser, userSearch, filterRole]);

  // Selected recipient user object (if a 1-on-1 DM)
  const selectedRecipient = useMemo(() => {
    if (selectedRecipientId.startsWith('channel_') || selectedRecipientId === 'broadcast') return null;
    return usersList.find((u) => u.id === selectedRecipientId || u.username === selectedRecipientId) || null;
  }, [selectedRecipientId, usersList]);

  // Selected predefined channel (if a group channel)
  const selectedChannel = useMemo(() => {
    return PREDEFINED_CHANNELS.find((c) => c.id === selectedRecipientId) || null;
  }, [selectedRecipientId]);

  // Derive active conversation ID
  const activeConversationId = useMemo(() => {
    if (selectedRecipientId === 'broadcast') return 'broadcast';
    if (selectedRecipientId.startsWith('channel_')) return selectedRecipientId;
    if (!selectedRecipient) return 'broadcast';
    const participants = [currentUser.username.toLowerCase(), selectedRecipient.username.toLowerCase()].sort();
    return `dm_${participants[0]}_${participants[1]}`;
  }, [selectedRecipientId, selectedRecipient, currentUser]);

  // Fetch messages from PostgreSQL backend
  const loadMessages = async (isInitial = false) => {
    try {
      const res = await authenticatedFetch('/api/messages');
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.messages)) {
          const deduped = deduplicateMessages(data.messages);
          if (isInitial) {
            setMessages(deduped);
            seedSeenMessages(deduped.map((m) => m.id));
          } else {
            setMessages((prev) => {
              const map = new Map<string, DirectMessage>();
              prev.forEach((m) => map.set(m.id, m));
              deduped.forEach((m) => {
                notifyIfNewMessage(m, currentUser, (targetMsg) => {
                  if (targetMsg.isBroadcast || targetMsg.conversationId === 'broadcast') {
                    setSelectedRecipientId('broadcast');
                  } else if (targetMsg.conversationId?.startsWith('channel_')) {
                    setSelectedRecipientId(targetMsg.conversationId);
                  } else {
                    setSelectedRecipientId(targetMsg.senderUsername);
                  }
                });
                map.set(m.id, m);
              });
              return deduplicateMessages(Array.from(map.values()));
            });
          }
        }
      }
    } catch (err: any) {
      console.warn('Direct messaging fetch notice:', err.message);
    } finally {
      if (isInitial) setLoading(false);
    }
  };

  useEffect(() => {
    loadMessages(true);

    // Periodic refresh from PostgreSQL backend
    const intervalId = setInterval(() => {
      loadMessages(false);
    }, 5000);

    return () => clearInterval(intervalId);
  }, []);

  // Auto-scroll to bottom of conversation
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, selectedRecipientId]);

  // Messages filtered for the active view
  const conversationMessages = useMemo(() => {
    let list: DirectMessage[] = [];
    if (selectedRecipientId === 'broadcast') {
      list = messages.filter((m) => m.isBroadcast || m.conversationId === 'broadcast');
    } else if (selectedRecipientId.startsWith('channel_')) {
      list = messages.filter((m) => m.conversationId === selectedRecipientId);
    } else {
      list = messages.filter(
        (m) =>
          m.conversationId === activeConversationId ||
          (!m.isBroadcast &&
            ((m.senderUsername.toLowerCase() === currentUser.username.toLowerCase() &&
              selectedRecipient &&
              m.recipientUsername?.toLowerCase() === selectedRecipient.username.toLowerCase()) ||
              (selectedRecipient &&
                m.senderUsername.toLowerCase() === selectedRecipient.username.toLowerCase() &&
                m.recipientUsername?.toLowerCase() === currentUser.username.toLowerCase())))
      );
    }

    if (searchInChat.trim()) {
      const q = searchInChat.toLowerCase();
      list = list.filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          m.senderFullName.toLowerCase().includes(q) ||
          m.senderUsername.toLowerCase().includes(q)
      );
    }

    return deduplicateMessages(list);
  }, [messages, selectedRecipientId, activeConversationId, currentUser, selectedRecipient, searchInChat]);

  // Count unread or latest messages per conversation
  const lastMessageMap = useMemo(() => {
    const map = new Map<string, { lastText: string; timestamp: string; count: number }>();
    for (const m of messages) {
      let key = '';
      if (m.isBroadcast || m.conversationId === 'broadcast') {
        key = 'broadcast';
      } else if (m.conversationId?.startsWith('channel_')) {
        key = m.conversationId;
      } else {
        key = m.senderUsername.toLowerCase() === currentUser.username.toLowerCase()
          ? m.recipientId || m.recipientUsername || ''
          : m.senderId || m.senderUsername;
      }

      if (key) {
        const prev = map.get(key) || { lastText: '', timestamp: '', count: 0 };
        map.set(key, {
          lastText: m.content,
          timestamp: m.timestamp,
          count: prev.count + 1,
        });
      }
    }
    return map;
  }, [messages, currentUser]);

  // Send message handler
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageInput.trim() || sending) return;

    setErrorNotice(null);
    setSending(true);

    const isBroadcast = selectedRecipientId === 'broadcast';
    const isChannel = selectedRecipientId.startsWith('channel_');
    const text = messageInput.trim();
    const messageId = 'dm_' + Array.from(crypto.getRandomValues(new Uint8Array(8))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const messageTimestamp = new Date().toISOString();

    const newMsg: DirectMessage = {
      id: messageId,
      senderId: currentUser.id,
      senderUsername: currentUser.username,
      senderFullName: currentUser.fullName,
      senderRole: currentUser.role,
      recipientId: (isBroadcast || isChannel) ? undefined : selectedRecipient?.id,
      recipientUsername: (isBroadcast || isChannel) ? undefined : selectedRecipient?.username,
      recipientFullName: (isBroadcast || isChannel) ? undefined : selectedRecipient?.fullName,
      conversationId: activeConversationId,
      content: text,
      timestamp: messageTimestamp,
      isBroadcast,
      priority: priorityInput,
    };

    try {
      // 1. Optimistic update (with deduplication)
      setMessages((prev) => deduplicateMessages([...prev, newMsg]));
      setMessageInput('');
      setPriorityInput('normal');

      // 2. Persist via PostgreSQL backend API
      const res = await authenticatedFetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: messageId,
          timestamp: messageTimestamp,
          conversationId: activeConversationId,
          recipientId: selectedRecipient?.id,
          recipientUsername: selectedRecipient?.username,
          content: text,
          priority: priorityInput,
          isBroadcast: isBroadcast || isChannel,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to dispatch message');
      }
    } catch (err: any) {
      setErrorNotice(err.message || 'Failed to dispatch message');
    } finally {
      setSending(false);
    }
  };

  // Delete message handler (for sender or Super Admin)
  const handleDeleteMessage = async (msgId: string) => {
    if (!confirm('Are you sure you want to delete this message?')) return;
    try {
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
      await authenticatedFetch(`/api/messages/${msgId}`, { method: 'DELETE' });
    } catch (err: any) {
      console.warn('Error deleting message:', err);
    }
  };

  // Quick helper to insert case reference
  const handleInsertCaseRef = (trackingCode: string) => {
    setMessageInput((prev) => (prev ? `${prev} [Case #${trackingCode}] ` : `[Case #${trackingCode}] `));
    setShowCasePicker(false);
  };

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'super_admin':
        return <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/40">Super Admin</span>;
      case 'admin':
        return <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">Admin</span>;
      case 'safety_officer':
        return <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-blue-500/20 text-blue-300 border border-blue-500/40">Officer</span>;
      case 'mental_health_professional':
      case 'guidance_counselor':
        return <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">Mental Health</span>;
      case 'intake_staff':
      default:
        return <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/40">Intake Staff</span>;
    }
  };

  const getChannelIcon = (type: ChannelDef['iconType']) => {
    switch (type) {
      case 'safety':
        return <Shield className="w-4 h-4 text-blue-400" />;
      case 'counseling':
        return <Sparkles className="w-4 h-4 text-emerald-400" />;
      case 'intake':
        return <FileText className="w-4 h-4 text-purple-400" />;
      case 'broadcast':
      default:
        return <Radio className="w-4 h-4 text-amber-400 animate-pulse" />;
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col md:flex-row h-[740px] transition-all">
      {/* LEFT COLUMN: Channels & Peer Directory */}
      <div className="w-full md:w-80 lg:w-96 border-r border-slate-800 bg-slate-950/70 flex flex-col shrink-0">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <span>Staff Messaging Portal</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                </h3>
                <p className="text-[10px] text-slate-400">Secure Peer-to-Peer & Team Channels</p>
              </div>
            </div>
            <button
              onClick={() => loadMessages(true)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
              title="Refresh Communications"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* User Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search staff by name or @handle..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* Role Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[10px]">
            <button
              onClick={() => setFilterRole('all')}
              className={`px-2 py-0.5 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
                filterRole === 'all' ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              All Staff
            </button>
            <button
              onClick={() => setFilterRole('safety_officer')}
              className={`px-2 py-0.5 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
                filterRole === 'safety_officer' ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              Officers
            </button>
            <button
              onClick={() => setFilterRole('mental_health_professional')}
              className={`px-2 py-0.5 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
                filterRole === 'mental_health_professional' ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              Counselors
            </button>
            <button
              onClick={() => setFilterRole('intake_staff')}
              className={`px-2 py-0.5 rounded-md font-semibold shrink-0 transition-colors cursor-pointer ${
                filterRole === 'intake_staff' ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              Intake
            </button>
          </div>
        </div>

        {/* Channels & Staff List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/40 p-2 space-y-1">
          {/* Section: Operational Team Channels */}
          <div className="pb-1 px-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
            <span>Team Channels & Rooms</span>
            <Hash className="w-3 h-3 text-slate-500" />
          </div>

          {PREDEFINED_CHANNELS.map((ch) => {
            const isSelected = selectedRecipientId === ch.id;
            const activity = lastMessageMap.get(ch.id);

            return (
              <button
                key={ch.id}
                onClick={() => setSelectedRecipientId(ch.id)}
                className={`w-full text-left p-2.5 rounded-2xl flex items-start gap-3 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/15 border border-amber-500/40 text-white shadow-md'
                    : 'hover:bg-slate-900/60 text-slate-300 border border-transparent'
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                  {getChannelIcon(ch.iconType)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-white truncate">{ch.name}</span>
                    <span className="text-[9px] text-amber-400/90 font-mono shrink-0">{ch.badge}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    {activity?.lastText || ch.description}
                  </p>
                </div>
              </button>
            );
          })}

          {/* Section: 1-on-1 Direct Staff Messages */}
          <div className="pt-3 pb-1 px-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">
            <span>Direct Messages ({otherUsers.length})</span>
            <Users className="w-3 h-3 text-slate-500" />
          </div>

          {otherUsers.map((user) => {
            const isSelected = selectedRecipientId === user.id || selectedRecipientId === user.username;
            const userActivity = lastMessageMap.get(user.id) || lastMessageMap.get(user.username);

            return (
              <button
                key={user.id}
                onClick={() => setSelectedRecipientId(user.id)}
                className={`w-full text-left p-2.5 rounded-2xl flex items-start gap-3 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-slate-800 border border-slate-700 text-white shadow-md'
                    : 'hover:bg-slate-900/60 text-slate-300 border border-transparent'
                }`}
              >
                <div className="relative shrink-0 mt-0.5">
                  <div className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-bold text-amber-300 uppercase">
                    {user.fullName.slice(0, 2)}
                  </div>
                  <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-950 ${
                    user.isActive ? 'bg-emerald-400' : 'bg-slate-500'
                  }`} />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-xs text-white truncate">{user.fullName}</span>
                    <span className="text-[9px] text-slate-500 font-mono shrink-0">@{user.username}</span>
                  </div>

                  <div className="flex items-center gap-1.5 mt-0.5">
                    {getRoleBadge(user.role)}
                    <span className="text-[10px] text-slate-500 truncate">{user.department}</span>
                  </div>

                  {userActivity && (
                    <p className="text-[11px] text-slate-400 truncate mt-1 italic">
                      "{userActivity.lastText}"
                    </p>
                  )}
                </div>
              </button>
            );
          })}

          {otherUsers.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              No matching personnel found for current filter.
            </div>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: Active Conversation & Messaging Stream */}
      <div className="flex-1 flex flex-col bg-slate-900/50">
        {/* Thread Header */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {selectedChannel ? (
              <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                {getChannelIcon(selectedChannel.iconType)}
              </div>
            ) : (
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 font-bold shrink-0">
                {selectedRecipient?.fullName.slice(0, 2).toUpperCase() || 'DM'}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {selectedChannel ? selectedChannel.name : selectedRecipient?.fullName || 'Direct Message'}
                </h3>
                {selectedRecipient && getRoleBadge(selectedRecipient.role)}
                {selectedChannel && (
                  <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-800 text-amber-400 border border-slate-700">
                    {selectedChannel.badge}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {selectedChannel
                  ? selectedChannel.description
                  : `@${selectedRecipient?.username} • ${selectedRecipient?.department || 'Campus Safety'}`}
              </p>
            </div>
          </div>

          {/* Quick Chat Search & Encryption Badge */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative hidden sm:block">
              <Search className="w-3 h-3 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInChat}
                onChange={(e) => setSearchInChat(e.target.value)}
                placeholder="Search in chat..."
                className="w-36 pl-7 pr-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-white text-[11px] placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              {searchInChat && (
                <button
                  onClick={() => setSearchInChat('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-[10px] text-emerald-400 font-mono">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden md:inline">TLS / AES-256</span>
            </span>
          </div>
        </div>

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {selectedChannel && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5 mb-2">
              <Radio className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>Operational Room Notice:</strong> {selectedChannel.description}. Messages sent here are synchronized instantly across all authorized campus personnel.
              </div>
            </div>
          )}

          {conversationMessages.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
              <MessageSquare className="w-8 h-8 text-slate-600 mb-1" />
              <p className="text-sm font-semibold text-slate-400">
                {searchInChat ? 'No messages matched your search query.' : 'No messages in this conversation yet.'}
              </p>
              <p className="text-xs max-w-sm text-slate-500">
                {searchInChat
                  ? 'Try clearing the search filter above to see all messages.'
                  : 'Start the conversation by typing your inquiry, briefing, or case coordination note below.'}
              </p>
            </div>
          ) : (
            conversationMessages.map((msg) => {
              const isMine =
                msg.senderId === currentUser.id ||
                msg.senderUsername.toLowerCase() === currentUser.username.toLowerCase();

              const isUrgent = msg.priority === 'urgent' || msg.priority === 'safety_alert';
              const canDelete = isMine || currentUser.role === 'super_admin';

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col group ${isMine ? 'items-end' : 'items-start'} space-y-1`}
                >
                  <div className="flex items-center gap-2 text-[10px] text-slate-400 px-1">
                    <span className="font-bold text-slate-300">{msg.senderFullName}</span>
                    <span className="font-mono text-slate-500">@{msg.senderUsername}</span>
                    {msg.senderRole && getRoleBadge(msg.senderRole)}
                    <span>•</span>
                    <span>
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(msg.id)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-rose-400 transition-opacity cursor-pointer ml-1"
                        title="Delete message"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div
                    className={`p-3.5 rounded-2xl text-xs max-w-[85%] sm:max-w-[75%] space-y-1.5 shadow-md ${
                      isMine
                        ? 'bg-amber-500 text-slate-950 font-medium rounded-br-xs'
                        : isUrgent
                        ? 'bg-rose-950/70 border border-rose-500/50 text-rose-100 rounded-bl-xs'
                        : 'bg-slate-800 text-slate-100 border border-slate-700 rounded-bl-xs'
                    }`}
                  >
                    {isUrgent && (
                      <div className="flex items-center gap-1 font-bold text-[10px] uppercase tracking-wider text-rose-300 pb-1 border-b border-rose-500/30">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        <span>{msg.priority === 'safety_alert' ? 'High Safety Alert' : 'Urgent Priority'}</span>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Error notice if send fails */}
        {errorNotice && (
          <div className="px-4 py-2 bg-rose-500/10 border-t border-rose-500/30 text-rose-300 text-xs flex items-center justify-between">
            <span>{errorNotice}</span>
            <button onClick={() => setErrorNotice(null)} className="text-slate-400 hover:text-white">✕</button>
          </div>
        )}

        {/* Case Reference Quick Picker Dropdown */}
        {showCasePicker && (
          <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>Reference Active Incident Case:</span>
              </span>
              <button
                type="button"
                onClick={() => setShowCasePicker(false)}
                className="text-slate-400 hover:text-white text-xs"
              >
                ✕ Close
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {incidents && incidents.length > 0 ? (
                incidents.slice(0, 10).map((inc) => (
                  <button
                    key={inc.id || inc.trackingCode}
                    type="button"
                    onClick={() => handleInsertCaseRef(inc.trackingCode)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-amber-400 text-white text-[11px] font-mono transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>#{inc.trackingCode}</span>
                    <span className="text-[9px] text-slate-400 capitalize">({inc.category})</span>
                  </button>
                ))
              ) : (
                <span className="text-xs text-slate-500">No active cases to reference.</span>
              )}
            </div>
          </div>
        )}

        {/* Message Composition Input Bar */}
        <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-800 bg-slate-950 space-y-2">
          {/* Priority selector & Quick Tools */}
          <div className="flex items-center justify-between text-[11px] gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-slate-400 text-xs font-semibold">Priority:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPriorityInput('normal')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                    priorityInput === 'normal'
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-white'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  onClick={() => setPriorityInput('urgent')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                    priorityInput === 'urgent'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-900 text-slate-400 hover:text-amber-400'
                  }`}
                >
                  ⚡ Urgent
                </button>
                <button
                  type="button"
                  onClick={() => setPriorityInput('safety_alert')}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                    priorityInput === 'safety_alert'
                      ? 'bg-rose-600 text-white'
                      : 'bg-slate-900 text-slate-400 hover:text-rose-400'
                  }`}
                >
                  🚨 Safety Alert
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {incidents && incidents.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCasePicker(!showCasePicker)}
                  className="px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-amber-400 text-[10px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Tag className="w-3 h-3 text-amber-400" />
                  <span>Tag Case Code</span>
                </button>
              )}

              <span className="text-[10px] text-slate-500 hidden sm:inline">
                {selectedChannel
                  ? `Posting to ${selectedChannel.name}`
                  : `Messaging @${selectedRecipient?.username}`}
              </span>
            </div>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage(e);
                }
              }}
              placeholder={
                selectedChannel
                  ? `Write a message to ${selectedChannel.name}... (Press Enter to send)`
                  : `Type a direct message to ${selectedRecipient?.fullName || 'user'}... (Press Enter to send)`
              }
              className="flex-1 px-3.5 py-2.5 rounded-2xl bg-slate-900 border border-slate-800 text-white text-xs placeholder-slate-500 focus:outline-none focus:border-amber-400 resize-none font-medium"
            />

            <button
              type="submit"
              disabled={sending || !messageInput.trim()}
              className="px-4 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 disabled:opacity-50 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-amber-500/20 transition-all cursor-pointer shrink-0"
              title="Send Message"
            >
              {sending ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
