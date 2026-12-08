import React from 'react';
import { EyeOff } from 'lucide-react';

interface HeaderProps {
  onOpenEncryptionVault: () => void;
  onQuickExit: () => void;
  onOpenAdminAccess: () => void;
  onOpenNotifications?: () => void;
  unreadNotificationsCount?: number;
  onSignOut?: () => void;
  isDatabaseConnected?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  onQuickExit,
}) => {
  return (
    <header className="sticky top-0 z-40 bg-gradient-to-r from-blue-700 via-blue-600 to-sky-600 text-white shadow-lg shadow-blue-900/15 border-b border-blue-500/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-20">
          
          {/* CampuSaya Logo & Title */}
          <div className="flex items-center gap-3.5 group">
            <div className="relative w-13 h-13 rounded-2xl p-0.5 shadow-md shadow-blue-950/20 bg-gradient-to-tr from-amber-300 via-amber-400 to-white overflow-hidden shrink-0">
              <img
                src="/campusaya_logo.jpg"
                alt="CampuSaya Logo"
                className="w-full h-full object-cover rounded-[14px] bg-white"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            </div>
            
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-2xl tracking-tight text-white font-sans drop-shadow-xs">
                  Campu<span className="text-amber-300">Saya</span>
                </span>
                <span className="hidden sm:inline-block text-[10px] uppercase font-extrabold tracking-widest px-2.5 py-0.5 rounded-full bg-white/20 text-white border border-white/30 backdrop-blur-sm">
                  Student Safety Portal
                </span>
              </div>
              <p className="text-[11px] text-sky-100 hidden sm:block font-semibold">
                Resilient Minds · Kind Hearts · Zero Hate
              </p>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex items-center gap-2.5">
            {/* Quick Exit / Panic Button */}
            <button
              onClick={onQuickExit}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-900/30 hover:shadow-rose-900/50 transition-all border border-rose-400 hover:scale-[1.02]"
              title="Quickly exit this site and hide your screen (Esc x 2)"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quick Exit</span>
              <span className="text-[10px] bg-rose-900/80 px-1 py-0.5 rounded text-rose-100 font-mono">
                ESC
              </span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
