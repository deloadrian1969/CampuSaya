import React, { useState, useMemo } from 'react';
import { 
  BarChart3, 
  TrendingUp, 
  ShieldAlert, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Users, 
  FileText, 
  Download, 
  Filter, 
  Flame, 
  Shield, 
  HelpCircle,
  EyeOff,
  UserCheck,
  Calendar,
  Layers,
  ArrowUpRight,
  Activity,
  Printer
} from 'lucide-react';
import { IncidentReport, AdminUser, IncidentCategory, IncidentSeverity, CaseStatus, formatCategoryLabel, formatUserRole } from '../types/safeline';

interface StatisticsAnalyticsViewProps {
  incidents: IncidentReport[];
  users: AdminUser[];
  currentUser: AdminUser | null;
  onSelectIncident?: (incident: IncidentReport) => void;
}

export const StatisticsAnalyticsView: React.FC<StatisticsAnalyticsViewProps> = ({
  incidents,
  users,
  currentUser,
  onSelectIncident,
}) => {
  const [selectedTimeRange, setSelectedTimeRange] = useState<'all' | '30d' | '7d'>('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [isExporting, setIsExporting] = useState(false);

  const isAuthorized = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';

  // If user is not Super Admin or Admin, block access
  if (!isAuthorized) {
    return (
      <div className="p-8 rounded-3xl bg-slate-900 border border-slate-800 text-center max-w-2xl mx-auto space-y-4 my-12">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-white">Access Restricted: Administrator Analytics</h2>
        <p className="text-slate-400 text-sm max-w-md mx-auto">
          The Overall Statistics & Threat Intelligence Analysis dashboard is strictly restricted to <span className="text-amber-400 font-semibold">Super Administrators</span> and <span className="text-amber-400 font-semibold">System Administrators</span>.
        </p>
        <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-500 font-mono">
          Your active role: <span className="text-blue-400 uppercase font-semibold">{formatUserRole(currentUser?.role)}</span>
        </div>
      </div>
    );
  }

  // Filtered incidents based on time range
  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (selectedCategoryFilter !== 'all' && inc.category !== selectedCategoryFilter) {
        return false;
      }
      if (selectedTimeRange === 'all') return true;

      const createdDate = new Date(inc.createdAt).getTime();
      const now = Date.now();
      const days = selectedTimeRange === '7d' ? 7 : 30;
      return (now - createdDate) <= days * 24 * 60 * 60 * 1000;
    });
  }, [incidents, selectedTimeRange, selectedCategoryFilter]);

  // Overall Statistics Metrics
  const stats = useMemo(() => {
    const total = filteredIncidents.length;
    if (total === 0) {
      return {
        total: 0,
        resolved: 0,
        resolutionRate: 0,
        criticalOrHigh: 0,
        criticalRate: 0,
        anonymousCount: 0,
        anonymousRate: 0,
        inTriageCount: 0,
        activeInvestigating: 0,
        unassignedCount: 0,
        categoryCounts: {} as Record<string, number>,
        severityCounts: { critical: 0, high: 0, medium: 0, low: 0 } as Record<string, number>,
        statusCounts: {} as Record<string, number>,
        platformCounts: {} as Record<string, number>,
        officerCaseloads: {} as Record<string, number>,
      };
    }

    let resolved = 0;
    let criticalOrHigh = 0;
    let anonymousCount = 0;
    let inTriageCount = 0;
    let activeInvestigating = 0;
    let unassignedCount = 0;

    const categoryCounts: Record<string, number> = {};
    const severityCounts: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    const statusCounts: Record<string, number> = {
      submitted: 0,
      in_triage: 0,
      counselor_assigned: 0,
      investigating: 0,
      action_taken: 0,
      resolved: 0,
    };
    const platformCounts: Record<string, number> = {};
    const officerCaseloads: Record<string, number> = {};

    filteredIncidents.forEach((inc) => {
      // Status
      statusCounts[inc.status] = (statusCounts[inc.status] || 0) + 1;
      if (inc.status === 'resolved' || inc.status === 'action_taken') resolved++;
      if (inc.status === 'in_triage' || inc.status === 'submitted') inTriageCount++;
      if (inc.status === 'investigating' || inc.status === 'counselor_assigned') activeInvestigating++;

      // Severity
      severityCounts[inc.severity] = (severityCounts[inc.severity] || 0) + 1;
      if (inc.severity === 'critical' || inc.severity === 'high') criticalOrHigh++;

      // Anonymous
      if (inc.isAnonymous) anonymousCount++;

      // Category
      categoryCounts[inc.category] = (categoryCounts[inc.category] || 0) + 1;

      // Platform / Location
      const platformKey = inc.platformOrLocation ? inc.platformOrLocation.split(',')[0].trim() : 'Unspecified';
      platformCounts[platformKey] = (platformCounts[platformKey] || 0) + 1;

      // Assigned Officer
      const officer = inc.assignedOfficer?.trim() || 'Unassigned';
      officerCaseloads[officer] = (officerCaseloads[officer] || 0) + 1;
      if (!inc.assignedOfficer || inc.assignedOfficer.trim() === '') {
        unassignedCount++;
      }
    });

    return {
      total,
      resolved,
      resolutionRate: Math.round((resolved / total) * 100),
      criticalOrHigh,
      criticalRate: Math.round((criticalOrHigh / total) * 100),
      anonymousCount,
      anonymousRate: Math.round((anonymousCount / total) * 100),
      inTriageCount,
      activeInvestigating,
      unassignedCount,
      categoryCounts,
      severityCounts,
      statusCounts,
      platformCounts,
      officerCaseloads,
    };
  }, [filteredIncidents]);

  // Printable report generator
  const handlePrintSummary = () => {
    window.print();
  };

  // CSV Report Export
  const handleExportCSV = () => {
    setIsExporting(true);
    try {
      const headers = ['Tracking Code', 'Category', 'Severity', 'Status', 'Date', 'Anonymous', 'Platform/Location', 'Assigned Officer'];
      const rows = filteredIncidents.map(inc => [
        `"${inc.trackingCode}"`,
        `"${inc.category}"`,
        `"${inc.severity}"`,
        `"${inc.status}"`,
        `"${new Date(inc.createdAt).toLocaleString()}"`,
        inc.isAnonymous ? 'Yes' : 'No',
        `"${(inc.platformOrLocation || 'Unspecified').replace(/"/g, '""')}"`,
        `"${(inc.assignedOfficer || 'Unassigned').replace(/"/g, '""')}"`
      ]);

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `campusaya_analytics_report_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (e) {
      console.error('Export failed:', e);
    } finally {
      setIsExporting(false);
    }
  };

  const categoryLabels: Record<string, { label: string; color: string; barColor?: string }> = {
    // 9 Official School Violence Reporting Categories
    bullying_intimidation: { label: 'Bullying & Intimidation', color: 'bg-amber-500 text-amber-300', barColor: 'bg-amber-500' },
    physical_violence: { label: 'Physical Violence & Fighting', color: 'bg-rose-500 text-rose-300', barColor: 'bg-rose-500' },
    cyberbullying_threats: { label: 'Cyberbullying & Online Threats', color: 'bg-purple-500 text-purple-300', barColor: 'bg-purple-500' },
    threats_coercion_extortion: { label: 'Threats, Coercion & Extortion', color: 'bg-orange-500 text-orange-300', barColor: 'bg-orange-500' },
    sexual_harassment_gbv: { label: 'Sexual Harassment & GBV', color: 'bg-pink-500 text-pink-300', barColor: 'bg-pink-500' },
    weapons_dangerous_items: { label: 'Weapons / Dangerous Items', color: 'bg-red-600 text-red-300', barColor: 'bg-red-600' },
    gang_frat_violence: { label: 'Gang & Frat Group Violence', color: 'bg-indigo-500 text-indigo-300', barColor: 'bg-indigo-500' },
    retaliation_intimidation: { label: 'Retaliation & Witness Intimidation', color: 'bg-cyan-500 text-cyan-300', barColor: 'bg-cyan-500' },
    other_violence_concerns: { label: 'Other Safety & Violence Risks', color: 'bg-blue-500 text-blue-300', barColor: 'bg-blue-500' },
    // Legacy support
    cyberbullying: { label: 'Cyberbullying (Legacy)', color: 'bg-rose-500 text-rose-300', barColor: 'bg-rose-500' },
    mental_health: { label: 'Mental Health & Crisis Care', color: 'bg-teal-500 text-teal-300', barColor: 'bg-teal-500' },
    physical_threat: { label: 'Physical Threat & Violence (Legacy)', color: 'bg-amber-500 text-amber-300', barColor: 'bg-amber-500' },
    harassment: { label: 'Verbal Harassment (Legacy)', color: 'bg-purple-500 text-purple-300', barColor: 'bg-purple-500' },
    bullying: { label: 'Bullying (Legacy)', color: 'bg-orange-500 text-orange-300', barColor: 'bg-orange-500' },
    doxxing_privacy: { label: 'Doxxing & Identity Leak', color: 'bg-red-500 text-red-300', barColor: 'bg-red-500' },
    academic_coercion: { label: 'Academic Coercion', color: 'bg-blue-500 text-blue-300', barColor: 'bg-blue-500' },
    substance_concern: { label: 'Substance Concern', color: 'bg-yellow-500 text-yellow-300', barColor: 'bg-yellow-500' },
    other: { label: 'General Safety Inquiries', color: 'bg-slate-500 text-slate-300', barColor: 'bg-slate-500' },
  };

  return (
    <div className="space-y-6">
      
      {/* Header and Controls */}
      <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-amber-400" />
              Executive Safety Intelligence & Statistics
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
              RESTRICTED: ADMIN VIEW
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            Overall Incident Analytics & Triage Velocity
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            PostgreSQL real-time analysis of student safety cases, threat trends, and counselor resolution metrics.
          </p>
        </div>

        {/* Filter Controls & Export Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1 text-xs">
            <button
              onClick={() => setSelectedTimeRange('all')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                selectedTimeRange === 'all' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              All Time
            </button>
            <button
              onClick={() => setSelectedTimeRange('30d')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                selectedTimeRange === '30d' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Last 30 Days
            </button>
            <button
              onClick={() => setSelectedTimeRange('7d')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                selectedTimeRange === '7d' ? 'bg-amber-500 text-slate-950 font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Last 7 Days
            </button>
          </div>

          <button
            onClick={handleExportCSV}
            disabled={isExporting || stats.total === 0}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-50"
            title="Export CSV data for reporting"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={handlePrintSummary}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
            title="Print executive summary report"
          >
            <Printer className="w-3.5 h-3.5 text-blue-400" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Top Level Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        
        {/* Total Cases */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold uppercase tracking-wider">Total Recorded Incidents</span>
            <Layers className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-3xl font-black text-white">{stats.total}</div>
          <div className="flex items-center gap-2 mt-2 text-[11px] text-slate-400">
            <span className="text-amber-400 font-semibold">{stats.inTriageCount} In Triage</span>
            <span>•</span>
            <span className="text-blue-400 font-semibold">{stats.activeInvestigating} Active</span>
          </div>
        </div>

        {/* Resolution Rate */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold uppercase tracking-wider">Resolution Rate</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-black text-emerald-400">{stats.resolutionRate}%</div>
          <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
            <div 
              className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
              style={{ width: `${stats.resolutionRate}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {stats.resolved} of {stats.total} cases resolved or addressed
          </div>
        </div>

        {/* Critical & High Risk Alert */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold uppercase tracking-wider">High / Critical Cases</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-3xl font-black text-rose-400">{stats.criticalOrHigh}</div>
          <div className="flex items-center gap-1.5 mt-2 text-[11px] text-slate-400">
            <span className="text-rose-400 font-semibold">{stats.criticalRate}% of intake</span>
            <span>requires priority intervention</span>
          </div>
        </div>

        {/* Anonymous Reporting Ratio */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 relative overflow-hidden group hover:border-slate-700 transition-colors">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
            <span className="font-semibold uppercase tracking-wider">Anonymous Safe Reports</span>
            <EyeOff className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-3xl font-black text-purple-400">{stats.anonymousRate}%</div>
          <div className="text-[11px] text-slate-400 mt-2">
            {stats.anonymousCount} students used zero-identity reporting
          </div>
        </div>

      </div>

      {/* Main Charts & Analytics Breakdown Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Left Column: Category Distribution */}
        <div className="lg:col-span-7 p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-400" />
                <span>Incident Breakdown by Category</span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Distribution across psychological safety and digital harassment vectors
              </p>
            </div>
            <span className="text-xs text-slate-400 font-mono">
              {Object.keys(stats.categoryCounts).length} Categories Active
            </span>
          </div>

          <div className="space-y-3 pt-2">
            {Object.keys(categoryLabels).map((catKey) => {
              const count = stats.categoryCounts[catKey] || 0;
              const percent = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              const meta = categoryLabels[catKey] || {
                label: formatCategoryLabel(catKey),
                color: 'bg-blue-500 text-blue-300',
                barColor: 'bg-blue-500',
              };

              return (
                <div key={catKey} className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium">{meta.label}</span>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-slate-400 font-bold">{count} cases</span>
                      <span className="text-amber-400 font-semibold">({percent}%)</span>
                    </div>
                  </div>
                  <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden">
                    <div 
                      className={`h-full rounded-full transition-all duration-500 ${meta.barColor || 'bg-blue-500'}`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Severity Matrix & Triage Pipeline */}
        <div className="lg:col-span-5 space-y-6">

          {/* Severity Matrix */}
          <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span>Severity Level Distribution</span>
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400 block">Critical</span>
                <span className="text-2xl font-black text-rose-300">{stats.severityCounts.critical}</span>
                <span className="text-[10px] text-slate-400 block mt-0.5">Immediate intervention</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">High</span>
                <span className="text-2xl font-black text-amber-300">{stats.severityCounts.high}</span>
                <span className="text-[10px] text-slate-400 block mt-0.5">Urgent triage needed</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/30">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 block">Medium</span>
                <span className="text-2xl font-black text-blue-300">{stats.severityCounts.medium}</span>
                <span className="text-[10px] text-slate-400 block mt-0.5">Investigation active</span>
              </div>

              <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block">Low</span>
                <span className="text-2xl font-black text-emerald-300">{stats.severityCounts.low}</span>
                <span className="text-[10px] text-slate-400 block mt-0.5">Counseling inquiry</span>
              </div>
            </div>
          </div>

          {/* Triage Status Pipeline Funnel */}
          <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-3">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>Triage Pipeline Status</span>
            </h3>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-300">1. Newly Submitted</span>
                <span className="font-bold text-amber-400 font-mono">{stats.statusCounts.submitted || 0}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-300">2. In Triage</span>
                <span className="font-bold text-yellow-400 font-mono">{stats.statusCounts.in_triage || 0}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-300">3. Counselor Assigned</span>
                <span className="font-bold text-blue-400 font-mono">{stats.statusCounts.counselor_assigned || 0}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-300">4. Under Investigation</span>
                <span className="font-bold text-purple-400 font-mono">{stats.statusCounts.investigating || 0}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-slate-950 border border-slate-800">
                <span className="text-slate-300">5. Disciplinary / Safety Action Taken</span>
                <span className="font-bold text-teal-400 font-mono">{stats.statusCounts.action_taken || 0}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-emerald-950/20 border border-emerald-500/30">
                <span className="text-emerald-300 font-semibold">6. Case Fully Resolved</span>
                <span className="font-bold text-emerald-400 font-mono">{stats.statusCounts.resolved || 0}</span>
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* Platform Hotspots and Officer Caseload Section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

        {/* Platform & Location Hotspots */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Flame className="w-4 h-4 text-orange-400" />
            <span>Digital Platform & Location Hotspots</span>
          </h3>
          <p className="text-xs text-slate-400">
            Top origins where digital harassment or physical campus incidents originate
          </p>

          <div className="space-y-2 pt-1">
            {Object.entries(stats.platformCounts).slice(0, 6).map(([platform, count]) => {
              const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
              return (
                <div key={platform} className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-2 h-2 rounded-full bg-amber-400"></div>
                    <span className="text-xs font-semibold text-slate-200">{platform || 'Unspecified Campus Area'}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-slate-400 font-bold">{count} reports</span>
                    <span className="text-amber-400 font-bold">({pct}%)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Officer Caseload Distribution */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-400" />
              <span>Officer Caseloads & Referral Pipeline</span>
            </h3>
            {stats.unassignedCount > 0 && (
              <span className="text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-full font-bold">
                {stats.unassignedCount} Unassigned
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Active distribution of safety and counseling cases among appointed staff
          </p>

          <div className="space-y-2 pt-1">
            {Object.entries(stats.officerCaseloads).map(([officer, count]) => {
              const isUnassigned = officer === 'Unassigned';
              return (
                <div 
                  key={officer} 
                  className={`p-3 rounded-2xl border flex items-center justify-between ${
                    isUnassigned 
                      ? 'bg-rose-500/5 border-rose-500/30 text-rose-200' 
                      : 'bg-slate-950/80 border-slate-800 text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <UserCheck className={`w-4 h-4 ${isUnassigned ? 'text-rose-400' : 'text-blue-400'}`} />
                    <span className="text-xs font-semibold">{officer}</span>
                  </div>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-900 border border-slate-800 text-amber-300">
                    {count} assigned
                  </span>
                </div>
              );
            })}
          </div>
        </div>

      </div>

    </div>
  );
};
