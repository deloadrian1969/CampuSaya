import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Eye,
  FileEdit,
  Paperclip,
  Download,
  Upload,
  MessageSquare,
  CheckCircle2,
  FileDown,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { CaseAuditActionType, CaseAuditEvent, AdminUser } from '../types/safeline';

interface CaseAuditTrailPanelProps {
  incidentId: string;
  trackingCode: string;
  currentUser: AdminUser;
  authenticatedFetch: (url: string, options?: RequestInit) => Promise<Response>;
  refreshSignal?: number;
}

type CaseAuditFilterKey = 'all' | 'views' | 'changes' | 'evidence' | 'messages' | 'exports';

const ACTION_META: Record<
  CaseAuditActionType,
  { label: string; colorClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  case_viewed: { label: 'Case Viewed', colorClass: 'text-sky-400', icon: Eye },
  case_changed: { label: 'Case Changed', colorClass: 'text-amber-400', icon: FileEdit },
  evidence_viewed: { label: 'Evidence Viewed', colorClass: 'text-indigo-400', icon: Paperclip },
  evidence_downloaded: { label: 'Evidence Downloaded', colorClass: 'text-indigo-400', icon: Download },
  evidence_uploaded: { label: 'Evidence Uploaded', colorClass: 'text-emerald-400', icon: Upload },
  message_sent: { label: 'Message Sent', colorClass: 'text-cyan-400', icon: MessageSquare },
  resolution_requested: { label: 'Resolution Proposed', colorClass: 'text-emerald-400', icon: CheckCircle2 },
  audit_exported: { label: 'Audit Exported', colorClass: 'text-slate-300', icon: FileDown },
};

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  safety_officer: 'Safety Officer',
  mental_health_professional: 'Mental Wellness Professional',
  intake_staff: 'Intake Staff',
};

