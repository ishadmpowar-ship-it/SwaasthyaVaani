import { AlertRule, Beneficiary, DrugKitItem, VisitRecord } from '../types';
import { DEFAULT_ALERT_RULES } from './alertEngine';
import { buildDedupeKey } from './seedData';

const LOCAL_WORKSPACE_STORAGE_KEY = 'swasthyavaani_local_demo_workspace_v1';

export interface LocalDemoWorkspace {
  beneficiaries: Beneficiary[];
  visits: VisitRecord[];
  drugKitItems: DrugKitItem[];
  alertRules: AlertRule[];
}

export function createInitialLocalDemoWorkspace(
  workerUid = 'local_demo_worker',
  workerName = 'ASHA Demo Worker'
): LocalDemoWorkspace {
  const alertRules: AlertRule[] = DEFAULT_ALERT_RULES.map((rule) => ({
    id: `local_rule_${rule.code.toLowerCase()}`,
    ownerUid: workerUid,
    ...rule,
  }));

  const drugKitItems: DrugKitItem[] = [
    {
      id: 'local_kit_ifa_red',
      ownerUid: workerUid,
      code: 'IFA_RED',
      itemName: 'IFA Red Tablets (Adult / Maternal)',
      unit: 'tablets',
      openingStock: 450,
      distributedQty: 180,
      remainingQty: 270,
      lowStockThreshold: 100,
    },
    {
      id: 'local_kit_calcium',
      ownerUid: workerUid,
      code: 'CALCIUM',
      itemName: 'Calcium + Vitamin D3 Tablets',
      unit: 'tablets',
      openingStock: 360,
      distributedQty: 150,
      remainingQty: 210,
      lowStockThreshold: 90,
    },
    {
      id: 'local_kit_ors',
      ownerUid: workerUid,
      code: 'ORS',
      itemName: 'ORS Packets (WHO Formula)',
      unit: 'packets',
      openingStock: 60,
      distributedQty: 44,
      remainingQty: 16,
      lowStockThreshold: 20,
    },
    {
      id: 'local_kit_zinc',
      ownerUid: workerUid,
      code: 'ZINC',
      itemName: 'Zinc 20mg Dispersible Tablets',
      unit: 'tablets',
      openingStock: 140,
      distributedQty: 56,
      remainingQty: 84,
      lowStockThreshold: 40,
    },
    {
      id: 'local_kit_paracetamol',
      ownerUid: workerUid,
      code: 'PARACETAMOL',
      itemName: 'Paracetamol 500mg Tablets',
      unit: 'tablets',
      openingStock: 120,
      distributedQty: 38,
      remainingQty: 82,
      lowStockThreshold: 30,
    },
    {
      id: 'local_kit_nischay',
      ownerUid: workerUid,
      code: 'NISCHAY_KIT',
      itemName: 'Nischay Pregnancy Test Kits',
      unit: 'kits',
      openingStock: 25,
      distributedQty: 19,
      remainingQty: 6,
      lowStockThreshold: 8,
    },
  ];

  const beneficiaries: Beneficiary[] = [
    {
      id: 'local_ben_sunita',
      name: 'Sunita Jadhav',
      age: 24,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-104',
      village: 'Shirurwadi',
      phone: '9822011402',
      category: 'pregnant',
      mcpCardNumber: 'MCP-MH-2026-0418',
      lmpDate: '2026-05-08',
      eddDate: '2027-02-12',
      dedupeKey: buildDedupeKey('Sunita Jadhav', 'HH-104', 'Shirurwadi'),
      registeredByUid: workerUid,
      registeredByName: workerName,
      activeRiskCount: 0,
      lastVisitDate: '2026-11-18',
    },
    {
      id: 'local_ben_savita',
      name: 'Savita Deshmukh',
      age: 27,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-119',
      village: 'Shirurwadi',
      phone: '9822044819',
      category: 'pregnant',
      mcpCardNumber: 'MCP-MH-2026-0391',
      lmpDate: '2026-03-14',
      eddDate: '2026-12-19',
      dedupeKey: buildDedupeKey('Savita Deshmukh', 'HH-119', 'Shirurwadi'),
      registeredByUid: workerUid,
      registeredByName: workerName,
      activeRiskCount: 2,
      lastVisitDate: '2026-11-19',
    },
    {
      id: 'local_ben_kavita',
      name: 'Kavita Shinde',
      age: 31,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-142',
      village: 'Shirurwadi',
      phone: '9822088712',
      category: 'general',
      mcpCardNumber: '',
      lmpDate: '',
      eddDate: '',
      dedupeKey: buildDedupeKey('Kavita Shinde', 'HH-142', 'Shirurwadi'),
      registeredByUid: workerUid,
      registeredByName: workerName,
      activeRiskCount: 0,
      lastVisitDate: '2026-11-20',
    },
    {
      id: 'local_ben_ananya',
      name: 'Baby Ananya More',
      age: 6,
      ageUnit: 'weeks' as unknown as 'months',
      gender: 'female',
      householdId: 'HH-164',
      village: 'Shirurwadi',
      phone: '9850412208',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0611',
      lmpDate: '',
      eddDate: '',
      dedupeKey: buildDedupeKey('Baby Ananya More', 'HH-164', 'Shirurwadi'),
      registeredByUid: workerUid,
      registeredByName: workerName,
      activeRiskCount: 0,
      lastVisitDate: '2026-11-21',
    },
  ];
  // Ensure valid ageUnit union value
  beneficiaries[3].age = 2;
  beneficiaries[3].ageUnit = 'months';

  const visits: VisitRecord[] = [
    {
      id: 'local_vis_savita_anc',
      beneficiaryId: 'local_ben_savita',
      beneficiaryName: 'Savita Deshmukh',
      beneficiaryVillage: 'Shirurwadi',
      householdId: 'HH-119',
      visitType: 'pregnancy_anc',
      status: 'confirmed',
      followUpStatus: 'referred',
      followUpDate: '2026-11-28',
      transcript:
        'Savita Deshmukh is 35 weeks pregnant. Recorded Hb 9.4 g/dL, BP 146/94 mmHg, mild ankle swelling and headache. Referred to PHC Medical Officer.',
      detectedLanguages: ['English'],
      structuredData: {
        gestationalWeeks: '35 weeks',
        hemoglobin: '9.4 g/dL',
        bloodPressure: '146/94 mmHg',
        weightKg: '58 kg',
        reportedSymptoms: 'Ankle swelling and headache',
        followUpPlan: 'Urgent PHC ANM/MO evaluation',
      },
      fieldSources: {
        gestationalWeeks: 'health_record_copied',
        hemoglobin: 'clinician_measured',
        bloodPressure: 'clinician_measured',
        reportedSymptoms: 'beneficiary_reported',
        followUpPlan: 'asha_recorded',
      },
      alerts: [
        {
          ruleId: 'local_rule_anc_low_hb',
          code: 'ANC_LOW_HB',
          severity: 'high',
          title: 'Low Hemoglobin (Possible Anemia Concern)',
          reason: 'Recorded Hb (9.4 g/dL) is below the configured 11 g/dL review threshold.',
          supportingEvidence: 'Hemoglobin: "9.4 g/dL"',
          recommendation:
            'Verify Hb value on MCP card and advise ANM / PHC Medical Officer review for anemia management.',
          verifiedByWorker: true,
        },
        {
          ruleId: 'local_rule_anc_high_bp',
          code: 'ANC_HIGH_BP',
          severity: 'high',
          title: 'Elevated Blood Pressure Reading',
          reason: 'Recorded BP (146/94 mmHg) meets or exceeds 140/90 mmHg threshold.',
          supportingEvidence: 'Blood Pressure: "146/94 mmHg"',
          recommendation:
            'Verify BP reading with ANM/PHC promptly and check for headache, visual changes, or swelling.',
          verifiedByWorker: true,
        },
      ],
      hasHighRiskAlert: true,
      missingFieldCount: 0,
      suppliesDistributed: [],
      referralRequired: true,
      referralReason: 'Low Hb (9.4 g/dL) and elevated BP (146/94 mmHg)',
      workerUid,
      workerName,
      workerVerified: true,
      supervisorNotes: '',
      reviewedByUid: '',
      visitDate: '2026-11-19',
    },
    {
      id: 'local_vis_ananya_vax',
      beneficiaryId: 'local_ben_ananya',
      beneficiaryName: 'Baby Ananya More',
      beneficiaryVillage: 'Shirurwadi',
      householdId: 'HH-164',
      visitType: 'vaccination',
      status: 'confirmed',
      followUpStatus: 'scheduled',
      followUpDate: '2026-12-03',
      transcript:
        'Baby Ananya More (2 months) received Polio OPV-0 at birth; BCG dose pending due to travel. Scheduled for next VHND session.',
      detectedLanguages: ['English'],
      structuredData: {
        childOrMotherAge: '2 months',
        dosesReceived: 'Polio OPV-0',
        missedDoses: 'BCG',
        missedDoseReason: 'Family travelled during birth week',
        nextAppointmentDate: '2026-12-03',
        mcpCardUpdated: 'Yes',
      },
      fieldSources: {
        childOrMotherAge: 'health_record_copied',
        dosesReceived: 'health_record_copied',
        missedDoses: 'health_record_copied',
        nextAppointmentDate: 'asha_recorded',
      },
      alerts: [
        {
          ruleId: 'local_rule_vax_missed_dose',
          code: 'VAX_MISSED_DOSE',
          severity: 'medium',
          title: 'Missed or Overdue Immunization Dose',
          reason: 'One or more scheduled immunization doses are recorded as missed or overdue.',
          supportingEvidence: 'Missed Doses: "BCG"',
          recommendation:
            'Confirm immunization schedule in MCP card, address caregiver concerns, and schedule next VHND session.',
          verifiedByWorker: true,
        },
      ],
      hasHighRiskAlert: false,
      missingFieldCount: 0,
      suppliesDistributed: [],
      referralRequired: false,
      referralReason: '',
      workerUid,
      workerName,
      workerVerified: true,
      supervisorNotes: '',
      reviewedByUid: '',
      visitDate: '2026-11-21',
    },
  ];

  return { beneficiaries, visits, drugKitItems, alertRules };
}

export function loadLocalDemoWorkspace(): LocalDemoWorkspace {
  try {
    const raw = window.localStorage.getItem(LOCAL_WORKSPACE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalDemoWorkspace>;
      if (
        Array.isArray(parsed.beneficiaries) &&
        Array.isArray(parsed.visits) &&
        Array.isArray(parsed.drugKitItems) &&
        Array.isArray(parsed.alertRules)
      ) {
        return parsed as LocalDemoWorkspace;
      }
    }
  } catch {
    // Ignore storage read issues and fall back to fresh synthetic demo workspace
  }
  return createInitialLocalDemoWorkspace();
}

export function saveLocalDemoWorkspace(workspace: LocalDemoWorkspace): void {
  try {
    window.localStorage.setItem(LOCAL_WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Non-fatal in private browsing / quota exceeded
  }
}
