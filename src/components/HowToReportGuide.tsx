import React from 'react';
import { 
  Camera, 
  ShieldCheck, 
  KeyRound, 
  HeartHandshake, 
  ArrowRight, 
  CheckCircle2, 
  Lock, 
  HelpCircle,
  FileCheck
} from 'lucide-react';

interface HowToReportGuideProps {
  onOpenReport: () => void;
  onOpenCheckCase: () => void;
  onOpenHelp?: () => void;
}

export const HowToReportGuide: React.FC<HowToReportGuideProps> = ({
  onOpenReport,
  onOpenCheckCase,
  onOpenHelp,
}) => {
  const steps = [
    {
      number: '1',
      title: 'Document & Save Evidence',
      subtitle: 'Capture Screenshots & Preserve Details',
      icon: Camera,
      description:
        'Save clear screenshots of abusive direct messages, group chat harassment, cyberbullying posts, fake accounts, or threats. Make sure account handles, URLs, and timestamps are visible.',
      badgeText: 'Do Not Delete or Reply',
      advice: 'Avoid arguing or confronting the person. Safely preserve the evidence first.',
    },
    {
      number: '2',
      title: 'Choose Your Safe Reporting Mode',
      subtitle: 'Completely Anonymous or Identified',
      icon: ShieldCheck,
      description:
        'You have full control over your privacy. Submit anonymously with no name or contact recorded, or include your name for direct, private check-ins from a certified mental wellness professional.',
      badgeText: 'AES-256 Encrypted',
      action: {
        label: 'Start a Report Now',
        handler: onOpenReport,
      },
      advice: 'Both options protect you under school child protection policies and PRO NIR safety protocols.',
    },
    {
      number: '3',
      title: 'Save Your Tracking Code & PIN',
      subtitle: 'Your Confidential Digital Key',
      icon: KeyRound,
      description:
        'Immediately after submitting, you will receive a unique 8-character Case Tracking Code and a 6-digit Secret PIN. Download or screenshot your voucher to check for counselor updates.',
      badgeText: 'Two-Way Confidential Chat',
      action: {
        label: 'Check Existing Case',
        handler: onOpenCheckCase,
      },
      advice: 'Never share your PIN with anyone other than your trusted counselor or guardian.',
    },
    {
      number: '4',
      title: 'Receive Protection & Resolution',
      subtitle: 'Campus Safety Intervention & Student Protection',
      icon: HeartHandshake,
      description:
        'Campus safety officers and school coordinators evaluate your report, initiate discreet violence prevention interventions, protect students from retaliation, and ensure school safety.',
      badgeText: 'Zero Retaliation Policy',
      advice: 'You will never get into trouble for reporting school violence or seeking safety protection.',
    },
  ];

  return (
    <div className="rounded-3xl bg-white border-2 border-sky-100 shadow-xl shadow-sky-950/5 overflow-hidden transition-all">
      {/* Top Banner styled like the official CampuSaya infographic */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 px-6 sm:px-8 py-6 text-white relative overflow-hidden">
        {/* Subtle decorative circles */}
        <div className="absolute -top-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-40 h-40 bg-amber-400/20 rounded-full blur-xl pointer-events-none" />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 p-1 backdrop-blur-sm border border-white/30 flex items-center justify-center shrink-0 shadow-inner">
              <img
                src="/campusaya_logo.jpg"
                alt="CampuSaya"
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase font-extrabold tracking-widest text-amber-300 bg-amber-400/20 px-2.5 py-0.5 rounded-full border border-amber-300/30">
                  Student Safety Guide
                </span>
                <span className="text-xs text-sky-100 hidden sm:inline">· Confidential & Friendly</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase mt-0.5 font-sans">
                HOW TO REPORT
              </h2>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 border border-white/20 text-xs font-semibold text-white">
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              <span>Server-Side AES-256-GCM Encrypted</span>
            </div>
            <p className="text-[11px] text-sky-100 mt-1">
              Follow these 4 simple steps to protect yourself or a classmate
            </p>
          </div>
        </div>
      </div>

      {/* Stepped Workflow Grid */}
      <div className="p-6 sm:p-8 bg-gradient-to-b from-sky-50/40 via-white to-amber-50/20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {steps.map((st) => {
            const Icon = st.icon;
            return (
              <div
                key={st.number}
                className="relative bg-white rounded-2xl p-5 sm:p-6 border-2 border-slate-100 hover:border-sky-300 shadow-sm hover:shadow-md transition-all flex flex-col justify-between group"
              >
                <div>
                  {/* Step Header with Cheerful Sunny Yellow Circle Badge */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-amber-400 to-amber-300 text-amber-950 font-black text-lg flex items-center justify-center shadow-md shadow-amber-400/30 border-2 border-white ring-2 ring-amber-400/50 shrink-0 group-hover:scale-105 transition-transform">
                        {st.number}
                      </div>
                      <div>
                        <h3 className="font-extrabold text-base sm:text-lg text-slate-900 tracking-tight leading-snug group-hover:text-blue-700 transition-colors">
                          {st.title}
                        </h3>
                        <p className="text-xs font-semibold text-sky-700">
                          {st.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Body description */}
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-2">
                    {st.description}
                  </p>

                  {/* Friendly Advice Callout */}
                  <div className="mt-3.5 p-2.5 rounded-xl bg-sky-50/70 border border-sky-100/80 text-[11px] text-sky-900 flex items-start gap-2">
                    <span className="text-amber-500 font-bold shrink-0">💡</span>
                    <span className="font-medium">{st.advice}</span>
                  </div>
                </div>

                {/* Footer Action / Badge */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500 tracking-wide uppercase">
                    {st.badgeText}
                  </span>

                  {st.action && (
                    <button
                      onClick={st.action.handler}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm shadow-blue-500/20 transition-all hover:translate-x-0.5"
                    >
                      <span>{st.action.label}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Friendly Student Reassurance Card */}
        <div className="mt-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-sky-50 to-blue-50 border border-amber-200/60 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-amber-950 font-bold flex items-center justify-center shrink-0 text-xl shadow-sm">
              🛡️
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                You are safe here. Zero retaliation or penalty for reporting.
              </h4>
              <p className="text-xs text-slate-600 mt-0.5">
                Every report is treated with the highest confidentiality in accordance with the DepEd Child Protection Policy & Republic Act No. 10627 (Anti-Bullying Act).
              </p>
            </div>
          </div>

          <button
            onClick={onOpenReport}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-extrabold uppercase tracking-wider shadow-md shadow-amber-500/20 transition-all shrink-0 hover:scale-[1.02]"
          >
            Report an Incident Now
          </button>
        </div>
      </div>
    </div>
  );
};