function formatRoleLabel(role: string): string {
  return ROLE_LABELS[role] || role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatAuditTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function sanitizeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '""';
  let str = String(val).replace(/"/g, '""').replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str}"`;
}

export const CaseAuditTrailPanel: React.FC<CaseAuditTrailPanelProps> = ({
  incidentId,
  trackingCode,
  authenticatedFetch,
  refreshSignal = 0,
}) => {
  const [events, setEvents] = useState<CaseAuditEvent[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<CaseAuditFilterKey>('all');
  const [exporting, setExporting] = useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [expandedEventIds, setExpandedEventIds] = useState<Record<string, boolean>>({});

  const loadCaseAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        incidentId,
        limit: '100',
      });
      if (activeFilter !== 'all') {
        params.set('actionType', activeFilter);
      }
      const res = await authenticatedFetch(`/api/admin/audit-trail?${params.toString()}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to load audit trail (${res.status})`);
      }
      const data = await res.json();
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load case audit trail.');
    } finally {
      setLoading(false);
    }
  }, [incidentId, activeFilter, authenticatedFetch]);

  useEffect(() => {
    loadCaseAudit();
  }, [loadCaseAudit, refreshSignal]);

  const filteredEvents = events.filter((ev) => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'views') return ev.actionType === 'case_viewed';
    if (activeFilter === 'changes') return ev.actionType === 'case_changed' || ev.actionType === 'resolution_requested';
    if (activeFilter === 'evidence') {
      return (
        ev.actionType === 'evidence_viewed' ||
        ev.actionType === 'evidence_downloaded' ||
        ev.actionType === 'evidence_uploaded'
      );
    }
    if (activeFilter === 'messages') return ev.actionType === 'message_sent';
    if (activeFilter === 'exports') return ev.actionType === 'audit_exported';
    return true;
  });

  const handleExportCaseCsv = async () => {
    setExporting(true);
    setExportNotice(null);
    try {
      const params = new URLSearchParams({
        incidentId,
        trackingCode,
      });
      if (activeFilter !== 'all') {
        params.set('actionType', activeFilter);
      }
      const res = await authenticatedFetch(`/api/admin/audit-trail/export?${params.toString()}`);
      if (!res.ok) {
        throw new Error('Export failed on server.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `campusaya_audit_${trackingCode.replace(/[^A-Z0-9_-]/gi, '')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setExportNotice(`Exported ${filteredEvents.length} record${filteredEvents.length === 1 ? '' : 's'} (logged).`);
      loadCaseAudit();
    } catch (err: any) {
      setError(err?.message || 'Unable to export case audit trail.');
    } finally {
      setExporting(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedEventIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filterTabs: Array<{ key: CaseAuditFilterKey; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'views', label: 'Views' },
    { key: 'changes', label: 'Changes' },
    { key: 'evidence', label: 'Evidence' },
    { key: 'messages', label: 'Messages' },
    { key: 'exports', label: 'Exports' },
  ];

  return (
    <section
      aria-label="Case Audit Trail"
      className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-4 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-sm font-semibold text-white tracking-tight">
              Case Audit Trail
            </h4>
            <p className="text-xs text-slate-400">
              Immutable access &amp; change history · Admins only ·{' '}
              <span className="font-mono tabular-nums text-slate-300">
                {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadCaseAudit}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors disabled:opacity-50"
            title="Refresh case audit log"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCaseCsv}
            disabled={exporting || loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export Case CSV'}
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-white border border-slate-700'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {exportNotice && (
          <span className="text-xs text-emerald-400 font-medium">{exportNotice}</span>
        )}
      </div>

      {/* Body */}
      <div className="max-h-96 overflow-y-auto divide-y divide-slate-800/80">
        {loading ? (
          <div className="p-4 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="animate-pulse space-y-2 py-1">
                <div className="flex items-center justify-between gap-4">
                  <div className="h-3.5 w-44 bg-slate-800 rounded" />
                  <div className="h-3 w-32 bg-slate-800 rounded" />
                </div>
                <div className="h-3 w-3/4 bg-slate-800/70 rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-6 text-center space-y-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-400 mx-auto" />
            <p className="text-xs text-slate-300">{error}</p>
            <button
              type="button"
              onClick={loadCaseAudit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg"
            >
              Try Again
            </button>
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-300">No audit entries match this view</p>
            <p className="text-xs text-slate-500">
              Staff views, field changes, messages, and evidence access on {trackingCode} are recorded here automatically.
            </p>
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const meta = ACTION_META[ev.actionType] || ACTION_META.case_changed;
            const Icon = meta.icon;
            const hasDiffs = Array.isArray(ev.changes) && ev.changes.length > 0;
            const isExpanded = expandedEventIds[ev.id] ?? hasDiffs;

            return (
              <div key={ev.id} className="px-4 py-3 hover:bg-slate-800/30 transition-colors">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${meta.colorClass}`} />
                    <span className={`text-xs font-semibold ${meta.colorClass}`}>
                      {meta.label}
                    </span>
                    <span className="text-xs text-slate-600">·</span>
                    <span className="text-xs font-medium text-slate-200 truncate">
                      {ev.actorFullName}
                    </span>
                    <span className="text-xs text-slate-500 font-mono">
                      @{ev.actorUsername}
                    </span>
                    <span className="text-xs text-slate-600">·</span>
                    <span className="text-xs text-slate-400">
                      {formatRoleLabel(ev.actorRole)}
                    </span>
                  </div>

                  <time
                    dateTime={ev.timestamp}
                    className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0"
                  >
                    {formatAuditTimestamp(ev.timestamp)}
                  </time>
                </div>

                <p className="mt-1 text-xs text-slate-300 leading-relaxed pl-5">
                  {ev.summary}
                </p>

                {hasDiffs && (
                  <div className="mt-2 pl-5">
                    <button
                      type="button"
                      onClick={() => toggleExpand(ev.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-slate-200"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3 h-3" />
                          Hide {ev.changes!.length} field {ev.changes!.length === 1 ? 'change' : 'changes'}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3 h-3" />
                          Show {ev.changes!.length} field {ev.changes!.length === 1 ? 'change' : 'changes'}
                        </>
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-1.5 border border-slate-800 rounded-lg overflow-hidden bg-slate-950/60">
                        <table className="w-full text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-500">
                              <th className="py-1.5 px-2.5 font-medium">Field</th>
                              <th className="py-1.5 px-2.5 font-medium">Before</th>
                              <th className="py-1.5 px-2 font-medium w-6" aria-hidden="true" />
                              <th className="py-1.5 px-2.5 font-medium">After</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {ev.changes!.map((diff, idx) => (
                              <tr key={`${ev.id}_diff_${idx}`}>
                                <td className="py-1.5 px-2.5 font-medium text-slate-300 whitespace-nowrap">
                                  {diff.label}
                                </td>
                                <td className="py-1.5 px-2.5 text-rose-300/90 font-mono break-words max-w-[180px]">
                                  {diff.before}
                                </td>
                                <td className="py-1.5 px-2 text-slate-600">
                                  <ArrowRight className="w-3 h-3" />
                                </td>
                                <td className="py-1.5 px-2.5 text-emerald-300 font-mono break-words max-w-[200px]">
                                  {diff.after}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
