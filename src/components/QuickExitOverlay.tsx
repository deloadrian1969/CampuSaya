import React from 'react';
import { Search, Globe, ArrowLeft } from 'lucide-react';

interface QuickExitOverlayProps {
  isActive: boolean;
  onRestore: () => void;
}

export const QuickExitOverlay: React.FC<QuickExitOverlayProps> = ({
  isActive,
  onRestore,
}) => {
  if (!isActive) return null;

  return (
    <div className="fixed inset-0 z-50 bg-white text-slate-800 font-sans p-6 flex flex-col justify-between overflow-y-auto">
      {/* Neutral Google / Academic Disguise */}
      <div className="max-w-3xl mx-auto w-full pt-8 sm:pt-16">
        <div className="text-center mb-8">
          <div className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-700 mb-6 font-serif">
            <span className="text-blue-500">G</span>
            <span className="text-red-500">o</span>
            <span className="text-yellow-500">o</span>
            <span className="text-blue-500">g</span>
            <span className="text-green-500">l</span>
            <span className="text-red-500">e</span>
          </div>

          <div className="relative max-w-xl mx-auto">
            <div className="flex items-center w-full px-4 py-3 rounded-full border border-slate-300 shadow-sm hover:shadow-md transition-shadow bg-white">
              <Search className="w-5 h-5 text-slate-400 mr-3" />
              <input
                type="text"
                readOnly
                value="Cellular respiration and photosynthesis study notes biology 10th grade"
                className="w-full text-sm text-slate-700 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Dummy Search Results */}
        <div className="space-y-6 max-w-2xl mx-auto pt-6 text-left">
          <div className="border-b border-slate-100 pb-4">
            <span className="text-xs text-slate-500 block mb-1">https://www.khanacademy.org › science › biology</span>
            <h3 className="text-base text-blue-700 hover:underline font-medium">
              Intro to photosynthesis (article) | Khan Academy
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Photosynthesis is the process in which light energy is converted to chemical energy in the form of sugars. In a process driven by light energy, glucose molecules are constructed from water and carbon dioxide.
            </p>
          </div>

          <div className="border-b border-slate-100 pb-4">
            <span className="text-xs text-slate-500 block mb-1">https://en.wikipedia.org › wiki › Cellular_respiration</span>
            <h3 className="text-base text-blue-700 hover:underline font-medium">
              Cellular respiration - Wikipedia
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Cellular respiration is the set of metabolic reactions and processes that take place in the cells of organisms to convert biochemical energy from nutrients into adenosine triphosphate (ATP).
            </p>
          </div>
        </div>
      </div>

      {/* Discrete return button at bottom */}
      <div className="max-w-2xl mx-auto w-full pt-8 pb-4 flex justify-between items-center text-xs text-slate-400">
        <span>Google Search • Safe Browsing</span>
        <button
          onClick={onRestore}
          className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium transition-colors flex items-center gap-1.5"
          title="Return to SAFELine portal when clear"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Resume SAFELine Portal</span>
        </button>
      </div>
    </div>
  );
};
