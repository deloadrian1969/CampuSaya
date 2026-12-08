import React, { useState } from 'react';
import { 
  X, 
  MessageSquareHeart, 
  ShieldCheck, 
  Sparkles, 
  Send, 
  Lock, 
  CheckCircle2, 
  Phone, 
  ArrowRight,
  HelpCircle,
  AlertCircle,
  Copy,
  Check,
  ClipboardList
} from 'lucide-react';
import { IncidentCategory } from '../types/safeline';
import { DataPrivacyNotice } from './DataPrivacyNotice';

interface AskForHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenReport: () => void;
  onOpenEmergency: () => void;
  onSuccessCheckCase?: (trackingCode: string, pin: string) => void;
}

export const AskForHelpModal: React.FC<AskForHelpModalProps> = ({
  isOpen,
  onClose,
  onOpenReport,
  onOpenEmergency,
  onSuccessCheckCase,
}) => {
  const [selectedIssue, setSelectedIssue] = useState<string>('cyberbullying');
  const [requestMethod, setRequestMethod] = useState<'guidance_meeting' | 'discreet_note' | 'digital_reply'>('guidance_meeting');
  const [gradeOrHomeroom, setGradeOrHomeroom] = useState('');
  const [preferredContact, setPreferredContact] = useState('');
  const [personalNote, setPersonalNote] = useState('');
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Field touched state for validation tracking
  const [touched, setTouched] = useState({
    grade: false,
    contact: false,
    note: false,
    privacy: false,
  });

  // Result voucher
  const [resultData, setResultData] = useState<{
    trackingCode: string;
    pin: string;
    createdAt: string;
  } | null>(null);

  if (!isOpen) return null;

  const issueOptions = [
    {
      id: 'cyberbullying',
      category: 'cyberbullying' as IncidentCategory,
      title: 'Online Harassment or Bullying',
      icon: '📱',
      tip: 'Do not delete the messages yet! Take screenshots with timestamps and user IDs. You do not need to reply to harassers.',
    },
    {
      id: 'mental_health',
      category: 'mental_health' as IncidentCategory,
      title: 'Feeling Overwhelmed or Hopeless',
      icon: '❤️🩹',
      tip: 'You do not have to carry this alone. School counselors and the 988 / 1553 Lifelines are here 24/7 without judgment.',
    },
    {
      id: 'friend_crisis',
      category: 'mental_health' as IncidentCategory,
      title: 'Worried About a Friend or Classmate',
      icon: '🤝',
      tip: 'Reporting a friend who might harm themselves or others is an act of care, not "snitching". Safety always comes first.',
    },
    {
      id: 'privacy_photos',
      category: 'doxxing_privacy' as IncidentCategory,
      title: 'Private Pictures or Data Leaked',
      icon: '🛡️',
      tip: 'Take a deep breath. Non-consensual sharing of images is illegal. We can help submit urgent takedown notices to platforms.',
    },
    {
      id: 'pressure_coercion',
      category: 'harassment' as IncidentCategory,
      title: 'Social Pressure, Blackmail or Extortion',
      icon: '🤐',
      tip: 'Blackmailers rely on fear of exposure. Once a counselor or authority steps in, their leverage vanishes.',
    },
  ];

  const currentOption = issueOptions.find((o) => o.id === selectedIssue) || issueOptions[0];
  const currentTip = currentOption.tip;

  // Optional Form Validation (all fields optional to allow frictionless submission)
  const errors = {
    issue: null,
    method: null,
    grade: null,
    contact: null,
    note: null,
    privacy: null,
  };

  const isFormValid = true;

  const handleHelpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setError(null);
    setLoading(true);

    try {
      const methodLabel = 
        requestMethod === 'guidance_meeting'
          ? 'In-Person Guidance Meeting'
          : requestMethod === 'discreet_note'
          ? 'Discreet Slip (Homeroom)'
          : 'Confidential Guidance Email';

      const locationStr = [methodLabel, gradeOrHomeroom.trim()].filter(Boolean).join(' · ');

      const formattedDescription = `[COUNSELOR HELP REQUEST]\nTopic: ${currentOption.title}\nRequested Connection Method: ${methodLabel}\nLocation/Room: ${gradeOrHomeroom.trim()}\nStudent Contact: ${preferredContact.trim()}\n\nStudent Note:\n${personalNote.trim()}`;

      const payload = {
        category: currentOption.category,
        severity: selectedIssue === 'mental_health' ? 'high' : 'medium',
        isAnonymous: false,
        platformOrLocation: locationStr || 'Mental Wellness Professional Consultation',
        description: formattedDescription,
        involvedParties: `Location/Grade: ${gradeOrHomeroom.trim()}`,
        reporterName: preferredContact.trim(),
        reporterContact: preferredContact.trim(),
        evidenceNotes: `Requested Connection: ${methodLabel}\nInstant Advice Shown: ${currentTip}`,
        isHelpRequest: true,
        helpRequestTopic: currentOption.title,
      };

      const res = await fetch('/api/incidents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const helpResult = await res.json().catch(() => null);
      if (!res.ok || !helpResult || !helpResult.trackingCode) {
        throw new Error(helpResult?.error || 'Unable to submit help request.');
      }

      setResultData({
        trackingCode: helpResult.trackingCode,
        pin: helpResult.pin || '000000',
        createdAt: helpResult.createdAt || new Date().toISOString(),
      });
    } catch (err: any) {
      console.error('Help submission error:', err);
      setError(err.message || 'Unable to submit help request. Please try again or use direct hotlines.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!resultData) return;
    const text = `CampuSaya Counselor Help Voucher\nTracking Code: ${resultData.trackingCode}\nAccess PIN: ${resultData.pin}\nSubmitted: ${new Date(resultData.createdAt).toLocaleString()}\nStatus: Counselor Queue\nLink: View under "CHECK MY CASE" on CampuSaya.`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleTrackCase = () => {
    if (!resultData) return;
    onClose();
    if (onSuccessCheckCase) {
      onSuccessCheckCase(resultData.trackingCode, resultData.pin);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-16 flex justify-center items-start min-h-screen">
      <div className="relative w-full max-w-2xl bg-white border-2 border-sky-100 rounded-3xl shadow-2xl shadow-sky-950/10 overflow-hidden my-2 sm:my-4 transition-all">
        
        {/* Soft cheerful background ambient blurs */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="relative z-10 flex items-center justify-between px-6 py-5 border-b border-sky-100 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center text-xl shrink-0 shadow-inner">
              💬
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                Ask For Help & Guidance
                <span className="text-[10px] uppercase font-extrabold px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30">
                  Counselor Care
                </span>
              </h2>
              <p className="text-xs text-sky-100">
                Non-punitive support, mental wellness professional advice, and digital safety triage
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="relative z-10 p-6 bg-gradient-to-b from-sky-50/40 via-white to-amber-50/20">
          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-3">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {!resultData ? (
            <div className="space-y-6">
              
              {/* Category Picker */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <label className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    1. What are you facing right now? (Optional)
                  </label>
                  <span className="text-[11px] text-blue-700 font-semibold">
                    {currentOption.title}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {issueOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedIssue(opt.id)}
                      className={`p-3 rounded-2xl border-2 text-left flex items-start gap-3 transition-all ${
                        selectedIssue === opt.id
                          ? 'bg-blue-50/80 border-blue-500 text-slate-900 shadow-sm ring-2 ring-blue-500/20'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <span className="text-xl mt-0.5">{opt.icon}</span>
                      <div className="flex-1">
                        <div className="text-xs font-bold flex items-center justify-between">
                          <span>{opt.title}</span>
                          {selectedIssue === opt.id && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0 ml-1" />
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Instant Safety Advice Callout */}
              {currentTip && (
                <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 flex items-start gap-3">
                  <Sparkles className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950">
                    <strong className="block text-amber-900 font-bold mb-0.5">Instant Advice from Guidance:</strong>
                    {currentTip}
                  </div>
                </div>
              )}

              {/* Request Support Form */}
              <form onSubmit={handleHelpSubmit} className="space-y-4 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
                    2. How would you like the guidance team to connect? (Optional)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setRequestMethod('guidance_meeting')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        requestMethod === 'guidance_meeting'
                          ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/20'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">In-Person Meeting</div>
                      <div className="text-[10px] text-slate-500">Call down during study hall</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRequestMethod('discreet_note')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        requestMethod === 'discreet_note'
                          ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/20'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">Discreet Slip</div>
                      <div className="text-[10px] text-slate-500">Delivered during homeroom</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRequestMethod('digital_reply')}
                      className={`p-3 rounded-xl border-2 text-left transition-all ${
                        requestMethod === 'digital_reply'
                          ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/20'
                          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">Confidential Email</div>
                      <div className="text-[10px] text-slate-500">Encrypted guidance email</div>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Grade Level / Homeroom */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Grade Level or Homeroom Room # (Optional)
                    </label>
                    <input
                      type="text"
                      value={gradeOrHomeroom}
                      onChange={(e) => setGradeOrHomeroom(e.target.value)}
                      placeholder="e.g. 10th Grade / Room 204"
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none transition-all"
                    />
                  </div>

                  {/* Safe Contact Handle */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Your Safe Contact (Optional Email, Nickname, or ID)
                    </label>
                    <input
                      type="text"
                      value={preferredContact}
                      onChange={(e) => setPreferredContact(e.target.value)}
                      placeholder="e.g. Preferred Contact or Student Name"
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Personal Note */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      What would you like to discuss? (Optional)
                    </label>
                    <span className="text-[11px] font-medium text-slate-400">
                      Optional note or questions
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    value={personalNote}
                    onChange={(e) => setPersonalNote(e.target.value)}
                    placeholder="Briefly explain your concern or situation so the counselor can prepare the best guidance (optional)."
                    className="w-full px-3 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-slate-900 text-xs placeholder-slate-400 focus:outline-none transition-all resize-none"
                  />
                </div>

                {/* Standalone Data Privacy Act Notice (Republic Act No. 10173) */}
                <DataPrivacyNotice
                  mode="help"
                  checked={privacyConfirmed}
                  onChange={(c) => {
                    setPrivacyConfirmed(c);
                    setTouched((prev) => ({ ...prev, privacy: true }));
                  }}
                  error={errors.privacy}
                  touched={touched.privacy}
                />

                {/* Flexible Status Banner */}
                <div className="p-3 rounded-2xl border text-xs shadow-xs bg-emerald-50/80 border-emerald-300 text-emerald-900">
                  <div className="flex items-center gap-1.5 font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Ready to send. All fields are optional to ensure support is always accessible.</span>
                  </div>
                  <p className="text-[11px] text-emerald-700 mt-1 pl-5">
                    Share whatever details you are comfortable with. Certified guidance counselors will review your request.
                  </p>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-[11px] text-slate-600 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Protected by school counselor confidentiality standards.</span>
                  </div>

                  {/* Submission Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20 cursor-pointer hover:scale-[1.02]"
                    title="Send your request to guidance"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{loading ? 'Submitting to Guidance...' : 'Send Help Request'}</span>
                  </button>
                </div>
              </form>

              {/* Alternative Escapes */}
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-slate-600 font-medium">Looking for another option?</span>
                <div className="flex items-center gap-2">
                  {/* Commented out for now: Emergency Numbers button */}
                  {/*
                  <button
                    onClick={() => {
                      onClose();
                      onOpenEmergency();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 font-semibold transition-colors"
                  >
                    🆘 Emergency Numbers (988 / 911)
                  </button>
                  */}
                  <button
                    onClick={() => {
                      onClose();
                      onOpenReport();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 font-semibold transition-colors shadow-xs"
                  >
                    🚨 Formal Incident Report
                  </button>
                </div>
              </div>

            </div>
          ) : (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-600 mb-2">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-slate-900">
                Help Request Received & Assigned to Guidance!
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                Your request has been securely delivered to the school guidance counseling staff. They will reach out following your chosen method within 1 school day.
              </p>

              {/* Confidential Tracking Voucher Box */}
              <div className="p-4 rounded-2xl bg-sky-50 border-2 border-sky-200 max-w-md mx-auto text-left space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-sky-950 uppercase tracking-wide">
                    Confidential Follow-up Voucher
                  </span>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Active in DB
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-sky-100">
                    <span className="text-[10px] text-slate-500 font-bold block uppercase">Tracking Code</span>
                    <span className="font-mono font-black text-sm text-blue-700">{resultData.trackingCode}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white border border-sky-100">
                    <span className="text-[10px] text-slate-500 font-bold block uppercase">Secret Access PIN</span>
                    <span className="font-mono font-black text-sm text-slate-900">{resultData.pin}</span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1">
                  <div><strong>Method:</strong> <span className="capitalize">{requestMethod.replace('_', ' ')}</span></div>
                  <div><strong>Location:</strong> {gradeOrHomeroom}</div>
                  <div><strong>Contact:</strong> {preferredContact}</div>
                  <div><strong>Topic:</strong> {currentOption.title}</div>
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    onClick={handleCopyCredentials}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-sky-200 text-xs font-bold text-slate-800 transition-colors shadow-xs"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-sky-600" />}
                    <span>{copied ? 'Copied Voucher!' : 'Copy Code & PIN'}</span>
                  </button>

                  {onSuccessCheckCase && (
                    <button
                      onClick={handleTrackCase}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      <ClipboardList className="w-3.5 h-3.5" />
                      <span>Track Status</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2">
                <button
                  onClick={onClose}
                  className="px-6 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
                >
                  Return to Portal Home
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
