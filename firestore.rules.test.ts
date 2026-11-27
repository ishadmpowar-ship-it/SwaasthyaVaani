/**
 * Security Rules Verification Specification (Dirty Dozen Test Matrix)
 * Verifies all 12 adversarial payloads against SwasthyaVaani Firestore security rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: { uid: string | null; email?: string; email_verified?: boolean };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Beneficiary Read',
    collection: 'beneficiaries/ben_01',
    operation: 'get',
    actor: { uid: null },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Beneficiary Create',
    collection: 'beneficiaries/ben_02',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: false },
    payload: { name: 'Sunita', registeredByUid: 'worker_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-Assigned Supervisor Role on Profile Create',
    collection: 'users/worker_1',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { uid: 'worker_1', role: 'supervisor', email: 'worker1@example.org' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Privilege Escalation on Profile Update',
    collection: 'users/worker_1',
    operation: 'update',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { role: 'supervisor' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-Worker Beneficiary PII Read',
    collection: 'beneficiaries/ben_worker1',
    operation: 'get',
    actor: { uid: 'worker_2', email: 'worker2@example.org', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Unscoped Visit Collection List',
    collection: 'visits',
    operation: 'list',
    actor: { uid: 'worker_2', email: 'worker2@example.org', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned Visit Referencing Missing Beneficiary',
    collection: 'visits/v_orphan',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { beneficiaryId: 'non_existent_beneficiary', workerUid: 'worker_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shadow Field Injection on Beneficiary',
    collection: 'beneficiaries/ben_shadow',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { name: 'Test', registeredByUid: 'worker_1', isAdminApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Identity Spoofing on Visit Creation',
    collection: 'visits/v_spoof',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { beneficiaryId: 'ben_worker1', workerUid: 'worker_2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Forged Client Timestamp on Visit Create',
    collection: 'visits/v_forged_time',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z', workerUid: 'worker_1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Worker Overwriting Supervisor-Reviewed Visit',
    collection: 'visits/v_reviewed',
    operation: 'update',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { transcript: 'Tampered transcript' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'ID Poisoning / Resource Exhaustion',
    collection: 'drugKitStock/bad$id!',
    operation: 'create',
    actor: { uid: 'worker_1', email: 'worker1@example.org', email_verified: true },
    payload: { ownerUid: 'worker_1', itemName: 'X'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
];
