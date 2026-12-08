import React, { useEffect, useState } from 'react';
import {
  Bell,
  AlertTriangle,
  MessageSquare,
  Radio,
  X,
  ExternalLink,
  Volume2,
  VolumeX,
  ShieldAlert,
  ArrowRight
} from 'lucide-react';
import {
  PushNotificationItem,
  subscribeToPushToast,
  dismissToast,
  removeNotification,
  isSoundEnabled,
  setSoundEnabled,
} from '../services/pushNotificationService';

export const PushNotificationToast: React.FC = () => {
  const [toast, setToast] = useState<PushNotificationItem | null>(null);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [progress, setProgress] = useState(100);

  useEffect(() => {
    const unsub = subscribeToPushToast((newToast) => {
      setToast(newToast);
      setProgress(100);
    });
    return () => unsub();
  }, []);

  // 8-second auto dismiss timer with visual progress bar
  useEffect(() => {
    if (!toast) return;

    const interval = 100;
    const totalDuration = 8000;
    const step = (interval / totalDuration) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev <= step) {
          clearInterval(timer);
          dismissToast();
          return 0;
        }
        return prev - step;
      });
    }, interval);

    return () => clearInterval(timer);
  }, [toast]);

  if (!toast) return null;

  const handleToggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  const handleAction = () => {
    if (toast.onClick) {
      toast.onClick();
    }
    removeNotification(toast.id);
    dismissToast();
  };

  const isIncident = toast.type === 'incident';
  const isDirectMessage = toast.type === 'direct_message';

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-20 right-4 z-50 w-full max-w-sm sm:max-w-md animate-in slide-in-from-top-4 duration-300 pointer-events-auto"
    >
      <div
        onClick={handleAction}
        className={`group relative overflow-hidden rounded-2xl p-4 shadow-2xl backdrop-blur-xl border cursor-pointer transition-all duration-200 transform hover:-translate-y-0.5 ${
          isIncident
            ? 'bg-slate-900/95 border-rose-500/70 text-slate-100 shadow-rose-950/40 ring-1 ring-rose-500/40'
            : isDirectMessage
            ? 'bg-slate-900/95 border-sky-500/70 text-slate-100 shadow-sky-950/40 ring-1 ring-sky-500/40'
            : 'bg-slate-900/95 border-amber-500/70 text-slate-100 shadow-amber-950/40 ring-1 ring-amber-500/40'
        }`}
      >
        {/* Progress Bar Header */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-slate-800">
          <div
            className={`h-full transition-all ease-linear ${
              isIncident ? 'bg-rose-500' : isDirectMessage ? 'bg-sky-400' : 'bg-amber-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="flex items-start gap-3 pt-1">
          {/* Icon Badge */}
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-md ${
              isIncident
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                : isDirectMessage
                ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
            }`}
          >
            {isIncident ? (
              <ShieldAlert className="w-5 h-5 animate-pulse" />
            ) : isDirectMessage ? (
              <MessageSquare className="w-5 h-5" />
            ) : (
              <Radio className="w-5 h-5" />
            )}
          </div>

          {/* Text Content */}
          <div className="flex-1 min-w-0 pr-6">
            <div className="flex items-center gap-2 mb-1">
              <span
                className={`text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                  isIncident
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : isDirectMessage
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                }`}
              >
                {isIncident
                  ? 'Intake Triage Alert'
                  : isDirectMessage
                  ? 'Direct Message'
                  : 'Group Broadcast'}
              </span>
              <span className="text-[10px] text-slate-400">Just now</span>
            </div>

            <h4 className="text-xs font-bold text-white tracking-tight line-clamp-1 group-hover:text-amber-300 transition-colors">
              {toast.title}
            </h4>
            <p className="text-[11px] text-slate-300 leading-snug mt-1 line-clamp-2">
              {toast.body}
            </p>

            {/* Click to Action Button */}
            <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-slate-800/80">
              <span className="text-[11px] font-bold text-amber-400 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                {isIncident ? 'Review Case in Queue' : 'Open in Messaging'}
                <ArrowRight className="w-3 h-3" />
              </span>

              {/* Sound Toggle */}
              <button
                type="button"
                onClick={handleToggleSound}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                title={soundOn ? 'Sound alerts enabled' : 'Sound alerts muted'}
              >
                {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-rose-400" />}
              </button>
            </div>
          </div>

          {/* Dismiss Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              dismissToast();
            }}
            className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
