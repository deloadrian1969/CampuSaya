import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  ClipboardList, 
  Search, 
  Lock, 
  CheckCircle2, 
  Clock, 
  UserCheck, 
  Send, 
  ShieldAlert, 
  FileText, 
  KeyRound, 
  ChevronRight,
  Eye,
  RefreshCw,
  AlertCircle,
  Paperclip,
  Image as ImageIcon,
  Film,
  Download,
  Trash2,
  Radio,
  Play,
  HeartHandshake,
  Star,
  HelpCircle,
  ShieldCheck
} from 'lucide-react';
import { CaseStatus, IncidentReport, CaseMessageAttachment, formatCategoryLabel } from '../types/safeline';
import { cleanDeduplicateCaseMessages } from '../utils/caseMessages';
import { validateAndScanClientFile } from '../fileSecurity';
import { EmergencySafetyNotice } from './EmergencySafetyNotice';

// Secure case verification via Express PostgreSQL backend
async function verifyCaseSecurely(code: string, pinInput: string) {
  const normCode = code.trim().toUpperCase();
  const trimmedPin = pinInput.trim();

  const res = await fetch(`/api/incidents/${encodeURIComponent(normCode)}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: trimmedPin }),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new Error(json?.error || 'Unable to verify case tracking code and Access PIN.');
  }

  return json;
}

interface CheckCaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  presetCode?: string;
  presetPin?: string;
}

export const CheckCaseModal: React.FC<CheckCaseModalProps> = ({
  isOpen,
  onClose,
  presetCode = '',
  presetPin = '',
}) => {
  const [trackingCode, setTrackingCode] = useState(presetCode);
  const [pin, setPin] = useState(presetPin);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caseData, setCaseData] = useState<any | null>(null);
  
  // Two-way messaging
  const [replyMessage, setReplyMessage] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [showCipherProof, setShowCipherProof] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<CaseMessageAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isReadingAttachment, setIsReadingAttachment] = useState(false);
  const [isRefreshingMessages, setIsRefreshingMessages] = useState(false);
  const [activeMediaPreview, setActiveMediaPreview] = useState<CaseMessageAttachment | null>(null);

  // Case Resolution & Satisfaction State
  const [satisfactionRating, setSatisfactionRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [isEditingRating, setIsEditingRating] = useState<boolean>(false);
  const [showSatisfactionCard, setShowSatisfactionCard] = useState<boolean>(false);
  const [clientFeedback, setClientFeedback] = useState<string>('');
  const [needMoreHelpReason, setNeedMoreHelpReason] = useState<string>('');
  const [showNeedMoreHelpForm, setShowNeedMoreHelpForm] = useState<string | null>(null);
  const [submittingResolution, setSubmittingResolution] = useState<boolean>(false);
  const [resolutionNotice, setResolutionNotice] = useState<string | null>(null);

  // Sync existing resolution details if case is already rated
  useEffect(() => {
    if (caseData?.resolutionDetails) {
      const savedScore = caseData.resolutionDetails.clientSatisfactionRating || caseData.resolutionDetails.rating;
      if (typeof savedScore === 'number' && savedScore >= 1 && savedScore <= 5) {
        setSatisfactionRating(savedScore);
      }
      if (caseData.resolutionDetails.feedback) {
        setClientFeedback(caseData.resolutionDetails.feedback);
      }
    }
  }, [caseData]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB limit (high-resolution screenshots & photos)
  const MAX_ATTACHMENTS = 4;

  const handleDownloadCaseEvidence = async (file: any, index?: number) => {
    const url = file.dataUrl;
    if (url) {
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'evidence_file';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    if (caseData?.trackingCode && typeof index === 'number') {
      try {
        const res = await fetch(`/api/incidents/${encodeURIComponent(caseData.trackingCode)}/evidence/${index}`, {
          headers: { 'X-Case-PIN': pin },
        });
        if (res.ok) {
          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = file.name || 'evidence_file';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
          return;
        }
      } catch {}
    }

    alert('Unable to retrieve file payload.');
  };

  useEffect(() => {
    if (presetCode) setTrackingCode(presetCode);
    if (presetPin) setPin(presetPin);
    if (presetCode && presetPin && isOpen) {
      verifyCase(presetCode, presetPin);
    }
  }, [presetCode, presetPin, isOpen]);

  // Fetch latest messages from PostgreSQL backend
  const fetchLatestMessages = async (silent = true) => {
    if (!caseData?.trackingCode) return;
    if (!silent) setIsRefreshingMessages(true);
    try {
      const res = await fetch(`/api/incidents/${caseData.trackingCode}/messages`, {
        headers: { 'X-Case-PIN': pin }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.messages && Array.isArray(data.messages)) {
          setCaseData((prev: any) => {
            if (!prev) return prev;
            const prevIds = (prev.messages || []).map((m: any) => m.id).join(',');
            const newIds = data.messages.map((m: any) => m.id).join(',');
            if (prevIds === newIds && prev.messages.length === data.messages.length) {
              return prev;
            }
            return { ...prev, messages: cleanDeduplicateCaseMessages(data.messages) };
          });
        }
      }
    } catch (err) {
      console.warn('Silent messages fetch notice:', err);
    } finally {
      if (!silent) setIsRefreshingMessages(false);
    }
  };

  // Real-time automatic updates via periodic API polling
  useEffect(() => {
    if (!caseData?.id || !caseData?.trackingCode || !isOpen) return;

    const intervalId = setInterval(() => {
      fetchLatestMessages(true);
    }, 5000);

    return () => {
      clearInterval(intervalId);
    };
  }, [caseData?.id, caseData?.trackingCode, isOpen]);

  // Auto-scroll to bottom of messages when new messages arrive
  useEffect(() => {
    if (caseData?.messages?.length) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [caseData?.messages?.length]);

  if (!isOpen) return null;

  const verifyCase = async (codeToVerify?: string, pinToVerify?: string) => {
    const code = (codeToVerify || trackingCode).trim();
    const secretPin = (pinToVerify || pin).trim();

    if (!code || !secretPin) {
      setError('Please enter both your Tracking Code and 6-digit PIN.');
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const verifiedData = await verifyCaseSecurely(code, secretPin);
      setCaseData(verifiedData);
    } catch (err: any) {
      setError(err.message || 'Unable to decrypt case details.');
      setCaseData(null);
    } finally {
      setLoading(false);
    }
  };

  // Attachment handler for images and videos with 15MB limit and security scan
  const handleAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    setAttachmentError(null);

    if (pendingAttachments.length + files.length > MAX_ATTACHMENTS) {
      setAttachmentError(`You can attach up to ${MAX_ATTACHMENTS} media files per message.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsReadingAttachment(true);
    const newAttachments: CaseMessageAttachment[] = [];

    for (const file of files) {
      const scanResult = await validateAndScanClientFile(file);
      if (!scanResult.valid || !scanResult.sanitizedFile) {
        setAttachmentError(scanResult.error || `File "${file.name}" failed security verification.`);
        setIsReadingAttachment(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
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

    setPendingAttachments((prev) => [...prev, ...newAttachments]);
    setIsReadingAttachment(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removePendingAttachment = (index: number) => {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const downloadAttachmentFile = (file: { name: string; dataUrl?: string; type?: string }) => {
    if (!file.dataUrl) return;
    try {
      if (file.dataUrl.includes(';base64,')) {
        const parts = file.dataUrl.split(';base64,');
        const mime = parts[0].replace('data:', '') || file.type || 'application/octet-stream';
        const bin = atob(parts[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name || 'attachment';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const a = document.createElement('a');
        a.href = file.dataUrl;
        a.download = file.name || 'attachment';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
    } catch (err) {
      console.error('Download error:', err);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!replyMessage.trim() && pendingAttachments.length === 0) || !caseData) return;

    setSendingReply(true);
    setAttachmentError(null);
    try {
      const clientMsgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const clientTimestamp = new Date().toISOString();

      const res = await fetch(`/api/incidents/${caseData.trackingCode}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: clientMsgId,
          timestamp: clientTimestamp,
          pin,
          sender: 'student',
          senderName: 'Student (Verified)',
          message: replyMessage.trim(),
          attachments: pendingAttachments,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to send reply.');
      }

      const sentMsg = data?.message || {
        id: clientMsgId,
        sender: 'student',
        senderName: 'Student (Verified)',
        message: replyMessage.trim(),
        attachments: pendingAttachments,
        timestamp: clientTimestamp,
        encrypted: true,
      };

      setCaseData((prev: any) => ({
        ...prev,
        messages: cleanDeduplicateCaseMessages([...(prev?.messages || []), sentMsg]),
      }));
      setReplyMessage('');
      setPendingAttachments([]);
    } catch (err: any) {
      console.error('Error sending message:', err);
      setAttachmentError(err?.message || 'Network error sending message.');
    } finally {
      setSendingReply(false);
    }
  };

  // Student confirms resolution or requests further assistance
  const handleClientResolution = async (confirmed: boolean, messageId?: string) => {
    if (!caseData?.trackingCode || !pin) return;
    setSubmittingResolution(true);
    try {
      const res = await fetch(`/api/incidents/${caseData.trackingCode}/client-resolution`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin,
          confirmed,
          rating: satisfactionRating,
          feedback: clientFeedback.trim(),
          reason: needMoreHelpReason.trim(),
          messageId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Unable to submit case resolution.');
      }

      const newStatus: CaseStatus = (data?.status as CaseStatus) || (confirmed ? 'resolved' : 'investigating');
      const actionMsg = data?.message || {
        id: 'msg_' + Date.now() + (confirmed ? '_res_conf' : '_res_more_help'),
        sender: 'student',
        senderName: 'Student (Client Confirmation)',
        message: confirmed
          ? `✅ CLIENT CONFIRMED RESOLUTION:\nStudent rated resolution: ${satisfactionRating} / 5 Stars ⭐\n${clientFeedback.trim() ? `Feedback: "${clientFeedback.trim()}"` : 'Case confirmed closed.'}`
          : `⚠️ CLIENT REQUESTED FURTHER ASSISTANCE:\nReason: "${needMoreHelpReason.trim()}"\nCase returned to counselor / officer attention.`,
        timestamp: new Date().toISOString(),
        messageType: 'resolution_response',
        resolutionData: {
          status: confirmed ? 'confirmed_satisfied' : 'needs_assistance',
          rating: satisfactionRating,
          feedback: clientFeedback.trim(),
          reason: needMoreHelpReason.trim(),
          resolvedAt: new Date().toISOString(),
        },
      };

      const resolutionDetails =
        data?.resolutionDetails ||
        (confirmed
          ? {
              resolvedAt: new Date().toISOString(),
              confirmedByClient: true,
              rating: satisfactionRating,
              clientSatisfactionRating: satisfactionRating,
              feedback: clientFeedback.trim(),
            }
          : undefined);

      const updatedMessages = (caseData.messages || []).map((msg: any) => {
        if (msg.id === messageId || msg.messageType === 'resolution_request') {
          return {
            ...msg,
            resolutionData: {
              ...(msg.resolutionData || {}),
              status: confirmed ? 'confirmed_satisfied' : 'needs_assistance',
              rating: satisfactionRating,
              feedback: clientFeedback.trim(),
              reason: needMoreHelpReason.trim(),
              resolvedAt: new Date().toISOString(),
            },
          };
        }
        return msg;
      });
      updatedMessages.push(actionMsg);

      const updatedCase = {
        ...caseData,
        status: newStatus,
        ...(resolutionDetails ? { resolutionDetails } : {}),
        messages: cleanDeduplicateCaseMessages(updatedMessages),
        updatedAt: new Date().toISOString(),
      };
      setCaseData(updatedCase);

      if (confirmed) {
        setResolutionNotice('Thank you! You have confirmed this case as Resolved and submitted your satisfaction rating.');
        setShowNeedMoreHelpForm(null);
        setIsEditingRating(false);
        setShowSatisfactionCard(true);
      } else {
        setResolutionNotice('Your request for additional assistance has been sent to your counselor/officer.');
        setShowNeedMoreHelpForm(null);
        setNeedMoreHelpReason('');
      }
    } catch (err: any) {
      alert(`Error updating resolution status: ${err.message}`);
    } finally {
      setSubmittingResolution(false);
    }
  };

  const steps: Array<{ key: CaseStatus; label: string }> = [
    { key: 'submitted', label: '1. Submitted' },
    { key: 'in_triage', label: '2. Intake Triage' },
    { key: 'counselor_assigned', label: '3. Counselor Assigned' },
    { key: 'investigating', label: '4. Action In Progress' },
    { key: 'resolved', label: '5. Resolved' },
  ];

  const getStepIndex = (status: string) => {
    switch (status) {
      case 'submitted': return 0;
      case 'in_triage': return 1;
      case 'counselor_assigned': return 2;
      case 'investigating':
      case 'action_taken': return 3;
      case 'resolved': return 4;
      default: return 0;
    }
  };

  const currentStepIdx = caseData ? getStepIndex(caseData.status) : 0;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-16 flex justify-center items-start min-h-screen">
      <div className="relative w-full max-w-3xl bg-white border-2 border-sky-100 rounded-3xl shadow-2xl shadow-sky-950/10 overflow-hidden my-2 sm:my-4 transition-all text-slate-800">
        
        {/* Soft cheerful background ambient blurs */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between px-6 py-5 border-b border-sky-100 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center text-xl shrink-0 shadow-inner">
              📋
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                Check My Case Status
                <span className="text-[10px] uppercase font-extrabold px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30">
                  Two-Way Encrypted
                </span>
              </h2>
              <p className="text-xs text-sky-100 font-medium">
                Track investigation progress, counselor notes, and exchange private messages
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Case Tracking modal"
            title="Close Case Tracking"
            className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/35 active:scale-95 text-white flex items-center justify-center transition-all shadow-xs cursor-pointer border border-white/30 hover:scale-105"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="relative z-10 p-6 bg-gradient-to-b from-sky-50/40 via-white to-amber-50/20">
          
          {/* Emergency Safety Notice */}
          <EmergencySafetyNotice variant="compact" className="mb-6" />

          {/* Lookup Form */}
          <div className="p-5 rounded-3xl bg-white border-2 border-sky-100 shadow-xs mb-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Case Tracking Code <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={trackingCode}
                  onChange={(e) => setTrackingCode(e.target.value.toUpperCase())}
                  placeholder="e.g. CS-4819-B4"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono text-sm placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 shadow-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Secret Access PIN (6 Digits) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 123456"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 font-mono text-sm placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 shadow-xs"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-600 font-medium flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-blue-600" />
                <span>Decrypted in real-time with AES-256-GCM authenticated cipher.</span>
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all border border-slate-200 cursor-pointer shadow-xs"
                  title="Close modal"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Close</span>
                </button>
                <button
                  type="button"
                  onClick={() => verifyCase()}
                  disabled={loading}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-sky-600 hover:from-blue-700 hover:to-sky-700 text-white text-xs font-bold transition-all shadow-md shadow-blue-600/20 hover:scale-[1.02] cursor-pointer"
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Decrypting Case...</span>
                    </>
                  ) : (
                    <>
                      <Search className="w-3.5 h-3.5" />
                      <span>Lookup & Decrypt Case</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-3 mb-6 shadow-xs">
              <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* DECRYPTED CASE VIEW */}
          {caseData && (
            <div className="space-y-6">
              
              {/* Status Header */}
              <div className="p-5 rounded-3xl bg-white border-2 border-sky-100 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">
                      Tracking Code
                    </span>
                    <h3 className="text-2xl font-mono font-black text-blue-700">
                      {caseData.trackingCode}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-sky-50 text-blue-800 border border-sky-200">
                      {formatCategoryLabel(caseData.category)}
                    </span>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                      caseData.severity === 'critical' ? 'bg-rose-50 text-rose-800 border border-rose-200' :
                      caseData.severity === 'high' ? 'bg-amber-50 text-amber-800 border border-amber-200' :
                      'bg-sky-50 text-sky-800 border border-sky-200'
                    }`}>
                      {caseData.severity} Priority
                    </span>
                  </div>
                </div>

                {/* Progress Stepper */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-center">
                    {steps.map((s, idx) => {
                      const isComplete = idx <= currentStepIdx;
                      const isCurrent = idx === currentStepIdx;
                      return (
                        <div
                          key={s.key}
                          className={`p-2 rounded-xl border text-[11px] font-bold transition-all ${
                            isCurrent
                              ? 'bg-amber-50 border-2 border-amber-500 text-amber-950 shadow-xs ring-1 ring-amber-500/30'
                              : isComplete
                              ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                              : 'bg-slate-50 border-slate-200 text-slate-400'
                          }`}
                        >
                          <div className="truncate">{s.label}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Assigned Officer & Triage Notes */}
                <div className="mt-4 pt-3 border-t border-sky-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-600" />
                    <span className="text-slate-600">
                      Assigned Staff: <strong className="text-slate-900 font-bold">{caseData.assignedOfficer || 'Intake Triage Team (Awaiting Staff Assignment)'}</strong>
                    </span>
                  </div>
                  <span className="text-slate-500 text-[11px]">
                    Last updated: {new Date(caseData.updatedAt || caseData.createdAt).toLocaleString()}
                  </span>
                </div>

                {caseData.triageNotes && (
                  <div className="mt-3 p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200 text-xs text-amber-950">
                    <strong className="text-amber-900 font-bold block mb-1">Counselor Triage Notes:</strong>
                    {caseData.triageNotes}
                  </div>
                )}

                {/* Case Resolution Status & Quick Rating Summary Bar */}
                {(caseData.status === 'resolved' || caseData.status === 'action_taken' || caseData.status === 'pending_client_confirmation' || caseData.resolutionDetails) && (
                  <div className="mt-3 p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-center gap-2 font-bold text-amber-950">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-500 shrink-0" />
                      <span>
                        {(caseData.resolutionDetails?.clientSatisfactionRating || caseData.resolutionDetails?.rating)
                          ? `Satisfaction Rating: ${'★'.repeat(caseData.resolutionDetails.clientSatisfactionRating || caseData.resolutionDetails.rating)} (${caseData.resolutionDetails.clientSatisfactionRating || caseData.resolutionDetails.rating}/5 Stars)`
                          : caseData.status === 'pending_client_confirmation'
                          ? 'Action Taken: Counselor Proposed Resolution — Awaiting Student Review & Star Rating'
                          : 'Case Addressed: Student Satisfaction Survey Available'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSatisfactionCard(true);
                        const el = document.getElementById('student-satisfaction-card');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="px-3 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-[11px] shadow-xs transition-colors self-start sm:self-auto cursor-pointer"
                    >
                      {(caseData.resolutionDetails?.clientSatisfactionRating || caseData.resolutionDetails?.rating) ? 'View Review' : '⭐ Rate Experience'}
                    </button>
                  </div>
                )}
              </div>

              {/* Decrypted Narrative & Details */}
              <div className="p-5 rounded-3xl bg-white border-2 border-sky-100 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Decrypted Case Narrative
                  </h4>
                  <button
                    onClick={() => setShowCipherProof(!showCipherProof)}
                    className="text-[11px] text-blue-700 hover:text-blue-800 flex items-center gap-1 font-semibold"
                  >
                    <Lock className="w-3 h-3" />
                    <span>{showCipherProof ? 'Hide Raw Cipher' : 'View Raw AES-GCM Cipher'}</span>
                  </button>
                </div>

                {showCipherProof && caseData.cipherPreview && (
                  <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-[10px] font-mono text-emerald-400 space-y-1 overflow-x-auto shadow-inner">
                    <div>[CIPHERTEXT]: {caseData.cipherPreview.ciphertextSample}</div>
                    <div>[IV NONCE]: {caseData.cipherPreview.iv} (96 bits)</div>
                    <div>[AUTH TAG]: {caseData.cipherPreview.authTag} (128 bits authenticated)</div>
                  </div>
                )}

                <p className="text-xs text-slate-800 leading-relaxed bg-sky-50/50 p-4 rounded-2xl border border-sky-100">
                  {caseData.decryptedData.description}
                </p>

                {caseData.decryptedData.involvedParties && (
                  <div className="text-xs text-slate-700">
                    <span className="text-slate-500 font-bold">Reported Handles/Parties: </span>
                    <span className="font-mono text-blue-800 font-semibold">{caseData.decryptedData.involvedParties}</span>
                  </div>
                )}

                {caseData.decryptedData.evidenceFiles && caseData.decryptedData.evidenceFiles.length > 0 && (
                  <div className="text-xs text-slate-700 pt-1">
                    <span className="text-slate-500 font-bold block mb-1.5">Attached Evidence Files:</span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {caseData.decryptedData.evidenceFiles.map((file: any, i: number) => (
                        <div key={i} className="p-2 rounded-xl bg-white border border-sky-200 text-[11px] text-slate-700 flex items-center justify-between gap-2 shadow-xs">
                          <div className="flex items-center gap-2 overflow-hidden">
                            {(file.thumbnailUrl || file.dataUrl) && file.type?.startsWith('image/') ? (
                              <img
                                src={file.thumbnailUrl || file.dataUrl}
                                alt={file.name}
                                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-sky-100 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4 text-blue-600" />
                              </div>
                            )}
                            <div className="truncate">
                              <span className="truncate block font-semibold text-slate-800">{file.name}</span>
                              <span className="text-[10px] text-slate-400">{file.size}</span>
                            </div>
                          </div>
                          {(file.dataUrl || file.isSubcollectionStored) && (
                            <button
                              type="button"
                              onClick={() => handleDownloadCaseEvidence(file)}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold shrink-0 flex items-center gap-1 border border-blue-200 transition-colors"
                              title="Download attached file"
                            >
                              <span>Download</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Two-Way Encrypted Messaging with Real-Time Live Sync & Media Attachments */}
              <div className="p-5 rounded-3xl bg-white border-2 border-sky-100 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-sky-100 gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-blue-600" />
                      <span>Two-Way Encrypted Communications</span>
                    </h4>
                    {/* Live Sync Real-Time Indicator */}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-700 text-[10px] font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      <span>Live Sync</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fetchLatestMessages(false)}
                      disabled={isRefreshingMessages}
                      className="text-[11px] text-blue-700 hover:text-blue-800 flex items-center gap-1 font-semibold px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors"
                      title="Force refresh messages"
                    >
                      <RefreshCw className={`w-3 h-3 ${isRefreshingMessages ? 'animate-spin' : ''}`} />
                      <span>{isRefreshingMessages ? 'Updating...' : 'Refresh'}</span>
                    </button>
                    <span className="text-[10px] text-slate-400 hidden sm:inline">
                      Auto-updates in real-time
                    </span>
                  </div>
                </div>

                {/* Resolution Confirmation Notice */}
                {resolutionNotice && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-medium">{resolutionNotice}</span>
                    </div>
                    <button type="button" onClick={() => setResolutionNotice(null)} className="text-emerald-700 hover:text-emerald-950 text-xs font-bold p-1">✕</button>
                  </div>
                )}

                {/* Messages Thread */}
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1 p-3 bg-slate-50/70 rounded-2xl border border-slate-100">
                  {(!caseData.messages || caseData.messages.length === 0) ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No follow-up messages yet. You can send confidential updates, photos, or videos to your assigned counselor below.
                    </div>
                  ) : (
                    cleanDeduplicateCaseMessages(caseData.messages).map((m: any) => {
                      const isStudent = m.sender === 'student';
                      const isSystem = m.sender === 'system';

                      if (isSystem) {
                        return (
                          <div key={m.id} className="text-center my-2">
                            <span className="inline-block px-3 py-1 rounded-full bg-white border border-slate-200 text-[10px] text-slate-600 shadow-xs">
                              🛡️ {m.message} • {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        );
                      }

                      // Dedicated Interactive Case Resolution Request Card for Client
                      if (m.messageType === 'resolution_request' || m.resolutionRequested || m.resolutionData || m.id?.includes('res_req')) {
                        const isAlreadyResolved = caseData.status === 'resolved' || m.resolutionData?.status === 'confirmed_satisfied';
                        const isNeedsHelp = m.resolutionData?.status === 'needs_assistance';

                        return (
                          <div key={m.id} className="w-full my-3 p-4 sm:p-5 rounded-3xl bg-gradient-to-br from-amber-500/10 via-white to-emerald-500/10 border-2 border-amber-300 shadow-sm space-y-3">
                            <div className="flex items-center justify-between pb-2 border-b border-amber-200">
                              <div className="flex items-center gap-2">
                                <span className="p-1.5 rounded-xl bg-amber-500 text-white font-bold shrink-0">
                                  <HeartHandshake className="w-4 h-4" />
                                </span>
                                <div>
                                  <h5 className="font-bold text-slate-800 text-xs sm:text-sm">
                                    Case Mitigation & Satisfaction Inquiry
                                  </h5>
                                  <span className="text-[10px] text-slate-500">
                                    From {m.senderName || 'Your Assigned Officer / Counselor'}
                                  </span>
                                </div>
                              </div>
                              <span className="text-[10px] text-slate-400">
                                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>

                            <p className="text-xs text-slate-700 leading-relaxed bg-white/80 p-3 rounded-2xl border border-amber-100">
                              {m.message}
                            </p>

                            {m.resolutionData?.mitigationSummary && (
                              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
                                <span className="font-bold text-amber-900">Action & Mitigation Taken: </span>
                                {m.resolutionData.mitigationSummary}
                              </div>
                            )}

                            {isAlreadyResolved ? (
                              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 text-emerald-800 font-bold">
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                  <span>You confirmed this case as Resolved!</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-amber-600 font-bold text-xs">
                                  <span className="text-slate-600 font-semibold">Satisfaction:</span>
                                  <div className="flex items-center">
                                    {[1, 2, 3, 4, 5].map((s) => (
                                      <Star
                                        key={s}
                                        className={`w-3.5 h-3.5 ${
                                          s <= (m.resolutionData?.rating || caseData.resolutionDetails?.clientSatisfactionRating || 5)
                                            ? 'fill-amber-400 text-amber-500'
                                            : 'fill-slate-100 text-slate-300'
                                        }`}
                                      />
                                    ))}
                                  </div>
                                  <span className="font-extrabold text-amber-800">
                                    ({m.resolutionData?.rating || caseData.resolutionDetails?.clientSatisfactionRating || 5}/5)
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-3 pt-1">
                                {/* 1-5 Star Satisfaction Rating */}
                                <div className="space-y-1.5 p-3 rounded-2xl bg-white border border-amber-200 shadow-xs">
                                  <label className="block text-xs font-bold text-slate-800">
                                    How satisfied are you with the solution and assistance provided?
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    {[1, 2, 3, 4, 5].map((star) => (
                                      <button
                                        type="button"
                                        key={star}
                                        onClick={() => setSatisfactionRating(star)}
                                        className="p-1 transition-transform hover:scale-125 focus:outline-none cursor-pointer"
                                        title={`${star} Star${star > 1 ? 's' : ''}`}
                                      >
                                        <Star
                                          className={`w-6 h-6 sm:w-7 sm:h-7 ${
                                            star <= satisfactionRating
                                              ? 'fill-amber-400 text-amber-500 drop-shadow-xs'
                                              : 'fill-slate-100 text-slate-300'
                                          }`}
                                        />
                                      </button>
                                    ))}
                                    <span className="text-xs font-bold text-amber-900 ml-2">
                                      {satisfactionRating === 5 ? 'Very Satisfied (Excellent)' :
                                       satisfactionRating === 4 ? 'Satisfied (Good)' :
                                       satisfactionRating === 3 ? 'Neutral' :
                                       satisfactionRating === 2 ? 'Needs Improvement' : 'Unsatisfied'}
                                    </span>
                                  </div>
                                </div>

                                {/* Optional Feedback */}
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Your comments or feedback (Optional):
                                  </label>
                                  <input
                                    type="text"
                                    value={clientFeedback}
                                    onChange={(e) => setClientFeedback(e.target.value)}
                                    placeholder="e.g. Thank you for the counseling and prompt action, I feel safe now."
                                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-white border border-amber-200 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-amber-400"
                                  />
                                </div>

                                {/* Need more help form toggle */}
                                {showNeedMoreHelpForm === m.id ? (
                                  <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 space-y-2">
                                    <label className="block text-xs font-bold text-rose-900">
                                      Please let your officer know what else you still need:
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={needMoreHelpReason}
                                      onChange={(e) => setNeedMoreHelpReason(e.target.value)}
                                      placeholder="e.g., The person created another account, or I still need additional counselor check-in."
                                      className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-rose-200 text-slate-800 focus:outline-none focus:border-rose-400"
                                    />
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={submittingResolution || !needMoreHelpReason.trim()}
                                        onClick={() => handleClientResolution(false, m.id)}
                                        className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                                      >
                                        <span>{submittingResolution ? 'Submitting...' : 'Submit Request for Further Assistance'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setShowNeedMoreHelpForm(null)}
                                        className="px-3 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                                    <button
                                      type="button"
                                      disabled={submittingResolution}
                                      onClick={() => handleClientResolution(true, m.id)}
                                      className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>{submittingResolution ? 'Confirming...' : 'Yes, I am Satisfied — Confirm Case Resolved'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={submittingResolution}
                                      onClick={() => setShowNeedMoreHelpForm(m.id)}
                                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 border border-slate-300 transition-colors cursor-pointer"
                                    >
                                      <HelpCircle className="w-4 h-4 text-slate-500" />
                                      <span>No, I still need more assistance</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      }

                      // Dedicated Case Resolution Response Card
                      if (m.messageType === 'resolution_response') {
                        const isSatisfied = m.resolutionData?.status === 'confirmed_satisfied';
                        return (
                          <div key={m.id} className={`w-full my-2.5 p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                            isSatisfied
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                              : 'bg-rose-50 border-rose-300 text-rose-950'
                          }`}>
                            <div className="flex items-center justify-between pb-1 border-b border-black/5">
                              <div className="flex items-center gap-1.5 font-bold">
                                {isSatisfied ? (
                                  <>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                    <span className="text-emerald-800">Case Confirmed Resolved by You</span>
                                  </>
                                ) : (
                                  <>
                                    <HelpCircle className="w-4 h-4 text-rose-600" />
                                    <span className="text-rose-800">You Requested Further Assistance</span>
                                  </>
                                )}
                              </div>
                              <span className="text-[10px] text-slate-500">
                                {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">{m.message}</p>
                            {m.resolutionData?.rating && isSatisfied && (
                              <div className="flex items-center gap-1 text-[11px] font-bold text-amber-800 pt-0.5">
                                <span>Satisfaction Rating:</span>
                                <span>{'⭐'.repeat(m.resolutionData.rating)}</span>
                                <span>({m.resolutionData.rating}/5 Stars)</span>
                              </div>
                            )}
                          </div>
                        );
                      }

                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col ${isStudent ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-1 text-[10px] text-slate-500 font-medium">
                            <span className="font-bold text-slate-700">
                              {m.senderName || (isStudent ? 'You (Student)' : 'Case Counselor')}
                            </span>
                            <span>•</span>
                            <span>{new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>

                          <div
                            className={`p-3.5 rounded-2xl text-xs max-w-[88%] leading-relaxed shadow-xs space-y-2 ${
                              isStudent
                                ? 'bg-gradient-to-r from-blue-600 to-sky-600 text-white rounded-br-xs'
                                : 'bg-white text-slate-800 border border-slate-200 rounded-bl-xs'
                            }`}
                          >
                            {m.message && (
                              <p className="whitespace-pre-wrap">{m.message}</p>
                            )}

                            {/* Render Attached Media (Images / Videos) */}
                            {m.attachments && m.attachments.length > 0 && (
                              <div className="pt-1.5 space-y-2">
                                <div className="grid grid-cols-1 gap-2">
                                  {m.attachments.map((att: CaseMessageAttachment, attIdx: number) => {
                                    const isVideo = att.isVideo || att.type?.startsWith('video/');
                                    const isImage = !isVideo && (att.type?.startsWith('image/') || att.dataUrl?.startsWith('data:image/'));

                                    return (
                                      <div
                                        key={attIdx}
                                        className={`rounded-xl overflow-hidden border p-2 ${
                                          isStudent 
                                            ? 'bg-blue-700/60 border-blue-400/40 text-white' 
                                            : 'bg-slate-50 border-slate-200 text-slate-800'
                                        }`}
                                      >
                                        {/* Video Player */}
                                        {isVideo && (
                                          <div className="space-y-1.5">
                                            {att.dataUrl ? (
                                              <video
                                                src={att.dataUrl}
                                                controls
                                                preload="metadata"
                                                className="w-full rounded-lg max-h-48 bg-black/90 shadow-inner"
                                              />
                                            ) : (
                                              <div className="p-3 bg-slate-900 rounded-lg flex items-center gap-2 text-white">
                                                <Film className="w-4 h-4 text-amber-400 shrink-0" />
                                                <span className="truncate text-[11px]">{att.name}</span>
                                              </div>
                                            )}
                                            <div className="flex items-center justify-between text-[10px]">
                                              <span className="flex items-center gap-1 font-semibold opacity-90">
                                                <Film className="w-3 h-3 text-amber-300" />
                                                <span>{att.name} ({att.size})</span>
                                              </span>
                                              {att.dataUrl && (
                                                <button
                                                  type="button"
                                                  onClick={() => downloadAttachmentFile(att)}
                                                  className={`px-2 py-0.5 rounded font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                                                    isStudent ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-blue-100 hover:bg-blue-200 text-blue-800'
                                                  }`}
                                                >
                                                  <Download className="w-3 h-3" />
                                                  <span>Download</span>
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        )}

                                        {/* Image Preview */}
                                        {isImage && (
                                          <div className="space-y-1.5">
                                            {att.dataUrl && (
                                              <div
                                                onClick={() => setActiveMediaPreview(att)}
                                                className="relative max-h-44 rounded-lg overflow-hidden bg-black/5 cursor-pointer group"
                                                title="Click to view full image"
                                              >
                                                <img
                                                  src={att.dataUrl}
                                                  alt={att.name}
                                                  className="w-full h-full object-cover max-h-44 group-hover:scale-105 transition-transform"
                                                />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-[11px] font-bold gap-1">
                                                  <Eye className="w-4 h-4" />
                                                  <span>View Full Size</span>
                                                </div>
                                              </div>
                                            )}
                                            <div className="flex items-center justify-between text-[10px]">
                                              <span className="flex items-center gap-1 font-semibold opacity-90 truncate max-w-[180px]">
                                                <ImageIcon className="w-3 h-3 text-amber-300 shrink-0" />
                                                <span className="truncate">{att.name} ({att.size})</span>
                                              </span>
                                              {att.dataUrl && (
                                                <button
                                                  type="button"
                                                  onClick={() => downloadAttachmentFile(att)}
                                                  className={`px-2 py-0.5 rounded font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                                                    isStudent ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-blue-100 hover:bg-blue-200 text-blue-800'
                                                  }`}
                                                >
                                                  <Download className="w-3 h-3" />
                                                  <span>Download</span>
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        )}

                                        {/* Generic Document/Other */}
                                        {!isVideo && !isImage && (
                                          <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <div className="flex items-center gap-1.5 overflow-hidden">
                                              <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                                              <span className="truncate font-semibold">{att.name}</span>
                                              <span className="text-[10px] opacity-75">({att.size})</span>
                                            </div>
                                            {att.dataUrl && (
                                              <button
                                                type="button"
                                                onClick={() => downloadAttachmentFile(att)}
                                                className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 shrink-0 ${
                                                  isStudent ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-blue-100 hover:bg-blue-200 text-blue-800'
                                                }`}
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
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Attachment Error Notification */}
                {attachmentError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{attachmentError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachmentError(null)}
                      className="text-rose-500 hover:text-rose-700 text-xs font-bold px-1"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {/* Attachment Preview Tray (Queued to Send) */}
                {pendingAttachments.length > 0 && (
                  <div className="p-3 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-sky-900 font-bold">
                      <span className="flex items-center gap-1">
                        <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                        <span>Attached Media ({pendingAttachments.length}/{MAX_ATTACHMENTS})</span>
                      </span>
                      <span className="text-[10px] text-slate-500 font-normal">Max 10 MB per file</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {pendingAttachments.map((file, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-sky-200 text-xs shadow-xs"
                        >
                          <div className="flex items-center gap-2 overflow-hidden">
                            {file.isVideo ? (
                              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                                <Film className="w-4 h-4" />
                              </div>
                            ) : (
                              <img
                                src={file.dataUrl}
                                alt={file.name}
                                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            )}
                            <div className="truncate">
                              <span className="font-semibold text-slate-800 truncate block text-[11px]">{file.name}</span>
                              <span className="text-[10px] text-slate-500">{file.size} {file.isVideo ? '• Video' : '• Photo'}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removePendingAttachment(idx)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                            title="Remove attachment"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reply Input Form with Media Attachment Button */}
                <form onSubmit={handleSendReply} className="space-y-2 pt-1">
                  <div className="flex items-center gap-2">
                    {/* Hidden Native File Input */}
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.heic,.heif,.zip,.rar"
                      multiple
                      onChange={handleAttachFiles}
                      className="hidden"
                    />

                    {/* Attach Media Button */}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sendingReply || isReadingAttachment || pendingAttachments.length >= MAX_ATTACHMENTS}
                      className="p-2.5 rounded-xl border border-slate-300 hover:border-blue-500 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-xs disabled:opacity-50 cursor-pointer shrink-0"
                      title="Attach image or video (Max 10 MB per file)"
                    >
                      <Paperclip className="w-4 h-4 text-blue-600" />
                      <span className="hidden sm:inline text-[11px]">
                        {isReadingAttachment ? 'Loading...' : 'Attach Media'}
                      </span>
                    </button>

                    {/* Message Text Input */}
                    <input
                      type="text"
                      value={replyMessage}
                      onChange={(e) => setReplyMessage(e.target.value)}
                      placeholder={pendingAttachments.length > 0 ? "Add a message with this media (optional)..." : "Type a confidential follow-up message to your counselor..."}
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-xs placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 shadow-xs"
                    />

                    {/* Send Button */}
                    <button
                      type="submit"
                      disabled={sendingReply || isReadingAttachment || (!replyMessage.trim() && pendingAttachments.length === 0)}
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-700 hover:to-sky-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-600/20 transition-all cursor-pointer shrink-0"
                    >
                      {sendingReply ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>Send</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400 px-1">
                    <span>Supported: Images (JPG, PNG, GIF, WebP) & Videos (MP4, WebM, MOV) • Max 10MB per file</span>
                    <span className="text-emerald-600 font-semibold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      <span>Server-side AES-256-GCM encrypted</span>
                    </span>
                  </div>
                </form>
              </div>

            </div>
          )}

          {/* Modal Footer Close & Actions Bar */}
          <div className="mt-6 pt-4 border-t border-sky-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 text-[11px] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              <span>CampuSaya Student Privacy Protection • Two-Way Confidential Session</span>
            </span>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              {caseData && (
                <button
                  type="button"
                  onClick={() => {
                    setCaseData(null);
                    setTrackingCode('');
                    setPin('');
                    setError(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-semibold border border-slate-300 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5 text-slate-500" />
                  <span>Check Another Case</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold transition-all shadow-md hover:scale-[1.02] flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Close Case Tracking</span>
              </button>
            </div>
          </div>

          {/* Full Lightbox / Media Preview Modal */}
          {activeMediaPreview && (
            <div className="fixed inset-0 z-60 bg-black/90 backdrop-blur-sm p-4 flex flex-col items-center justify-center">
              <div className="relative max-w-4xl w-full bg-slate-950 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
                <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-900 text-white">
                  <div className="flex items-center gap-2 truncate">
                    {activeMediaPreview.isVideo ? (
                      <Film className="w-4 h-4 text-amber-400" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-sky-400" />
                    )}
                    <span className="text-xs font-bold truncate">{activeMediaPreview.name}</span>
                    <span className="text-[10px] text-slate-400">({activeMediaPreview.size})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadAttachmentFile(activeMediaPreview)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMediaPreview(null)}
                      className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-4 flex-1 overflow-auto flex items-center justify-center bg-black/60">
                  {activeMediaPreview.isVideo ? (
                    <video
                      src={activeMediaPreview.dataUrl}
                      controls
                      autoPlay
                      className="max-h-[70vh] max-w-full rounded-2xl shadow-2xl"
                    />
                  ) : (
                    <img
                      src={activeMediaPreview.dataUrl}
                      alt={activeMediaPreview.name}
                      className="max-h-[70vh] max-w-full object-contain rounded-2xl shadow-2xl"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
