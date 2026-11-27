# SwasthyaVaani Firestore Security Specification

## 1. Data Invariants
1. **Verified Identity**: All reads and writes require an authenticated user with a verified email (`request.auth.token.email_verified == true`).
2. **Role Isolation & No Self-Escalation**: Only the bootstrapped supervisor (`isha.dmpowar@gmail.com`) or users listed in `/supervisors/{uid}` hold supervisor privileges. Standard users creating `/users/{uid}` cannot assign `role: "supervisor"` or later elevate their own role.
3. **PII Isolation**: User profiles (`/users/{uid}`) and beneficiary PII (`/beneficiaries/{id}`) are strictly readable only by the owning worker or a verified supervisor—never blanket `isSignedIn()`.
4. **Referential Integrity**: A visit record in `/visits/{visitId}` cannot be created unless its referenced `/beneficiaries/{beneficiaryId}` document exists.
5. **Temporal & Ownership Immutability**: `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on every write; `workerUid` and `registeredByUid` cannot be forged or reassigned.
6. **Terminal State Locking**: Once a visit reaches `status == "reviewed"`, standard workers cannot overwrite the reviewed clinical record; only a supervisor may update review/follow-up metadata.
7. **Volumetric & Schema Enforcement**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string enforces `.size()` bounds, arrays enforce `.size()` bounds and first-element type validation, and strict `keys().hasAll(...) && keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` block shadow fields.
8. **Secure List Queries**: `allow list` rules explicitly check `resource.data` ownership or bootstrapped supervisor identity without performing `get()`/`exists()` lookups inside list queries.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Beneficiary Read**: `GET /beneficiaries/ben_01` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: `CREATE /beneficiaries/ben_02` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Role Self-Escalation on Signup**: `CREATE /users/worker1` with `{ role: "supervisor" }` as non-bootstrapped user -> `PERMISSION_DENIED`.
4. **Role Self-Escalation on Update**: `UPDATE /users/worker1` changing `role` from `"worker"` to `"supervisor"` -> `PERMISSION_DENIED`.
5. **Cross-Worker PII Scraping (Get)**: `worker2` attempts `GET /beneficiaries/ben_owned_by_worker1` -> `PERMISSION_DENIED`.
6. **Blanket List Scraping**: `worker2` attempts unrestricted `LIST /visits` containing `worker1` records -> `PERMISSION_DENIED`.
7. **Orphaned Visit Injection**: `CREATE /visits/v_orphan` referencing non-existent `beneficiaryId: "missing_id"` -> `PERMISSION_DENIED`.
8. **Shadow Field Injection**: `CREATE /beneficiaries/ben_shadow` with extra ghost field `isAdminApproved: true` -> `PERMISSION_DENIED`.
9. **Identity Spoofing on Visit**: `worker1` attempts `CREATE /visits/v_spoof` with `workerUid: "worker2"` -> `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: `CREATE /visits/v_time` with client-forged `createdAt` not matching `request.time` -> `PERMISSION_DENIED`.
11. **Terminal State Tampering**: `worker1` attempts `UPDATE /visits/v_reviewed` where `existing.status == "reviewed"` -> `PERMISSION_DENIED`.
12. **Resource Exhaustion / ID Poisoning**: `CREATE /drugKitStock/<invalid$id!>` or `transcript` > 12,000 chars -> `PERMISSION_DENIED`.
