import React, { useState, useRef } from 'react';
import {
  Database,
  Download,
  Upload,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  FileJson,
  Lock,
  AlertCircle,
} from 'lucide-react';
import { authenticatedFetch } from '../tokenManager';

interface BackupMetadata {
  format: string;
  appName?: string;
  databaseType?: string;
  encrypted?: boolean;
  createdAt?: string;
  createdBy?: string;
  checksum?: string;
  counts?: {
    admins?: number;
    incidents?: number;
    incidentMessages?: number;
    directMessages?: number;
    emergencyContacts?: number;
    auditLogs?: number;
  };
  payload?: any;
}

interface BackupRestoreTabProps {
  onRestoreComplete?: () => void;
}

export const BackupRestoreTab: React.FC<BackupRestoreTabProps> = ({ onRestoreComplete }) => {
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [lastBackupInfo, setLastBackupInfo] = useState<{ filename: string; counts: any; createdAt: string; checksum: string } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedBackup, setParsedBackup] = useState<BackupMetadata | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreResult, setRestoreResult] = useState<{ message: string; counts: any } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadBackup = async () => {
    setCreatingBackup(true);
    setBackupError(null);
    try {
      const res = await authenticatedFetch('/api/admin/backup');
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Backup failed (${res.status})`);
      }

      const data = await res.json();
      const dateStamp = (data.createdAt || new Date().toISOString()).slice(0, 16).replace(/[:T]/g, '-');
      const filename = `campusaya-backup-${dateStamp}.json`;

      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setLastBackupInfo({
        filename,
        counts: data.counts || {},
        createdAt: data.createdAt,
        checksum: data.checksum || '',
      });
    } catch (err: any) {
      setBackupError(err?.message || 'Unable to generate database backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreError(null);
    setRestoreResult(null);
    setParsedBackup(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }

    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!json || json.format !== 'campusaya-pg-backup-v1' || !json.payload) {
        throw new Error('Invalid backup file. Please select a valid CampuSaya v1 encrypted backup (.json).');
      }
      setSelectedFile(file);
      setParsedBackup(json);
    } catch (err: any) {
      setSelectedFile(null);
      setRestoreError(err?.message || 'Unable to parse the selected JSON backup file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRestore = async () => {
    if (!parsedBackup) return;

    if (restoreMode === 'replace') {
      const confirmed = confirm(
        'WARNING: Replace mode will overwrite all current incidents, messages, emergency contacts, and other staff accounts with the contents of this backup (your active Super Admin account and immutable audit logs are preserved). Continue?'
      );
      if (!confirmed) return;
    }

    setRestoring(true);
    setRestoreError(null);
    setRestoreResult(null);

    try {
      const res = await authenticatedFetch('/api/admin/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          backup: parsedBackup,
          mode: restoreMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Restore failed (${res.status})`);
      }

      setRestoreResult({
        message: data.message || 'Database restored successfully.',
        counts: data.restoredCounts || {},
      });
      onRestoreComplete?.();
    } catch (err: any) {
      setRestoreError(err?.message || 'Failed to restore database backup.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header Banner */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-sky-400" />
              <span>PostgreSQL Disaster Recovery</span>
            </span>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-bold">
              AES-256-GCM Encrypted
            </span>
          </div>
          <h2 className="text-xl font-bold text-white">Database Backup &amp; Restore</h2>
          <p className="text-slate-400 mt-1 max-w-2xl leading-relaxed">
            Create encrypted, checksum-verified snapshots of all PostgreSQL tables (incidents, messages, staff accounts,
            emergency contacts, system configuration, and audit logs) and restore them safely. Confidential case data
            remains encrypted inside the backup file.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Card: Create Encrypted Backup */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-5 shadow-xl">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Create Full Backup</h3>
              <p className="text-[11px] text-slate-400">Download an encrypted snapshot of your PostgreSQL database</p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-2 text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Zero Plaintext Exposure</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              The exported <code className="text-sky-300">.json</code> bundle is encrypted with{' '}
              <code className="text-amber-300">AES-256-GCM</code> and signed with a{' '}
              <code className="text-amber-300">SHA-256</code> integrity checksum. Keep your{' '}
              <code className="text-slate-300">CAMPUSAYA_MASTER_KEY</code> and{' '}
              <code className="text-slate-300">CAMPUSAYA_SALT</code> consistent to restore across servers.
            </p>
          </div>

          {backupError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{backupError}</span>
            </div>
          )}

          {lastBackupInfo && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Backup Downloaded: {lastBackupInfo.filename}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-300 pt-1">
                <div>Incidents: <strong className="text-white">{lastBackupInfo.counts.incidents ?? 0}</strong></div>
                <div>Messages: <strong className="text-white">{lastBackupInfo.counts.incidentMessages ?? 0}</strong></div>
                <div>Staff: <strong className="text-white">{lastBackupInfo.counts.admins ?? 0}</strong></div>
                <div>Direct Msgs: <strong className="text-white">{lastBackupInfo.counts.directMessages ?? 0}</strong></div>
                <div>Contacts: <strong className="text-white">{lastBackupInfo.counts.emergencyContacts ?? 0}</strong></div>
                <div>Audit Logs: <strong className="text-white">{lastBackupInfo.counts.auditLogs ?? 0}</strong></div>
              </div>
              {lastBackupInfo.checksum && (
                <div className="text-[10px] font-mono text-slate-400 truncate">
                  SHA-256: {lastBackupInfo.checksum}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={creatingBackup}
            onClick={handleDownloadBackup}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 shadow-lg shadow-sky-950/30 transition-all cursor-pointer"
          >
            {creatingBackup ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Encrypting &amp; Exporting Backup...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Download Encrypted Backup (.json)</span>
              </>
            )}
          </button>
        </div>

        {/* Right Card: Restore From Backup */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-5 shadow-xl">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Restore From Backup</h3>
              <p className="text-[11px] text-slate-400">Upload a CampuSaya encrypted backup file to restore data</p>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full p-5 rounded-2xl border-2 border-dashed border-slate-700 hover:border-amber-400/60 bg-slate-950/60 hover:bg-slate-950 text-slate-300 flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <FileJson className="w-7 h-7 text-amber-400" />
              <span className="font-semibold text-white">
                {selectedFile ? selectedFile.name : 'Click to select CampuSaya backup (.json)'}
              </span>
              <span className="text-[11px] text-slate-500">
                {selectedFile
                  ? `${(selectedFile.size / 1024).toFixed(1)} KB • Ready to inspect & restore`
                  : 'Only campusaya-pg-backup-v1 encrypted files are accepted'}
              </span>
            </button>
          </div>

          {parsedBackup && (
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Backup Preview
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  {parsedBackup.createdAt ? new Date(parsedBackup.createdAt).toLocaleString() : 'Unknown date'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-300">
                <div>Incidents: <strong className="text-white">{parsedBackup.counts?.incidents ?? 0}</strong></div>
                <div>Messages: <strong className="text-white">{parsedBackup.counts?.incidentMessages ?? 0}</strong></div>
                <div>Staff: <strong className="text-white">{parsedBackup.counts?.admins ?? 0}</strong></div>
                <div>Direct Msgs: <strong className="text-white">{parsedBackup.counts?.directMessages ?? 0}</strong></div>
                <div>Contacts: <strong className="text-white">{parsedBackup.counts?.emergencyContacts ?? 0}</strong></div>
                <div>Audit Logs: <strong className="text-white">{parsedBackup.counts?.auditLogs ?? 0}</strong></div>
              </div>
              {parsedBackup.createdBy && (
                <div className="text-[10px] text-slate-500">
                  Created by: <span className="text-slate-300">@{parsedBackup.createdBy}</span> ({parsedBackup.databaseType || 'postgresql'})
                </div>
              )}
            </div>
          )}

          {/* Restore Mode */}
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Restore Strategy
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setRestoreMode('merge')}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  restoreMode === 'merge'
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold text-xs">Merge / Upsert (Safe)</div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Adds missing records &amp; updates matches without deleting existing data.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setRestoreMode('replace')}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  restoreMode === 'replace'
                    ? 'bg-rose-500/15 border-rose-500/50 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-bold text-xs flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  <span>Full Replace</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Clears current data &amp; restores exact snapshot (keeps your account &amp; audit logs).
                </div>
              </button>
            </div>
          </div>

          {restoreError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{restoreError}</span>
            </div>
          )}

          {restoreResult && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>{restoreResult.message}</span>
              </div>
              <div className="text-[11px] text-slate-300">
                Restored {restoreResult.counts.incidents ?? 0} incidents, {restoreResult.counts.incidentMessages ?? 0} case messages,{' '}
                {restoreResult.counts.admins ?? 0} staff accounts, {restoreResult.counts.directMessages ?? 0} direct messages,{' '}
                {restoreResult.counts.emergencyContacts ?? 0} emergency contacts, and {restoreResult.counts.auditLogs ?? 0} audit logs.
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={!parsedBackup || restoring}
            onClick={handleRestore}
            className={`w-full py-3 rounded-2xl disabled:opacity-50 text-white font-bold flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer ${
              restoreMode === 'replace'
                ? 'bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500'
                : 'bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950'
            }`}
          >
            {restoring ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Decrypting &amp; Restoring Database...</span>
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                <span>Restore Backup ({restoreMode === 'replace' ? 'Full Replace' : 'Merge'})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
