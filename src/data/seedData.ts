import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { DEFAULT_ALERT_RULES } from './alertEngine';

export function buildDedupeKey(name: string, householdId: string, village: string): string {
  return `${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${householdId.trim().toLowerCase()}|${village.trim().toLowerCase()}`;
}

export async function seedSyntheticWorkspace(userUid: string, userName: string): Promise<void> {
  const safeUid = userUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'usr';
  const batch = writeBatch(db);
  const now = serverTimestamp();

  // 1. Seed Default Configurable Alert Rules
  for (const rule of DEFAULT_ALERT_RULES) {
    const ruleId = `rule_${safeUid}_${rule.code.toLowerCase()}`;
    batch.set(doc(db, 'alertRules', ruleId), {
      ownerUid: userUid,
      code: rule.code,
      visitType: rule.visitType,
      title: rule.title,
      severity: rule.severity,
      enabled: rule.enabled,
      thresholdValue: rule.thresholdValue,
      thresholdUnit: rule.thresholdUnit,
      conditionSummary: rule.conditionSummary,
      recommendation: rule.recommendation,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 2. Seed ASHA Drug-Kit Stock
  const drugKitSeed = [
    { code: 'IFA_RED', itemName: 'IFA Red Tablets (Adult / Maternal)', unit: 'tablets', openingStock: 450, distributedQty: 180, remainingQty: 270, lowStockThreshold: 100 },
    { code: 'CALCIUM', itemName: 'Calcium + Vitamin D3 Tablets', unit: 'tablets', openingStock: 360, distributedQty: 150, remainingQty: 210, lowStockThreshold: 90 },
    { code: 'ORS', itemName: 'ORS Packets (WHO Formula)', unit: 'packets', openingStock: 60, distributedQty: 44, remainingQty: 16, lowStockThreshold: 20 },
    { code: 'ZINC', itemName: 'Zinc 20mg Dispersible Tablets', unit: 'tablets', openingStock: 140, distributedQty: 56, remainingQty: 84, lowStockThreshold: 40 },
    { code: 'PARACETAMOL', itemName: 'Paracetamol 500mg Tablets', unit: 'tablets', openingStock: 120, distributedQty: 38, remainingQty: 82, lowStockThreshold: 30 },
    { code: 'NISCHAY_KIT', itemName: 'Nischay Pregnancy Test Kits', unit: 'kits', openingStock: 25, distributedQty: 19, remainingQty: 6, lowStockThreshold: 8 },
  ];

  for (const item of drugKitSeed) {
    const itemId = `kit_${safeUid}_${item.code.toLowerCase()}`;
    batch.set(doc(db, 'drugKitStock', itemId), {
      ownerUid: userUid,
      ...item,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 3. Seed Realistic Synthetic Beneficiaries
  const benSunitaId = `ben_${safeUid}_sunita`;
  const benSavitaId = `ben_${safeUid}_savita`;
  const benAaravId = `ben_${safeUid}_aarav`;
  const benPriyaId = `ben_${safeUid}_priya`;
  const benKavitaId = `ben_${safeUid}_kavita`;

  const beneficiaries = [
    {
      id: benSunitaId,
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
      activeRiskCount: 0,
      lastVisitDate: '2026-11-05',
    },
    {
      id: benSavitaId,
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
      activeRiskCount: 2,
      lastVisitDate: '2026-11-18',
    },
    {
      id: benAaravId,
      name: 'Baby Aarav Patil',
      age: 14,
      ageUnit: 'days',
      gender: 'male',
      householdId: 'HH-208',
      village: 'Koregaon Khurd',
      phone: '9765033210',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0512',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 1,
      lastVisitDate: '2026-11-19',
    },
    {
      id: benPriyaId,
      name: 'Priya Kamble',
      age: 3,
      ageUnit: 'months',
      gender: 'female',
      householdId: 'HH-087',
      village: 'Shirurwadi',
      phone: '9850122394',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0209',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 1,
      lastVisitDate: '2026-11-17',
    },
    {
      id: benKavitaId,
      name: 'Kavita Shinde',
      age: 34,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-315',
      village: 'Koregaon Khurd',
      phone: '9890451120',
      category: 'general',
      mcpCardNumber: '',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-16',
    },
  ];

  for (const b of beneficiaries) {
    const { id, ...rest } = b;
    batch.set(doc(db, 'beneficiaries', id), {
      ...rest,
      dedupeKey: buildDedupeKey(b.name, b.householdId, b.village),
      registeredByUid: userUid,
      registeredByName: userName,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Commit beneficiaries first so visit rules' exists(/beneficiaries/{id}) succeeds cleanly!
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed/beneficiaries');
  }

  // 4. Seed Synthetic Historical Visits across all 4 modules
  const visitBatch = writeBatch(db);

  visitBatch.set(doc(db, 'visits', `vis_${safeUid}_anc1`), {
    beneficiaryId: benSavitaId,
    beneficiaryName: 'Savita Deshmukh',
    beneficiaryVillage: 'Shirurwadi',
    householdId: 'HH-119',
    visitType: 'pregnancy_anc',
    status: 'confirmed',
    followUpStatus: 'referred',
    followUpDate: '2026-11-23',
    transcript:
      'Savita Deshmukh ताईंना 35 weeks pregnancy आहे. PHC वर check-up मध्ये Hb 9.2 g/dL आणि BP 144/92 mmHg आलं होतं. उनको हल्का सिरदर्द और पैरों में सूजन है। 30 IFA tablets दिए और ANM review के लिए PHC रेफर किया है।',
    detectedLanguages: ['Marathi', 'Hindi', 'English'],
    structuredData: {
      gestationalWeeks: '35 weeks',
      lmpDate: '2026-03-14',
      eddDate: '2026-12-19',
      lastAncDate: '2026-11-18 at Shirur PHC',
      nextAncDate: '2026-11-23',
      mcpCardStatus: 'MCP-MH-2026-0391 updated',
      hemoglobin: '9.2 g/dL',
      bloodPressure: '144/92 mmHg',
      weightKg: '58 kg',
      ifaStatus: '30 IFA tablets given, advised twice daily by MO',
      tdVaccination: 'Td-1 & Td-2 completed',
      reportedSymptoms: 'Mild headache and bilateral foot swelling (edema)',
      counsellingGiven: 'Danger signs explained, left lateral rest, high-protein & iron diet',
      birthPreparedness: 'Shirur PHC / RH identified, 108 ambulance saved, brother blood donor ready',
      followUpPlan: 'Urgent PHC Medical Officer follow-up on 2026-11-23',
    },
    fieldSources: {
      gestationalWeeks: 'health_record_copied',
      hemoglobin: 'clinician_measured',
      bloodPressure: 'clinician_measured',
      reportedSymptoms: 'beneficiary_reported',
      ifaStatus: 'asha_recorded',
      counsellingGiven: 'asha_recorded',
    },
    alerts: [
      {
        ruleId: `rule_${safeUid}_anc_low_hb`,
        code: 'ANC_LOW_HB',
        severity: 'high',
        title: 'Low Hemoglobin (Possible Anemia Concern)',
        reason: 'Recorded Hb (9.2 g/dL) is below the configured 11 g/dL review threshold.',
        supportingEvidence: 'Hemoglobin: "9.2 g/dL"',
        recommendation: 'Verify Hb value on MCP card and advise ANM / PHC Medical Officer review.',
        verifiedByWorker: true,
      },
      {
        ruleId: `rule_${safeUid}_anc_high_bp`,
        code: 'ANC_HIGH_BP',
        severity: 'high',
        title: 'Elevated Blood Pressure Reading',
        reason: 'Recorded BP (144/92 mmHg) meets or exceeds 140/90 mmHg threshold.',
        supportingEvidence: 'Blood Pressure: "144/92 mmHg"',
        recommendation: 'Verify BP reading with ANM/PHC promptly and check for headache or swelling.',
        verifiedByWorker: true,
      },
    ],
    hasHighRiskAlert: true,
    missingFieldCount: 0,
    suppliesDistributed: [{ code: 'IFA_RED', itemName: 'IFA Red Tablets (Adult / Maternal)', quantity: 30, unit: 'tablets' }],
    referralRequired: true,
    referralReason: 'BP 144/92 mmHg with foot swelling and Hb 9.2 g/dL at 35 weeks',
    workerUid: userUid,
    workerName: userName,
    workerVerified: true,
    supervisorNotes: '',
    reviewedByUid: '',
    visitDate: '2026-11-18',
    createdAt: now,
    updatedAt: now,
  });

  visitBatch.set(doc(db, 'visits', `vis_${safeUid}_nb1`), {
    beneficiaryId: benAaravId,
    beneficiaryName: 'Baby Aarav Patil',
    beneficiaryVillage: 'Koregaon Khurd',
    householdId: 'HH-208',
    visitType: 'newborn_child',
    status: 'confirmed',
    followUpStatus: 'pending',
    followUpDate: '2026-11-22',
    transcript:
      'आज Baby Aarav Patil च्या घरी Day 14 HBNC visit झाली. Exclusive breastfeeding सुरू आहे पण weight 2.3 kg आहे आणि आई म्हणाली की कालपासून बाळ थोडं सुस्त वाटतंय. Temperature 37.2 °C normal आहे, cord dry आहे. KMC counselling दिली आणि उद्या ANM ताईंना दाखवायला सांगितलं.',
    detectedLanguages: ['Marathi', 'English'],
    structuredData: {
      childAge: '14 days',
      breastfeedingStatus: 'Exclusive breastfeeding every 2-3 hours',
      weightKg: '2.3 kg',
      temperatureC: '37.2 °C',
      cordAndSkinCheck: 'Umbilical cord dry and clean, skin warm',
      dangerSigns: 'Mother reports mild lethargy since yesterday',
      counsellingGiven: 'Kangaroo Mother Care (KMC), frequent feeding, warmth and hygiene',
      followUpPlan: 'ANM check tomorrow 2026-11-22 and close weight monitoring',
    },
    fieldSources: {
      childAge: 'health_record_copied',
      breastfeedingStatus: 'beneficiary_reported',
      weightKg: 'asha_recorded',
      temperatureC: 'asha_recorded',
      dangerSigns: 'beneficiary_reported',
      counsellingGiven: 'asha_recorded',
    },
    alerts: [
      {
        ruleId: `rule_${safeUid}_nb_low_weight`,
        code: 'NB_LOW_WEIGHT',
        severity: 'high',
        title: 'Low Newborn / Infant Weight',
        reason: 'Measured weight (2.3 kg) is below the configured 2.5 kg threshold.',
        supportingEvidence: 'Weight: "2.3 kg"',
        recommendation: 'Verify scale measurement, counsel on KMC, and refer to ANM / PHC for review.',
        verifiedByWorker: true,
      },
    ],
    hasHighRiskAlert: true,
    missingFieldCount: 0,
    suppliesDistributed: [],
    referralRequired: true,
    referralReason: 'Low weight (2.3 kg) with reported mild lethargy on Day 14',
    workerUid: userUid,
    workerName: userName,
    workerVerified: true,
    supervisorNotes: '',
    reviewedByUid: '',
    visitDate: '2026-11-19',
    createdAt: now,
    updatedAt: now,
  });

  visitBatch.set(doc(db, 'visits', `vis_${safeUid}_vax1`), {
    beneficiaryId: benPriyaId,
    beneficiaryName: 'Priya Kamble',
    beneficiaryVillage: 'Shirurwadi',
    householdId: 'HH-087',
    visitType: 'vaccination',
    status: 'confirmed',
    followUpStatus: 'scheduled',
    followUpDate: '2026-11-25',
    transcript:
      'Priya Kamble 3 months की है, उसका Pentavalent-2 और OPV-2 missed था क्योंकि परिवार पिछले हफ्ते गांव से बाहर गया था। माता-पिता से बात की और अगले बुधवार 25 November को Anganwadi VHND session पर आने का समय तय किया।',
    detectedLanguages: ['Hindi', 'English'],
    structuredData: {
      childOrMotherAge: '3 months infant',
      vaccinesDue: 'Pentavalent-2, OPV-2, Rotavirus-2',
      dosesReceived: 'BCG, OPV-1, Pentavalent-1 completed previously',
      missedDoses: 'Pentavalent-2, OPV-2, Rotavirus-2',
      missedDoseReason: 'Family travelled out of village last week',
      adverseReactions: 'None',
      nextAppointmentDate: '2026-11-25 (Anganwadi VHND)',
      mcpCardUpdated: 'Due dates marked on MCP card',
    },
    fieldSources: {
      vaccinesDue: 'health_record_copied',
      missedDoses: 'health_record_copied',
      missedDoseReason: 'beneficiary_reported',
      nextAppointmentDate: 'asha_recorded',
    },
    alerts: [
      {
        ruleId: `rule_${safeUid}_vax_missed_dose`,
        code: 'VAX_MISSED_DOSE',
        severity: 'medium',
        title: 'Missed or Overdue Immunization Dose',
        reason: 'Scheduled 10-week immunization doses are recorded as missed.',
        supportingEvidence: 'Missed Doses: "Pentavalent-2, OPV-2, Rotavirus-2"',
        recommendation: 'Confirm schedule in MCP card and follow up for next VHND session.',
        verifiedByWorker: true,
      },
    ],
    hasHighRiskAlert: false,
    missingFieldCount: 0,
    suppliesDistributed: [],
    referralRequired: false,
    referralReason: '',
    workerUid: userUid,
    workerName: userName,
    workerVerified: true,
    supervisorNotes: '',
    reviewedByUid: '',
    visitDate: '2026-11-17',
    createdAt: now,
    updatedAt: now,
  });

  visitBatch.set(doc(db, 'visits', `vis_${safeUid}_gen1`), {
    beneficiaryId: benKavitaId,
    beneficiaryName: 'Kavita Shinde',
    beneficiaryVillage: 'Koregaon Khurd',
    householdId: 'HH-315',
    visitType: 'general_home',
    status: 'draft',
    followUpStatus: 'pending',
    followUpDate: '2026-11-22',
    transcript:
      'Kavita Shinde यांच्या घरी सामान्य भेट दिली. घरात लहान मुलाला कालपासून थोडे जुलाब आहेत, 3 ORS packets आणि Zinc tablets दिले. पाणी उकळून प्यायचा सल्ला दिला.',
    detectedLanguages: ['Marathi', 'English'],
    structuredData: {
      householdObservations: 'Clean courtyard; advised boiling drinking water',
      reportedSymptoms: 'Mild loose stools in household child since yesterday',
      counsellingGiven: 'Demonstrated ORS preparation and handwashing with soap',
      servicesProvided: 'Distributed 3 ORS packets and 14 Zinc tablets',
      referralDetails: '',
      followUpPlan: 'Check hydration and symptoms after 48 hours',
    },
    fieldSources: {
      householdObservations: 'asha_recorded',
      reportedSymptoms: 'beneficiary_reported',
      counsellingGiven: 'asha_recorded',
      servicesProvided: 'asha_recorded',
    },
    alerts: [
      {
        ruleId: `rule_${safeUid}_gen_referral_symptoms`,
        code: 'GEN_REFERRAL_SYMPTOMS',
        severity: 'medium',
        title: 'Symptoms Requiring Clinical Review',
        reason: 'Household symptom(s) flagged for clinical review (loose stool).',
        supportingEvidence: 'Reported Symptoms: "Mild loose stools in household child since yesterday"',
        recommendation: 'Verify symptom onset and advise evaluation by ANM or PHC Medical Officer.',
        verifiedByWorker: false,
      },
    ],
    hasHighRiskAlert: false,
    missingFieldCount: 1,
    suppliesDistributed: [
      { code: 'ORS', itemName: 'ORS Packets (WHO Formula)', quantity: 3, unit: 'packets' },
      { code: 'ZINC', itemName: 'Zinc 20mg Dispersible Tablets', quantity: 14, unit: 'tablets' },
    ],
    referralRequired: false,
    referralReason: '',
    workerUid: userUid,
    workerName: userName,
    workerVerified: false,
    supervisorNotes: '',
    reviewedByUid: '',
    visitDate: '2026-11-16',
    createdAt: now,
    updatedAt: now,
  });

  try {
    await visitBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed/visits');
  }

  // 5. Seed Synthetic Birth & Death Vital Event Records
  await seedSyntheticBirthDeathRecords(userUid, userName, {
    existingAlertRuleCodes: new Set(DEFAULT_ALERT_RULES.map((r) => r.code)),
  });

  // 6. Seed Additional Synthetic Vaccination Follow-up Records
  await seedSyntheticVaccinationRecords(userUid, userName);
}

export async function seedSyntheticBirthDeathRecords(
  userUid: string,
  userName: string,
  existing?: {
    existingBeneficiaryIds?: Set<string>;
    existingVisitIds?: Set<string>;
    existingAlertRuleCodes?: Set<string>;
  }
): Promise<number> {
  const safeUid = userUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'usr';
  const now = serverTimestamp();

  const existingBens = existing?.existingBeneficiaryIds ?? new Set<string>();
  const existingVisits = existing?.existingVisitIds ?? new Set<string>();
  const existingRuleCodes = existing?.existingAlertRuleCodes ?? new Set<string>();

  const benMeenaId = `ben_${safeUid}_meena`;
  const benRekhaId = `ben_${safeUid}_rekha`;
  const benRamraoId = `ben_${safeUid}_ramrao`;

  const vitalBeneficiaries = [
    {
      id: benMeenaId,
      name: 'Meena Gaikwad',
      age: 25,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-142',
      village: 'Shirurwadi',
      phone: '9823114508',
      category: 'postnatal',
      mcpCardNumber: 'MCP-MH-2026-0465',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-22',
    },
    {
      id: benRekhaId,
      name: 'Rekha Pawar',
      age: 23,
      ageUnit: 'years',
      gender: 'female',
      householdId: 'HH-231',
      village: 'Koregaon Khurd',
      phone: '9764209811',
      category: 'postnatal',
      mcpCardNumber: 'MCP-MH-2026-0534',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-24',
    },
    {
      id: benRamraoId,
      name: 'Ramrao Kulkarni',
      age: 72,
      ageUnit: 'years',
      gender: 'male',
      householdId: 'HH-098',
      village: 'Shirurwadi',
      phone: '9850442190',
      category: 'general',
      mcpCardNumber: '',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 1,
      lastVisitDate: '2026-11-23',
    },
  ];

  // Step 1: Commit any missing beneficiaries & VITAL_DEATH_REVIEW alert rule first
  // so visits' exists(/beneficiaries/{id}) rule passes cleanly.
  const prepBatch = writeBatch(db);
  let prepOps = 0;

  const deathRule = DEFAULT_ALERT_RULES.find((r) => r.code === 'VITAL_DEATH_REVIEW');
  if (deathRule && !existingRuleCodes.has('VITAL_DEATH_REVIEW')) {
    const ruleId = `rule_${safeUid}_${deathRule.code.toLowerCase()}`;
    prepBatch.set(doc(db, 'alertRules', ruleId), {
      ownerUid: userUid,
      code: deathRule.code,
      visitType: deathRule.visitType,
      title: deathRule.title,
      severity: deathRule.severity,
      enabled: deathRule.enabled,
      thresholdValue: deathRule.thresholdValue,
      thresholdUnit: deathRule.thresholdUnit,
      conditionSummary: deathRule.conditionSummary,
      recommendation: deathRule.recommendation,
      createdAt: now,
      updatedAt: now,
    });
    prepOps += 1;
  }

  for (const b of vitalBeneficiaries) {
    if (existingBens.has(b.id)) continue;
    const { id, ...rest } = b;
    prepBatch.set(doc(db, 'beneficiaries', id), {
      ...rest,
      dedupeKey: buildDedupeKey(b.name, b.householdId, b.village),
      registeredByUid: userUid,
      registeredByName: userName,
      createdAt: now,
      updatedAt: now,
    });
    prepOps += 1;
  }

  if (prepOps > 0) {
    try {
      await prepBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed/birth_death_prep');
    }
  }

  // Step 2: Commit synthetic Birth & Death vital event visits
  const vitalVisits = [
    {
      id: `vis_${safeUid}_bd_birth1`,
      data: {
        beneficiaryId: benMeenaId,
        beneficiaryName: 'Meena Gaikwad',
        beneficiaryVillage: 'Shirurwadi',
        householdId: 'HH-142',
        visitType: 'birth_death',
        status: 'confirmed',
        followUpStatus: 'scheduled',
        followUpDate: '2026-11-26',
        transcript:
          'Meena Gaikwad ताईंची 21 November ला Shirur PHC मध्ये normal delivery झाली. मुलगी झाली आहे, birth weight 2.9 kg आहे आणि बाळ जन्मताच रडलं. एक तासाच्या आत स्तनपान सुरू केलं. PHC CRS desk वर birth registration झालं असून Day 3 HBNC visit ठरवली आहे.',
        detectedLanguages: ['Marathi', 'English'],
        structuredData: {
          eventType: 'Live Birth',
          eventDate: '2026-11-21',
          eventPlace: 'Shirur PHC (Institutional Delivery)',
          personDetails: 'Baby girl, birth weight 2.9 kg',
          reportedCauseOrDelivery:
            'Normal vaginal delivery; cried immediately; breastfeeding initiated within 1 hour',
          registrationStatus: 'Registered at Shirur PHC CRS desk (Slip #CRS-2026-884)',
          followUpPlan: 'HBNC Day 3 visit scheduled on 2026-11-26 and zero-dose vaccines verified',
        },
        fieldSources: {
          eventType: 'asha_recorded',
          eventDate: 'health_record_copied',
          eventPlace: 'health_record_copied',
          personDetails: 'clinician_measured',
          reportedCauseOrDelivery: 'health_record_copied',
          registrationStatus: 'health_record_copied',
          followUpPlan: 'asha_recorded',
        },
        alerts: [],
        hasHighRiskAlert: false,
        missingFieldCount: 0,
        suppliesDistributed: [],
        referralRequired: false,
        referralReason: '',
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-22',
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: `vis_${safeUid}_bd_birth2`,
      data: {
        beneficiaryId: benRekhaId,
        beneficiaryName: 'Rekha Pawar',
        beneficiaryVillage: 'Koregaon Khurd',
        householdId: 'HH-231',
        visitType: 'birth_death',
        status: 'confirmed',
        followUpStatus: 'pending',
        followUpDate: '2026-11-27',
        transcript:
          'Koregaon Khurd में Rekha Pawar जी को 23 November को Rural Hospital Shirur में बेटा हुआ है, वजन 2.7 kg है। माँ और बच्चा दोनों स्वस्थ हैं। अस्पताल से discharge summary मिल गई है, लेकिन Gram Panchayat में CRS birth registration बाकी है।',
        detectedLanguages: ['Hindi', 'English'],
        structuredData: {
          eventType: 'Live Birth',
          eventDate: '2026-11-23',
          eventPlace: 'Rural Hospital Shirur',
          personDetails: 'Baby boy, birth weight 2.7 kg',
          reportedCauseOrDelivery: 'Normal institutional delivery; mother and newborn stable',
          registrationStatus: 'Hospital discharge slip received; Gram Panchayat CRS entry pending',
          followUpPlan: 'Assist family with Gram Panchayat CRS birth form and Day 3 HBNC check',
        },
        fieldSources: {
          eventType: 'asha_recorded',
          eventDate: 'health_record_copied',
          eventPlace: 'health_record_copied',
          personDetails: 'clinician_measured',
          reportedCauseOrDelivery: 'beneficiary_reported',
          registrationStatus: 'asha_recorded',
          followUpPlan: 'asha_recorded',
        },
        alerts: [],
        hasHighRiskAlert: false,
        missingFieldCount: 0,
        suppliesDistributed: [],
        referralRequired: false,
        referralReason: '',
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-24',
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: `vis_${safeUid}_bd_death1`,
      data: {
        beneficiaryId: benRamraoId,
        beneficiaryName: 'Ramrao Kulkarni',
        beneficiaryVillage: 'Shirurwadi',
        householdId: 'HH-098',
        visitType: 'birth_death',
        status: 'confirmed',
        followUpStatus: 'referred',
        followUpDate: '2026-11-25',
        transcript:
          'Shirurwadi HH-098 येथील Ramrao Kulkarni वय 72 वर्षे यांचे 22 November ला पहाटे घरी निधन झाले. कुटुंबाने सांगितले की त्यांना अचानक छातीत दुखणे आणि श्वास घेण्यास त्रास झाला होता. 24 तासांच्या आत ANM ताई आणि Shirur PHC Medical Officer यांना कळवले आहे आणि Gram Panchayat death registration फॉर्म भरला आहे.',
        detectedLanguages: ['Marathi', 'English'],
        structuredData: {
          eventType: 'General Death',
          eventDate: '2026-11-22',
          eventPlace: 'Home (Shirurwadi, HH-098)',
          personDetails: 'Elderly male, 72 years (Ramrao Kulkarni)',
          reportedCauseOrDelivery:
            'Family reported sudden chest pain and breathlessness early morning; known hypertension',
          registrationStatus: 'Gram Panchayat CRS death form submitted; certificate pending',
          followUpPlan:
            'Notified ANM and Shirur PHC Medical Officer within 24 hours for vital register review',
        },
        fieldSources: {
          eventType: 'asha_recorded',
          eventDate: 'beneficiary_reported',
          eventPlace: 'asha_recorded',
          personDetails: 'beneficiary_reported',
          reportedCauseOrDelivery: 'beneficiary_reported',
          registrationStatus: 'asha_recorded',
          followUpPlan: 'asha_recorded',
        },
        alerts: [
          {
            ruleId: `rule_${safeUid}_vital_death_review`,
            code: 'VITAL_DEATH_REVIEW',
            severity: 'high',
            title: 'Death / Stillbirth Notification for Timely Review',
            reason: 'Vital event death/stillbirth documented (General Death).',
            supportingEvidence: 'Event: "General Death" · Date: 2026-11-22',
            recommendation:
              'Verify date, place, and CRS registration details; notify ANM and PHC Medical Officer within 24 hours for MDSR/CDR review.',
            verifiedByWorker: true,
          },
        ],
        hasHighRiskAlert: true,
        missingFieldCount: 0,
        suppliesDistributed: [],
        referralRequired: true,
        referralReason:
          'Death notification submitted for 24-hour ANM and PHC Medical Officer vital register verification',
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-23',
        createdAt: now,
        updatedAt: now,
      },
    },
  ];

  const visitBatch = writeBatch(db);
  let visitOps = 0;
  for (const v of vitalVisits) {
    if (existingVisits.has(v.id)) continue;
    visitBatch.set(doc(db, 'visits', v.id), v.data);
    visitOps += 1;
  }

  if (visitOps > 0) {
    try {
      await visitBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed/birth_death_visits');
    }
  }

  return visitOps;
}

export async function seedSyntheticVaccinationRecords(
  userUid: string,
  userName: string,
  existing?: {
    existingBeneficiaryIds?: Set<string>;
    existingVisitIds?: Set<string>;
  }
): Promise<number> {
  const safeUid = userUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'usr';
  const now = serverTimestamp();

  const existingBens = existing?.existingBeneficiaryIds ?? new Set<string>();
  const existingVisits = existing?.existingVisitIds ?? new Set<string>();

  const benAnanyaId = `ben_${safeUid}_ananya`;
  const benRohanId = `ben_${safeUid}_rohan`;
  const benDiyaId = `ben_${safeUid}_diya`;

  const vaxBeneficiaries = [
    {
      id: benAnanyaId,
      name: 'Baby Ananya More',
      age: 22,
      ageUnit: 'days',
      gender: 'female',
      householdId: 'HH-164',
      village: 'Shirurwadi',
      phone: '9822671034',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0548',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-24',
    },
    {
      id: benRohanId,
      name: 'Rohan Bhosale',
      age: 9,
      ageUnit: 'months',
      gender: 'male',
      householdId: 'HH-249',
      village: 'Koregaon Khurd',
      phone: '9765892314',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0114',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-23',
    },
    {
      id: benDiyaId,
      name: 'Baby Diya Sawant',
      age: 6,
      ageUnit: 'months',
      gender: 'female',
      householdId: 'HH-133',
      village: 'Shirurwadi',
      phone: '9850774129',
      category: 'child',
      mcpCardNumber: 'MCP-MH-2026-0492',
      lmpDate: '',
      eddDate: '',
      activeRiskCount: 0,
      lastVisitDate: '2026-11-21',
    },
  ];

  // Step 1: Commit missing child beneficiaries first so visits' exists() rule passes
  const prepBatch = writeBatch(db);
  let prepOps = 0;

  for (const b of vaxBeneficiaries) {
    if (existingBens.has(b.id)) continue;
    const { id, ...rest } = b;
    prepBatch.set(doc(db, 'beneficiaries', id), {
      ...rest,
      dedupeKey: buildDedupeKey(b.name, b.householdId, b.village),
      registeredByUid: userUid,
      registeredByName: userName,
      createdAt: now,
      updatedAt: now,
    });
    prepOps += 1;
  }

  if (prepOps > 0) {
    try {
      await prepBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed/vaccination_prep');
    }
  }

  // Step 2: Commit 3 synthetic vaccination follow-up visits
  const vaxVisits = [
    {
      id: `vis_${safeUid}_vax_ananya`,
      data: {
        beneficiaryId: benAnanyaId,
        beneficiaryName: 'Baby Ananya More',
        beneficiaryVillage: 'Shirurwadi',
        householdId: 'HH-164',
        visitType: 'vaccination',
        status: 'confirmed',
        followUpStatus: 'pending',
        followUpDate: '2026-11-27',
        transcript:
          'Baby Ananya More 22 days ची मुलगी आहे. तिला जन्माच्या वेळी Polio (OPV-0) आणि Hepatitis B birth dose मिळाली होती, पण discharge च्या दिवशी hospital मध्ये BCG vial उघडली नव्हती म्हणून BCG vaccine अजून बाकी आहे. आईला समजावून सांगितलं आणि 27 November ला Shirur PHC immunization session वर BCG साठी यायला सांगितलं.',
        detectedLanguages: ['Marathi', 'English'],
        structuredData: {
          childOrMotherAge: '22 days newborn (female)',
          vaccinesDue: 'BCG (pending birth dose)',
          dosesReceived: 'OPV-0 (Polio birth dose) and Hepatitis B birth dose completed',
          missedDoses: 'BCG vaccine',
          missedDoseReason: 'BCG vial was not opened on the day of hospital discharge',
          adverseReactions: 'None',
          nextAppointmentDate: '2026-11-27 (Shirur PHC Immunization Session)',
          mcpCardUpdated: 'MCP card checked; BCG marked pending for next session',
        },
        fieldSources: {
          childOrMotherAge: 'health_record_copied',
          vaccinesDue: 'health_record_copied',
          dosesReceived: 'health_record_copied',
          missedDoses: 'health_record_copied',
          missedDoseReason: 'beneficiary_reported',
          adverseReactions: 'beneficiary_reported',
          nextAppointmentDate: 'asha_recorded',
          mcpCardUpdated: 'asha_recorded',
        },
        alerts: [
          {
            ruleId: `rule_${safeUid}_vax_missed_dose`,
            code: 'VAX_MISSED_DOSE',
            severity: 'medium',
            title: 'Missed or Overdue Immunization Dose',
            reason: 'One or more scheduled immunization doses are recorded as missed or overdue.',
            supportingEvidence:
              'Missed Doses: "BCG vaccine" · Reason: "BCG vial was not opened on the day of hospital discharge"',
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
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-24',
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: `vis_${safeUid}_vax_rohan`,
      data: {
        beneficiaryId: benRohanId,
        beneficiaryName: 'Rohan Bhosale',
        beneficiaryVillage: 'Koregaon Khurd',
        householdId: 'HH-249',
        visitType: 'vaccination',
        status: 'confirmed',
        followUpStatus: 'scheduled',
        followUpDate: '2026-11-28',
        transcript:
          'Koregaon Khurd में Rohan Bhosale 9 months का हो गया है। उसके पहले के Pentavalent-1, 2, 3 और Polio doses पूरे हो चुके हैं, लेकिन पिछले हफ्ते हल्की सर्दी की वजह से 9-month MR-1 (Measles-Rubella), PCV-Booster और Vitamin A first dose छूट गई थी। अब बच्चा ठीक है, 28 November को Anganwadi VHND session पर बुलाया है।',
        detectedLanguages: ['Hindi', 'English'],
        structuredData: {
          childOrMotherAge: '9 months infant (male)',
          vaccinesDue: 'MR-1 (Measles-Rubella), PCV-Booster, Vitamin A (1st dose)',
          dosesReceived: 'BCG, OPV-1/2/3, Pentavalent-1/2/3, Rotavirus-1/2/3, fIPV-1/2 completed',
          missedDoses: 'MR-1, PCV-Booster, Vitamin A 1st dose (overdue by 1 week)',
          missedDoseReason: 'Child had mild cold last week; caregiver postponed visit',
          adverseReactions: 'None',
          nextAppointmentDate: '2026-11-28 (Koregaon Khurd Anganwadi VHND)',
          mcpCardUpdated: 'Due dates highlighted on MCP card and ANM due-list updated',
        },
        fieldSources: {
          childOrMotherAge: 'health_record_copied',
          vaccinesDue: 'health_record_copied',
          dosesReceived: 'health_record_copied',
          missedDoses: 'health_record_copied',
          missedDoseReason: 'beneficiary_reported',
          adverseReactions: 'beneficiary_reported',
          nextAppointmentDate: 'asha_recorded',
          mcpCardUpdated: 'asha_recorded',
        },
        alerts: [
          {
            ruleId: `rule_${safeUid}_vax_missed_dose`,
            code: 'VAX_MISSED_DOSE',
            severity: 'medium',
            title: 'Missed or Overdue Immunization Dose',
            reason: 'One or more scheduled immunization doses are recorded as missed or overdue.',
            supportingEvidence:
              'Missed Doses: "MR-1, PCV-Booster, Vitamin A 1st dose (overdue by 1 week)" · Reason: "Child had mild cold last week; caregiver postponed visit"',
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
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-23',
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: `vis_${safeUid}_vax_diya`,
      data: {
        beneficiaryId: benDiyaId,
        beneficiaryName: 'Baby Diya Sawant',
        beneficiaryVillage: 'Shirurwadi',
        householdId: 'HH-133',
        visitType: 'vaccination',
        status: 'confirmed',
        followUpStatus: 'scheduled',
        followUpDate: '2026-12-19',
        transcript:
          'Baby Diya Sawant चे 14-week Pentavalent-3, OPV-3, Rotavirus-3 आणि fIPV-2 doses Shirurwadi Anganwadi VHND मध्ये वेळेवर पूर्ण झाले आहेत. Injection च्या जागी थोडा सौम्य ताप आला होता, आईला थंड पाण्याची पट्टी आणि Paracetamol drops बद्दल समुपदेशन दिले. कोणताही डोस चुकलेला नाही, पुढील MR-1 9 महिन्याला आहे.',
        detectedLanguages: ['Marathi', 'English'],
        structuredData: {
          childOrMotherAge: '6 months infant (female)',
          vaccinesDue: 'MR-1, PCV-Booster, Vitamin A (upcoming at 9 months)',
          dosesReceived: 'BCG, OPV-0/1/2/3, Pentavalent-1/2/3, Rotavirus-1/2/3, fIPV-1/2 completed on time',
          missedDoses: 'None',
          missedDoseReason: '',
          adverseReactions: 'Mild low-grade fever & injection-site tenderness for 1 day; resolved smoothly',
          nextAppointmentDate: '2026-12-19 (Routine growth check; MR-1 at 9 months)',
          mcpCardUpdated: 'Yes, updated and signed by ANM at Shirurwadi VHND',
        },
        fieldSources: {
          childOrMotherAge: 'health_record_copied',
          vaccinesDue: 'health_record_copied',
          dosesReceived: 'clinician_measured',
          missedDoses: 'health_record_copied',
          adverseReactions: 'beneficiary_reported',
          nextAppointmentDate: 'asha_recorded',
          mcpCardUpdated: 'health_record_copied',
        },
        alerts: [],
        hasHighRiskAlert: false,
        missingFieldCount: 0,
        suppliesDistributed: [],
        referralRequired: false,
        referralReason: '',
        workerUid: userUid,
        workerName: userName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: '2026-11-21',
        createdAt: now,
        updatedAt: now,
      },
    },
  ];

  const visitBatch = writeBatch(db);
  let visitOps = 0;
  for (const v of vaxVisits) {
    if (existingVisits.has(v.id)) continue;
    visitBatch.set(doc(db, 'visits', v.id), v.data);
    visitOps += 1;
  }

  if (visitOps > 0) {
    try {
      await visitBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed/vaccination_visits');
    }
  }

  return visitOps;
}
