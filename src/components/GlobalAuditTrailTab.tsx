import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  FileDown,
  Eye,
  FileEdit,
  Paperclip,
  Download,
  Upload,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import {
  CaseAuditActionType,
  CaseAuditEvent,
  CaseAuditSummaryStats,
  AdminUser,
} from '../types/safeline';

interface AuditActorOption {
  actorId: string;
  actorUsername: string;
  actorFullName: string;
  actorRole: string;
}

interface GlobalAuditTrailTabProps {
  currentUser: AdminUser;
  authenticatedFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onSelectCaseByTrackingCode?: (trackingCode: string) => void;
}

type ActionCategoryFilter = 'all' | 'views' | 'changes' | 'evidence' | 'messages' | 'exports';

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

function applyClientFilters(
  allEvents: CaseAuditEvent[],
  filters: {
    actionCategory: ActionCategoryFilter;
    actorId: string;
    search: string;
    dateFrom: string;
    dateTo: string;
  }
): CaseAuditEvent[] {
  const searchLower = filters.search.trim().toLowerCase();
  const fromMs = filters.dateFrom ? new Date(filters.dateFrom).getTime() : NaN;
  const toMs = filters.dateTo
    ? new Date(
        filters.dateTo.length === 10 ? `${filters.dateTo}T23:59:59.999Z` : filters.dateTo
      ).getTime()
    : NaN;

  return allEvents.filter((ev) => {
    if (filters.actorId !== 'all' && ev.actorId !== filters.actorId && ev.actorUsername !== filters.actorId) {
      return false;
    }
    if (filters.actionCategory === 'views' && ev.actionType !== 'case_viewed') return false;
    if (
      filters.actionCategory === 'changes' &&
      ev.actionType !== 'case_changed' &&
      ev.actionType !== 'resolution_requested'
    ) {
      return false;
    }
    if (
      filters.actionCategory === 'evidence' &&
      ev.actionType !== 'evidence_viewed' &&
      ev.actionType !== 'evidence_downloaded' &&
      ev.actionType !== 'evidence_uploaded'
    ) {
      return false;
    }
    if (filters.actionCategory === 'messages' && ev.actionType !== 'message_sent') return false;
    if (filters.actionCategory === 'exports' && ev.actionType !== 'audit_exported') return false;

    const evMs = new Date(ev.timestamp).getTime();
    if (!Number.isNaN(fromMs) && evMs < fromMs) return false;
    if (!Number.isNaN(toMs) && evMs > toMs) return false;

    if (searchLower) {
      const diffText = (ev.changes || [])
        .map((c) => `${c.label} ${c.before} ${c.after}`)
        .join(' ');
      const metaText = ev.metadata ? Object.values(ev.metadata).join(' ') : '';
      const haystack = `${ev.trackingCode} ${ev.actorFullName} ${ev.actorUsername} ${ev.actorRole} ${ev.actionType} ${ev.summary} ${diffText} ${metaText}`.toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }
    return true;
  });
}

function computeSummaryStats(list: CaseAuditEvent[]): CaseAuditSummaryStats {
  const uniqueActorSet = new Set<string>();
  let totalViews = 0;
  let totalChanges = 0;
  let totalEvidenceAccess = 0;
  let totalMessages = 0;
  let totalExports = 0;

  for (const ev of list) {
    uniqueActorSet.add(ev.actorId || ev.actorUsername);
    if (ev.actionType === 'case_viewed') totalViews++;
    else if (ev.actionType === 'case_changed' || ev.actionType === 'resolution_requested') totalChanges++;
    else if (
      ev.actionType === 'evidence_viewed' ||
      ev.actionType === 'evidence_downloaded' ||
      ev.actionType === 'evidence_uploaded'
    ) {
      totalEvidenceAccess++;
    } else if (ev.actionType === 'message_sent') totalMessages++;
    else if (ev.actionType === 'audit_exported') totalExports++;
  }

  return {
    totalEvents: list.length,
    totalViews,
    totalChanges,
    totalEvidenceAccess,
    totalMessages,
    totalExports,
    uniqueActors: uniqueActorSet.size,
  };
}

