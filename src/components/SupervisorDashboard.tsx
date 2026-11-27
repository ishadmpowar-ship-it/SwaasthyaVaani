import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  SlidersHorizontal,
  Users,
  X,
  FileText,
  ShieldCheck,
  Search,
} from 'lucide-react';
import {
  AlertRule,
  Beneficiary,
  FollowUpStatus,
  UiLanguage,
  VisitRecord,
  VisitType,
} from '../types';
import { getVisitTypeLabel, SOURCE_ATTRIBUTION_LABELS } from '../i18n';

interface SupervisorDashboardProps {
  lang: UiLanguage;
  visits: VisitRecord[];
  beneficiaries: Beneficiary[];
  alertRules: AlertRule[];
  isSupervisor: boolean;
  isGlobalSupervisor: boolean;
  signedInEmail: string;
  onEnableSupervisorMode: () => void;
  onReviewVisit: (
    visit: VisitRecord,
    updates: {
      status: 'reviewed' | 'confirmed';
      followUpStatus: FollowUpStatus;
      followUpDate: string;
      supervisorNotes: string;
    }
  ) => Promise<void>;
  onUpdateAlertRule: (
    rule: AlertRule,
    updates: { enabled: boolean; thresholdValue: number }
  ) => Promise<void>;
  onInspectBeneficiary: (beneficiary: Beneficiary) => void;
}

type DashboardTab = 'all' | 'alerts' | 'followups' | 'incomplete' | 'beneficiaries' | 'rules';

