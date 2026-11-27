export type UiLanguage = 'en' | 'hi' | 'mr' | 'ta' | 'te' | 'ml' | 'pa' | 'gu';

export type UserRole = 'worker' | 'supervisor';

export type VisitType =
  | 'pregnancy_anc'
  | 'newborn_child'
  | 'vaccination'
  | 'general_home'
  | 'birth_death';

export type VisitStatus = 'draft' | 'confirmed' | 'reviewed';

export type FollowUpStatus = 'none' | 'pending' | 'scheduled' | 'referred' | 'completed';

export type SourceAttribution =
  | 'beneficiary_reported'
  | 'asha_recorded'
  | 'clinician_measured'
  | 'health_record_copied';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type AlertSeverity = 'high' | 'medium' | 'info';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  assignedVillage: string;
  preferredLanguage: UiLanguage;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Beneficiary {
  id: string;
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
  dedupeKey: string;
  registeredByUid: string;
  registeredByName: string;
  activeRiskCount: number;
  lastVisitDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TriggeredAlert {
  ruleId: string;
  code: string;
  severity: AlertSeverity;
  title: string;
  reason: string;
  supportingEvidence: string;
  recommendation: string;
  verifiedByWorker: boolean;
}

export interface SupplyDistribution {
  code: string;
  itemName: string;
  quantity: number;
  unit: string;
}

export interface VisitRecord {
  id: string;
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryVillage: string;
  householdId: string;
  visitType: VisitType;
  status: VisitStatus;
  followUpStatus: FollowUpStatus;
  followUpDate: string;
  transcript: string;
  detectedLanguages: string[];
  structuredData: Record<string, string>;
  fieldSources: Record<string, SourceAttribution>;
  alerts: TriggeredAlert[];
  hasHighRiskAlert: boolean;
  missingFieldCount: number;
  suppliesDistributed: SupplyDistribution[];
  referralRequired: boolean;
  referralReason: string;
  workerUid: string;
  workerName: string;
  workerVerified: boolean;
  supervisorNotes: string;
  reviewedByUid: string;
  visitDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  // Local-only offline flag (never written to Firestore)
  _offlineLocal?: boolean;
}

export interface DrugKitItem {
  id: string;
  ownerUid: string;
  code: string;
  itemName: string;
  unit: string;
  openingStock: number;
  distributedQty: number;
  remainingQty: number;
  lowStockThreshold: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlertRule {
  id: string;
  ownerUid: string;
  code: string;
  visitType: VisitType;
  title: string;
  severity: AlertSeverity;
  enabled: boolean;
  thresholdValue: number;
  thresholdUnit: string;
  conditionSummary: string;
  recommendation: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ContradictionItem {
  fieldKey: string;
  fieldLabel: string;
  previousValue: string;
  newValue: string;
  explanation: string;
  resolved?: boolean;
}

export interface UncertainSegment {
  text: string;
  fieldKey: string;
  reason: string;
  clarificationQuestion: string;
  resolved?: boolean;
}

export interface ExtractedFieldItem {
  fieldKey: string;
  value: string;
  sourceAttribution: SourceAttribution;
  confidence: ConfidenceLevel;
  evidenceSnippet?: string;
  uncertainReason?: string;
}

export interface ExtractionResponse {
  detectedLanguages: string[];
  extractedFields: ExtractedFieldItem[];
  contradictions: ContradictionItem[];
  uncertainSegments: UncertainSegment[];
  missingRequiredFields: string[];
  suppliesMentioned: SupplyDistribution[];
  conversationalReply: string;
  nextQuestionFieldKey: string;
  nextQuestionText: string;
}

export interface ChatTurn {
  id: string;
  role: 'worker' | 'assistant';
  text: string;
  timestamp: string;
  detectedLanguages?: string[];
}

export interface VisitFieldDefinition {
  key: string;
  labelEn: string;
  labelHi: string;
  labelMr: string;
  section: string;
  required?: boolean;
  isClinicalCritical?: boolean;
  placeholder: string;
  defaultSource: SourceAttribution;
}

export type HouseholdDisplayCategory =
  | 'Pregnant Woman'
  | 'Child'
  | 'Infant'
  | 'Postnatal Mother'
  | 'Household Member';

export interface HouseholdDetailItem {
  key: string;
  label: string;
  value: string;
}

export interface HouseholdBeneficiaryDraft {
  tempId: string;
  name: string;
  displayCategory: HouseholdDisplayCategory;
  beneficiaryCategory: 'pregnant' | 'postnatal' | 'child' | 'general';
  visitType: VisitType;
  age: number;
  ageUnit: 'years' | 'months' | 'days';
  gender: 'female' | 'male' | 'other';
  details: HouseholdDetailItem[];
  missingOrUncertain: string[];
  evidenceSnippet: string;
}

export interface HouseholdExtractionResponse {
  householdNumber: string;
  village: string;
  detectedLanguages: string[];
  visitSummary: string;
  beneficiaries: Omit<HouseholdBeneficiaryDraft, 'tempId'>[];
  modelUsed?: string;
}

export interface HouseholdSavedRecordSummary {
  beneficiary: Beneficiary;
  visit: VisitRecord;
  wasUpdatedExisting: boolean;
}

export interface HouseholdMultiVisitSavePayload {
  householdNumber: string;
  village: string;
  householdVisitId: string;
  transcript: string;
  detectedLanguages: string[];
  isSampleDemo: boolean;
  records: Array<{
    draft: HouseholdBeneficiaryDraft;
    structuredData: Record<string, string>;
    alerts: TriggeredAlert[];
  }>;
}

