import { AlertRule, TriggeredAlert, VisitType } from '../types';

export interface DefaultRuleBlueprint {
  code: string;
  visitType: VisitType;
  title: string;
  severity: 'high' | 'medium' | 'info';
  enabled: boolean;
  thresholdValue: number;
  thresholdUnit: string;
  conditionSummary: string;
  recommendation: string;
}

export const DEFAULT_ALERT_RULES: DefaultRuleBlueprint[] = [
  {
    code: 'ANC_LOW_HB',
    visitType: 'pregnancy_anc',
    title: 'Low Hemoglobin (Possible Anemia Concern)',
    severity: 'high',
    enabled: true,
    thresholdValue: 11,
    thresholdUnit: 'g/dL',
    conditionSummary: 'Triggers when recorded Hemoglobin (Hb) is below configured threshold.',
    recommendation: 'Verify Hb value on MCP card and advise ANM / PHC Medical Officer review for anemia management.',
  },
  {
    code: 'ANC_HIGH_BP',
    visitType: 'pregnancy_anc',
    title: 'Elevated Blood Pressure Reading',
    severity: 'high',
    enabled: true,
    thresholdValue: 140,
    thresholdUnit: 'mmHg systolic',
    conditionSummary: 'Triggers when systolic BP >= threshold or diastolic BP >= 90 mmHg.',
    recommendation: 'Verify BP reading with ANM/PHC promptly and check for headache, visual changes, or swelling.',
  },
  {
    code: 'ANC_MATERNAL_DANGER_SIGNS',
    visitType: 'pregnancy_anc',
    title: 'Reported Maternal Warning Symptoms',
    severity: 'high',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'symptom match',
    conditionSummary: 'Triggers on swelling (edema), severe headache, blurred vision, bleeding, convulsions, dizziness, or reduced fetal movement.',
    recommendation: 'Confirm symptom duration with beneficiary and arrange urgent ANM / PHC medical evaluation. Do not diagnose.',
  },
  {
    code: 'ANC_IFA_ADHERENCE_GAP',
    visitType: 'pregnancy_anc',
    title: 'IFA Supplementation Gap or Irregular Intake',
    severity: 'medium',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'flag',
    conditionSummary: 'Triggers when IFA tablets are missed, not taken, or out of stock.',
    recommendation: 'Confirm remaining IFA tablets, provide dietary adherence counselling, and notify ANM if stock is low.',
  },
  {
    code: 'NB_LOW_WEIGHT',
    visitType: 'newborn_child',
    title: 'Low Newborn / Infant Weight',
    severity: 'high',
    enabled: true,
    thresholdValue: 2.5,
    thresholdUnit: 'kg',
    conditionSummary: 'Triggers when measured newborn weight is below configured threshold.',
    recommendation: 'Verify scale measurement, counsel on Kangaroo Mother Care (KMC), and refer to ANM / SNCU/PHC for review.',
  },
  {
    code: 'NB_FEVER_OR_HYPOTHERMIA',
    visitType: 'newborn_child',
    title: 'Abnormal Newborn Temperature',
    severity: 'high',
    enabled: true,
    thresholdValue: 38,
    thresholdUnit: '°C',
    conditionSummary: 'Triggers when measured temperature is >= threshold (°C) or < 35.5 °C.',
    recommendation: 'Re-check thermometer reading and arrange prompt medical review at nearest PHC/CHC.',
  },
  {
    code: 'NB_DANGER_SIGNS',
    visitType: 'newborn_child',
    title: 'Newborn / Child Danger Signs Reported',
    severity: 'high',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'symptom match',
    conditionSummary: 'Triggers on poor feeding, lethargy, fast breathing, chest indrawing, pus/cord infection, or jaundice.',
    recommendation: 'Verify observations immediately and accompany/refer family to PHC/SNCU for medical assessment.',
  },
  {
    code: 'VAX_MISSED_DOSE',
    visitType: 'vaccination',
    title: 'Missed or Overdue Immunization Dose',
    severity: 'medium',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'missed dose',
    conditionSummary: 'Triggers when one or more scheduled vaccine doses are missed or overdue.',
    recommendation: 'Confirm immunization schedule in MCP card, address caregiver concerns, and schedule next VHND session.',
  },
  {
    code: 'GEN_REFERRAL_SYMPTOMS',
    visitType: 'general_home',
    title: 'Symptoms Requiring Clinical Review',
    severity: 'medium',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'symptom match',
    conditionSummary: 'Triggers on persistent fever, dehydration, breathing difficulty, chest pain, or prolonged diarrhea.',
    recommendation: 'Verify symptom onset and advise evaluation by ANM or PHC Medical Officer.',
  },
  {
    code: 'VITAL_DEATH_REVIEW',
    visitType: 'birth_death',
    title: 'Death / Stillbirth Notification for Timely Review',
    severity: 'high',
    enabled: true,
    thresholdValue: 1,
    thresholdUnit: 'event',
    conditionSummary: 'Triggers when a Maternal Death, Neonatal/Child Death, Stillbirth, or General Death is documented.',
    recommendation: 'Verify date, place, and CRS registration details; notify ANM and PHC Medical Officer within 24 hours for MDSR/CDR review.',
  },
];

