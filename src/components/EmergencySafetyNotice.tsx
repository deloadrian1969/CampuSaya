import React, { useState, useEffect } from 'react';
import { 
  AlertTriangle, 
  PhoneCall, 
  ChevronDown, 
  ChevronUp, 
  ShieldAlert, 
  CheckCircle2, 
  Copy, 
  Check, 
  ExternalLink 
} from 'lucide-react';

export interface EmergencyContactItem {
  id: string;
  name: string;
  description: string;
  number: string;
  action: string;
  type: string;
  available: string;
  primary: boolean;
  isVerified?: boolean;
  verifiedBy?: string;
}

interface EmergencySafetyNoticeProps {
  variant?: 'banner' | 'card' | 'compact';
  onOpenEmergencyModal?: () => void;
  className?: string;
}

const DEFAULT_VERIFIED_HOTLINES: EmergencyContactItem[] = [
  {
    id: 'hotline-911',
    name: 'Philippine National Emergency Hotline',
    description: 'Immediate police, ambulance, rescue, or campus security dispatch.',
    number: '911',
    action: 'Call 911',
    type: 'emergency_services',
    available: '24/7 Nationwide',
    primary: true,
    isVerified: true,
    verifiedBy: 'Designated Safety Administrator',
  },
  {
    id: 'hotline-pro-nir',
    name: 'Police Regional Office Negros Island Region (PRO NIR)',
    description: 'Negros Island Region campus security liaison & student protection desk.',
    number: '0912-889-2926',
    action: 'Call PRO NIR',
    type: 'police_nir',
    available: '24/7 Regional Desk',
    primary: true,
    isVerified: true,
    verifiedBy: 'Designated Safety Administrator',
  },
];

export const EmergencySafetyNotice: React.FC<EmergencySafetyNoticeProps> = ({
  variant = 'card',
  onOpenEmergencyModal,
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [contacts, setContacts] = useState<EmergencyContactItem[]>(DEFAULT_VERIFIED_HOTLINES);
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const loadContacts = async () => {
      try {
        const res = await fetch('/api/emergency-contacts');
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = await res.json();
          if (isMounted && Array.isArray(data) && data.length > 0) {
            const verified = data.filter((item: any) => item.isVerified !== false && item.published !== false);
            if (verified.length > 0) {
              setContacts(verified);
            }
          }
        }
      } catch {}
    };

    loadContacts();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleCopy = (number: string) => {
    navigator.clipboard.writeText(number);
    setCopiedNumber(number);
    setTimeout(() => setCopiedNumber(null), 2500);
  };

  if (variant === 'compact') {
    return (
      <div 
        className={`p-3.5 rounded-2xl bg-gradient-to-r from-rose-50 via-amber-50/70 to-rose-50 border-2 border-rose-300/80 text-rose-950 text-xs shadow-xs ${className}`}
        role="alert"
        aria-live="polite"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5 animate-pulse" />
          <div className="flex-1 space-y-1">
            <p className="font-extrabold text-rose-900 leading-snug">
              Are you or someone else in immediate danger? Do not wait for your online report to be reviewed.
            </p>
            <p className="text-[11px] text-rose-800/90 leading-relaxed">
              Seek help from a trusted school authority or contact the appropriate emergency services, including <strong>911</strong> where available and appropriate. CampuSaya is a reporting and referral platform and does not guarantee immediate emergency intervention.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <a 
                href="tel:911" 
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] transition-colors shadow-xs"
              >
                <PhoneCall className="w-3 h-3" />
                <span>Call 911 Now</span>
              </a>
              {onOpenEmergencyModal && (
                <button
                  type="button"
                  onClick={onOpenEmergencyModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-100 text-rose-900 font-bold text-[11px] border border-rose-300 transition-colors"
                >
                  <span>All Verified Emergency Hotlines</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      className={`relative overflow-hidden rounded-3xl border-2 border-rose-300 bg-gradient-to-b from-rose-50/95 via-white to-amber-50/40 p-5 sm:p-6 shadow-md shadow-rose-950/5 ${className}`}
      role="region"
      aria-label="Emergency Safety Notice"
    >
      {/* Decorative safety ambient badge */}
      <div className="absolute top-0 right-0 transform translate-x-4 -translate-y-4 w-28 h-28 bg-rose-200/40 rounded-full blur-2xl pointer-events-none" />

      <div className="relative z-10 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-rose-600/30">
            <AlertTriangle className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                Official Emergency Safety Notice
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                School Violence Protocol
              </span>
            </div>
            
            {/* Suggested Notice Text */}
            <h3 className="text-sm sm:text-base font-black text-rose-950 mt-1.5 leading-snug">
              “Are you or someone else in immediate danger? Do not wait for your online report to be reviewed. Seek help from a trusted school authority or contact the appropriate emergency services, including 911 where available and appropriate. CampuSaya is a reporting and referral platform and does not guarantee immediate emergency intervention.”
            </h3>
            
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              <strong>Non-Emergency Platform Notice:</strong> Reports submitted through CampuSaya are queued for confidential triage, referral, and school response. This platform is <em>not a 24/7 live police or medical dispatch center</em>. In active threats, violence, or medical crises, contact emergency responders immediately.
            </p>
          </div>
        </div>

        {/* Quick dial actions */}
        <div className="shrink-0 flex flex-col sm:flex-row md:flex-col gap-2 pt-1">
          <a
            href="tel:911"
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-md shadow-rose-600/20 transition-all hover:scale-[1.02]"
          >
            <PhoneCall className="w-4 h-4 animate-bounce" />
            <span>Emergency Dial: 911</span>
          </a>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-2xl bg-white hover:bg-rose-50 text-rose-900 font-bold text-xs border border-rose-300 transition-colors shadow-2xs"
          >
            <span>{isExpanded ? 'Hide Emergency Numbers' : 'View Verified Hotlines'}</span>
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Verified Hotlines List */}
      {isExpanded && (
        <div className="relative z-10 mt-5 pt-4 border-t border-rose-200/80 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Verified Regional & National Emergency Hotlines (Negros Island Region)
            </span>
            <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              Admin Verified
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {contacts.map((contact) => (
              <div 
                key={contact.id}
                className="p-3 rounded-2xl bg-white border border-rose-200/90 hover:border-rose-400 transition-colors text-xs flex flex-col justify-between shadow-2xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="font-extrabold text-slate-900 leading-snug">{contact.name}</span>
                    <span className="shrink-0 text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                      {contact.available}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mb-2 leading-relaxed">{contact.description}</p>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="font-mono font-black text-rose-700 text-xs tracking-wide">
                    {contact.number}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(contact.number)}
                      title="Copy number"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                    >
                      {copiedNumber === contact.number ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <a
                      href={`tel:${contact.number.replace(/[^0-9+]/g, '')}`}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] flex items-center gap-1 transition-colors"
                    >
                      <PhoneCall className="w-3 h-3" />
                      <span>Call</span>
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>


        </div>
      )}
    </div>
  );
};