export const GlobalAuditTrailTab: React.FC<GlobalAuditTrailTabProps> = ({
  authenticatedFetch,
  onSelectCaseByTrackingCode,
}) => {
  const [events, setEvents] = useState<CaseAuditEvent[]>([]);
  const [summary, setSummary] = useState<CaseAuditSummaryStats>({
    totalEvents: 0,
    totalViews: 0,
    totalChanges: 0,
    totalEvidenceAccess: 0,
    totalMessages: 0,
    totalExports: 0,
    uniqueActors: 0,
  });
  const [actors, setActors] = useState<AuditActorOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [actionCategory, setActionCategory] = useState<ActionCategoryFilter>('all');
  const [selectedActorId, setSelectedActorId] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  // Pagination
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);

  // Row expansion & export feedback
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Debounce search text
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadAuditTrail = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (actionCategory !== 'all') params.set('actionType', actionCategory);
      if (selectedActorId !== 'all') params.set('actorId', selectedActorId);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await authenticatedFetch(`/api/admin/audit-trail?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Audit trail query failed (${res.status})`);
      }
      const data = await res.json();
      setEvents(Array.isArray(data.events) ? data.events : []);
      if (data.summary) setSummary(data.summary);
      if (Array.isArray(data.actors)) setActors(data.actors);
      if (data.pagination) {
        setTotalCount(data.pagination.totalCount ?? 0);
        setTotalPages(data.pagination.totalPages ?? 1);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load case audit trail.');
    } finally {
      setLoading(false);
    }
  }, [
    actionCategory,
    selectedActorId,
    debouncedSearch,
    dateFrom,
    dateTo,
    page,
    pageSize,
    authenticatedFetch,
  ]);

  useEffect(() => {
    loadAuditTrail();
  }, [loadAuditTrail]);

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setActionCategory('all');
    setSelectedActorId('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(searchInput.trim()) ||
    actionCategory !== 'all' ||
    selectedActorId !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const handleExportCsv = async () => {
    setExporting(true);
    setToastMessage(null);
    try {
      const params = new URLSearchParams();
      if (actionCategory !== 'all') params.set('actionType', actionCategory);
      if (selectedActorId !== 'all') params.set('actorId', selectedActorId);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await authenticatedFetch(`/api/admin/audit-trail/export?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to export audit trail CSV.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `campusaya_audit_trail_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      setToastMessage(
        `Exported ${totalCount} filtered audit ${totalCount === 1 ? 'record' : 'records'} to CSV. Export action logged.`
      );
      loadAuditTrail();
    } catch (err: any) {
      setError(err?.message || 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const toggleRow = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const categoryButtons: Array<{ key: ActionCategoryFilter; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'views', label: 'Viewed' },
    { key: 'changes', label: 'Changed' },
    { key: 'evidence', label: 'Evidence' },
    { key: 'messages', label: 'Messages' },
    { key: 'exports', label: 'Exports' },
  ];

  const startRecord = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRecord = Math.min(page * pageSize, totalCount);

  return (
    <div className="space-y-4">
      {/* Page Title & Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Case Audit Trail
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Append-only accountability log of staff case views, field diffs, evidence access, case messages, and CSV exports · Super Admins &amp; Admins only
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAuditTrail}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exporting || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            {exporting ? 'Exporting CSV...' : 'Export Filtered CSV'}
          </button>
        </div>
      </div>

      {/* Export Confirmation Banner */}
      {toastMessage && (
        <div className="px-4 py-2.5 bg-emerald-950/60 border border-emerald-800/70 rounded-lg flex items-center justify-between gap-3">
          <span className="text-xs text-emerald-300 font-medium">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-xs text-emerald-400 hover:text-emerald-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary Metric Strip (Single Flat Surface) */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Total Events
          </div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-white">
            {summary.totalEvents}
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Case Views
          </div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-sky-400">
            {summary.totalViews}
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Field Changes
          </div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-400">
            {summary.totalChanges}
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Evidence Access
          </div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-indigo-400">
            {summary.totalEvidenceAccess}
          </div>
        </div>
        <div className="px-4 py-3.5 col-span-2 sm:col-span-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Unique Staff Actors
          </div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-400">
            {summary.uniqueActors}
          </div>
        </div>
      </div>

      {/* Main Table Container with Integrated Filter Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        {/* Filter Controls */}
        <div className="p-4 border-b border-slate-800 space-y-3 bg-slate-950/30">
          <div className="flex flex-wrap items-center gap-3">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by tracking code, staff name, file name, or changed value..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none"
              />
            </div>

            {/* Staff Actor Select */}
            <select
              aria-label="Filter by staff actor"
              value={selectedActorId}
              onChange={(e) => {
                setSelectedActorId(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg text-slate-200 focus:outline-none min-w-[180px]"
            >
              <option value="all">All Staff Actors</option>
              {actors.map((actor) => (
                <option key={actor.actorId} value={actor.actorId}>
                  {actor.actorFullName} (@{actor.actorUsername})
                </option>
              ))}
            </select>

            {/* Date Range */}
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-slate-400" htmlFor="audit-date-from">
                From
              </label>
              <input
                id="audit-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg text-slate-200 font-mono focus:outline-none"
              />
              <label className="text-[11px] text-slate-400" htmlFor="audit-date-to">
                To
              </label>
              <input
                id="audit-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-lg text-slate-200 font-mono focus:outline-none"
              />
            </div>
          </div>

          {/* Action Category Tabs + Reset */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {categoryButtons.map((btn) => {
                const active = actionCategory === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => {
                      setActionCategory(btn.key);
                      setPage(1);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      active
                        ? 'bg-slate-800 text-white border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* High-Density Scrollable Audit Table */}
        <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4, 5].map((idx) => (
                <div key={idx} className="animate-pulse grid grid-cols-12 gap-4 py-2 border-b border-slate-800/60">
                  <div className="col-span-2 h-3.5 bg-slate-800 rounded" />
                  <div className="col-span-2 h-3.5 bg-slate-800 rounded" />
                  <div className="col-span-2 h-3.5 bg-slate-800 rounded" />
                  <div className="col-span-2 h-3.5 bg-slate-800 rounded" />
                  <div className="col-span-4 h-3.5 bg-slate-800/70 rounded" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="p-10 text-center space-y-3">
              <AlertTriangle className="w-6 h-6 text-amber-400 mx-auto" />
              <p className="text-sm text-slate-200 font-medium">{error}</p>
              <button
                type="button"
                onClick={loadAuditTrail}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg"
              >
                Retry Loading Audit Trail
              </button>
            </div>
          ) : events.length === 0 ? (
            <div className="p-10 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-200">
                No audit events match your current filters
              </p>
              <p className="text-xs text-slate-500">
                When staff view cases, inspect evidence, send messages, or modify case fields, each immutable event appears here.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-950 border-b border-slate-800">
                <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-4 whitespace-nowrap">Timestamp</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Case</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Staff Actor</th>
                  <th className="py-2.5 px-4">Details &amp; Field Diffs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs">
                {events.map((ev) => {
                  const meta = ACTION_META[ev.actionType] || ACTION_META.case_changed;
                  const Icon = meta.icon;
                  const hasDiffs = Array.isArray(ev.changes) && ev.changes.length > 0;
                  const isExpanded = Boolean(expandedIds[ev.id]);
                  const isCaseLinkable =
                    Boolean(onSelectCaseByTrackingCode) &&
                    ev.trackingCode &&
                    ev.trackingCode !== 'GLOBAL';

                  return (
                    <React.Fragment key={ev.id}>
                      <tr className="hover:bg-slate-800/30 transition-colors align-top">
                        <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                          {formatAuditTimestamp(ev.timestamp)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {isCaseLinkable ? (
                            <button
                              type="button"
                              onClick={() => onSelectCaseByTrackingCode?.(ev.trackingCode)}
                              className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-400 hover:text-indigo-300 transition-colors"
                              title={`Open case ${ev.trackingCode}`}
                            >
                              {ev.trackingCode}
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="font-mono text-slate-400">{ev.trackingCode}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.colorClass}`}>
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-200">{ev.actorFullName}</div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono">@{ev.actorUsername}</span> · {formatRoleLabel(ev.actorRole)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          <div className="leading-relaxed">{ev.summary}</div>
                          {hasDiffs && (
                            <button
                              type="button"
                              onClick={() => toggleRow(ev.id)}
                              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:text-amber-300"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  Hide {ev.changes!.length} field diff{ev.changes!.length === 1 ? '' : 's'}
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  Inspect {ev.changes!.length} field diff{ev.changes!.length === 1 ? '' : 's'}
                                </>
                              )}
                            </button>
                          )}
                        </td>
                      </tr>

                      {hasDiffs && isExpanded && (
                        <tr className="bg-slate-950/60">
                          <td colSpan={5} className="px-6 py-3">
                            <div className="border border-slate-800 rounded-lg overflow-hidden">
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="border-b border-slate-800 bg-slate-900/70 text-slate-400">
                                    <th className="py-1.5 px-3 font-medium">Changed Field</th>
                                    <th className="py-1.5 px-3 font-medium">Previous Value</th>
                                    <th className="py-1.5 px-2 w-6" aria-hidden="true" />
                                    <th className="py-1.5 px-3 font-medium">New Value</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-800/70">
                                  {ev.changes!.map((diff, idx) => (
                                    <tr key={`${ev.id}_d_${idx}`}>
                                      <td className="py-2 px-3 font-medium text-slate-200 whitespace-nowrap">
                                        {diff.label}
                                      </td>
                                      <td className="py-2 px-3 font-mono text-rose-300/90 break-words">
                                        {diff.before}
                                      </td>
                                      <td className="py-2 px-2 text-slate-600">
                                        <ArrowRight className="w-3 h-3" />
                                      </td>
                                      <td className="py-2 px-3 font-mono text-emerald-300 break-words">
                                        {diff.after}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400 font-mono tabular-nums">
            Showing {startRecord}–{endRecord} of {totalCount}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span>Rows:</span>
              {[10, 25, 50].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => {
                    setPageSize(size);
                    setPage(1);
                  }}
                  className={`px-2 py-1 rounded font-mono tabular-nums transition-colors ${
                    pageSize === size
                      ? 'bg-slate-800 text-white border border-slate-700'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-300 px-1">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
                className="px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