function parseFirstNumber(text?: string): number | null {
  if (!text) return null;
  const match = text.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) ? val : null;
}

function parseBloodPressure(text?: string): { systolic: number; diastolic: number } | null {
  if (!text) return null;
  const match = text.match(/(\d{2,3})\s*[/\\-]\s*(\d{2,3})/);
  if (!match) return null;
  return { systolic: Number(match[1]), diastolic: Number(match[2]) };
}

function matchesAny(text: string | undefined, keywords: string[]): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  return keywords.filter((kw) => lower.includes(kw.toLowerCase()));
}

export function evaluateClinicalAlerts(
  visitType: VisitType,
  structuredData: Record<string, string>,
  rules: AlertRule[],
  existingVerifiedMap: Record<string, boolean> = {}
): TriggeredAlert[] {
  const alerts: TriggeredAlert[] = [];
  const applicableRules = rules.filter((r) => r.visitType === visitType && r.enabled);

  for (const rule of applicableRules) {
    if (rule.code === 'ANC_LOW_HB') {
      const hbVal = parseFirstNumber(structuredData.hemoglobin);
      if (hbVal !== null && hbVal < rule.thresholdValue) {
        const severe = hbVal < 7;
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: severe ? 'Critically Low Hemoglobin Recorded' : rule.title,
          reason: `Recorded Hb (${hbVal} g/dL) is below the configured ${rule.thresholdValue} g/dL review threshold.`,
          supportingEvidence: `Hemoglobin: "${structuredData.hemoglobin}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'ANC_HIGH_BP') {
      const bp = parseBloodPressure(structuredData.bloodPressure);
      if (bp && (bp.systolic >= rule.thresholdValue || bp.diastolic >= 90)) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: rule.title,
          reason: `Recorded BP (${bp.systolic}/${bp.diastolic} mmHg) meets or exceeds ${rule.thresholdValue}/90 mmHg threshold.`,
          supportingEvidence: `Blood Pressure: "${structuredData.bloodPressure}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'ANC_MATERNAL_DANGER_SIGNS') {
      const matched = matchesAny(structuredData.reportedSymptoms, [
        'swelling',
        'edema',
        'सुज',
        'सूजन',
        'headache',
        'सिरदर्द',
        'डोकेदुखी',
        'blurred',
        'धुंधला',
        'bleeding',
        'रक्तस्राव',
        'दिसणे',
        'dizziness',
        'चक्कर',
        'convulsion',
        'झटके',
        'reduced fetal',
        'halchal kam',
        'हालचाल कमी',
        'high fever',
      ]);
      if (matched.length > 0) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: rule.title,
          reason: `Potential maternal warning indicator(s) noted in symptoms (${matched.slice(0, 3).join(', ')}).`,
          supportingEvidence: `Reported Symptoms: "${structuredData.reportedSymptoms}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'ANC_IFA_ADHERENCE_GAP') {
      const matched = matchesAny(structuredData.ifaStatus, [
        'not taking',
        'stopped',
        'missed',
        'irregular',
        'नहीं ले',
        'घेत नाही',
        'बंद',
        'none',
        'stock out',
      ]);
      if (matched.length > 0) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'medium',
          title: rule.title,
          reason: 'Irregular or missed IFA tablet intake was documented.',
          supportingEvidence: `IFA Status: "${structuredData.ifaStatus}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'NB_LOW_WEIGHT') {
      const wt = parseFirstNumber(structuredData.weightKg);
      if (wt !== null && wt > 0 && wt < rule.thresholdValue) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: rule.title,
          reason: `Measured weight (${wt} kg) is below the configured ${rule.thresholdValue} kg threshold.`,
          supportingEvidence: `Weight: "${structuredData.weightKg}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'NB_FEVER_OR_HYPOTHERMIA') {
      const tempRaw = parseFirstNumber(structuredData.temperatureC);
      if (tempRaw !== null) {
        // Support Fahrenheit entries cleanly (e.g. 101°F -> 38.3°C)
        const tempC = tempRaw > 45 ? ((tempRaw - 32) * 5) / 9 : tempRaw;
        if (tempC >= rule.thresholdValue || tempC < 35.5) {
          alerts.push({
            ruleId: rule.id,
            code: rule.code,
            severity: 'high',
            title: rule.title,
            reason: `Recorded temperature (${tempC.toFixed(1)} °C) is outside normal newborn range (35.5–${rule.thresholdValue} °C).`,
            supportingEvidence: `Temperature: "${structuredData.temperatureC}"`,
            recommendation: rule.recommendation,
            verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
          });
        }
      }
    }

    if (rule.code === 'NB_DANGER_SIGNS') {
      const combined = `${structuredData.dangerSigns || ''} ${structuredData.breastfeedingStatus || ''} ${structuredData.cordAndSkinCheck || ''}`;
      const matched = matchesAny(combined, [
        'poor feeding',
        'not feeding',
        'दूध नहीं',
        'स्तनपान करत नाही',
        'letharg',
        'सुस्त',
        'fast breathing',
        'तेज सांस',
        'pus',
        'infection',
        'jaundice',
        'पीलिया',
        'कावीळ',
        'convulsion',
        'fever',
        'ताप',
        'बुखार',
      ]);
      if (matched.length > 0 && !combined.toLowerCase().includes('no danger')) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: rule.title,
          reason: `Newborn/child warning sign(s) detected (${matched.slice(0, 3).join(', ')}).`,
          supportingEvidence: `Danger Signs / Feeding: "${structuredData.dangerSigns || structuredData.breastfeedingStatus}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'VAX_MISSED_DOSE') {
      const missed = (structuredData.missedDoses || '').trim();
      if (
        missed.length > 0 &&
        !['none', 'nil', 'no', 'नहीं', 'नाही', '0'].includes(missed.toLowerCase())
      ) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'medium',
          title: rule.title,
          reason: 'One or more scheduled immunization doses are recorded as missed or overdue.',
          supportingEvidence: `Missed Doses: "${missed}"${structuredData.missedDoseReason ? ` · Reason: "${structuredData.missedDoseReason}"` : ''}`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'GEN_REFERRAL_SYMPTOMS') {
      const matched = matchesAny(structuredData.reportedSymptoms, [
        'diarrhea',
        'loose stool',
        'दस्त',
        'जुलाब',
        'dehydration',
        'breathing',
        'high fever',
        'chest pain',
        'persistent cough',
        'खोकला',
        'खांसी',
        'खाँसी',
        'तेज बुखार',
      ]);
      if (matched.length > 0) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'medium',
          title: rule.title,
          reason: `Household symptom(s) flagged for clinical review (${matched.slice(0, 3).join(', ')}).`,
          supportingEvidence: `Reported Symptoms: "${structuredData.reportedSymptoms}"`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }

    if (rule.code === 'VITAL_DEATH_REVIEW') {
      const combined = `${structuredData.eventType || ''} ${structuredData.reportedCauseOrDelivery || ''}`;
      const matched = matchesAny(combined, [
        'death',
        'stillbirth',
        'still birth',
        'maternal',
        'neonatal death',
        'expired',
        'passed away',
        'मृत्यु',
        'मृत्यू',
        'मृत जन्म',
        'निधन',
      ]);
      if (matched.length > 0) {
        alerts.push({
          ruleId: rule.id,
          code: rule.code,
          severity: 'high',
          title: rule.title,
          reason: `Vital event death/stillbirth documented (${structuredData.eventType || matched[0]}).`,
          supportingEvidence: `Event: "${structuredData.eventType || 'Noted'}"${structuredData.eventDate ? ` · Date: ${structuredData.eventDate}` : ''}`,
          recommendation: rule.recommendation,
          verifiedByWorker: Boolean(existingVerifiedMap[rule.code]),
        });
      }
    }
  }

  return alerts;
}
