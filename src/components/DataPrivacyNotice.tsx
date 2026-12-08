import React, { useState } from 'react';
import {
  Shield,
  ShieldCheck,
  Lock,
  FileText,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  CheckCircle2,
  AlertCircle,
  Eye,
  Key,
  X
} from 'lucide-react';

interface DataPrivacyNoticeProps {
  mode: 'report' | 'help';
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string | null;
  touched?: boolean;
}

export const DataPrivacyNotice: React.FC<DataPrivacyNoticeProps> = ({
  mode,
  checked,
  onChange,
  error,
  touched,
}) => {
  const [showFullNoticeModal, setShowFullNoticeModal] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const isReport = mode === 'report';

  return (
    <div className="w-full">
      {/* Standalone Data Privacy Notice Card */}
      <div
        className={`rounded-2xl border-2 transition-all p-4 ${
          checked
            ? 'bg-gradient-to-br from-emerald-50/90 via-sky-50/50 to-white border-emerald-400/80 shadow-sm'
            : touched && error
            ? 'bg-rose-50/60 border-rose-300 ring-2 ring-rose-300/20'
            : 'bg-gradient-to-br from-sky-50/80 via-white to-blue-50/40 border-sky-200/90 hover:border-sky-300 shadow-xs'
        }`}
      >
        {/* Header with Badges */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-start gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                checked
                  ? 'bg-emerald-600 text-white'
                  : 'bg-blue-600 text-white'
              }`}
            >
              {checked ? (
                <ShieldCheck className="w-5 h-5 text-white" />
              ) : (
                <Shield className="w-5 h-5 text-white" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                  Data Privacy Act of 2012 (R.A. 10173)
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                  <Lock className="w-2.5 h-2.5" />
                  <span>AES-256 Protected</span>
                </span>
              </div>
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                Data Privacy & Statutory Protection Notice
              </h4>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowFullNoticeModal(true)}
            className="text-[11px] font-bold text-blue-700 hover:text-blue-900 underline flex items-center gap-1 shrink-0 px-2 py-1 rounded-lg hover:bg-blue-100/50 transition-colors"
          >
            <span>Full Legal Text</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        {/* Core Statutory Summary */}
        <p className="text-xs text-slate-700 leading-relaxed mb-3">
          {isReport
            ? 'Pursuant to the Data Privacy Act of 2012 (R.A. 10173) and the Campus Child Protection Policy, your incident statement, evidence, and contact handles (if provided) are collected strictly for confidential student safety triage, incident mitigation, and crisis resolution.'
            : 'In compliance with the Data Privacy Act of 2012 (R.A. 10173) and Counselor-Client Confidentiality guidelines, your consultation request and personal notes are handled exclusively by certified guidance counselors for non-punitive support and mental health care.'}
        </p>

        {/* 4 Core Pillars Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3 text-[11px]">
          <div className="p-2.5 rounded-xl bg-white/90 border border-sky-100 shadow-2xs flex items-start gap-2">
            <Lock className="w-3.5 h-3.5 text-blue-600 mt-0.5 shrink-0" />
            <div>
              <strong className="text-slate-900 block font-bold">Server-Side AES-256-GCM Encryption</strong>
              <span className="text-slate-600 leading-tight block">
                Server-side AES-256-GCM encryption keeps your narrative unreadable to unauthorized parties.
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-white/90 border border-sky-100 shadow-2xs flex items-start gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <strong className="text-slate-900 block font-bold">Role-Based Access Control</strong>
              <span className="text-slate-600 leading-tight block">
                Strict access restricted to designated guidance professionals and safety triage staff.
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-white/90 border border-sky-100 shadow-2xs flex items-start gap-2">
            <Key className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <strong className="text-slate-900 block font-bold">Data Subject Rights</strong>
              <span className="text-slate-600 leading-tight block">
                Right to be informed, right to access & rectify via your Tracking Code and PIN, and right to privacy.
              </span>
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-white/90 border border-sky-100 shadow-2xs flex items-start gap-2">
            <FileText className="w-3.5 h-3.5 text-purple-600 mt-0.5 shrink-0" />
            <div>
              <strong className="text-slate-900 block font-bold">Zero Unauthorized Sharing</strong>
              <span className="text-slate-600 leading-tight block">
                Never sold, rented, or distributed to third parties. Safe, voluntary, and non-retaliatory.
              </span>
            </div>
          </div>
        </div>

        {/* Collapsible Key Rights Accordion */}
        <div className="border-t border-sky-100 pt-2 mb-3">
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-[11px] font-bold text-slate-700 hover:text-blue-700 flex items-center justify-between w-full py-1 text-left"
          >
            <span className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-blue-600" />
              <span>Your Statutory Rights as a Data Subject under R.A. 10173</span>
            </span>
            {isExpanded ? (
              <ChevronUp className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
          </button>

          {isExpanded && (
            <div className="mt-2 text-[11px] text-slate-600 space-y-1.5 bg-white/95 p-3 rounded-xl border border-sky-100 leading-relaxed">
              <div className="flex items-start gap-2">
                <span className="font-bold text-slate-800 shrink-0">1. Right to be Informed:</span>
                <span>You are notified before data collection of how and why your information is handled.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold text-slate-800 shrink-0">2. Right to Access & PIN:</span>
                <span>Access your case status and communications at any time with your private Tracking Code and PIN.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold text-slate-800 shrink-0">3. Right to Rectification:</span>
                <span>Provide supplemental evidence or corrections directly through the encrypted case thread.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold text-slate-800 shrink-0">4. Right to Erasure / Blocking:</span>
                <span>Records are archived securely and disposed of following standard school retention schedules.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="font-bold text-slate-800 shrink-0">5. Right to Redress:</span>
                <span>Direct inquiries or complaints to our Campus Data Protection Officer at <span className="font-mono text-blue-700 font-semibold">dpo@campusaya.edu.ph</span>.</span>
              </div>
            </div>
          )}
        </div>

        {/* Mandatory Acknowledgment Checkbox */}
        <label className="flex items-start gap-3 cursor-pointer pt-2 border-t border-sky-100">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 bg-white cursor-pointer"
          />
          <div className="text-xs text-slate-800 leading-snug">
            <span className="font-bold text-slate-900 block mb-0.5 flex items-center gap-1.5">
              <span>Data Privacy Act Compliance Acknowledgment & Consent</span>
              <span className="text-rose-600 font-extrabold">*</span>
              {checked && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 inline" />
              )}
            </span>
            <span className="text-slate-600">
              {isReport
                ? 'I acknowledge the Data Privacy Notice under the Data Privacy Act of 2012 (R.A. 10173). I consent to the confidential collection, server-side AES-256-GCM encryption, and triage processing of this incident solely for student safety and campus protection.'
                : 'I acknowledge the Data Privacy Notice under the Data Privacy Act of 2012 (R.A. 10173). I consent to licensed guidance counselors processing my consultation details for confidential student support and care.'}
            </span>
          </div>
        </label>

        {touched && error && (
          <p className="mt-2 text-[11px] text-rose-600 font-bold flex items-center gap-1 pl-7">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
            <span>{error}</span>
          </p>
        )}
      </div>

      {/* Full Statutory Privacy Policy Modal */}
      {showFullNoticeModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/75 backdrop-blur-md p-4 sm:p-6 flex items-center justify-center min-h-screen">
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border-2 border-sky-100 overflow-hidden text-slate-800 my-8">
            {/* Header */}
            <div className="p-5 bg-gradient-to-r from-blue-700 via-blue-800 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center text-xl shrink-0">
                  ⚖️
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black leading-tight text-white">
                    Data Privacy Notice (Republic Act No. 10173)
                  </h3>
                  <p className="text-xs text-sky-200">
                    Data Privacy Act of 2012 (R.A. 10173) &amp; National Privacy Commission (NPC) Compliance Standards
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFullNoticeModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Policy Body */}
            <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4 text-xs leading-relaxed text-slate-700">
              <section className="space-y-1.5 p-3 rounded-2xl bg-sky-50/60 border border-sky-100">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide text-blue-900">
                  1. Declaration of Policy & Legal Basis
                </h5>
                <p>
                  CampuSaya operates in strict conformity with the{' '}
                  <strong>Data Privacy Act of 2012 (R.A. 10173)</strong> of the Philippines, its Implementing Rules and
                  Regulations (IRR), applicable National Privacy Commission (NPC) circulars, the DepEd Child
                  Protection Policy, and higher education campus safety frameworks.
                </p>
              </section>

              <section className="space-y-1.5">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  2. Purpose and Scope of Data Processing
                </h5>
                <p>
                  Any personal information, sensitive personal information, or privileged communications provided
                  through this portal are gathered solely for the following specified, legitimate, and proportional
                  purposes:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  <li>Incident triage, verification, and non-retaliatory threat assessment;</li>
                  <li>Psychosocial support and guidance counselor intervention;</li>
                  <li>Campus physical and digital safety mitigation;</li>
                  <li>Maintaining an encrypted audit trail accessible exclusively to authorized case workers.</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  3. Server-Side Cryptographic Safeguards
                </h5>
                <p>
                  In compliance with Section 20 of R.A. 10173 (Security of Personal Information), technical security
                  measures include authenticated <strong>AES-256-GCM authenticated encryption</strong>, TLS 1.3 in-transit
                  protection, SHA-256 PIN hashing, and malware scanning of all attachments prior to storage.
                </p>
              </section>

              <section className="space-y-1.5">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  4. Confidentiality and Non-Disclosure Protocols
                </h5>
                <p>
                  Case records are accessible strictly on a need-to-know, role-based clearance model (Designated
                  Guidance Counselors, Mental Wellness Professionals, and Safety Officers). Personnel are bound by sworn
                  non-disclosure agreements. No personal data is commercialized, leased, or disclosed to unauthorized
                  personnel or outside parties without lawful court order or imminent, severe danger to life.
                </p>
              </section>

              <section className="space-y-1.5">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  5. Rights of the Data Subject
                </h5>
                <p>
                  Under Sections 16 and 18 of Republic Act No. 10173, student reporters and clients possess the following
                  rights:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-slate-600">
                  <li><strong>Right to be Informed:</strong> To understand how data is collected and processed.</li>
                  <li><strong>Right to Access:</strong> To view case history securely via Tracking Code and 6-digit PIN.</li>
                  <li><strong>Right to Rectification:</strong> To dispute or correct inaccurate details in the case timeline.</li>
                  <li><strong>Right to Erasure or Blocking:</strong> To request deletion or blocking of records where permitted.</li>
                  <li><strong>Right to Damages:</strong> To be indemnified for damages due to inaccurate or unlawful processing.</li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h5 className="font-bold text-slate-900 text-xs uppercase tracking-wide">
                  6. Contact the Data Protection Officer (DPO)
                </h5>
                <p>
                  For inquiries, requests regarding data subject rights, or privacy concerns, you may contact our
                  designated Campus Data Protection Officer:
                </p>
                <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 font-mono text-[11px]">
                  <strong>Campus Data Protection Office (DPO)</strong>
                  <br />
                  Email:
                  <br />
                  Hotline: 
                </div>
              </section>
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 font-medium">
                Republic Act No. 10173 · Data Privacy Act Compliance
              </span>
              <button
                type="button"
                onClick={() => {
                  onChange(true);
                  setShowFullNoticeModal(false);
                }}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-all"
              >
                Acknowledge & Accept
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
