import React, { useState, useEffect } from 'react';
import { 
  X, 
  PhoneCall, 
  MessageSquare, 
  ShieldAlert, 
  Heart, 
  Copy, 
  Check, 
  ExternalLink,
  Flame,
  Wind,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

interface EmergencyInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onQuickExit: () => void;
}

export const EmergencyInfoModal: React.FC<EmergencyInfoModalProps> = ({
  isOpen,
  onClose,
  onQuickExit,
}) => {
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathPhase, setBreathPhase] = useState<'Inhale (4s)' | 'Hold (7s)' | 'Exhale (8s)'>('Inhale (4s)');
  const [breathTimer, setBreathTimer] = useState(4);

  // Breathing pacer loop (4-7-8 technique)
  useEffect(() => {
    if (!breathingActive) return;

    let timeout: any;
    if (breathPhase === 'Inhale (4s)') {
      timeout = setTimeout(() => {
        setBreathPhase('Hold (7s)');
        setBreathTimer(7);
      }, 4000);
    } else if (breathPhase === 'Hold (7s)') {
      timeout = setTimeout(() => {
        setBreathPhase('Exhale (8s)');
        setBreathTimer(8);
      }, 7000);
    } else {
      timeout = setTimeout(() => {
        setBreathPhase('Inhale (4s)');
        setBreathTimer(4);
      }, 8000);
    }

    return () => clearTimeout(timeout);
  }, [breathingActive, breathPhase]);

  const [dynamicHotlines, setDynamicHotlines] = useState<any[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    const mapContacts = (list: any[]) =>
      list
        .filter((item: any) => item.isVerified !== false && item.published !== false)
        .map((item: any) => ({
          title: item.name,
          number: item.number,
          actionText: item.action || `Call ${item.number}`,
          description: item.description,
          highlight: Boolean(item.primary),
          color:
            item.type === 'emergency_services'
              ? 'rose'
              : item.type === 'police_nir'
              ? 'blue'
              : item.type === 'national_crisis'
              ? 'sky'
              : 'amber',
        }));

    const loadContacts = async () => {
      try {
        const res = await fetch('/api/emergency-contacts');
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json();
          if (isMounted && Array.isArray(data) && data.length > 0) {
            const mapped = mapContacts(data);
            if (mapped.length > 0) {
              setDynamicHotlines(mapped);
            }
          }
        }
      } catch {}
    };

    loadContacts();
    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const defaultHotlines = [
    {
      title: 'Philippine National Emergency Hotline (Police & Rescue)',
      number: '911',
      actionText: 'Call 911',
      description: 'Immediate response for physical danger, violence, weapons on campus, or medical emergencies.',
      highlight: true,
      color: 'rose',
    },
    {
      title: 'Police Regional Office Negros Island Region (PRO NIR)',
      number: '0912-8892-926',
      actionText: 'Call PRO NIR Campus Liaison',
      description: 'Regional police safety and student protection desk for Negros Island Region schools.',
      highlight: true,
      color: 'blue',
    }
    
  ];

  const hotlines = dynamicHotlines.length > 0 ? dynamicHotlines : defaultHotlines;

  const handleCopy = (num: string) => {
    navigator.clipboard.writeText(num);
    setCopiedNumber(num);
    setTimeout(() => setCopiedNumber(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-16 flex justify-center items-start min-h-screen">
      <div className="relative w-full max-w-3xl bg-white border-2 border-sky-100 rounded-3xl shadow-2xl shadow-sky-950/10 overflow-hidden my-2 sm:my-4 transition-all text-slate-800">
        
        {/* Soft cheerful background ambient blurs */}
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between px-6 py-5 border-b border-rose-100 bg-gradient-to-r from-rose-600 via-rose-500 to-amber-500 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center text-xl shrink-0 shadow-inner">
              🆘
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                Emergency Information & 24/7 Lifelines
                <span className="text-[10px] uppercase font-extrabold px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30">
                  Immediate Help
                </span>
              </h2>
              <p className="text-xs text-rose-100 font-medium">
                Immediate, free, and completely confidential crisis help available right now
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

        {/* Content */}
        <div className="relative z-10 p-6 bg-gradient-to-b from-sky-50/40 via-white to-amber-50/20 space-y-6">
          
          {/* Urgent Safety Notice Banner */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-rose-50 via-white to-rose-50 border-2 border-rose-300 text-rose-950 text-xs flex items-start gap-3 shadow-xs">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
            <div className="space-y-1">
              <strong className="block text-rose-900 font-extrabold text-sm mb-1">
                Are you or someone else in immediate danger? Do not wait for your online report to be reviewed.
              </strong>
              <p className="text-slate-700 leading-relaxed">
                Seek help from a trusted school authority or contact the appropriate emergency services, including <strong>911</strong> where available and appropriate. CampuSaya is a reporting and referral platform and does not guarantee immediate emergency intervention.
              </p>
              <div className="pt-1 text-[11px] text-slate-500 font-medium">
                <strong>Platform Notice:</strong> CampuSaya is an asynchronous incident reporting and referral platform, not a live emergency dispatch system.
              </div>
            </div>
          </div>

          {/* Primary 24/7 Lifelines */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              24/7 Emergency & Crisis Hotlines
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {hotlines.map((h, i) => (
                <div
                  key={i}
                  className={`p-4 rounded-2xl border-2 transition-all ${
                    h.highlight
                      ? 'bg-amber-50/60 border-amber-300 shadow-md ring-1 ring-amber-400/20'
                      : 'bg-white border-slate-200 shadow-xs hover:border-sky-300 hover:bg-sky-50/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <h4 className="text-sm font-bold text-slate-900">{h.title}</h4>
                    {h.highlight && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200">
                        24/7 Active
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 mb-3 leading-relaxed">
                    {h.description}
                  </p>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="text-xs font-mono font-bold text-blue-700">
                      {h.actionText}
                    </span>
                    <button
                      onClick={() => handleCopy(h.number)}
                      className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-[11px] text-blue-700 border border-sky-200 flex items-center gap-1 font-bold transition-colors shadow-xs"
                    >
                      {copiedNumber === h.number ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-blue-600" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Calming & Grounding Breathing Tool */}
          <div className="p-5 rounded-3xl bg-white border-2 border-sky-100 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Wind className="w-4 h-4 text-blue-600" />
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Panic Reduction & Grounding Pacer (4-7-8 Technique)
                </h4>
              </div>
              <button
                onClick={() => setBreathingActive(!breathingActive)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors shadow-xs ${
                  breathingActive
                    ? 'bg-rose-50 text-rose-800 border border-rose-200'
                    : 'bg-sky-50 text-blue-700 border border-sky-200 hover:bg-sky-100'
                }`}
              >
                {breathingActive ? 'Stop Pacer' : 'Start Calming Exercise'}
              </button>
            </div>

            {breathingActive ? (
              <div className="py-6 text-center space-y-3">
                <div className={`w-28 h-28 mx-auto rounded-full flex items-center justify-center font-bold text-slate-900 transition-all duration-1000 ${
                  breathPhase === 'Inhale (4s)'
                    ? 'scale-125 bg-sky-100 border-4 border-blue-500 shadow-lg'
                    : breathPhase === 'Hold (7s)'
                    ? 'scale-125 bg-amber-100 border-4 border-amber-500 animate-pulse shadow-lg'
                    : 'scale-90 bg-emerald-100 border-4 border-emerald-500 shadow-md'
                }`}>
                  <div className="text-center">
                    <div className="text-xs font-bold text-slate-800">{breathPhase}</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 max-w-sm mx-auto font-medium">
                  Focus on your breathing. You are in a safe space right now. Take slow, even breaths.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                Feeling overwhelmed, shaky, or having an anxiety spike? Click "Start Calming Exercise" above for a guided breathing cycle proven to lower heart rate and restore calm.
              </p>
            )}
          </div>

          {/* Quick Safety Plan Checklist */}
          <div className="p-4 rounded-3xl bg-slate-50 border border-slate-200 shadow-xs">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2">
              Immediate Safety Steps:
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Move to a safe public space or classroom.</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Tell a trusted adult (teacher, coach, parent).</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Screenshot evidence before blocking bullies.</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Do not engage or escalate retaliatory text messages.</span>
              </div>
            </div>
          </div>

          {/* Footer & Quick Exit */}
          <div className="pt-2 flex items-center justify-between border-t border-slate-200">
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-2xl bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-300 transition-colors shadow-xs"
            >
              Close Lifelines
            </button>
            <button
              onClick={onQuickExit}
              className="px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-rose-600/20 transition-all cursor-pointer"
            >
              <span>Quick Exit (Hide Screen)</span>
            </button>
          </div>

        </div>
      </div>
    </div>
  );
};