export const SupervisorDashboard: React.FC<SupervisorDashboardProps> = ({
  lang,
  visits,
  beneficiaries,
  alertRules,
  isSupervisor,
  isGlobalSupervisor,
  signedInEmail,
  onEnableSupervisorMode,
  onReviewVisit,
  onUpdateAlertRule,
  onInspectBeneficiary,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('all');
  const [categoryFilter, setCategoryFilter] = useState<VisitType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVisit, setSelectedVisit] = useState<VisitRecord | null>(null);

  // Review drawer form state
  const [reviewFollowUpStatus, setReviewFollowUpStatus] = useState<FollowUpStatus>('scheduled');
  const [reviewFollowUpDate, setReviewFollowUpDate] = useState<string>('');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [savingReview, setSavingReview] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Rule editing state
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = visits.length;
    const highRisk = visits.filter((v) => v.hasHighRiskAlert).length;
    const incomplete = visits.filter((v) => v.status === 'draft' || v.missingFieldCount > 0).length;
    const pendingFollowUps = visits.filter(
      (v) => v.referralRequired || v.followUpStatus === 'pending' || v.followUpStatus === 'referred'
    ).length;

    const byCategory: Record<VisitType, number> = {
      pregnancy_anc: 0,
      newborn_child: 0,
      vaccination: 0,
      general_home: 0,
      birth_death: 0,
    };
    for (const v of visits) {
      if (byCategory[v.visitType] !== undefined) byCategory[v.visitType] += 1;
    }

    return { total, highRisk, incomplete, pendingFollowUps, byCategory };
  }, [visits]);

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visits.filter((v) => {
      if (categoryFilter !== 'all' && v.visitType !== categoryFilter) return false;
      if (activeTab === 'alerts' && !v.hasHighRiskAlert && v.alerts.length === 0) return false;
      if (
        activeTab === 'followups' &&
        !v.referralRequired &&
        v.followUpStatus !== 'pending' &&
        v.followUpStatus !== 'referred' &&
        v.followUpStatus !== 'scheduled'
      ) {
        return false;
      }
      if (activeTab === 'incomplete' && v.status !== 'draft' && v.missingFieldCount === 0) {
        return false;
      }
      if (!q) return true;
      return (
        v.beneficiaryName.toLowerCase().includes(q) ||
        v.beneficiaryVillage.toLowerCase().includes(q) ||
        v.householdId.toLowerCase().includes(q) ||
        v.workerName.toLowerCase().includes(q) ||
        v.transcript.toLowerCase().includes(q) ||
        (v.structuredData?.eventType || '').toLowerCase().includes(q) ||
        (v.structuredData?.householdVisitId || '').toLowerCase().includes(q)
      );
    });
  }, [visits, activeTab, categoryFilter, searchQuery]);

  if (!isSupervisor) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-xl mx-auto space-y-4">
        <ShieldCheck className="w-8 h-8 text-teal-700 mx-auto" />
        <h1 className="font-display text-xl font-bold text-slate-900">Supervisor View Is Paused</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          You are currently browsing in <span className="font-semibold text-slate-900">ASHA / ANM Worker</span> mode
          {signedInEmail ? ` (${signedInEmail})` : ''}. Switch to Supervisor View to review visits, manage referrals, and configure alert thresholds.
        </p>
        <button
          type="button"
          onClick={onEnableSupervisorMode}
          className="min-h-[46px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          Open Supervisor View
        </button>
      </div>
    );
  }

  const openVisitReview = (visit: VisitRecord) => {
    setSelectedVisit(visit);
    setReviewFollowUpStatus(visit.followUpStatus);
    setReviewFollowUpDate(visit.followUpDate || '');
    setReviewNotes(visit.supervisorNotes || '');
    setFeedback(null);
  };

  const handleSaveSupervisorReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit) return;
    setSavingReview(true);
    setFeedback(null);
    try {
      await onReviewVisit(selectedVisit, {
        status: 'reviewed',
        followUpStatus: reviewFollowUpStatus,
        followUpDate: reviewFollowUpDate,
        supervisorNotes: reviewNotes.trim(),
      });
      setFeedback('Visit marked as reviewed and follow-up status updated.');
      setSelectedVisit(null);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not update supervisor review.');
    } finally {
      setSavingReview(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Supervisor Dashboard</h1>
          <p className="text-sm text-slate-600 mt-1">
            {isGlobalSupervisor
              ? 'Global PHC Supervisor access — monitoring all verified field visits, risk alerts, referrals, and safety thresholds.'
              : `Sector Supervisor view (${signedInEmail}) — scoped strictly to your assigned village records under role-based data isolation.`}
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter beneficiary, village, notes..."
            className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-sm text-teal-900">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">Total Visits Logged</p>
          <p className="font-mono-num text-3xl font-bold text-slate-900">{stats.total}</p>
          <p className="text-xs text-slate-500">Across {beneficiaries.length} beneficiaries</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">High-Risk Alerts</p>
          <p className="font-mono-num text-3xl font-bold text-red-700">{stats.highRisk}</p>
          <p className="text-xs text-slate-500">Flagged for ANM / PHC review</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">Referrals &amp; Pending Follow-ups</p>
          <p className="font-mono-num text-3xl font-bold text-amber-700">{stats.pendingFollowUps}</p>
          <p className="text-xs text-slate-500">Requires timely closure</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">Incomplete / Draft Records</p>
          <p className="font-mono-num text-3xl font-bold text-slate-900">{stats.incomplete}</p>
          <p className="text-xs text-slate-500">Awaiting worker completion</p>
        </div>
      </div>

      {/* Visit Category Breakdown Strip (click any category to filter) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-bold text-slate-900">Visit Category Breakdown</h2>
          <div className="flex items-center gap-3">
            {categoryFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className="text-xs font-semibold text-teal-800 hover:text-teal-950 cursor-pointer"
              >
                Show all categories
              </button>
            )}
            <span className="text-xs text-slate-500 font-mono-num">{stats.total} total records</span>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {(
            ['pregnancy_anc', 'newborn_child', 'vaccination', 'general_home', 'birth_death'] as VisitType[]
          ).map((vt) => {
            const count = stats.byCategory[vt];
            const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
            const isSelected = categoryFilter === vt;
            return (
              <button
                key={vt}
                type="button"
                onClick={() => setCategoryFilter((prev) => (prev === vt ? 'all' : vt))}
                className={`text-left space-y-1.5 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-teal-50/70 border-teal-400'
                    : 'bg-transparent border-transparent hover:bg-slate-50 hover:border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 truncate pr-2">
                    {getVisitTypeLabel(vt, lang)}
                  </span>
                  <span className="font-mono-num font-bold text-slate-900">{count}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${vt === 'birth_death' ? 'bg-rose-600' : 'bg-teal-700'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Segmented Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
        {(
          [
            { id: 'all', label: `All Visits (${visits.length})`, icon: ClipboardList },
            { id: 'alerts', label: `Risk Alerts (${stats.highRisk})`, icon: AlertTriangle },
            { id: 'followups', label: `Referrals & Follow-ups (${stats.pendingFollowUps})`, icon: Clock },
            { id: 'incomplete', label: `Incomplete (${stats.incomplete})`, icon: FileText },
            { id: 'beneficiaries', label: `Beneficiary History (${beneficiaries.length})`, icon: Users },
            { id: 'rules', label: `Alert Rules (${alertRules.length})`, icon: SlidersHorizontal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB CONTENT: Visits Table */}
      {(activeTab === 'all' ||
        activeTab === 'alerts' ||
        activeTab === 'followups' ||
        activeTab === 'incomplete') && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {filteredVisits.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-600">
              No visits match this filter right now.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Beneficiary &amp; Village</th>
                    <th className="py-3 px-4">Visit Type</th>
                    <th className="py-3 px-4">Birth / Death</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Safety Alerts</th>
                    <th className="py-3 px-4">Follow-up / Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredVisits.map((v) => {
                    const vitalType = (v.structuredData?.eventType || '').trim();
                    const vitalDate = (v.structuredData?.eventDate || '').trim();
                    const isDeathEvent = /death|stillbirth|expired|मृत्यु|मृत्यू|निधन/i.test(vitalType);
                    return (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900">{v.beneficiaryName}</p>
                        <p className="text-xs text-slate-500">
                          <span className="font-mono-num">{v.householdId}</span> · {v.beneficiaryVillage} · {v.workerName}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                        {getVisitTypeLabel(v.visitType, lang)}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {v.visitType === 'birth_death' || vitalType ? (
                          <div className="space-y-0.5">
                            <p
                              className={`font-semibold ${
                                isDeathEvent ? 'text-red-700' : 'text-teal-800'
                              }`}
                            >
                              {vitalType || 'Vital Event'}
                            </p>
                            {vitalDate && (
                              <p className="text-[11px] text-slate-500 font-mono-num">{vitalDate}</p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {v.visitDate}
                      </td>
                      <td className="py-3.5 px-4">
                        {v.alerts.length === 0 ? (
                          <span className="text-xs text-slate-500">None</span>
                        ) : (
                          <div className="space-y-0.5">
                            <span
                              className={`text-xs font-semibold inline-flex items-center gap-1 ${
                                v.hasHighRiskAlert ? 'text-red-700' : 'text-amber-800'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {v.alerts.length} alert{v.alerts.length > 1 ? 's' : ''}
                            </span>
                            <p className="text-[11px] text-slate-500 truncate max-w-[220px]">
                              {v.alerts[0].title}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <p className="font-semibold text-slate-800 capitalize">
                          {v.status} · {v.followUpStatus}
                        </p>
                        {v.followUpDate && (
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            Due: {v.followUpDate}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openVisitReview(v)}
                          className="min-h-[40px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Review Record
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: Beneficiary-wise History */}
      {activeTab === 'beneficiaries' && (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {beneficiaries.map((b) => {
            const count = visits.filter((v) => v.beneficiaryId === b.id).length;
            return (
              <div
                key={b.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <p className="font-semibold text-slate-900">{b.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <span className="capitalize">{b.category}</span> ·{' '}
                    <span className="font-mono-num">
                      {b.age} {b.ageUnit}
                    </span>{' '}
                    · <span className="font-mono-num">{b.householdId}</span> · {b.village} ·{' '}
                    <span className="font-mono-num">{count} visit(s)</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectBeneficiary(b)}
                  className="min-h-[40px] px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Open History
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB CONTENT: Configurable Alert Rules */}
      {activeTab === 'rules' && (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          <div className="p-4 sm:p-5 bg-slate-50/70">
            <h2 className="text-sm font-bold text-slate-900">Configurable Clinical Alert Rules</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Changes immediately update safety screening across all frontline worker home visits. Alerts guide verification and professional referral—never diagnosis.
            </p>
          </div>
          {alertRules.map((rule) => (
            <div
              key={rule.id}
              className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{rule.title}</span>
                  <span className="text-xs text-slate-500">
                    · {getVisitTypeLabel(rule.visitType, lang)} ·{' '}
                    <span
                      className={
                        rule.severity === 'high'
                          ? 'font-semibold text-red-700'
                          : 'font-semibold text-amber-700'
                      }
                    >
                      {rule.severity === 'high' ? 'High priority' : 'Advisory'}
                    </span>
                  </span>
                </div>
                <p className="text-xs text-slate-600">{rule.conditionSummary}</p>
                <p className="text-xs text-slate-500">Guidance: {rule.recommendation}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {['ANC_LOW_HB', 'ANC_HIGH_BP', 'NB_LOW_WEIGHT', 'NB_FEVER_OR_HYPOTHERMIA'].includes(
                  rule.code
                ) && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                    <span>Threshold:</span>
                    <input
                      type="number"
                      step="0.1"
                      defaultValue={rule.thresholdValue}
                      onBlur={async (e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val) || val === rule.thresholdValue || val < 0) return;
                        setSavingRuleId(rule.id);
                        try {
                          await onUpdateAlertRule(rule, { enabled: rule.enabled, thresholdValue: val });
                          setFeedback(`Updated threshold for "${rule.title}" to ${val} ${rule.thresholdUnit}.`);
                        } finally {
                          setSavingRuleId(null);
                        }
                      }}
                      className="w-20 min-h-[40px] px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono-num text-sm text-slate-900"
                    />
                    <span className="text-slate-500">{rule.thresholdUnit}</span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={savingRuleId === rule.id}
                  onClick={async () => {
                    setSavingRuleId(rule.id);
                    try {
                      await onUpdateAlertRule(rule, {
                        enabled: !rule.enabled,
                        thresholdValue: rule.thresholdValue,
                      });
                      setFeedback(
                        `${!rule.enabled ? 'Enabled' : 'Paused'} rule "${rule.title}".`
                      );
                    } finally {
                      setSavingRuleId(null);
                    }
                  }}
                  className={`min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                    rule.enabled
                      ? 'bg-teal-700 text-white hover:bg-teal-800'
                      : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                  }`}
                >
                  {savingRuleId === rule.id ? 'Saving...' : rule.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Supervisor Visit Review Drawer / Modal */}
      {selectedVisit && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Review visit record"
        >
          <div className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Review: {selectedVisit.beneficiaryName}
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {getVisitTypeLabel(selectedVisit.visitType, lang)} ·{' '}
                  <span className="font-mono-num">{selectedVisit.visitDate}</span> · Recorded by{' '}
                  {selectedVisit.workerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVisit(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close review"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Alerts */}
              {selectedVisit.alerts.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-500">Triggered Safety Alerts</h3>
                  {selectedVisit.alerts.map((al, i) => (
                    <div
                      key={i}
                      className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                        al.severity === 'high'
                          ? 'bg-red-50 border-red-200 text-red-950'
                          : 'bg-amber-50 border-amber-200 text-amber-950'
                      }`}
                    >
                      <p className="font-bold">
                        {al.title} · {al.verifiedByWorker ? 'Worker verified' : 'Pending worker verification'}
                      </p>
                      <p>Why: {al.reason}</p>
                      <p className="font-mono-num">Evidence: {al.supportingEvidence}</p>
                      <p>Guidance: {al.recommendation}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Original Transcript */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5">
                <p className="text-xs font-semibold text-slate-600">
                  Preserved Multilingual Transcript ({selectedVisit.detectedLanguages.join(' · ')})
                </p>
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {selectedVisit.transcript || 'No voice transcript captured.'}
                </p>
              </div>

              {/* Extracted Structured Fields + Attribution */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-500">
                  Extracted Fields &amp; Source Attribution
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {Object.entries(selectedVisit.structuredData || {})
                    .filter(([, val]) => val && val.trim())
                    .map(([k, val]) => (
                      <div key={k} className="p-3 bg-white border border-slate-200 rounded-xl">
                        <p className="text-slate-500 capitalize">
                          {k.replace(/([A-Z])/g, ' $1')}
                        </p>
                        <p className="font-semibold text-slate-900 mt-0.5">{val}</p>
                        {selectedVisit.fieldSources?.[k] && (
                          <p className="text-[11px] text-teal-800 mt-1">
                            Source: {SOURCE_ATTRIBUTION_LABELS[selectedVisit.fieldSources[k]]?.en}
                          </p>
                        )}
                      </div>
                    ))}
                </div>
              </div>

              {/* Supervisor Action Form */}
              <form
                onSubmit={handleSaveSupervisorReview}
                className="border-t border-slate-200 pt-4 space-y-4"
              >
                <h3 className="text-sm font-bold text-slate-900">
                  Supervisor Verification &amp; Follow-up Update
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-slate-700">Follow-up Status</span>
                    <select
                      value={reviewFollowUpStatus}
                      onChange={(e) => setReviewFollowUpStatus(e.target.value as FollowUpStatus)}
                      className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900"
                    >
                      <option value="none">No follow-up needed</option>
                      <option value="pending">Pending follow-up</option>
                      <option value="scheduled">Scheduled</option>
                      <option value="referred">Referred to PHC / Specialist</option>
                      <option value="completed">Follow-up Completed</option>
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-slate-700">Follow-up Date</span>
                    <input
                      type="date"
                      value={reviewFollowUpDate}
                      onChange={(e) => setReviewFollowUpDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-700">Supervisor Notes / Instructions for Worker</span>
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    placeholder="e.g. Confirmed PHC ANC appointment with MO; follow up on BP and IFA intake in 3 days."
                    className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedVisit(null)}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingReview}
                    className="min-h-[44px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {savingReview ? 'Saving...' : 'Mark Reviewed & Update'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
