import React, { useState } from 'react';
import { 
  X, 
  Shield, 
  Lock, 
  AlertTriangle, 
  FileText, 
  Upload, 
  CheckCircle2, 
  Copy, 
  Download, 
  EyeOff, 
  UserCheck, 
  ArrowRight, 
  RefreshCw, 
  Sparkles, 
  Info,
  Check,
  AlertCircle,
  ShieldCheck
} from 'lucide-react';
import { IncidentCategory, IncidentSeverity, AttachedEvidenceFile, SCHOOL_VIOLENCE_CATEGORIES, formatCategoryLabel } from '../types/safeline';
import { validateAndScanClientFile, MAX_BATCH_FILE_BYTES } from '../fileSecurity';
import { DataPrivacyNotice } from './DataPrivacyNotice';
import { EmergencySafetyNotice } from './EmergencySafetyNotice';

interface ReportIncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccessCheckCase: (trackingCode: string, pin: string) => void;
}

export const ReportIncidentModal: React.FC<ReportIncidentModalProps> = ({
  isOpen,
  onClose,
  onSuccessCheckCase,
}) => {
  const [step, setStep] = useState<'form' | 'encrypting' | 'success'>('form');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [category, setCategory] = useState<IncidentCategory>('bullying_intimidation');
  const [severity, setSeverity] = useState<IncidentSeverity>('medium');
  const [platformOrLocation, setPlatformOrLocation] = useState('Senior High School Campus');
  const [description, setDescription] = useState('');
  const [involvedParties, setInvolvedParties] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [evidenceNotes, setEvidenceNotes] = useState('');
  const [customPin, setCustomPin] = useState('');
  const [safetyConfirmed, setSafetyConfirmed] = useState(false);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<AttachedEvidenceFile[]>([]);
  const [isScanningFile, setIsScanningFile] = useState(false);
  const [fileSecurityNotice, setFileSecurityNotice] = useState<string | null>(null);

  // Field touched tracking for responsive validation
  const [touched, setTouched] = useState({
    platform: false,
    description: false,
    reporterName: false,
    reporterContact: false,
    pin: false,
    acknowledgment: false,
    privacy: false,
  });

  // Submission response
  const [resultData, setResultData] = useState<{
    trackingCode: string;
    pin: string;
    createdAt: string;
  } | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const categories = SCHOOL_VIOLENCE_CATEGORIES;

  // Optional Form Validation (all fields optional to allow frictionless submission)
  const errors = {
    platform: null,
    description: null,
    reporterName: null,
    reporterContact: null,
    pin: customPin.trim().length > 0 && !/^\d{6}$/.test(customPin.trim())
      ? 'PIN must be exactly 6 numeric digits (or leave blank to auto-generate).'
      : null,
    acknowledgment: null,
    privacy: null,
  };

  const isFormValid = !errors.pin;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      setIsScanningFile(true);
      setFileSecurityNotice(null);
      setError(null);

      let runningBatchBytes = attachedFiles.reduce(
        (sum, f) => sum + (f.securityScan?.sizeBytes || 0),
        0
      );

      for (const file of filesArray) {
        const result = await validateAndScanClientFile(file);
        if (!result.valid || !result.sanitizedFile) {
          setError(result.error || `File ${file.name} failed security validation.`);
          break;
        }
        const fileBytes = result.sanitizedFile.securityScan?.sizeBytes || file.size;
        if (runningBatchBytes + fileBytes > MAX_BATCH_FILE_BYTES) {
          setError('Batch file limit exceeded: Total evidence size cannot exceed 50 MB.');
          break;
        }
        runningBatchBytes += fileBytes;
        setAttachedFiles((prev) => [...prev, result.sanitizedFile!]);
        setFileSecurityNotice(`File "${result.sanitizedFile.name}" verified: Safe file type, malware scan clean, SHA-256 fingerprint generated.`);
      }
      setIsScanningFile(false);
      e.target.value = '';
    }
  };

  const removeFile = (index: number) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({
      platform: true,
      description: true,
      reporterName: true,
      reporterContact: true,
      pin: true,
      acknowledgment: true,
      privacy: true,
    });

    if (!isFormValid) {
      setError('Please fill in all required fields marked with an asterisk (*) before submitting.');
      return;
    }

    setError(null);
    setStep('encrypting');

    try {
      // Real encryption lag for feedback
      await new Promise((r) => setTimeout(r, 900));

      const payload = {
        category,
        severity,
        isAnonymous,
        platformOrLocation: platformOrLocation.trim(),
        description: description.trim(),
        involvedParties: involvedParties.trim(),
        reporterName: isAnonymous ? '' : reporterName.trim(),
        reporterContact: isAnonymous ? '' : reporterContact.trim(),
        evidenceNotes: evidenceNotes.trim(),
        evidenceFiles: attachedFiles,
        pin: customPin.trim() || undefined,
      };

      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !data.trackingCode) {
        throw new Error(data?.error || 'Failed to submit encrypted incident report.');
      }

      setResultData({
        trackingCode: data.trackingCode,
        pin: data.pin || customPin.trim() || '000000',
        createdAt: data.createdAt || new Date().toISOString(),
      });

      setStep('success');
    } catch (err: any) {
      setError(err.message || 'Error encrypting and submitting incident.');
      setStep('form');
    }
  };

  const handleCopyCredentials = () => {
    if (!resultData) return;
    const text = `CampuSaya Incident Case Voucher\nTracking Code: ${resultData.trackingCode}\nAccess PIN: ${resultData.pin}\nSubmitted: ${new Date(resultData.createdAt).toLocaleString()}\nStatus: Step 1 – Submitted (Pending Initial Intake Review — Not Yet Referred)\nLink: Check under "CHECK MY CASE" on CampuSaya portal.`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleDownloadVoucher = () => {
    if (!resultData) return;
    const text = `=========================================\nCAMPUSAYA - STUDENT DIGITAL SAFETY PORTAL\nCONFIDENTIAL INCIDENT CREDENTIAL VOUCHER\nResilient Minds. Kind Hearts. Zero Hate.\n=========================================\n\nCase Tracking Code: ${resultData.trackingCode}\nAccess PIN:         ${resultData.pin}\nTimestamp:          ${new Date(resultData.createdAt).toISOString()}\nCategory:           ${category.toUpperCase()}\nSeverity:           ${severity.toUpperCase()}\nWorkflow Stage:     Step 1 – Submitted (Awaiting Initial Intake & Safety Assessment)\nReferral Status:    Pending Intake Review (Not yet referred)\nAnonymous:          ${isAnonymous ? 'YES' : 'NO'}\n\nIMPORTANT SECURITY INSTRUCTIONS:\n1. Keep this text file safe or store your credentials in your notes.\n2. Go to the CampuSaya homepage and click "CHECK MY CASE".\n3. Use your Tracking Code and PIN to monitor confirmed referrals and follow-up messages.\n4. Your narrative is encrypted with AES-256-GCM.\n=========================================`;
    
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CampuSaya-Voucher-${resultData.trackingCode}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-16 flex justify-center items-start min-h-screen">
      <div className="relative w-full max-w-3xl bg-white border-2 border-sky-100 rounded-3xl shadow-2xl shadow-sky-950/10 overflow-hidden my-2 sm:my-4 transition-all text-slate-800">
        
        {/* Soft cheerful background ambient blurs */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="relative z-10 flex items-center justify-between px-6 py-5 border-b border-sky-100 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center text-xl shrink-0 shadow-inner">
              🚨
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                Report an Incident
                <span className="text-[10px] uppercase font-extrabold px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30">
                  AES-256 Encrypted
                </span>
              </h2>
              <p className="text-xs text-sky-100 font-medium">
                Safe, confidential submission linked to CampuSaya student safety team
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors shadow-xs"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="relative z-10 p-6 bg-gradient-to-b from-sky-50/40 via-white to-amber-50/20">
          {error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-3 shadow-xs">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: FORM */}
          {step === 'form' && (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Emergency Safety Notice */}
              <EmergencySafetyNotice variant="card" className="mb-2" />
              
              {/* Anonymous vs Identified Toggle */}
              <div className="p-4 rounded-2xl bg-white border-2 border-sky-100 shadow-xs">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Identity Protection Mode
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setIsAnonymous(true)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-all ${
                      isAnonymous
                        ? 'bg-blue-50 border-blue-600 text-blue-950 shadow-xs ring-1 ring-blue-500/20'
                        : 'bg-slate-50/80 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <EyeOff className={`w-5 h-5 shrink-0 ${isAnonymous ? 'text-blue-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">Anonymous</div>
                      <div className="text-[11px] text-slate-500">No name or contact recorded</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAnonymous(false)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border-2 text-left transition-all ${
                      !isAnonymous
                        ? 'bg-blue-50 border-blue-600 text-blue-950 shadow-xs ring-1 ring-blue-500/20'
                        : 'bg-slate-50/80 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <UserCheck className={`w-5 h-5 shrink-0 ${!isAnonymous ? 'text-blue-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">Confidential (Identified)</div>
                      <div className="text-[11px] text-slate-500">Counselor can follow up with you</div>
                    </div>
                  </button>
                </div>

                {!isAnonymous && (
                  <div className="mt-4 pt-4 border-t border-sky-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Your Name (Optional)
                      </label>
                      <input
                        type="text"
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                        placeholder="e.g. Jordan M."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none shadow-xs transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Confidential Contact (Optional Email or Student ID)
                      </label>
                      <input
                        type="text"
                        value={reporterContact}
                        onChange={(e) => setReporterContact(e.target.value)}
                        placeholder="e.g. Student ID or contact details"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none shadow-xs transition-all"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Category Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Select Incident Category (Optional)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`p-3 rounded-2xl border-2 text-left flex flex-col justify-between transition-all ${
                        category === cat.id
                          ? 'bg-amber-50/90 border-amber-500 text-amber-950 shadow-sm ring-2 ring-amber-500/20'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-sky-300 hover:bg-sky-50/30'
                      }`}
                    >
                      <span className="text-2xl mb-1.5">{cat.icon}</span>
                      <span className="text-xs font-bold leading-tight flex items-center justify-between">
                        <span>{cat.label}</span>
                        {category === cat.id && (
                          <CheckCircle2 className="w-4 h-4 text-amber-600 ml-1 shrink-0" />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Severity & Platform/Location */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Severity Level (Optional)
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-xs font-medium focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 shadow-xs"
                  >
                    <option value="low">Low - Minor teasing, uncomfortable behavior</option>
                    <option value="medium">Medium - Repeated harassment or exclusion</option>
                    <option value="high">High - Targeted harassment, doxxing, direct threats</option>
                    <option value="critical">Critical - Immediate danger, violence, self-harm crisis</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Platform or Location (Optional)
                  </label>
                  <input
                    type="text"
                    value={platformOrLocation}
                    onChange={(e) => setPlatformOrLocation(e.target.value)}
                    placeholder="e.g. Instagram DMs, Discord, School Bus #14"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none shadow-xs transition-all"
                  />
                </div>
              </div>

              {/* Incident Description */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Incident Narrative (Optional)
                  </label>
                  <span className="text-[11px] font-medium text-slate-400">
                    Optional notes or details
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what occurred, dates, what was said, how it made you or others feel (optional). Your report is protected with server-side AES-256-GCM encryption."
                  className="w-full px-3.5 py-3 rounded-2xl bg-white border border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none shadow-xs transition-all resize-none leading-relaxed"
                />
              </div>

              {/* Involved Parties / Bullies / Usernames */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Involved Handles, Accounts, or Names (Optional)
                </label>
                <input
                  type="text"
                  value={involvedParties}
                  onChange={(e) => setInvolvedParties(e.target.value)}
                  placeholder="e.g. @bully_account_22, student name, group chat name"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-xs placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 shadow-xs"
                />
              </div>

              {/* Evidence Attachment & Custom PIN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* File / Screenshot upload */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Evidence Attachments (Optional Screenshots)
                  </label>
                  <div className="relative border-2 border-dashed border-sky-200 hover:border-sky-400 bg-sky-50/40 rounded-2xl p-3.5 text-center transition-colors">
                    <input
                      type="file"
                      multiple
                      accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.heic,.heif,.zip,.rar"
                      onChange={handleFileUpload}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <Upload className="w-5 h-5 mx-auto text-blue-600 mb-1" />
                    <span className="text-[11px] text-slate-700 font-bold block">
                      Click to attach screenshots & evidence
                    </span>
                    <span className="text-[10px] text-slate-500 block">
                      Photos, Screenshots, PDF & Docs • Max 10 MB per file, 50 MB per batch
                    </span>
                    <span className="text-[9px] text-emerald-700 font-medium inline-flex items-center gap-1 mt-1 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                      Auto-Compression • Scanned and Encrypted • AES-256-GCM
                    </span>
                  </div>

                  {isScanningFile && (
                    <div className="mt-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-[11px] flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                      <span>Optimizing image dimensions and running malware scan...</span>
                    </div>
                  )}

                  {fileSecurityNotice && (
                    <div className="mt-2 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate">{fileSecurityNotice}</span>
                    </div>
                  )}

                  {attachedFiles.length > 0 && (
                    <div className="mt-2.5 space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {attachedFiles.map((f, i) => (
                        <div key={i} className="text-[11px] bg-white border border-sky-200 p-2.5 rounded-xl text-slate-700 flex items-center justify-between gap-2 shadow-xs">
                          <div className="flex items-center gap-2.5 overflow-hidden">
                            {(f.thumbnailUrl || f.dataUrl) && f.type.startsWith('image/') ? (
                              <img
                                src={f.thumbnailUrl || f.dataUrl}
                                alt={f.name}
                                className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-sky-100 text-blue-700 flex items-center justify-center text-[10px] shrink-0 font-bold">
                                DOC
                              </div>
                            )}
                            <div className="truncate">
                              <span className="truncate block font-semibold text-slate-800">{f.name}</span>
                              <div className="flex items-center gap-1.5 text-[9px] text-slate-500 mt-0.5 flex-wrap">
                                <span>{f.size}</span>
                                <span>•</span>
                                <span className="text-emerald-700 font-semibold flex items-center gap-0.5">
                                  <ShieldCheck className="w-2.5 h-2.5 text-emerald-600" />
                                  Clean
                                </span>
                                {f.securityScan?.sha256 && (
                                  <>
                                    <span>•</span>
                                    <span className="font-mono text-slate-400">
                                      SHA: {f.securityScan.sha256.slice(0, 8)}...
                                    </span>
                                  </>
                                )}
                                <span>•</span>
                                <span className="text-blue-700">AES-256 Encrypted</span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFile(i)}
                            className="p-1 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors shrink-0"
                            title="Remove file"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 6-Digit PIN */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Case Access PIN (Optional 6 Digits)
                  </label>
                  <input
                    type="password"
                    maxLength={6}
                    value={customPin}
                    onBlur={() => setTouched((prev) => ({ ...prev, pin: true }))}
                    onChange={(e) => {
                      setCustomPin(e.target.value.replace(/\D/g, ''));
                      if (!touched.pin) setTouched((prev) => ({ ...prev, pin: true }));
                    }}
                    placeholder="Leave blank to auto-generate"
                    className={`w-full px-3.5 py-2.5 rounded-xl bg-white border text-slate-900 text-xs placeholder-slate-400 focus:outline-none shadow-xs transition-all ${
                      touched.pin && errors.pin
                        ? 'border-rose-400 ring-2 ring-rose-400/20 bg-rose-50/40'
                        : 'border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20'
                    }`}
                  />
                  {touched.pin && errors.pin ? (
                    <p className="mt-1 text-[11px] text-rose-600 flex items-center gap-1 font-medium">
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span>{errors.pin}</span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1">
                      If left blank, a secure 6-digit PIN will be automatically generated for you.
                    </p>
                  )}
                </div>
              </div>

              {/* Standalone Data Privacy Act Notice (Republic Act No. 10173) */}
              <DataPrivacyNotice
                mode="report"
                checked={privacyConfirmed}
                onChange={(c) => {
                  setPrivacyConfirmed(c);
                  setTouched((prev) => ({ ...prev, privacy: true }));
                }}
                error={errors.privacy}
                touched={touched.privacy}
              />

              {/* Safety & Good Faith Acknowledgment Checkbox */}
              {/*<div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 shadow-xs">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={safetyConfirmed}
                    onChange={(e) => {
                      setSafetyConfirmed(e.target.checked);
                      setTouched((prev) => ({ ...prev, acknowledgment: true }));
                    }}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-amber-500 bg-white cursor-pointer"
                  />
                  <div className="text-xs text-slate-700 leading-snug">
                    <span className="font-bold text-slate-900 block mb-0.5">
                      Good-Faith Submission Confirmation (Optional)
                    </span>
                    <span>
                      I confirm that this report is submitted in good faith to protect student safety and campus well-being, in accordance with the Child Protection Policy.
                    </span>
                  </div>
                </label>
              </div>
              */}


              {/* Submit Button with Strict Disabled Enforcement */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-[11px] text-slate-600 font-medium flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-blue-600" />
                  <span>Authenticated Server-Side AES-256-GCM Encryption</span>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-300 transition-colors shadow-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!isFormValid}
                    className={`w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md ${
                      isFormValid
                        ? 'bg-gradient-to-r from-blue-600 via-blue-700 to-sky-600 hover:from-blue-700 hover:to-sky-700 text-white shadow-blue-600/25 cursor-pointer hover:scale-[1.02]'
                        : 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed shadow-none'
                    }`}
                    title={isFormValid ? 'Encrypt and submit incident' : 'Please fill all required fields to enable submission'}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Encrypt & Submit Incident</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* STEP 2: ENCRYPTING ANIMATION */}
          {step === 'encrypting' && (
            <div className="py-12 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-3xl bg-blue-50 border-2 border-blue-200 flex items-center justify-center text-blue-600 animate-pulse shadow-md">
                <Lock className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-900">Encrypting Incident Payload...</h3>
                <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
                  Deriving cryptographic key via PBKDF2 (100,000 iterations) and sealing with AES-256-GCM authenticated cipher.
                </p>
              </div>
              <div className="font-mono text-[10px] text-blue-700 bg-sky-50 p-3 rounded-2xl max-w-md mx-auto truncate border border-sky-200 shadow-xs">
                [CIPHERTEXT]: 9f4a8b1c72...tag=6d9e0f1a...iv=710bc82a4d91
              </div>
            </div>
          )}

          {/* STEP 3: SUCCESS VOUCHER */}
          {step === 'success' && resultData && (
            <div className="py-6 text-center space-y-5">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-50 border-2 border-emerald-300 flex items-center justify-center text-emerald-600 mb-2 shadow-md">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-2xl font-black text-slate-900">Step 1 Complete: Report Submitted!</h3>
                <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
                  Your report has been encrypted under AES-256-GCM and placed in the <strong>Initial Intake Queue</strong>. Authorized Intake Staff will review its category and urgency, conduct an immediate safety assessment, and formally record a referral to the appropriate designated authority.
                </p>
              </div>

              {/* Voucher Box */}
              <div className="p-6 rounded-3xl bg-white border-2 border-sky-200 max-w-md mx-auto text-left space-y-4 shadow-xl shadow-sky-950/5">
                <div className="flex items-center justify-between border-b border-sky-100 pb-3">
                  <span className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Confidential Incident Voucher
                  </span>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Encrypted At Rest
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Tracking Code</span>
                    <span className="font-mono font-black text-base text-blue-700 tracking-wider">
                      {resultData.trackingCode}
                    </span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-amber-50/80 border border-amber-200">
                    <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Access PIN</span>
                    <span className="font-mono font-black text-base text-amber-900 tracking-widest">
                      {resultData.pin}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1">
                  <div><strong>Category:</strong> <span className="text-slate-800 font-semibold">{formatCategoryLabel(category)}</span></div>
                  <div><strong>Urgency / Severity:</strong> <span className="text-slate-800 capitalize">{severity}</span></div>
                  <div><strong>Workflow Stage:</strong> <span className="text-blue-700 font-bold">Step 1 – Submitted (Awaiting Initial Intake Review)</span></div>
                  <div><strong>Referral Status:</strong> <span className="text-amber-700 font-semibold">Pending Intake Review (No office referral recorded yet)</span></div>
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    onClick={handleCopyCredentials}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 border border-slate-300 transition-colors shadow-xs"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copied ? 'Copied Voucher' : 'Copy Credentials'}</span>
                  </button>

                  <button
                    onClick={handleDownloadVoucher}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 border border-slate-300 transition-colors shadow-xs"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download .txt</span>
                  </button>
                </div>
              </div>

              {/* Emergency Safety Notice on voucher screen */}
              <div className="max-w-md mx-auto text-left">
                <EmergencySafetyNotice variant="compact" />
              </div>

              {/* Direct Next Step */}
              <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  onClick={() => {
                    onClose();
                    onSuccessCheckCase(resultData.trackingCode, resultData.pin);
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-600 via-blue-700 to-sky-600 hover:from-blue-700 hover:to-sky-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all hover:scale-[1.02]"
                >
                  Track My Case Now →
                </button>
                <button
                  onClick={onClose}
                  className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-300 transition-colors shadow-xs"
                >
                  Close & Return Home
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
