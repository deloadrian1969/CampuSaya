/**
 * Multi-Factor Authentication (MFA) Service — RFC 6238 Google Authenticator (TOTP)
 * Backed by Express + PostgreSQL (/api/admin/mfa/*)
 */

import QRCode from 'qrcode';
import { authenticatedFetch } from '../tokenManager';

/**
 * Validate that a string strictly consists of exactly 6 numeric digits.
 */
export function isValid6DigitPin(pin: string): boolean {
  return /^\d{6}$/.test(pin.trim());
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Generate a cryptographically secure Base32 secret for Google Authenticator (RFC 6238).
 */
export function generateBase32Secret(byteLength: number = 20): string {
  const randomBytes = new Uint8Array(byteLength);
  crypto.getRandomValues(randomBytes);
  let base32 = '';
  let bits = 0;
  let value = 0;

  for (let i = 0; i < randomBytes.length; i++) {
    value = (value << 8) | randomBytes[i];
    bits += 8;
    while (bits >= 5) {
      base32 += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    base32 += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return base32;
}

/**
 * Format a standard Google Authenticator otpauth:// URI.
 */
export function generateOtpAuthUri(
  accountName: string,
  secret: string,
  issuer: string = 'CampuSaya SAFELine'
): string {
  const cleanAccount = encodeURIComponent(accountName.trim());
  const cleanIssuer = encodeURIComponent(issuer.trim());
  return `otpauth://totp/${cleanIssuer}:${cleanAccount}?secret=${secret.trim().toUpperCase()}&issuer=${cleanIssuer}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Render a QR Code Data URL for an otpauth URI.
 */
export async function generateQrCodeDataUrl(otpAuthUri: string): Promise<string> {
  return await QRCode.toDataURL(otpAuthUri, {
    width: 260,
    margin: 2,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
    errorCorrectionLevel: 'M',
  });
}

function base32ToUint8Array(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/=+$/, '').replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  let index = 0;
  const output = new Uint8Array(((clean.length * 5) / 8) | 0);

  for (let i = 0; i < clean.length; i++) {
    const val = BASE32_ALPHABET.indexOf(clean[i]);
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      output[index++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return output;
}

/**
 * Calculate the expected 6-digit TOTP code for a secret at a given timestamp (RFC 6238).
 */
export async function generateStandardTotpCode(
  secretBase32: string,
  timestampMs: number = Date.now()
): Promise<string> {
  const counter = Math.floor(timestampMs / 1000 / 30);
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setBigUint64(0, BigInt(counter));

  const keyBytes = base32ToUint8Array(secretBase32);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes as any,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const sig = await crypto.subtle.sign('HMAC', cryptoKey, buffer);
  const hash = new Uint8Array(sig);
  const offset = hash[hash.length - 1] & 0x0f;
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);

  const otp = binary % 1000000;
  return otp.toString().padStart(6, '0');
}

/**
 * Verify a 6-digit code against a Base32 secret with +/- 30s clock drift tolerance.
 */
export async function verifyStandardTotpCode(
  secretBase32: string,
  userInputCode: string
): Promise<boolean> {
  const cleanCode = userInputCode.trim();
  if (!isValid6DigitPin(cleanCode)) return false;

  const now = Date.now();
  for (const drift of [0, -30000, 30000]) {
    const expected = await generateStandardTotpCode(secretBase32, now + drift);
    if (expected === cleanCode) {
      return true;
    }
  }
  return false;
}

export interface MfaStatusResponse {
  success: boolean;
  totpEnabled: boolean;
  user?: {
    id: string;
    username: string;
    fullName: string;
    email: string;
    role: string;
    department: string;
  };
}

export interface MfaEnrollInitResponse {
  success: boolean;
  challengeId: string;
  secret: string;
  otpAuthUrl: string;
  accountName: string;
  issuer: string;
  qrCodeDataUrl: string;
}

export async function fetchMfaStatus(): Promise<MfaStatusResponse> {
  const res = await authenticatedFetch('/api/admin/mfa/status');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to load MFA security status.');
  }
  return data;
}

export async function initiateBackendTotpEnrollment(): Promise<MfaEnrollInitResponse> {
  const res = await authenticatedFetch('/api/admin/mfa/enroll/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.otpAuthUrl) {
    throw new Error(data.error || 'Failed to initialize TOTP enrollment.');
  }
  const qrCodeDataUrl = await generateQrCodeDataUrl(data.otpAuthUrl);
  return { ...data, qrCodeDataUrl };
}

export async function confirmBackendTotpEnrollment(challengeId: string, code: string): Promise<void> {
  const cleanPin = code.trim();
  if (!isValid6DigitPin(cleanPin)) {
    throw new Error('Verification code must be exactly 6 numeric digits.');
  }
  const res = await authenticatedFetch('/api/admin/mfa/enroll/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId, code: cleanPin }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Invalid 6-digit verification code.');
  }
}

export async function unenrollBackendTotp(code: string): Promise<void> {
  const cleanPin = code.trim();
  if (!isValid6DigitPin(cleanPin)) {
    throw new Error('Enter your current 6-digit authenticator code to unenroll.');
  }
  const res = await authenticatedFetch('/api/admin/mfa/unenroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: cleanPin }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Failed to unenroll authenticator factor.');
  }
}
