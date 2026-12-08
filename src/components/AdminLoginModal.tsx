import React, { useState, useRef, useEffect } from 'react';
import { 
  X, 
  KeyRound, 
  AlertCircle, 
  ArrowRight, 
  Eye, 
  EyeOff, 
  ShieldCheck, 
  Lock, 
  CheckCircle2, 
  Smartphone, 
  Copy, 
  Check, 
  ArrowLeft, 
  Loader2 
} from 'lucide-react';
import { saveSession } from '../tokenManager';
import { generateQrCodeDataUrl, isValid6DigitPin } from '../services/mfaService';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: any) => void;
}

type LoginStep = 'CREDENTIALS' | 'TOTP_ENROLL' | 'TOTP_CHALLENGE';

// Safely parses response without throwing "Unexpected token '<' is not valid JSON"
async function safeParseJsonResponse(res: Response): Promise<{ ok: boolean; status: number; isJson: boolean; data: any }> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const data = await res.json();
      return { ok: res.ok, status: res.status, isJson: true, data };
    } catch {}
  }
  const text = await res.text();
  const isHtml = text.trim().startsWith('<') || text.includes('<!DOCTYPE');
  return {
    ok: res.ok,
    status: res.status,
    isJson: false,
    data: {
      error: isHtml
        ? 'The authentication service is currently warming up or reconnecting. Please try again in a few moments.'
        : (text || `Server error (${res.status})`),
      isHtml,
    },
  };
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
}) => {
  const [currentStep, setCurrentStep] = useState<LoginStep>('CREDENTIALS');

  // Step 1: Credentials State
  const [username, setUsername] = useState('');
  const [passkey, setPasskey] = useState('');
  const [showPasskey, setShowPasskey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Brute-force lockout countdown
  const [lockSeconds, setLockSeconds] = useState<number>(0);
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);

  // Authenticated challenge state from server
  const [mfaChallengeId, setMfaChallengeId] = useState<string>('');
  const [pendingUsername, setPendingUsername] = useState<string>('');
  const [activeSecret, setActiveSecret] = useState<string>('');
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [showManualKey, setShowManualKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [totpSubmitting, setTotpSubmitting] = useState(false);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Reset modal state when opened/closed
  useEffect(() => {
    if (isOpen) {
      setCurrentStep('CREDENTIALS');
      setError(null);
      setPinDigits(['', '', '', '', '', '']);
      setMfaChallengeId('');
      setPendingUsername('');
      setActiveSecret('');
      setQrCodeDataUrl('');
    }
  }, [isOpen]);

  // Lockout countdown timer
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const interval = setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [lockSeconds]);

  // Auto-focus first digit input on step change
  useEffect(() => {
    if (currentStep === 'TOTP_CHALLENGE' || currentStep === 'TOTP_ENROLL') {
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 100);
    }
  }, [currentStep]);

  if (!isOpen) return null;

  // STEP 1: Handle Primary Credential Submission
  const handlePrimaryLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockSeconds > 0) {
      setError(`Security Lockout active: Please wait ${lockSeconds}s before retrying.`);
      return;
    }
    if (!username.trim() || !passkey) {
      setError('Please enter both your Username and Passkey/Password.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          passkey: passkey,
        }),
      });

      const parsed = await safeParseJsonResponse(res);
      const data = parsed.data;

      if (!parsed.isJson || !res.ok) {
        if (res.status === 429 || data?.locked || data?.remainingSeconds) {
          const secs = data.remainingSeconds || 900;
          setLockSeconds(secs);
          setRemainingAttempts(0);
        } else if (typeof data?.remainingAttempts === 'number') {
          setRemainingAttempts(data.remainingAttempts);
        }
        setError(data?.error || 'Invalid username or passkey. Passwords are case-sensitive.');
        setLoading(false);
        return;
      }

      setRemainingAttempts(null);
      setLockSeconds(0);

      // Server requires Two-Factor Authentication
      if (data && data.mfaRequired) {
        setMfaChallengeId(data.mfaChallengeId);
        setPendingUsername(data.username || username);

        if (data.isEnrollment) {
          setActiveSecret(data.secret || '');
          if (data.otpAuthUrl) {
            const qr = await generateQrCodeDataUrl(data.otpAuthUrl);
            setQrCodeDataUrl(qr);
          }
          setCurrentStep('TOTP_ENROLL');
        } else {
          setCurrentStep('TOTP_CHALLENGE');
        }
      } else if (data && data.success && data.user) {
        // Direct login success without MFA
        saveSession({
          accessToken: data.accessToken || data.token,
          token: data.accessToken || data.token,
          refreshToken: data.refreshToken,
          expiresAt: data.expiresAt,
          sessionId: data.sessionId || data.session?.id,
          user: data.user,
        });

        onLoginSuccess({
          ...data.user,
          sessionId: data.sessionId || data.session?.id,
          token: data.accessToken || data.token,
          accessToken: data.accessToken || data.token,
          refreshToken: data.refreshToken,
        });

        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Connection failure: Unable to complete authentication.');
    } finally {
      setLoading(false);
    }
  };

  // Digit Input Logic
  const handleDigitChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const newDigits = [...pinDigits];
      chars.forEach((c, i) => {
        newDigits[i] = c;
      });
      setPinDigits(newDigits);
      const nextIdx = Math.min(chars.length, 5);
      inputRefs.current[nextIdx]?.focus();
      return;
    }

    const newDigits = [...pinDigits];
    newDigits[index] = cleaned;
    setPinDigits(newDigits);

    if (cleaned && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !pinDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const fullPin = pinDigits.join('');

  // Copy manual key
  const handleCopySecretKey = () => {
    if (!activeSecret) return;
    navigator.clipboard.writeText(activeSecret);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2500);
  };

  // STEP 2: Verify Google Authenticator PIN Server-Side
  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid6DigitPin(fullPin)) {
      setError('Please enter the full 6-digit numeric PIN from Google Authenticator.');
      return;
    }

    setTotpSubmitting(true);
    setError(null);

    try {
      // Standard Server API TOTP Verification
      const res = await fetch('/api/admin/verify-totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mfaChallengeId,
          code: fullPin,
          totpCode: fullPin,
        }),
      });

      const parsed = await safeParseJsonResponse(res);
      const data = parsed.data;

      if (!parsed.ok || !data.success) {
        setError(data.error || 'Invalid 6-digit PIN. Please verify the code in Google Authenticator and try again.');
        setPinDigits(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
        setTotpSubmitting(false);
        return;
      }

      // Complete authentication session with server-issued tokens
      saveSession({
        accessToken: data.accessToken || data.token,
        token: data.accessToken || data.token,
        refreshToken: data.refreshToken,
        expiresAt: data.expiresAt,
        sessionId: data.sessionId || data.session?.id,
        user: data.user,
      });

      onLoginSuccess({
        ...data.user,
        sessionId: data.sessionId || data.session?.id,
        token: data.accessToken || data.token,
        accessToken: data.accessToken || data.token,
        refreshToken: data.refreshToken,
      });

      onClose();
    } catch (err: any) {
      setError(err?.message || 'Two-Factor Authentication failed.');
    } finally {
      setTotpSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/85 backdrop-blur-md p-4 sm:p-6 pt-20 sm:pt-24 pb-20 flex justify-center items-start min-h-screen">
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden my-auto transition-all">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">
                School Safety Portal Authentication
              </h2>
              <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
                <span>Protected by Google Authenticator (TOTP)</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step-by-Step Security Breadcrumb */}
        <div className="px-6 py-2.5 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold">
          <div className={`flex items-center gap-1.5 ${currentStep === 'CREDENTIALS' ? 'text-amber-400 font-bold' : 'text-emerald-400'}`}>
            <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${currentStep === 'CREDENTIALS' ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'}`}>
              1
            </span>
            <span>Primary Credentials</span>
          </div>

          <span className="text-slate-600">→</span>

          <div className={`flex items-center gap-1.5 ${currentStep !== 'CREDENTIALS' ? 'text-amber-400 font-bold' : 'text-slate-500'}`}>
            <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${currentStep !== 'CREDENTIALS' ? 'bg-amber-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-400'}`}>
              2
            </span>
            <span>Google Authenticator MFA</span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-4">
          
          {/* Active Security Lockout Countdown Banner */}
          {lockSeconds > 0 && (
            <div className="p-4 rounded-2xl bg-rose-500/20 border-2 border-rose-500/50 text-rose-200 text-xs space-y-2 animate-in fade-in">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-rose-500/30 flex items-center justify-center text-rose-300 shrink-0 font-mono font-bold text-sm">
                  ⏱️
                </div>
                <div>
                  <h4 className="font-bold text-rose-100 text-xs sm:text-sm">
                    Brute-Force Security Lockout Active
                  </h4>
                  <p className="text-[11px] text-rose-300">
                    Maximum failed authentication attempts exceeded. Access temporarily locked.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-rose-500/30 text-[11px]">
                <span className="text-rose-300">Time remaining:</span>
                <span className="font-mono font-bold text-rose-100 text-sm">
                  {Math.floor(lockSeconds / 60)}m {lockSeconds % 60}s
                </span>
              </div>
            </div>
          )}

          {/* General Error Banner */}
          {error && lockSeconds <= 0 && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1">
                <p className="font-semibold text-rose-200">{error}</p>
                {remainingAttempts !== null && remainingAttempts > 0 && (
                  <p className="text-[11px] text-rose-400/90 font-medium">
                    {remainingAttempts} attempt{remainingAttempts === 1 ? '' : 's'} remaining before account lockout.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ========================================================== */}
          {/* STEP 1: PRIMARY CREDENTIAL FORM                            */}
          {/* ========================================================== */}
          {currentStep === 'CREDENTIALS' && (
            <form onSubmit={handlePrimaryLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Officer Username
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. intake_staff1, racu_safety, superadmin"
                    disabled={loading || lockSeconds > 0}
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 disabled:opacity-50"
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-300">
                    Security Passkey / Password
                  </label>
                  <span className="text-[10px] text-slate-500">Case-sensitive</span>
                </div>
                <div className="relative">
                  <input
                    type={showPasskey ? 'text' : 'password'}
                    value={passkey}
                    onChange={(e) => setPasskey(e.target.value)}
                    placeholder="Enter assigned secure passkey"
                    disabled={loading || lockSeconds > 0}
                    className="w-full pl-4 pr-11 py-3 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400 disabled:opacity-50"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasskey(!showPasskey)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                  >
                    {showPasskey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-[11px] text-slate-400 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Google Authenticator TOTP will be verified next as your secondary layer of protection.</span>
              </div>

              <button
                type="submit"
                disabled={loading || lockSeconds > 0}
                className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-sm shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying Credentials...</span>
                  </>
                ) : (
                  <>
                    <span>Continue to Two-Factor Verification</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* ========================================================== */}
          {/* STEP 2A: FIRST-TIME GOOGLE AUTHENTICATOR ENROLLMENT        */}
          {/* ========================================================== */}
          {currentStep === 'TOTP_ENROLL' && (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="text-center space-y-1">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px] tracking-wide uppercase">
                  Google Authenticator Setup Required
                </span>
                <h3 className="text-sm font-bold text-white">
                  Add Two-Factor Protection for {pendingUsername}
                </h3>
                <p className="text-xs text-slate-400">
                  Scan this QR code with <strong>Google Authenticator</strong> on your phone.
                </p>
              </div>

              {/* QR Code Presentation */}
              <div className="flex flex-col items-center justify-center p-3 rounded-2xl bg-slate-950 border border-slate-800">
                {qrCodeDataUrl ? (
                  <div className="p-2 bg-white rounded-xl shadow-md border border-slate-200">
                    <img
                      src={qrCodeDataUrl}
                      alt="Google Authenticator QR Code"
                      className="w-36 h-36 object-contain rounded-lg"
                    />
                  </div>
                ) : (
                  <Loader2 className="w-8 h-8 animate-spin text-amber-400 my-8" />
                )}

                {/* Manual Key Fallback */}
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setShowManualKey(!showManualKey)}
                    className="text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
                  >
                    {showManualKey ? 'Hide manual code' : 'Cannot scan? Enter setup key manually'}
                  </button>
                </div>
              </div>

              {showManualKey && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 space-y-1 text-xs animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-amber-300 font-bold text-[11px]">Manual Secret Key:</span>
                    <button
                      type="button"
                      onClick={handleCopySecretKey}
                      className="text-[10px] text-amber-400 font-semibold flex items-center gap-1 bg-amber-500/20 px-2 py-0.5 rounded transition-colors"
                    >
                      {copiedKey ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-xs text-amber-200 break-all select-all">
                    {activeSecret}
                  </div>
                </div>
              )}

              {/* 6-Digit PIN input */}
              <div className="space-y-1.5 pt-1">
                <label className="block text-center text-xs font-bold text-slate-300">
                  Enter 6-Digit Code from Google Authenticator
                </label>
                <div className="flex items-center justify-center gap-2 py-1">
                  {pinDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      disabled={totpSubmitting}
                      className={`w-11 h-13 sm:w-12 sm:h-14 text-center font-mono text-2xl font-black rounded-xl border bg-slate-950 text-white transition-all focus:outline-none ${
                        digit
                          ? 'border-amber-400 ring-2 ring-amber-400/30 bg-amber-400/5'
                          : 'border-slate-800 focus:border-amber-400'
                      } disabled:opacity-50`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentStep('CREDENTIALS');
                    setError(null);
                  }}
                  disabled={totpSubmitting}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <button
                  type="submit"
                  disabled={totpSubmitting || fullPin.length !== 6}
                  className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  {totpSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying Code...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Verify & Complete Registration</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* ========================================================== */}
          {/* STEP 2B: SUBSEQUENT LOGIN GOOGLE AUTHENTICATOR CHALLENGE  */}
          {/* ========================================================== */}
          {currentStep === 'TOTP_CHALLENGE' && (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="text-center space-y-1">
                <div className="inline-flex p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 mb-1">
                  <Smartphone className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-white tracking-tight">
                  Two-Factor Authentication Layer
                </h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Account <strong>{pendingUsername}</strong> is protected. Please enter the current 6-digit verification code from your Google Authenticator app.
                </p>
              </div>

              {/* Segmented 6-digit numeric input */}
              <div className="py-2 space-y-2">
                <div className="flex items-center justify-center gap-2 sm:gap-2.5">
                  {pinDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      disabled={totpSubmitting}
                      className={`w-11 h-14 sm:w-12 sm:h-14 text-center font-mono text-2xl font-black rounded-xl border bg-slate-950 text-white transition-all focus:outline-none ${
                        digit
                          ? 'border-amber-400 ring-2 ring-amber-400/30 bg-amber-400/5'
                          : 'border-slate-800 focus:border-amber-400'
                      } disabled:opacity-50`}
                    />
                  ))}
                </div>
                <p className="text-center text-[10px] text-slate-500 font-mono">
                  Codes refresh automatically every 30 seconds
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentStep('CREDENTIALS');
                    setError(null);
                  }}
                  disabled={totpSubmitting}
                  className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>

                <button
                  type="submit"
                  disabled={totpSubmitting || fullPin.length !== 6}
                  className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  {totpSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Verify & Authorize Session</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

        </div>
      </div>
    </div>
  );
};
