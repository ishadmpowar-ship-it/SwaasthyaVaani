import React, { useMemo, useState } from 'react';
import {
  Search,
  UserPlus,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Phone,
  MapPin,
  Home,
  ArrowLeft,
  X,
} from 'lucide-react';
import { Beneficiary, UiLanguage, VisitType } from '../types';
import { getVisitTypeLabel, t } from '../i18n';
import { buildDedupeKey } from '../data/seedData';

interface BeneficiarySelectorProps {
  lang: UiLanguage;
  visitType?: VisitType | null;
  beneficiaries: Beneficiary[];
  onSelect: (beneficiary: Beneficiary) => void;
  onCreateBeneficiary: (input: {
    name: string;
    age: number;
    ageUnit: 'years' | 'months' | 'days';
    gender: 'female' | 'male' | 'other';
    householdId: string;
    village: string;
    phone: string;
    category: 'pregnant' | 'postnatal' | 'child' | 'general';
    mcpCardNumber: string;
    lmpDate: string;
    eddDate: string;
  }) => Promise<Beneficiary>;
  onBack?: () => void;
  mode?: 'select_for_visit' | 'directory';
}

export const BeneficiarySelector: React.FC<BeneficiarySelectorProps> = ({
  lang,
  visitType,
  beneficiaries,
  onSelect,
  onCreateBeneficiary,
  onBack,
  mode = 'select_for_visit',
}) => {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | Beneficiary['category']>('all');
  const [showRegister, setShowRegister] = useState(false);

  // New beneficiary form state
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [ageUnit, setAgeUnit] = useState<'years' | 'months' | 'days'>(
    visitType === 'newborn_child' ? 'days' : visitType === 'vaccination' ? 'months' : 'years'
  );
  const [gender, setGender] = useState<'female' | 'male' | 'other'>(
    visitType === 'pregnancy_anc' ? 'female' : 'female'
  );
  const [householdId, setHouseholdId] = useState('');
  const [village, setVillage] = useState('Shirurwadi');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState<Beneficiary['category']>(
    visitType === 'pregnancy_anc'
      ? 'pregnant'
      : visitType === 'newborn_child' || visitType === 'vaccination'
        ? 'child'
        : 'general'
  );
  const [mcpCardNumber, setMcpCardNumber] = useState('');
  const [lmpDate, setLmpDate] = useState('');
  const [eddDate, setEddDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return beneficiaries.filter((b) => {
      if (categoryFilter !== 'all' && b.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.householdId.toLowerCase().includes(q) ||
        b.village.toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q) ||
        b.mcpCardNumber.toLowerCase().includes(q)
      );
    });
  }, [beneficiaries, query, categoryFilter]);

  // Duplicate detection against existing beneficiaries
  const potentialDuplicates = useMemo(() => {
    if (!name.trim() && !phone.trim() && !mcpCardNumber.trim()) return [];
    const candidateKey =
      name.trim() && householdId.trim() && village.trim()
        ? buildDedupeKey(name, householdId, village)
        : '';
    const normName = name.trim().toLowerCase();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanMcp = mcpCardNumber.trim().toLowerCase();

    return beneficiaries.filter((b) => {
      if (candidateKey && b.dedupeKey === candidateKey) return true;
      if (cleanPhone.length >= 8 && b.phone.replace(/\D/g, '') === cleanPhone && normName && b.name.toLowerCase().includes(normName.split(' ')[0])) {
        return true;
      }
      if (cleanMcp.length >= 5 && b.mcpCardNumber.toLowerCase() === cleanMcp) return true;
      if (
        normName.length >= 3 &&
        b.name.toLowerCase() === normName &&
        b.village.toLowerCase() === village.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });
  }, [beneficiaries, name, householdId, village, phone, mcpCardNumber]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAge = Number(age);
    if (!name.trim()) {
      setFormError('Beneficiary name is required.');
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 120) {
      setFormError('Please enter a valid age between 0 and 120.');
      return;
    }
    if (!householdId.trim() || !/^[a-zA-Z0-9_\-\s/]+$/.test(householdId.trim())) {
      setFormError('Household ID is required (letters, numbers, hyphen or slash).');
      return;
    }
    if (!village.trim()) {
      setFormError('Village name is required.');
      return;
    }
    if (potentialDuplicates.length > 0) {
      setFormError(
        'A matching beneficiary already exists in this household/village. Select the existing record above to prevent duplicates.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = await onCreateBeneficiary({
        name: name.trim(),
        age: parsedAge,
        ageUnit,
        gender,
        householdId: householdId.trim(),
        village: village.trim(),
        phone: phone.trim(),
        category,
        mcpCardNumber: mcpCardNumber.trim(),
        lmpDate: lmpDate.trim(),
        eddDate: eddDate.trim(),
      });
      setShowRegister(false);
      onSelect(created);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not register beneficiary.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:text-teal-900 mb-1 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          )}
          <h1 className="font-display text-2xl font-bold text-slate-900">
            {mode === 'directory' ? t(lang, 'navBeneficiaries') : t(lang, 'selectBeneficiary')}
          </h1>
          {visitType && (
            <p className="text-sm text-slate-600">
              Selected visit module: <span className="font-semibold text-slate-900">{getVisitTypeLabel(visitType, lang)}</span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRegister((v) => !v)}
          className="min-h-[48px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {showRegister ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
          {showRegister ? 'Close Form' : t(lang, 'registerNew')}
        </button>
      </div>

      {showRegister && (
        <form
          onSubmit={handleRegisterSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{t(lang, 'registerNew')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatic duplicate checking runs on Name, Household ID, Village, Phone &amp; MCP Card.
              </p>
            </div>
          </div>

          {potentialDuplicates.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-amber-900">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <p className="text-sm font-semibold">{t(lang, 'duplicateWarning')}</p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    To prevent duplicate records, select the existing beneficiary below instead of creating a new entry.
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {potentialDuplicates.map((dup) => (
                  <div
                    key={dup.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-amber-200 rounded-xl p-3"
                  >
                    <div className="text-sm">
                      <p className="font-semibold text-slate-900">{dup.name}</p>
                      <p className="text-xs text-slate-600">
                        {dup.householdId} · {dup.village} · {dup.age} {dup.ageUnit}
                        {dup.phone ? ` · ${dup.phone}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowRegister(false);
                        onSelect(dup);
                      }}
                      className="min-h-[44px] px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Use Existing Record
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {formError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Full Name *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Meena Pawar"
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Age *</span>
                <input
                  type="number"
                  required
                  min={0}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="24"
                  className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Unit</span>
                <select
                  value={ageUnit}
                  onChange={(e) => setAgeUnit(e.target.value as 'years' | 'months' | 'days')}
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                >
                  <option value="years">Years</option>
                  <option value="months">Months</option>
                  <option value="days">Days</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Household ID *</span>
              <input
                type="text"
                required
                maxLength={40}
                value={householdId}
                onChange={(e) => setHouseholdId(e.target.value)}
                placeholder="e.g. HH-142"
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Village / Hamlet *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                placeholder="e.g. Shirurwadi"
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Contact Phone</span>
              <input
                type="tel"
                maxLength={20}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Beneficiary['category'])}
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                >
                  <option value="pregnant">Pregnant</option>
                  <option value="postnatal">Postnatal</option>
                  <option value="child">Newborn / Child</option>
                  <option value="general">General</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Gender</span>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'female' | 'male' | 'other')}
                  className="w-full min-h-[44px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">MCP Card Number (optional)</span>
              <input
                type="text"
                maxLength={40}
                value={mcpCardNumber}
                onChange={(e) => setMcpCardNumber(e.target.value)}
                placeholder="e.g. MCP-MH-2026-0520"
                className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
              />
            </label>

            {category === 'pregnant' && (
              <>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-700">LMP Date (optional)</span>
                  <input
                    type="date"
                    value={lmpDate}
                    onChange={(e) => setLmpDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-700">EDD Date (optional)</span>
                  <input
                    type="date"
                    value={eddDate}
                    onChange={(e) => setEddDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                  />
                </label>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowRegister(false)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || potentialDuplicates.length > 0}
              className="min-h-[44px] px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Saving...' : 'Save & Continue'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            className="w-full min-h-[48px] pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'pregnant', label: 'Pregnant' },
              { id: 'child', label: 'Child' },
              { id: 'general', label: 'General' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Beneficiary List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
          <p className="text-base font-semibold text-slate-900">No matching beneficiaries found</p>
          <p className="text-sm text-slate-600">
            Adjust your search terms or register a new beneficiary record above.
          </p>
          <button
            type="button"
            onClick={() => setShowRegister(true)}
            className="min-h-[44px] px-4 py-2 bg-teal-700 text-white text-sm font-semibold rounded-xl hover:bg-teal-800 inline-flex items-center gap-2 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {t(lang, 'registerNew')}
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          {filtered.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onSelect(b)}
              className="w-full text-left px-4 sm:px-5 py-4 hover:bg-slate-50 transition-colors flex items-center justify-between gap-4 min-h-[72px] cursor-pointer"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span className="text-base font-semibold text-slate-900 truncate">{b.name}</span>
                  <span className="text-xs font-medium text-slate-500 capitalize">
                    {b.category}
                  </span>
                  {b.activeRiskCount > 0 && (
                    <span className="text-xs font-semibold text-red-700 inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {b.activeRiskCount} active alert{b.activeRiskCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span className="font-mono-num">
                    {b.age} {b.ageUnit}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono-num">
                    <Home className="w-3.5 h-3.5 text-slate-400" />
                    {b.householdId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {b.village}
                  </span>
                  {b.phone && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        {b.phone}
                      </span>
                    </>
                  )}
                  {b.mcpCardNumber && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-slate-500">{b.mcpCardNumber}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {b.lastVisitDate && (
                  <span className="hidden sm:inline text-xs text-slate-500 font-mono-num">
                    Last: {b.lastVisitDate}
                  </span>
                )}
                <ChevronRight className="w-5 h-5 text-slate-400" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
