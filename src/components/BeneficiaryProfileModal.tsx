import React from 'react';
import { X, AlertTriangle, Plus, Calendar, Phone, MapPin, Home, FileText } from 'lucide-react';
import { Beneficiary, UiLanguage, VisitRecord, VisitType } from '../types';
import { getVisitTypeLabel, SOURCE_ATTRIBUTION_LABELS } from '../i18n';

interface BeneficiaryProfileModalProps {
  lang: UiLanguage;
  beneficiary: Beneficiary;
  visits: VisitRecord[];
  onClose: () => void;
  onStartVisit: (visitType: VisitType, beneficiary: Beneficiary) => void;
  onResumeDraft: (draft: VisitRecord, beneficiary: Beneficiary) => void;
}

export const BeneficiaryProfileModal: React.FC<BeneficiaryProfileModalProps> = ({
  lang,
  beneficiary,
  visits,
  onClose,
  onStartVisit,
  onResumeDraft,
}) => {
  const defaultVisitType: VisitType =
    beneficiary.category === 'pregnant'
      ? 'pregnancy_anc'
      : beneficiary.category === 'child'
        ? 'newborn_child'
        : 'general_home';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${beneficiary.name} history`}
    >
      <div className="bg-white w-full sm:max-w-3xl max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-slate-900">{beneficiary.name}</h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="capitalize font-medium text-slate-800">{beneficiary.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">
                {beneficiary.age} {beneficiary.ageUnit}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono-num">
                <Home className="w-3.5 h-3.5 text-slate-400" />
                {beneficiary.householdId}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                {beneficiary.village}
              </span>
              {beneficiary.phone && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    {beneficiary.phone}
                  </span>
                </>
              )}
            </div>
            {(beneficiary.mcpCardNumber || beneficiary.lmpDate || beneficiary.eddDate) && (
              <p className="text-xs text-slate-500 font-mono-num pt-0.5">
                {beneficiary.mcpCardNumber ? `MCP: ${beneficiary.mcpCardNumber}` : ''}
                {beneficiary.lmpDate ? ` · LMP: ${beneficiary.lmpDate}` : ''}
                {beneficiary.eddDate ? ` · EDD: ${beneficiary.eddDate}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900">
              Visit History ({visits.length})
            </h3>
            <button
              type="button"
              onClick={() => onStartVisit(defaultVisitType, beneficiary)}
              className="min-h-[44px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Record New Visit
            </button>
          </div>

          {visits.length === 0 ? (
            <div className="p-6 rounded-xl border border-slate-200 text-center text-sm text-slate-600">
              No visits recorded yet for {beneficiary.name}.
            </div>
          ) : (
            <div className="space-y-4">
              {visits.map((v) => (
                <article
                  key={v.id}
                  className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm font-bold text-slate-900">
                        {getVisitTypeLabel(v.visitType, lang)}
                      </p>
                      <p className="text-xs text-slate-500 font-mono-num">
                        {v.visitDate} · Status: {v.status} · Follow-up: {v.followUpStatus}
                        {v.followUpDate ? ` (${v.followUpDate})` : ''}
                      </p>
                    </div>
                    {v.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => onResumeDraft(v, beneficiary)}
                        className="min-h-[38px] px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Resume Draft
                      </button>
                    )}
                  </div>

                  {v.alerts.length > 0 && (
                    <div className="space-y-1.5">
                      {v.alerts.map((al, i) => (
                        <div
                          key={i}
                          className={`text-xs p-2.5 rounded-lg border ${
                            al.severity === 'high'
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : 'bg-amber-50 border-amber-200 text-amber-900'
                          }`}
                        >
                          <p className="font-semibold inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            {al.title}
                          </p>
                          <p className="mt-0.5">{al.reason} ({al.supportingEvidence})</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {Object.entries(v.structuredData || {})
                      .filter(([, val]) => val && val.trim())
                      .map(([k, val]) => (
                        <div key={k} className="bg-white border border-slate-200/80 rounded-lg p-2.5">
                          <p className="text-slate-500 capitalize">
                            {k.replace(/([A-Z])/g, ' $1')}
                            {v.fieldSources?.[k] && (
                              <span className="text-slate-400">
                                {' '}
                                · {SOURCE_ATTRIBUTION_LABELS[v.fieldSources[k]]?.short}
                              </span>
                            )}
                          </p>
                          <p className="font-medium text-slate-900 mt-0.5">{val}</p>
                        </div>
                      ))}
                  </div>

                  {v.transcript && (
                    <div className="bg-white border border-slate-200/80 rounded-lg p-3 space-y-1">
                      <p className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        Original Transcript ({v.detectedLanguages.join(' · ')})
                      </p>
                      <p className="text-xs text-slate-700 leading-relaxed">{v.transcript}</p>
                    </div>
                  )}

                  {v.supervisorNotes && (
                    <div className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg p-2.5 inline-flex items-start gap-2 w-full">
                      <Calendar className="w-3.5 h-3.5 mt-0.5 shrink-0 text-teal-700" />
                      <div>
                        <span className="font-semibold">Supervisor note:</span> {v.supervisorNotes}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
