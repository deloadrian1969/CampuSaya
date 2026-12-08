import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  QrCode,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Trash2,
} from 'lucide-react';
import {
  fetchMfaStatus,
  initiateBackendTotpEnrollment,
  confirmBackendTotpEnrollment,
  unenrollBackendTotp,
  isValid6DigitPin,
  MfaEnrollInitResponse,
} from '../../services/mfaService';
import { AdminUser } from '../../types/safeline';

interface MfaSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: AdminUser | null;
  onStatusChanged?: (totpEnabled: boolean) => void;
}

export const MfaSecurityModal: React.FC<MfaSecurityModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onStatusChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Enrollment flow
  const [enrollmentData, setEnrollmentData] = useState<MfaEnrollInitResponse | null>(null);
  const [enrollPin, setEnrollPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Unenrollment flow
  const [showUnenrollForm, setShowUnenrollForm] = useState(false);
  const [unenrollPin, setUnenrollPin] = useState('');

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMfaStatus();
      setTotpEnabled(Boolean(data.totpEnabled));
    } catch (err: any) {
      setError(err.message || 'Unable to load MFA status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setEnrollmentData(null);
      setEnrollPin('');
      setUnenrollPin('');
      setShowUnenrollForm(false);
      setSuccessMsg(null);
      setError(null);
      loadStatus();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleStartEnroll = async () => {
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const data = await initiateBackendTotpEnrollment();
      setEnrollmentData(data);
      setEnrollPin('');
    } catch (err: any) {
      setError(err.message || 'Failed to generate authenticator QR code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollmentData) return;
    if (!isValid6DigitPin(enrollPin)) {
      setError('Please enter a valid 6-digit numeric code from Google Authenticator.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await confirmBackendTotpEnrollment(enrollmentData.challengeId, enrollPin);
      setTotpEnabled(true);
      setEnrollmentData(null);
      setEnrollPin('');
      setSuccessMsg('Google Authenticator (TOTP) MFA is now active and stored in PostgreSQL.');
      onStatusChanged?.(true);
    } catch (err: any) {
      setError(err.message || 'Verification failed. Please check your 6-digit code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmUnenroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid6DigitPin(unenrollPin)) {
      setError('Enter the current 6-digit code from your authenticator app to confirm removal.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await unenrollBackendTotp(unenrollPin);
      setTotpEnabled(false);
      setShowUnenrollForm(false);
      setUnenrollPin('');
      setSuccessMsg('Authenticator factor removed. You can enroll a new device below or on next login.');
      onStatusChanged?.(false);
    } catch (err: any) {
      setError(err.message || 'Failed to remove authenticator factor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopySecret = () => {
    if (!enrollmentData?.secret) return;
    navigator.clipboard.writeText(enrollmentData.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/85 backdrop-blur-md p-4 sm:p-6 flex justify-center items-center min-h-screen">
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/95">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Google Authenticator (TOTP) MFA</h2>
              <p className="text-[11px] text-slate-400">
                RFC 6238 Two-Factor Security • PostgreSQL Verified
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {currentUser && (
            <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
              <div>
                <div className="font-bold text-white">{currentUser.fullName}</div>
                <div className="text-slate-400">
                  @{currentUser.username} {currentUser.email ? `• ${currentUser.email}` : ''}
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                  totpEnabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {loading ? 'Checking...' : totpEnabled ? 'MFA Active' : 'Not Enrolled'}
              </span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>{successMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-slate-400 text-xs space-y-2">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto text-emerald-400" />
              <p>Loading authenticator status from PostgreSQL...</p>
            </div>
          ) : enrollmentData ? (
            <form onSubmit={handleConfirmEnroll} className="space-y-4">
              <div className="text-xs text-slate-300 leading-relaxed">
                Scan this QR code with <strong>Google Authenticator</strong> (or any RFC 6238 TOTP app), then enter the 6-digit code to activate MFA.
              </div>

              <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-white">
                <img
                  src={enrollmentData.qrCodeDataUrl}
                  alt="TOTP Enrollment QR Code"
                  className="w-48 h-48 rounded-lg"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs">
                <div className="truncate">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    Manual Setup Key
                  </div>
                  <code className="font-mono text-amber-300 font-semibold">{enrollmentData.secret}</code>
                </div>
                <button
                  type="button"
                  onClick={handleCopySecret}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 shrink-0"
                >
                  {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  Enter 6-Digit Verification Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={enrollPin}
                  onChange={(e) => setEnrollPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 text-center font-mono text-xl tracking-[0.4em] text-white outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEnrollmentData(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || enrollPin.length !== 6}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? 'Verifying...' : 'Activate Authenticator'}</span>
                </button>
              </div>
            </form>
          ) : totpEnabled ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3 text-xs">
                <Smartphone className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-emerald-300">Google Authenticator Enrolled</div>
                  <p className="text-slate-300 leading-relaxed">
                    Your account is protected with time-based one-time passwords (TOTP) verified server-side against PostgreSQL on every login.
                  </p>
                </div>
              </div>

              {showUnenrollForm ? (
                <form onSubmit={handleConfirmUnenroll} className="p-4 rounded-2xl bg-slate-950 border border-rose-500/30 space-y-3">
                  <div className="text-xs text-rose-200 font-semibold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                    Confirm Authenticator Removal
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Enter your current 6-digit code to remove this device so you can pair a new authenticator app.
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={unenrollPin}
                    onChange={(e) => setUnenrollPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-rose-500 text-center font-mono text-lg tracking-[0.35em] text-white outline-none"
                    required
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowUnenrollForm(false);
                        setUnenrollPin('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || unenrollPin.length !== 6}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold"
                    >
                      {submitting ? 'Removing...' : 'Remove Authenticator'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setShowUnenrollForm(true)}
                    className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Replace / Unenroll Device</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                  >
                    Done
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3 text-xs">
                <QrCode className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-amber-300">Enroll Google Authenticator</div>
                  <p className="text-slate-300 leading-relaxed">
                    Set up a 6-digit rotating authenticator code to protect your staff portal account.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleStartEnroll}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{submitting ? 'Generating QR...' : 'Set Up Authenticator'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
