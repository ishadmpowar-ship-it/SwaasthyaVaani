import React, { useState } from 'react';
import { ShieldCheck, Mic, Languages, ClipboardCheck, Loader2, AlertCircle, Globe } from 'lucide-react';
import { UiLanguage } from '../types';
import { SUPPORTED_LANGUAGES, t } from '../i18n';

interface AuthPortalProps {
  lang: UiLanguage;
  onChangeLang: (lang: UiLanguage) => void;
  onSignIn: () => Promise<void>;
  onEnterLocalDemo: () => void;
  signingIn: boolean;
  authError: string | null;
}

export const AuthPortal: React.FC<AuthPortalProps> = ({
  lang,
  onChangeLang,
  onSignIn,
  onEnterLocalDemo,
  signingIn,
  authError,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          {t(lang, 'appName')}
        </span>

        <div className="inline-flex items-center gap-2 px-3 bg-white border border-slate-200 rounded-xl shrink-0">
          <Globe className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <select
            aria-label="Interface language"
            value={lang}
            onChange={(e) => onChangeLang(e.target.value as UiLanguage)}
            className="min-h-[40px] py-1.5 pr-1 bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
          >
            {SUPPORTED_LANGUAGES.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.code === 'en' ? opt.nativeLabel : `${opt.nativeLabel} (${opt.englishName})`}
              </option>
            ))}
          </select>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <div className="space-y-3">
            <p className="text-sm font-medium text-teal-800">
              ASHA &amp; ANM Frontline Health Assistant · 8 Indian Languages
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-slate-900 leading-[1.15]">
              Speak naturally on home visits. Save accurate health records.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              {t(lang, 'tagline')}. Document pregnancy ANC, newborn care, vaccination, births &amp; deaths,
              and general household visits in Hindi, Marathi, Tamil, Telugu, Malayalam, Punjabi, Gujarati,
              and English with built-in safety alerts and supervisor review.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <Mic className="w-5 h-5 text-teal-700" />
              <p className="text-sm font-semibold text-slate-900">Natural Voice</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Speak freely in 8 Indian languages and English without scripts.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <Languages className="w-5 h-5 text-teal-700" />
              <p className="text-sm font-semibold text-slate-900">Conflict Checks</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Flags unclear clinical numbers and contradictions for verification.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
              <ClipboardCheck className="w-5 h-5 text-teal-700" />
              <p className="text-sm font-semibold text-slate-900">Role-Based Sync</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Protected worker records with live supervisor risk review.
              </p>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">Sign in to your field workspace</h2>
              <p className="text-xs text-slate-600">
                Beneficiary data is protected by verified sign-in and worker/supervisor access rules.
              </p>
            </div>

            {authError && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="w-full min-h-[52px] px-5 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-base rounded-xl transition-colors flex items-center justify-center gap-3 cursor-pointer"
              >
                {signingIn ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-5 h-5" />
                )}
                <span>{signingIn ? 'Signing in...' : t(lang, 'signInGoogle')}</span>
              </button>

              <button
                type="button"
                onClick={onEnterLocalDemo}
                className="w-full min-h-[46px] px-5 py-2.5 bg-slate-100 hover:bg-slate-200/80 text-slate-800 font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Continue in Local Demo Mode (No API Key Required)</span>
              </button>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              {t(lang, 'privacyNotice')} Uses synthetic demonstration data only.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 flex">
          <div className="relative w-full min-h-[280px] lg:h-full rounded-3xl overflow-hidden border border-slate-200 bg-slate-100">
            {!imgFailed ? (
              <img
                src="/src/assets/images/asha_field_visit_hero_1795271252839.jpg"
                alt="ASHA frontline health worker speaking with an expectant mother during a rural home visit"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-teal-900 via-teal-800 to-slate-900 flex flex-col items-center justify-center p-8 text-white text-center">
                <Mic className="w-12 h-12 text-teal-200 mb-3" />
                <p className="font-display text-xl font-semibold">SwasthyaVaani Field Companion</p>
                <p className="text-sm text-teal-100 mt-1">Hindi · Marathi · English Voice Documentation</p>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent p-6 pt-16 text-white">
              <p className="text-xs font-medium text-teal-200">
                Sample mixed-language utterance understood automatically
              </p>
              <p className="mt-1.5 text-sm sm:text-base font-medium leading-relaxed text-white">
                “आज Sunita ताई यांच्या घरी ANC check-up झालं, त्यांना 28 weeks pregnancy आहे आणि next appointment पुढच्या आठवड्यात आहे.”
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
