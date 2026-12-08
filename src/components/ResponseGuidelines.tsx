import React from 'react';
import { 
  CheckCircle2, 
  XCircle, 
  Heart, 
  Sun, 
  Sparkles, 
  Shield, 
  MessageCircle, 
  ArrowRight,
  Smile
} from 'lucide-react';

interface ResponseGuidelinesProps {
  onOpenReport?: () => void;
  onOpenHelp?: () => void;
}

export const ResponseGuidelines: React.FC<ResponseGuidelinesProps> = ({
  onOpenReport,
  onOpenHelp,
}) => {
  const sayItems = [
    {
      quote: '“I believe you, and thank you for trusting me with this.”',
      meaning: 'Validates their vulnerability and lets them know they have been heard.',
    },
    {
      quote: '“It is not your fault that someone treated you this way.”',
      meaning: 'Directly removes harmful self-blame and guilt from the student.',
    },
    {
      quote: '“You are not alone. We are going to handle this together step by step.”',
      meaning: 'Provides reassurance of companionship so they don’t face the burden alone.',
    },
    {
      quote: '“What kind of support feels most comfortable and safe for you right now?”',
      meaning: 'Restores the student’s sense of agency and control over their safety.',
    },
    {
      quote: '“I am really proud of your courage to speak up.”',
      meaning: 'Reinforces that reporting or asking for help is an act of genuine strength.',
    },
  ];

  const dontSayItems = [
    {
      quote: '“Just ignore them or turn off your phone, it’s not real.”',
      issue: 'Minimizes the emotional distress and digital reality of the harassment.',
    },
    {
      quote: '“Why did you post or share that in the first place?”',
      issue: 'Harmful victim-blaming that shifts accountability away from the abuser.',
    },
    {
      quote: '“Are you sure you’re not just being dramatic or sensitive?”',
      issue: 'Invalidates their feelings and causes them to bottle up trauma.',
    },
    {
      quote: '“Don’t tell anyone, it might just make people angrier.”',
      issue: 'Forces harmful silence and allows the perpetrator to continue unchecked.',
    },
    {
      quote: '“That kind of stuff happens to everyone, toughen up.”',
      issue: 'Dismisses serious bullying and normalizes toxic peer behavior.',
    },
  ];

  return (
    <div className="rounded-3xl bg-white border-2 border-slate-100 shadow-xl shadow-slate-950/5 overflow-hidden transition-all">
      
      {/* Friendly Top Header with Brand & Sun/Heart Motif */}
      <div className="bg-gradient-to-r from-blue-700 via-sky-600 to-amber-500 px-6 sm:px-8 py-6 text-white relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-300/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-13 h-13 rounded-2xl bg-white/20 p-1 backdrop-blur-md border border-white/40 flex items-center justify-center shrink-0 shadow-md">
              <img
                src="/campusaya_logo.jpg"
                alt="CampuSaya Emblem"
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase font-extrabold tracking-widest text-amber-300 bg-amber-400/20 px-2.5 py-0.5 rounded-full border border-amber-300/30">
                  Peer & Staff Empathy Guide
                </span>
                <span className="text-xs text-sky-100 hidden sm:inline">· CampuSaya Compassion</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase mt-0.5 font-sans">
                RESPONSE GUIDELINES
              </h2>
            </div>
          </div>

          {/* Cheerful Sun Emblem & Resilient Badge */}
          <div className="flex items-center gap-3 bg-white/15 backdrop-blur-sm px-4 py-2 rounded-2xl border border-white/20 self-start md:self-auto">
            <div className="w-9 h-9 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center font-black text-sm shrink-0 shadow-sm animate-pulse">
              ☀️
            </div>
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-amber-200">
                Resilient
              </div>
              <div className="text-[11px] text-sky-100 font-medium">
                Minds. Kind Hearts. Zero Hate.
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Intro Text */}
      <div className="px-6 sm:px-8 pt-6 pb-2 bg-slate-50/60 border-b border-slate-100">
        <p className="text-xs sm:text-sm text-slate-700 font-medium max-w-3xl">
          When a classmate or student confides in you about online harassment, cyberbullying, or personal distress, your first response can shape their safety and emotional recovery. Use these evidence-based empathetic guidelines:
        </p>
      </div>

      {/* Side-by-Side SAY vs DON'T SAY Grid */}
      <div className="p-6 sm:p-8 bg-gradient-to-b from-slate-50/40 via-white to-sky-50/20 grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
        
        {/* 🟢 SAY THESE (Green / Emerald) */}
        <div className="rounded-2xl bg-emerald-50/70 border-2 border-emerald-300 p-5 sm:p-6 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-emerald-200/80">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-base sm:text-lg text-emerald-900 tracking-tight uppercase">
                    SAY THESE
                  </h3>
                  <span className="text-[11px] font-bold text-emerald-700">
                    Empathetic & Validating Responses
                  </span>
                </div>
              </div>
              <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-emerald-200/70 text-emerald-900">
                DO
              </span>
            </div>

            {/* List of Quotes */}
            <div className="space-y-3.5">
              {sayItems.map((item, idx) => (
                <div 
                  key={idx}
                  className="p-3.5 rounded-xl bg-white border border-emerald-200 shadow-xs hover:border-emerald-400 transition-colors"
                >
                  <div className="text-xs sm:text-sm font-bold text-emerald-950 leading-snug">
                    {item.quote}
                  </div>
                  <div className="text-[11px] text-emerald-700 font-medium mt-1">
                    ✓ {item.meaning}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Green Tip Box */}
          <div className="mt-5 p-3 rounded-xl bg-emerald-100/70 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
            <Heart className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <strong>Peer Care Tip:</strong> Stay calm, maintain an unhurried tone, and offer to sit with them while they report through CampuSaya or speak to a counselor.
            </div>
          </div>
        </div>

        {/* 🔴 DON'T SAY THESE (Red / Coral) */}
        <div className="rounded-2xl bg-rose-50/70 border-2 border-rose-300 p-5 sm:p-6 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-rose-200/80">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <XCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-base sm:text-lg text-rose-900 tracking-tight uppercase">
                    DON’T SAY THESE
                  </h3>
                  <span className="text-[11px] font-bold text-rose-700">
                    Avoid Minimizing or Blaming
                  </span>
                </div>
              </div>
              <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-rose-200/70 text-rose-900">
                AVOID
              </span>
            </div>

            {/* List of Quotes */}
            <div className="space-y-3.5">
              {dontSayItems.map((item, idx) => (
                <div 
                  key={idx}
                  className="p-3.5 rounded-xl bg-white border border-rose-200 shadow-xs hover:border-rose-400 transition-colors"
                >
                  <div className="text-xs sm:text-sm font-bold text-rose-950 leading-snug line-through decoration-rose-400">
                    {item.quote}
                  </div>
                  <div className="text-[11px] text-rose-700 font-medium mt-1">
                    ✗ {item.issue}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Red Warning Box */}
          <div className="mt-5 p-3 rounded-xl bg-rose-100/70 border border-rose-200 text-xs text-rose-900 flex items-start gap-2">
            <span className="text-rose-600 font-bold shrink-0">⚠️</span>
            <div>
              <strong>Safety Reminder:</strong> Never blame the target, never force a confrontation with the bully, and never promise silence if there is an imminent risk of bodily harm.
            </div>
          </div>
        </div>

      </div>

      {/* Footer Banner */}
      <div className="px-6 sm:px-8 py-4 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Smile className="w-4 h-4 text-amber-500" />
          <span>Together we build a kinder, safer Philippine school community.</span>
        </div>

        <div className="flex items-center gap-3">
          {onOpenReport && (
            <button
              onClick={onOpenReport}
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-sm"
            >
              Submit a Safe Report
            </button>
          )}
        </div>
      </div>

    </div>
  );
};
