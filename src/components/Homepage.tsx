import React, { useState } from 'react';
import { 
  ShieldCheck, 
  ChevronRight,
  Sparkles,
  ArrowRight,
  BookOpen,
  MessageCircle,
  HelpCircle,
  Sun,
  Flame,
  FileText
} from 'lucide-react';
import { HowToReportGuide } from './HowToReportGuide';
import { ResponseGuidelines } from './ResponseGuidelines';
import { EmergencySafetyNotice } from './EmergencySafetyNotice';

interface HomepageProps {
  onOpenReport: () => void;
  onOpenHelp: () => void;
  onOpenCheckCase: () => void;
  onOpenEmergency: () => void;
  onOpenEncryptionVault?: () => void;
}

export const Homepage: React.FC<HomepageProps> = ({
  onOpenReport,
  onOpenHelp,
  onOpenCheckCase,
  onOpenEmergency,
  onOpenEncryptionVault: _onOpenEncryptionVault,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'actions' | 'guide' | 'guidelines'>('all');

  return (
    <div className="py-8 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto space-y-8">
      
      {/* Friendly Hero Banner & Visual Container */}
      <div className="relative rounded-3xl bg-white border-2 border-sky-100 shadow-xl shadow-sky-950/5 overflow-hidden p-6 sm:p-10 transition-all">
        {/* Soft cheerful background ambient blurs */}
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-sky-200/40 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-amber-200/40 rounded-full blur-3xl pointer-events-none" />

        {/* CampuSaya Brand Hero */}
        <div className="text-center mb-8 relative z-10">
          
          {/* Logo Emblem centered with warm sunny yellow ring */}
          <div className="flex justify-center mb-4">
            <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1.5 bg-gradient-to-tr from-blue-600 via-amber-400 to-rose-400 shadow-lg shadow-sky-500/20 hover:scale-105 transition-transform duration-300">
              <img
                src="/campusaya_logo.jpg"
                alt="CampuSaya Emblem"
                className="w-full h-full object-cover rounded-full bg-white border-2 border-white shadow-inner"
              />
              <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-amber-400 text-amber-950 flex items-center justify-center text-sm shadow-md border-2 border-white font-bold" title="Resilient Minds">
                ☀️
              </div>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold mb-3 shadow-xs">
            <ShieldCheck className="w-4 h-4 text-blue-600" />
            <span>Official Student Digital Safety & Incident Reporting Portal</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight text-slate-900 font-sans">
            Campu<span className="text-amber-500">Saya</span>
          </h1>
          <p className="mt-2 text-base sm:text-lg text-slate-700 font-bold tracking-wide">
            Student Digital Safety Portal
          </p>
          <p className="mt-1 text-xs sm:text-sm text-sky-800 font-semibold italic">
            “Resilient Minds. Kind Hearts. Zero Hate.”
          </p>

          {/* 3 Core Pillars from CampuSaya Emblem */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto mt-6 text-left">
            <div className="p-3 rounded-2xl bg-blue-50/80 border border-blue-200/80 flex items-center gap-3 shadow-xs hover:border-blue-300 transition-colors">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 font-extrabold text-xs shadow-sm">
                MIND
              </div>
              <div className="text-xs leading-tight">
                <strong className="text-blue-900 block font-bold">Handa ang Isip</strong>
                <span className="text-slate-600">Mental wellness & resilience</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-rose-50/80 border border-rose-200/80 flex items-center gap-3 shadow-xs hover:border-rose-300 transition-colors">
              <div className="w-9 h-9 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0 font-extrabold text-xs shadow-sm">
                PEER
              </div>
              <div className="text-xs leading-tight">
                <strong className="text-rose-900 block font-bold">See, Hear, Say</strong>
                <span className="text-slate-600">Support your classmates</span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 flex items-center gap-3 shadow-xs hover:border-emerald-300 transition-colors">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 font-extrabold text-xs shadow-sm">
                COMM
              </div>
              <div className="text-xs leading-tight">
                <strong className="text-emerald-900 block font-bold">Bantay Paaralan</strong>
                <span className="text-slate-600">Safe, caring campus network</span>
              </div>
            </div>
          </div>
        </div>

        {/* Prominent Emergency Safety Notice Banner */}
        <div className="relative z-10 max-w-2xl mx-auto mb-6">
          <EmergencySafetyNotice onOpenEmergencyModal={onOpenEmergency} />
        </div>

        {/* Section Navigation Tabs (Segmented Button Control) */}
        <div className="relative z-10 max-w-2xl mx-auto mb-6 p-1.5 rounded-2xl bg-slate-100 border border-slate-200/80 flex flex-wrap items-center justify-center gap-1 shadow-inner">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'all'
                ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            🌟 All Resources
          </button>
          <button
            onClick={() => setActiveTab('actions')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'actions'
                ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ⚡ Quick Actions
          </button>
          <button
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'guide'
                ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            📖 How to Report
          </button>
          <button
            onClick={() => setActiveTab('guidelines')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              activeTab === 'guidelines'
                ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            💬 Say vs Don't Say
          </button>
        </div>

        {/* The 4 Core Wireframe Action Cards */}
        {(activeTab === 'all' || activeTab === 'actions') && (
          <div className="space-y-4 max-w-2xl mx-auto relative z-10">
            
            {/* 1. 🚨 REPORT AN INCIDENT */}
            <button
              onClick={onOpenReport}
              className="w-full text-left group relative p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-rose-50/70 via-white to-rose-50/40 hover:from-rose-100/80 hover:to-white border-2 border-rose-300 hover:border-rose-500 shadow-sm hover:shadow-md transition-all duration-200 transform hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-rose-500/20"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-rose-500/30 group-hover:scale-105 transition-transform text-2xl sm:text-3xl">
                    🚨
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg sm:text-xl font-black tracking-wide text-slate-900 uppercase group-hover:text-rose-700 transition-colors">
                        REPORT AN INCIDENT
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] uppercase font-extrabold bg-rose-100 text-rose-800 border border-rose-200">
                        Confidential & Anonymous
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Report cyberbullying, harassment, threats, online stalking, or safety hazards with zero device tracking & AES-256 encryption.
                    </p>
                  </div>
                </div>
                <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-rose-100 text-rose-700 group-hover:bg-rose-500 group-hover:text-white transition-all">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </div>
            </button>

            {/* 2. 💬 ASK FOR HELP */}

          {/*
            <button
              onClick={onOpenHelp}
              className="w-full text-left group relative p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-sky-50/70 via-white to-sky-50/40 hover:from-sky-100/80 hover:to-white border-2 border-sky-300 hover:border-sky-500 shadow-sm hover:shadow-md transition-all duration-200 transform hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-sky-500/20"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-sky-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-sky-500/30 group-hover:scale-105 transition-transform text-2xl sm:text-3xl">
                    💬
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg sm:text-xl font-black tracking-wide text-slate-900 uppercase group-hover:text-sky-700 transition-colors">
                        ASK FOR HELP
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] uppercase font-extrabold bg-sky-100 text-sky-800 border border-sky-200">
                        Mental Health Care
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Talk to a mental wellness professional or safety advisor. Get immediate advice on digital safety, blocking harassers, or emotional support.
                    </p>
                  </div>
                </div>
                <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-sky-100 text-sky-700 group-hover:bg-sky-500 group-hover:text-white transition-all">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </div>
            </button>
            */}

            {/* 3. 📋 CHECK MY CASE */}
            <button
              onClick={onOpenCheckCase}
              className="w-full text-left group relative p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-indigo-50/70 via-white to-indigo-50/40 hover:from-indigo-100/80 hover:to-white border-2 border-indigo-300 hover:border-indigo-500 shadow-sm hover:shadow-md transition-all duration-200 transform hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-indigo-500/20"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-indigo-500/30 group-hover:scale-105 transition-transform text-2xl sm:text-3xl">
                    📋
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg sm:text-xl font-black tracking-wide text-slate-900 uppercase group-hover:text-indigo-700 transition-colors">
                        CHECK MY CASE
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] uppercase font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200">
                        Real-Time Tracking
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Enter your unique Case Tracking Code and Secret PIN to view live investigation status and exchange encrypted updates with counselors.
                    </p>
                  </div>
                </div>
                <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 group-hover:bg-indigo-600 group-hover:text-white transition-all">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </div>
            </button>

            {/* 4. 🆘 EMERGENCY INFORMATION (Commented out for now) */}
            {/*
            <button
              onClick={onOpenEmergency}
              className="w-full text-left group relative p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-amber-50/70 via-white to-amber-50/40 hover:from-amber-100/80 hover:to-white border-2 border-amber-300 hover:border-amber-500 shadow-sm hover:shadow-md transition-all duration-200 transform hover:-translate-y-0.5 focus:outline-none focus:ring-4 focus:ring-amber-500/20"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start sm:items-center gap-4">
                  <div className="w-13 h-13 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-amber-500/30 group-hover:scale-105 transition-transform text-2xl sm:text-3xl">
                    🆘
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg sm:text-xl font-black tracking-wide text-slate-900 uppercase group-hover:text-amber-700 transition-colors">
                        EMERGENCY INFORMATION
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] uppercase font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
                        24/7 Lifelines & NIR Police
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                      Immediate hotlines: Emergency 911, NCMH Crisis Hotline (1553), PRO NIR Campus Safety Liaison, and DepEd Child Protection.
                    </p>
                  </div>
                </div>
                <div className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-amber-100 text-amber-700 group-hover:bg-amber-500 group-hover:text-white transition-all">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </div>
            </button>
            */}
          </div>
        )}

      </div>

      {/* HOW TO REPORT GUIDE (From User's Uploaded Design) */}
      {(activeTab === 'all' || activeTab === 'guide') && (
        <section id="how-to-report">
          <HowToReportGuide
            onOpenReport={onOpenReport}
            onOpenCheckCase={onOpenCheckCase}
            onOpenHelp={onOpenHelp}
          />
        </section>
      )}

      {/* RESPONSE GUIDELINES: SAY vs DON'T SAY (From User's Uploaded Design) */}
      {(activeTab === 'all' || activeTab === 'guidelines') && (
        <section id="response-guidelines">
          <ResponseGuidelines
            onOpenReport={onOpenReport}
            onOpenHelp={onOpenHelp}
          />
        </section>
      )}
    </div>
  );
};
