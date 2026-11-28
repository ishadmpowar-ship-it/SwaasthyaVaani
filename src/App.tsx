import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  HeartPulse,
  Baby,
  Syringe,
  Home as HomeIcon,
  ScrollText,
  Users,
  Package,
  ShieldCheck,
  Sparkles,
  Plus,
  FileEdit,
  WifiOff,
  RefreshCw,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronRight,
  Globe,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_SUPERVISOR_EMAIL,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  AlertRule,
  Beneficiary,
  DrugKitItem,
  FollowUpStatus,
  HouseholdMultiVisitSavePayload,
  HouseholdSavedRecordSummary,
  SourceAttribution,
  UiLanguage,
  UserProfile,
  VisitRecord,
  VisitType,
} from './types';
import { getVisitTypeLabel, SUPPORTED_LANGUAGES, t } from './i18n';
import {
  buildDedupeKey,
  seedSyntheticBirthDeathRecords,
  seedSyntheticVaccinationRecords,
  seedSyntheticWorkspace,
} from './data/seedData';
import {
  loadLocalDemoWorkspace,
  saveLocalDemoWorkspace,
} from './data/localDemoData';
import {
  loadOfflineVisits,
  removeOfflineVisit,
  saveOfflineVisit,
} from './services/offlineStore';
import { fetchServerAiStatus } from './services/voiceApi';
import { AuthPortal } from './components/AuthPortal';
import { BeneficiarySelector } from './components/BeneficiarySelector';
import { VoiceVisitWorkflow } from './components/VoiceVisitWorkflow';
import { HouseholdMultiVisitWorkflow } from './components/HouseholdMultiVisitWorkflow';
import { DrugKitTracker } from './components/DrugKitTracker';
import { SupervisorDashboard } from './components/SupervisorDashboard';
import { BeneficiaryProfileModal } from './components/BeneficiaryProfileModal';

type AppView =
  | 'home'
  | 'select_beneficiary'
  | 'visit_workflow'
  | 'household_multi_visit'
  | 'beneficiaries'
  | 'drug_kit'
  | 'supervisor';

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [localDemoMode, setLocalDemoMode] = useState(false);
  const [serverAiConfigured, setServerAiConfigured] = useState<boolean | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [lang, setLang] = useState<UiLanguage>('en');
  const [view, setView] = useState<AppView>('home');
  const [selectedVisitType, setSelectedVisitType] = useState<VisitType>('pregnancy_anc');
  const [selectedBeneficiary, setSelectedBeneficiary] = useState<Beneficiary | null>(null);
  const [activeDraft, setActiveDraft] = useState<VisitRecord | null>(null);
  const [isDemoVisit, setIsDemoVisit] = useState(false);
  const [householdAutoRunSample, setHouseholdAutoRunSample] = useState(false);
  const [inspectingBeneficiary, setInspectingBeneficiary] = useState<Beneficiary | null>(null);

  // Live Firestore data
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [drugKitItems, setDrugKitItems] = useState<DrugKitItem[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Offline queue & connectivity state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineVisits, setOfflineVisits] = useState<VisitRecord[]>(() => loadOfflineVisits());
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const seededOnceRef = useRef(false);
  const seededBirthDeathRef = useRef(false);
  const seededVaccinationRef = useRef(false);

  const isBootstrappedSupervisor = useMemo(
    () =>
      Boolean(
        authUser?.emailVerified &&
          authUser?.email?.toLowerCase() === BOOTSTRAPPED_SUPERVISOR_EMAIL.toLowerCase()
      ),
    [authUser]
  );

  const isGlobalSupervisor = isBootstrappedSupervisor || userProfile?.role === 'supervisor';
  const [activeRoleMode, setActiveRoleMode] = useState<'worker' | 'supervisor'>('worker');

  // Auto-default global supervisors to supervisor-enabled mode on login
  useEffect(() => {
    if (isGlobalSupervisor) {
      setActiveRoleMode('supervisor');
    }
  }, [isGlobalSupervisor]);

  const canAccessSupervisorView = isGlobalSupervisor || activeRoleMode === 'supervisor';

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  // Monitor browser online/offline transitions
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Check whether optional server-side GEMINI_API_KEY is configured
  useEffect(() => {
    let mounted = true;
    fetchServerAiStatus().then(({ aiConfigured }) => {
      if (mounted) setServerAiConfigured(aiConfigured);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist local demo workspace updates automatically to browser storage
  useEffect(() => {
    if (!localDemoMode || !dataLoaded) return;
    saveLocalDemoWorkspace({
      beneficiaries,
      visits,
      drugKitItems,
      alertRules,
    });
  }, [localDemoMode, dataLoaded, beneficiaries, visits, drugKitItems, alertRules]);

  const formatAuthError = useCallback((err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    switch (code) {
      case 'auth/unauthorized-domain':
        return `This domain (${hostname}) is not authorized for Google Sign-In. Add "${hostname}" in Firebase Console → Project "${FIREBASE_PROJECT_ID}" → Authentication → Settings → Authorized domains.`;
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request':
        return 'Google sign-in popup was closed before completing. Please try again.';
      case 'auth/popup-blocked':
        return 'Sign-in popup was blocked by the browser. Please allow popups for this site and try again.';
      case 'auth/network-request-failed':
        return 'Network error while contacting Google Sign-In. Check your internet connection and try again.';
      default:
        return err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked by the browser.';
    }
  }, []);

  // Process any pending Google Sign-In redirect result (used on mobile/standalone fallback)
  useEffect(() => {
    let active = true;
    getRedirectResult(auth).catch((err) => {
      if (!active) return;
      console.error('Google redirect sign-in error:', err);
      setAuthError(formatAuthError(err));
    });
    return () => {
      active = false;
    };
  }, [formatAuthError]);

  // Firebase Auth listener + UserProfile bootstrap
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (!user) {
        setUserProfile(null);
        setBeneficiaries([]);
        setVisits([]);
        setDrugKitItems([]);
        setAlertRules([]);
        setDataLoaded(false);
        seededOnceRef.current = false;
        seededBirthDeathRef.current = false;
        seededVaccinationRef.current = false;
        setAuthReady(true);
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setUserProfile(data);
          if (data.preferredLanguage) setLang(data.preferredLanguage);
        } else {
          const role: UserProfile['role'] =
            user.emailVerified &&
            user.email?.toLowerCase() === BOOTSTRAPPED_SUPERVISOR_EMAIL.toLowerCase()
              ? 'supervisor'
              : 'worker';
          const newProfile = {
            uid: user.uid,
            displayName: (user.displayName || user.email?.split('@')[0] || 'Health Worker').slice(0, 120),
            email: user.email || '',
            role,
            assignedVillage: 'Shirurwadi PHC Sector',
            preferredLanguage: 'en' as UiLanguage,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, newProfile);
          setUserProfile({
            uid: newProfile.uid,
            displayName: newProfile.displayName,
            email: newProfile.email,
            role: newProfile.role,
            assignedVillage: newProfile.assignedVillage,
            preferredLanguage: newProfile.preferredLanguage,
          });
        }
      } catch (err) {
        console.error('Error loading user profile:', err);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to initialize profile. Please ensure your Google account email is verified.'
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  // Live Firestore Listeners (only attached when authenticated)
  useEffect(() => {
    if (!authReady || !authUser) return;

    const uid = authUser.uid;
    const benQuery = isBootstrappedSupervisor
      ? query(collection(db, 'beneficiaries'))
      : query(collection(db, 'beneficiaries'), where('registeredByUid', '==', uid));

    const visQuery = isBootstrappedSupervisor
      ? query(collection(db, 'visits'))
      : query(collection(db, 'visits'), where('workerUid', '==', uid));

    const kitQuery = isBootstrappedSupervisor
      ? query(collection(db, 'drugKitStock'))
      : query(collection(db, 'drugKitStock'), where('ownerUid', '==', uid));

    const rulesQuery = isBootstrappedSupervisor
      ? query(collection(db, 'alertRules'))
      : query(collection(db, 'alertRules'), where('ownerUid', '==', uid));

    let benDone = false;
    let visDone = false;
    let rulesDone = false;

    const unsubBen = onSnapshot(
      benQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Beneficiary, 'id'>) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setBeneficiaries(list);
        benDone = true;
        if (benDone && visDone && rulesDone) setDataLoaded(true);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'beneficiaries')
    );

    const unsubVis = onSnapshot(
      visQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<VisitRecord, 'id'>) }))
          .sort((a, b) => (b.visitDate || '').localeCompare(a.visitDate || ''));
        setVisits(list);
        visDone = true;
        if (benDone && visDone && rulesDone) setDataLoaded(true);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'visits')
    );

    const unsubKit = onSnapshot(
      kitQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<DrugKitItem, 'id'>) }))
          .sort((a, b) => a.itemName.localeCompare(b.itemName));
        setDrugKitItems(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'drugKitStock')
    );

    const unsubRules = onSnapshot(
      rulesQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AlertRule, 'id'>) }))
          .sort((a, b) => a.visitType.localeCompare(b.visitType));
        setAlertRules(list);
        rulesDone = true;
        if (benDone && visDone && rulesDone) setDataLoaded(true);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'alertRules')
    );

    return () => {
      unsubBen();
      unsubVis();
      unsubKit();
      unsubRules();
    };
  }, [authReady, authUser, isBootstrappedSupervisor]);

  // Seed realistic synthetic village data on first login if workspace is empty,
  // or backfill synthetic Birth & Death records for already-seeded workspaces
  useEffect(() => {
    if (!dataLoaded || !authUser || !userProfile || seeding) return;

    if (!seededOnceRef.current && beneficiaries.length === 0 && alertRules.length === 0) {
      seededOnceRef.current = true;
      seededBirthDeathRef.current = true;
      seededVaccinationRef.current = true;
      setSeeding(true);
      seedSyntheticWorkspace(authUser.uid, userProfile.displayName)
        .then(() => {
          showToast('success', 'Loaded synthetic village beneficiaries, visits, vital records & alert rules.');
        })
        .catch((err) => {
          console.error('Seeding error:', err);
        })
        .finally(() => setSeeding(false));
      return;
    }

    const hasBirthDeathVisits = visits.some((v) => v.visitType === 'birth_death');
    if (!seededBirthDeathRef.current && beneficiaries.length > 0 && !hasBirthDeathVisits) {
      seededBirthDeathRef.current = true;
      setSeeding(true);
      seedSyntheticBirthDeathRecords(authUser.uid, userProfile.displayName, {
        existingBeneficiaryIds: new Set(beneficiaries.map((b) => b.id)),
        existingVisitIds: new Set(visits.map((v) => v.id)),
        existingAlertRuleCodes: new Set(
          alertRules.filter((r) => r.ownerUid === authUser.uid).map((r) => r.code)
        ),
      })
        .then((addedCount) => {
          if (addedCount > 0) {
            showToast('success', `Added ${addedCount} synthetic Birth & Death sample records.`);
          }
        })
        .catch((err) => {
          console.error('Birth/Death seeding error:', err);
        })
        .finally(() => setSeeding(false));
      return;
    }

    const hasExpandedVaxVisits = visits.some((v) => v.id.endsWith('_vax_ananya'));
    if (!seededVaccinationRef.current && beneficiaries.length > 0 && !hasExpandedVaxVisits) {
      seededVaccinationRef.current = true;
      setSeeding(true);
      seedSyntheticVaccinationRecords(authUser.uid, userProfile.displayName, {
        existingBeneficiaryIds: new Set(beneficiaries.map((b) => b.id)),
        existingVisitIds: new Set(visits.map((v) => v.id)),
      })
        .then((addedCount) => {
          if (addedCount > 0) {
            showToast('success', `Added ${addedCount} synthetic Vaccination Follow-up sample records.`);
          }
        })
        .catch((err) => {
          console.error('Vaccination seeding error:', err);
        })
        .finally(() => setSeeding(false));
    }
  }, [dataLoaded, authUser, userProfile, beneficiaries, visits, alertRules, seeding, showToast]);

  // Persist visit to Firestore + update beneficiary & drug kit stock
  const persistVisitToFirestore = useCallback(
    async (visitPayload: Omit<VisitRecord, 'createdAt' | 'updatedAt'>) => {
      const visitRef = doc(db, 'visits', visitPayload.id);
      const existingSnap = await getDoc(visitRef);
      const cleanPayload = {
        beneficiaryId: visitPayload.beneficiaryId,
        beneficiaryName: visitPayload.beneficiaryName,
        beneficiaryVillage: visitPayload.beneficiaryVillage,
        householdId: visitPayload.householdId,
        visitType: visitPayload.visitType,
        status: visitPayload.status,
        followUpStatus: visitPayload.followUpStatus,
        followUpDate: visitPayload.followUpDate || '',
        transcript: visitPayload.transcript || '',
        detectedLanguages: visitPayload.detectedLanguages || ['English'],
        structuredData: visitPayload.structuredData || {},
        fieldSources: visitPayload.fieldSources || {},
        alerts: visitPayload.alerts || [],
        hasHighRiskAlert: Boolean(visitPayload.hasHighRiskAlert),
        missingFieldCount: Number(visitPayload.missingFieldCount) || 0,
        suppliesDistributed: visitPayload.suppliesDistributed || [],
        referralRequired: Boolean(visitPayload.referralRequired),
        referralReason: visitPayload.referralReason || '',
        workerUid: visitPayload.workerUid,
        workerName: visitPayload.workerName,
        workerVerified: Boolean(visitPayload.workerVerified),
        supervisorNotes: visitPayload.supervisorNotes || '',
        reviewedByUid: visitPayload.reviewedByUid || '',
        visitDate: visitPayload.visitDate || new Date().toISOString().slice(0, 10),
      };

      try {
        if (existingSnap.exists()) {
          await updateDoc(visitRef, {
            ...cleanPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(visitRef, {
            ...cleanPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `visits/${visitPayload.id}`);
      }

      // Update beneficiary summary (lastVisitDate & activeRiskCount)
      const ben = beneficiaries.find((b) => b.id === visitPayload.beneficiaryId);
      if (ben) {
        try {
          await updateDoc(doc(db, 'beneficiaries', ben.id), {
            lastVisitDate: cleanPayload.visitDate,
            activeRiskCount: cleanPayload.alerts.filter((a) => a.severity === 'high').length,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `beneficiaries/${ben.id}`);
        }
      }

      // Deduct distributed supplies from ASHA drug kit stock on confirmed visits
      if (visitPayload.status === 'confirmed' && visitPayload.suppliesDistributed.length > 0) {
        for (const sup of visitPayload.suppliesDistributed) {
          const kitItem = drugKitItems.find((k) => k.code === sup.code);
          if (kitItem && sup.quantity > 0) {
            const newDist = kitItem.distributedQty + sup.quantity;
            const newRem = Math.max(0, kitItem.remainingQty - sup.quantity);
            try {
              await updateDoc(doc(db, 'drugKitStock', kitItem.id), {
                distributedQty: newDist,
                remainingQty: newRem,
                updatedAt: serverTimestamp(),
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, `drugKitStock/${kitItem.id}`);
            }
          }
        }
      }
    },
    [beneficiaries, drugKitItems]
  );

  // Sync offline visits when back online
  const handleSyncOfflineQueue = useCallback(async () => {
    if (!isOnline || !authUser || offlineVisits.length === 0) return;
    setSyncingOffline(true);
    let syncedCount = 0;
    try {
      for (const item of offlineVisits) {
        await persistVisitToFirestore(item);
        const remaining = removeOfflineVisit(item.id);
        setOfflineVisits(remaining);
        syncedCount += 1;
      }
      if (syncedCount > 0) {
        showToast('success', `Synced ${syncedCount} offline record(s) to Firestore.`);
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Some offline drafts could not sync yet.'
      );
    } finally {
      setSyncingOffline(false);
    }
  }, [isOnline, authUser, offlineVisits, persistVisitToFirestore, showToast]);

  // Auto-sync when connectivity returns
  useEffect(() => {
    if (isOnline && authUser && offlineVisits.length > 0 && !syncingOffline) {
      handleSyncOfflineQueue();
    }
  }, [isOnline, authUser, offlineVisits.length, syncingOffline, handleSyncOfflineQueue]);

  // Auth handlers (prefer signInWithPopup; automatically fall back to signInWithRedirect in top-level browsers when popups are blocked)
  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const isTopLevelWindow =
        typeof window !== 'undefined' && window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatAuthError(redirectErr));
          return;
        }
      }
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEnterLocalDemo = () => {
    const ws = loadLocalDemoWorkspace();
    setLocalDemoMode(true);
    setAuthError(null);
    setUserProfile({
      uid: 'local_demo_worker',
      displayName: 'ASHA Demo Worker',
      email: 'local-demo@swasthyavaani.local',
      role: 'worker',
      assignedVillage: 'Shirurwadi PHC Sector',
      preferredLanguage: lang,
    });
    setBeneficiaries(ws.beneficiaries);
    setVisits(ws.visits);
    setDrugKitItems(ws.drugKitItems);
    setAlertRules(ws.alertRules);
    setDataLoaded(true);
    setView('home');
  };

  const handleSignOut = async () => {
    if (authUser) {
      await signOut(auth);
    }
    setLocalDemoMode(false);
    setUserProfile(null);
    setBeneficiaries([]);
    setVisits([]);
    setDrugKitItems([]);
    setAlertRules([]);
    setDataLoaded(false);
    setView('home');
    setSelectedBeneficiary(null);
    setActiveDraft(null);
  };

  const handleChangeLang = async (nextLang: UiLanguage) => {
    setLang(nextLang);
    if (authUser && userProfile) {
      try {
        await updateDoc(doc(db, 'users', authUser.uid), {
          preferredLanguage: nextLang,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking preference save
      }
    }
  };

  // Register new beneficiary with Firestore persistence
  const handleCreateBeneficiary = async (input: {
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
  }): Promise<Beneficiary> => {
    const activeUid = authUser?.uid || (localDemoMode ? 'local_demo_worker' : '');
    if (!activeUid || !userProfile) throw new Error('Please sign in first.');
    const id = `ben_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const baseRecord: Beneficiary = {
      id,
      name: input.name,
      age: input.age,
      ageUnit: input.ageUnit,
      gender: input.gender,
      householdId: input.householdId,
      village: input.village,
      phone: input.phone,
      category: input.category,
      mcpCardNumber: input.mcpCardNumber,
      lmpDate: input.lmpDate,
      eddDate: input.eddDate,
      dedupeKey: buildDedupeKey(input.name, input.householdId, input.village),
      registeredByUid: activeUid,
      registeredByName: userProfile.displayName,
      activeRiskCount: 0,
      lastVisitDate: '',
    };

    if (localDemoMode && !authUser) {
      setBeneficiaries((prev) =>
        [...prev, baseRecord].sort((a, b) => a.name.localeCompare(b.name))
      );
      showToast('success', `Registered ${input.name} (${input.householdId}) in Local Demo Mode.`);
      return baseRecord;
    }

    const { id: _ignoreId, ...benFields } = baseRecord;
    const payload = {
      ...benFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'beneficiaries', id), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `beneficiaries/${id}`);
    }

    showToast('success', `Registered ${input.name} (${input.householdId}).`);
    return { id, ...payload };
  };

  // Save visit (local demo storage, online Firestore, OR honest offline local queue fallback)
  const handleSaveVisit = async (
    visitPayload: Omit<VisitRecord, 'createdAt' | 'updatedAt'>,
    isDraft: boolean
  ) => {
    if (localDemoMode && !authUser) {
      const savedRecord = visitPayload as VisitRecord;
      setVisits((prev) => {
        const exists = prev.some((v) => v.id === savedRecord.id);
        const next = exists
          ? prev.map((v) => (v.id === savedRecord.id ? savedRecord : v))
          : [savedRecord, ...prev];
        return next.sort((a, b) => (b.visitDate || '').localeCompare(a.visitDate || ''));
      });
      setBeneficiaries((prev) =>
        prev.map((b) =>
          b.id === savedRecord.beneficiaryId
            ? {
                ...b,
                lastVisitDate: savedRecord.visitDate,
                activeRiskCount: savedRecord.alerts.filter((a) => a.severity === 'high').length,
              }
            : b
        )
      );
      if (savedRecord.status === 'confirmed' && savedRecord.suppliesDistributed.length > 0) {
        setDrugKitItems((prev) =>
          prev.map((item) => {
            const sup = savedRecord.suppliesDistributed.find((s) => s.code === item.code);
            if (!sup || sup.quantity <= 0) return item;
            return {
              ...item,
              distributedQty: item.distributedQty + sup.quantity,
              remainingQty: Math.max(0, item.remainingQty - sup.quantity),
            };
          })
        );
      }
      showToast(
        'success',
        isDraft
          ? 'Draft saved locally. You can resume it anytime from the Home screen.'
          : 'Visit saved in Local Demo Mode! Beneficiary history & Supervisor Dashboard updated.'
      );
      setActiveDraft(null);
      setSelectedBeneficiary(null);
      setIsDemoVisit(false);
      setView('home');
      return;
    }

    if (!isOnline) {
      const updated = saveOfflineVisit(visitPayload as VisitRecord);
      setOfflineVisits(updated);
      showToast(
        'success',
        'Offline mode: Visit saved safely on this device and queued for sync when online.'
      );
      setActiveDraft(null);
      setSelectedBeneficiary(null);
      setIsDemoVisit(false);
      setView('home');
      return;
    }

    try {
      await persistVisitToFirestore(visitPayload);
      // Clean up any offline copy if resuming an offline draft
      setOfflineVisits(removeOfflineVisit(visitPayload.id));
      showToast(
        'success',
        isDraft
          ? 'Incomplete draft saved. You can resume it anytime from the Home screen.'
          : 'Visit confirmed and saved! Beneficiary history & Supervisor Dashboard updated.'
      );
      setActiveDraft(null);
      setSelectedBeneficiary(null);
      setIsDemoVisit(false);
      setView('home');
    } catch (err) {
      // Honest offline fallback if network dropped mid-save
      if (!navigator.onLine) {
        const updated = saveOfflineVisit(visitPayload as VisitRecord);
        setOfflineVisits(updated);
        showToast('success', 'Connection lost — visit saved offline on this device for sync.');
        setView('home');
        return;
      }
      throw err;
    }
  };

  // Save multi-beneficiary household visit (deduplicating beneficiaries & demo visits so repeated runs never duplicate)
  const handleSaveHouseholdMultiVisit = async (
    payload: HouseholdMultiVisitSavePayload
  ): Promise<HouseholdSavedRecordSummary[]> => {
    if (!authUser || !userProfile) throw new Error('Please sign in first.');

    const todayIso = new Date().toISOString().slice(0, 10);
    const safeUid = authUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'worker';
    const sanitizedHouseholdId =
      payload.householdNumber
        .trim()
        .replace(/[^a-zA-Z0-9_\-\s/]/g, '')
        .slice(0, 40) || '125';
    const hhSlug = sanitizedHouseholdId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || '125';
    const cleanVillage = (payload.village || userProfile.assignedVillage || 'Shirurwadi').slice(
      0,
      120
    );

    const summaries: HouseholdSavedRecordSummary[] = [];
    const seenBeneficiaryIdsInBatch = new Set<string>();

    for (let idx = 0; idx < payload.records.length; idx++) {
      const { draft, structuredData, alerts } = payload.records[idx];
      const cleanName = (draft.name || `Beneficiary ${idx + 1}`).trim().slice(0, 120);
      const nameSlug =
        cleanName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 32) || `member_${idx + 1}`;

      const dedupeKey = buildDedupeKey(cleanName, sanitizedHouseholdId, cleanVillage);
      const highRiskCount = alerts.filter((a) => a.severity === 'high').length;
      const clampedAge = Math.max(0, Math.min(120, Math.round(Number(draft.age) || 0)));

      // Match existing beneficiary from live state (no getDoc on non-existent docs!)
      const existingBen = beneficiaries.find(
        (b) =>
          !seenBeneficiaryIdsInBatch.has(b.id) &&
          (b.dedupeKey === dedupeKey ||
            (b.name.trim().toLowerCase() === cleanName.toLowerCase() &&
              b.householdId.trim().toLowerCase() === sanitizedHouseholdId.toLowerCase()))
      );

      let savedBeneficiary: Beneficiary;
      let beneficiaryUpdatedExisting = false;

      if (existingBen) {
        beneficiaryUpdatedExisting = true;
        seenBeneficiaryIdsInBatch.add(existingBen.id);
        savedBeneficiary = {
          ...existingBen,
          name: cleanName,
          age: clampedAge > 0 ? clampedAge : existingBen.age,
          ageUnit: clampedAge > 0 ? draft.ageUnit : existingBen.ageUnit,
          gender: draft.gender,
          householdId: sanitizedHouseholdId,
          village: cleanVillage,
          category: draft.beneficiaryCategory,
          dedupeKey,
          activeRiskCount: highRiskCount,
          lastVisitDate: todayIso,
        };

        if (isOnline) {
          try {
            await updateDoc(doc(db, 'beneficiaries', existingBen.id), {
              name: savedBeneficiary.name,
              age: savedBeneficiary.age,
              ageUnit: savedBeneficiary.ageUnit,
              gender: savedBeneficiary.gender,
              householdId: savedBeneficiary.householdId,
              village: savedBeneficiary.village,
              category: savedBeneficiary.category,
              dedupeKey: savedBeneficiary.dedupeKey,
              activeRiskCount: highRiskCount,
              lastVisitDate: todayIso,
              updatedAt: serverTimestamp(),
            });
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, `beneficiaries/${existingBen.id}`);
          }
        }
      } else {
        const newBenId = payload.isSampleDemo
          ? `ben_${safeUid}_hh_${hhSlug}_${nameSlug}`.slice(0, 120)
          : `ben_${safeUid}_${Date.now()}_${idx}_${nameSlug}`.slice(0, 120);
        seenBeneficiaryIdsInBatch.add(newBenId);

        const newBenPayload = {
          name: cleanName,
          age: clampedAge,
          ageUnit: draft.ageUnit,
          gender: draft.gender,
          householdId: sanitizedHouseholdId,
          village: cleanVillage,
          phone: '',
          category: draft.beneficiaryCategory,
          mcpCardNumber: '',
          lmpDate: '',
          eddDate: '',
          dedupeKey,
          registeredByUid: authUser.uid,
          registeredByName: userProfile.displayName,
          activeRiskCount: highRiskCount,
          lastVisitDate: todayIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        if (isOnline) {
          try {
            await setDoc(doc(db, 'beneficiaries', newBenId), newBenPayload);
          } catch (error) {
            handleFirestoreError(error, OperationType.CREATE, `beneficiaries/${newBenId}`);
          }
        }

        savedBeneficiary = {
          id: newBenId,
          ...newBenPayload,
        };
      }

      // Build separate VisitRecord linked to this beneficiary + Household + shared householdVisitId
      const deterministicDemoVisitId = `vis_${safeUid}_demo_${hhSlug}_${nameSlug}`.slice(0, 120);
      const existingDemoVisit = payload.isSampleDemo
        ? visits.find(
            (v) =>
              v.id === deterministicDemoVisitId ||
              (v.beneficiaryId === savedBeneficiary.id &&
                v.structuredData?.householdVisitId === payload.householdVisitId)
          )
        : undefined;

      const canUpdateExistingDemoVisit = Boolean(
        existingDemoVisit &&
          existingDemoVisit.workerUid === authUser.uid &&
          existingDemoVisit.status !== 'reviewed' &&
          existingDemoVisit.beneficiaryId === savedBeneficiary.id
      );

      const visitId = canUpdateExistingDemoVisit
        ? existingDemoVisit!.id
        : payload.isSampleDemo && !existingDemoVisit
          ? deterministicDemoVisitId
          : `vis_${Date.now()}_${idx}_${nameSlug}`.slice(0, 120);

      const fieldSources: Record<string, SourceAttribution> = {};
      for (const key of Object.keys(structuredData)) {
        fieldSources[key] =
          key === 'bloodPressure' || key === 'weightKg' || key === 'hemoglobin'
            ? 'clinician_measured'
            : 'asha_recorded';
      }

      const fullVisitData: Omit<VisitRecord, 'createdAt' | 'updatedAt'> = {
        id: visitId,
        beneficiaryId: savedBeneficiary.id,
        beneficiaryName: savedBeneficiary.name,
        beneficiaryVillage: cleanVillage,
        householdId: sanitizedHouseholdId,
        visitType: draft.visitType,
        status: 'confirmed',
        followUpStatus: highRiskCount > 0 ? 'referred' : 'none',
        followUpDate: '',
        transcript: payload.transcript.slice(0, 12000),
        detectedLanguages:
          payload.detectedLanguages.length > 0
            ? payload.detectedLanguages.slice(0, 5)
            : ['English'],
        structuredData,
        fieldSources,
        alerts,
        hasHighRiskAlert: highRiskCount > 0,
        missingFieldCount: draft.missingOrUncertain.length,
        suppliesDistributed: [],
        referralRequired: highRiskCount > 0,
        referralReason: highRiskCount > 0 ? alerts[0]?.title || '' : '',
        workerUid: authUser.uid,
        workerName: userProfile.displayName,
        workerVerified: true,
        supervisorNotes: '',
        reviewedByUid: '',
        visitDate: todayIso,
      };

      if (!isOnline) {
        const updatedQueue = saveOfflineVisit(fullVisitData as VisitRecord);
        setOfflineVisits(updatedQueue);
      } else if (canUpdateExistingDemoVisit) {
        // Strict worker-allowed mutable fields per firestore.rules
        try {
          await updateDoc(doc(db, 'visits', visitId), {
            status: fullVisitData.status,
            followUpStatus: fullVisitData.followUpStatus,
            followUpDate: fullVisitData.followUpDate,
            transcript: fullVisitData.transcript,
            detectedLanguages: fullVisitData.detectedLanguages,
            structuredData: fullVisitData.structuredData,
            fieldSources: fullVisitData.fieldSources,
            alerts: fullVisitData.alerts,
            hasHighRiskAlert: fullVisitData.hasHighRiskAlert,
            missingFieldCount: fullVisitData.missingFieldCount,
            suppliesDistributed: fullVisitData.suppliesDistributed,
            referralRequired: fullVisitData.referralRequired,
            referralReason: fullVisitData.referralReason,
            workerVerified: fullVisitData.workerVerified,
            visitDate: fullVisitData.visitDate,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `visits/${visitId}`);
        }
      } else if (payload.isSampleDemo && existingDemoVisit?.status === 'reviewed') {
        // Already supervisor-reviewed demo record — preserve it without creating a duplicate
      } else {
        const { id: _ignoreId, ...createFields } = fullVisitData;
        try {
          await setDoc(doc(db, 'visits', visitId), {
            ...createFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, `visits/${visitId}`);
        }
      }

      summaries.push({
        beneficiary: savedBeneficiary,
        visit: fullVisitData as VisitRecord,
        wasUpdatedExisting: beneficiaryUpdatedExisting || canUpdateExistingDemoVisit,
      });
    }

    showToast(
      'success',
      `Visit saved successfully! ${summaries.length} beneficiary ${summaries.length === 1 ? 'record has' : 'records have'} been created for Household ${sanitizedHouseholdId}.`
    );

    return summaries;
  };

  // Drug kit manual stock update
  const handleAdjustStock = async (
    item: DrugKitItem,
    delta: number,
    mode: 'restock' | 'distribute'
  ) => {
    if (localDemoMode && !authUser) {
      setDrugKitItems((prev) =>
        prev.map((k) =>
          k.id !== item.id
            ? k
            : mode === 'restock'
              ? { ...k, openingStock: k.openingStock + delta, remainingQty: k.remainingQty + delta }
              : {
                  ...k,
                  distributedQty: k.distributedQty + delta,
                  remainingQty: Math.max(0, k.remainingQty - delta),
                }
        )
      );
      return;
    }
    const updates =
      mode === 'restock'
        ? {
            openingStock: item.openingStock + delta,
            remainingQty: item.remainingQty + delta,
            updatedAt: serverTimestamp(),
          }
        : {
            distributedQty: item.distributedQty + delta,
            remainingQty: Math.max(0, item.remainingQty - delta),
            updatedAt: serverTimestamp(),
          };
    try {
      await updateDoc(doc(db, 'drugKitStock', item.id), updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `drugKitStock/${item.id}`);
    }
  };

  // Supervisor review & follow-up update
  const handleReviewVisit = async (
    visit: VisitRecord,
    updates: {
      status: 'reviewed' | 'confirmed';
      followUpStatus: FollowUpStatus;
      followUpDate: string;
      supervisorNotes: string;
    }
  ) => {
    if (localDemoMode && !authUser) {
      setVisits((prev) =>
        prev.map((v) =>
          v.id === visit.id
            ? {
                ...v,
                status: updates.status,
                followUpStatus: updates.followUpStatus,
                followUpDate: updates.followUpDate,
                supervisorNotes: updates.supervisorNotes,
                reviewedByUid: 'local_demo_worker',
              }
            : v
        )
      );
      return;
    }
    if (!authUser) return;
    try {
      await updateDoc(doc(db, 'visits', visit.id), {
        status: updates.status,
        followUpStatus: updates.followUpStatus,
        followUpDate: updates.followUpDate,
        supervisorNotes: updates.supervisorNotes,
        reviewedByUid: authUser.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `visits/${visit.id}`);
    }
  };

  // Supervisor configurable alert rule update
  const handleUpdateAlertRule = async (
    rule: AlertRule,
    updates: { enabled: boolean; thresholdValue: number }
  ) => {
    if (localDemoMode && !authUser) {
      setAlertRules((prev) =>
        prev.map((r) =>
          r.id === rule.id
            ? { ...r, enabled: updates.enabled, thresholdValue: updates.thresholdValue }
            : r
        )
      );
      return;
    }
    try {
      await updateDoc(doc(db, 'alertRules', rule.id), {
        enabled: updates.enabled,
        thresholdValue: updates.thresholdValue,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `alertRules/${rule.id}`);
    }
  };

  // Launch Guided Marathi General Home Visit Demo (Kavita Shinde — Cough & Cold)
  const handleLaunchDemoVisit = () => {
    const kavita =
      beneficiaries.find((b) => b.name.toLowerCase().includes('kavita')) ||
      beneficiaries.find((b) => b.category === 'general') ||
      beneficiaries[0];

    if (!kavita) {
      showToast('error', 'Sample beneficiaries are still loading — please try again in a second.');
      return;
    }
    setSelectedVisitType('general_home');
    setSelectedBeneficiary(kavita);
    setActiveDraft(null);
    setIsDemoVisit(true);
    setView('visit_workflow');
  };

  const handleStartVisitType = (type: VisitType) => {
    setSelectedVisitType(type);
    setSelectedBeneficiary(null);
    setActiveDraft(null);
    setIsDemoVisit(false);
    setView('select_beneficiary');
  };

  const handleResumeDraft = (draft: VisitRecord) => {
    const ben = beneficiaries.find((b) => b.id === draft.beneficiaryId);
    if (!ben) {
      showToast('error', 'Associated beneficiary record not found.');
      return;
    }
    setSelectedVisitType(draft.visitType);
    setSelectedBeneficiary(ben);
    setActiveDraft(draft);
    setIsDemoVisit(false);
    setView('visit_workflow');
  };

  // Combined drafts (Firestore drafts + local offline drafts)
  const allDrafts = useMemo(() => {
    const cloudDrafts = visits.filter((v) => v.status === 'draft');
    const offlineIds = new Set(offlineVisits.map((v) => v.id));
    return [...offlineVisits, ...cloudDrafts.filter((d) => !offlineIds.has(d.id))];
  }, [visits, offlineVisits]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span>Loading SwasthyaVaani...</span>
        </div>
      </div>
    );
  }

  if (!authUser && !localDemoMode) {
    return (
      <AuthPortal
        lang={lang}
        onChangeLang={setLang}
        onSignIn={handleGoogleSignIn}
        onEnterLocalDemo={handleEnterLocalDemo}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  const activeWorkerUid = authUser?.uid || 'local_demo_worker';
  const activeWorkerEmail = authUser?.email || 'local-demo@swasthyavaani.local';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract (Desktop) / Compact Top Bar (Mobile <= 56px) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setView('home')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t(lang, 'appName')}
          </button>

          {/* Zone 2: 4 concise single-line text nav links (Desktop) */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="Main navigation">
            {(
              [
                { id: 'home', label: t(lang, 'navHome') },
                { id: 'beneficiaries', label: t(lang, 'navBeneficiaries') },
                { id: 'drug_kit', label: t(lang, 'navDrugKit') },
                { id: 'supervisor', label: t(lang, 'navSupervisor') },
              ] as const
            ).map((navItem) => {
              const isActive =
                view === navItem.id ||
                (navItem.id === 'home' &&
                  (view === 'select_beneficiary' ||
                    view === 'visit_workflow' ||
                    view === 'household_multi_visit'));
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => {
                    if (navItem.id === 'supervisor') {
                      setActiveRoleMode('supervisor');
                    }
                    setView(navItem.id);
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? 'text-teal-800 border-teal-700 font-semibold'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => handleStartVisitType('pregnancy_anc')}
              className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t(lang, 'newVisit')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Utility Row (below header — language switch, role context, offline sync, sign out) */}
      <div className="bg-slate-100/80 border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600">
            <span className="font-semibold text-slate-900">
              {userProfile?.displayName || activeWorkerEmail}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeRoleMode === 'supervisor'
                ? isGlobalSupervisor
                  ? `${t(lang, 'supervisorRole')} (All Sectors)`
                  : `${t(lang, 'supervisorRole')} (My Sector)`
                : t(lang, 'workerRole')}
            </span>
            <span aria-hidden="true">·</span>
            <span>{userProfile?.assignedVillage || 'Shirurwadi PHC Sector'}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Explicit Role Switcher: Worker vs Supervisor */}
            <div
              className="flex items-center gap-0.5 p-0.5 bg-white border border-slate-200 rounded-lg"
              role="group"
              aria-label="Active role view"
            >
              <button
                type="button"
                onClick={() => {
                  setActiveRoleMode('worker');
                  if (view === 'supervisor') setView('home');
                }}
                className={`min-h-[30px] px-2.5 py-0.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeRoleMode === 'worker'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(lang, 'workerRole')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveRoleMode('supervisor');
                  setView('supervisor');
                }}
                className={`min-h-[30px] px-2.5 py-0.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  activeRoleMode === 'supervisor'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(lang, 'supervisorRole')}
              </button>
            </div>
            {offlineVisits.length > 0 && (
              <button
                type="button"
                onClick={handleSyncOfflineQueue}
                disabled={!isOnline || syncingOffline}
                className="min-h-[34px] px-3 py-1 bg-amber-100 text-amber-900 hover:bg-amber-200 disabled:opacity-60 font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                <span>
                  {syncingOffline
                    ? 'Syncing...'
                    : `${t(lang, 'syncNow')} (${offlineVisits.length})`}
                </span>
              </button>
            )}

            <div className="inline-flex items-center gap-1.5 px-2 bg-white border border-slate-200 rounded-lg">
              <Globe className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
              <select
                aria-label="Interface language"
                value={lang}
                onChange={(e) => handleChangeLang(e.target.value as UiLanguage)}
                className="min-h-[32px] py-1 pr-1 bg-transparent text-xs font-semibold text-slate-800 focus:outline-none cursor-pointer"
              >
                {SUPPORTED_LANGUAGES.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.code === 'en' ? opt.nativeLabel : `${opt.nativeLabel} (${opt.englishName})`}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[34px] px-2.5 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg inline-flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'signOut')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10 space-y-6">
        {/* Optional AI API Key Notice (only shown when GEMINI_API_KEY is not configured) */}
        {serverAiConfigured === false && (
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-800 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="font-semibold text-slate-900">API key not configured:</strong>{' '}
              AI voice transcription and extraction require <span className="font-mono">GEMINI_API_KEY</span>. All manual visit documentation, clinical risk alerts, beneficiary registers, drug-kit stock tracking, and the Supervisor Dashboard remain fully functional.
            </p>
          </div>
        )}

        {/* Offline Banner */}
        {!isOnline && (
          <div className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-sm">
            <WifiOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Offline Storage Active</p>
              <p className="text-xs text-amber-900 mt-0.5">{t(lang, 'offlineBanner')}</p>
            </div>
          </div>
        )}

        {/* Toast Feedback */}
        {toast && (
          <div
            role="status"
            className={`flex items-center gap-2.5 p-4 rounded-2xl border text-sm font-medium ${
              toast.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-red-50 border-red-200 text-red-950'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* VIEW: HOME */}
        {view === 'home' && (
          <div className="space-y-8">
            {/* Heading + Demo CTA */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-center space-y-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  {t(lang, 'homeHeading')}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
                  {t(lang, 'homeSubheading')}
                </p>
              </div>

              <div className="lg:col-span-5 bg-teal-900 text-white rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-teal-200">
                    End-to-End Voice Demonstration · Synthetic Data
                  </p>
                  <h2 className="font-display text-base font-bold text-white">
                    {t(lang, 'demoBannerTitle')}
                  </h2>
                  <p className="text-xs text-teal-100 leading-relaxed">
                    {t(lang, 'demoBannerDesc')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleLaunchDemoVisit}
                    disabled={seeding}
                    className="flex-1 min-h-[46px] px-4 py-2.5 bg-white hover:bg-teal-50 text-teal-950 text-sm font-bold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-teal-700 shrink-0" />
                    <span>{seeding ? 'Preparing sample records...' : t(lang, 'demoBannerCta')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHouseholdAutoRunSample(false);
                      setView('household_multi_visit');
                    }}
                    disabled={seeding}
                    className="flex-1 min-h-[46px] px-4 py-2.5 bg-teal-800 hover:bg-teal-700 border border-teal-700 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <HomeIcon className="w-4 h-4 text-teal-200 shrink-0" />
                    <span>Record Household</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 5 Visit Type Large Touch Cards (including Birth & Death Vital Events) */}
            <section aria-label="Home visit types">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {(
                  [
                    {
                      type: 'pregnancy_anc' as VisitType,
                      title: t(lang, 'visitPregnancy'),
                      desc: t(lang, 'visitPregnancyDesc'),
                      icon: HeartPulse,
                      accent: 'text-teal-700 bg-teal-50',
                      featured: true,
                    },
                    {
                      type: 'newborn_child' as VisitType,
                      title: t(lang, 'visitNewborn'),
                      desc: t(lang, 'visitNewbornDesc'),
                      icon: Baby,
                      accent: 'text-sky-700 bg-sky-50',
                      featured: false,
                    },
                    {
                      type: 'vaccination' as VisitType,
                      title: t(lang, 'visitVaccination'),
                      desc: t(lang, 'visitVaccinationDesc'),
                      icon: Syringe,
                      accent: 'text-indigo-700 bg-indigo-50',
                      featured: false,
                    },
                    {
                      type: 'general_home' as VisitType,
                      title: t(lang, 'visitGeneral'),
                      desc: t(lang, 'visitGeneralDesc'),
                      icon: HomeIcon,
                      accent: 'text-slate-700 bg-slate-100',
                      featured: false,
                    },
                    {
                      type: 'birth_death' as VisitType,
                      title: t(lang, 'visitBirthDeath'),
                      desc: t(lang, 'visitBirthDeathDesc'),
                      icon: ScrollText,
                      accent: 'text-rose-700 bg-rose-50',
                      featured: false,
                    },
                  ] as const
                ).map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.type}
                      type="button"
                      onClick={() => handleStartVisitType(card.type)}
                      className={`text-left bg-white rounded-2xl p-5 border transition-all hover:border-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 flex flex-col justify-between gap-4 min-h-[168px] cursor-pointer ${
                        card.featured ? 'border-teal-300' : 'border-slate-200'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`w-12 h-12 rounded-xl flex items-center justify-center ${card.accent}`}
                          >
                            <Icon className="w-6 h-6" />
                          </div>
                          {card.featured && (
                            <span className="text-xs font-semibold text-teal-800">
                              Primary Flow
                            </span>
                          )}
                        </div>
                        <div className="space-y-1">
                          <h2 className="font-display text-base font-bold text-slate-900 leading-snug">
                            {card.title}
                          </h2>
                          <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-teal-800 inline-flex items-center gap-1">
                        Start Visit
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Saved Drafts & Recent Activity Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Saved & Offline Drafts */}
              <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {t(lang, 'draftsHeading')}
                  </h2>
                  <span className="font-mono-num text-xs text-slate-500">{allDrafts.length}</span>
                </div>

                {allDrafts.length === 0 ? (
                  <p className="text-sm text-slate-600">
                    No incomplete drafts right now. Any unfinished or offline visits will appear here so you can continue later.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {allDrafts.map((draft) => (
                      <div
                        key={draft.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {draft.beneficiaryName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {getVisitTypeLabel(draft.visitType, lang)} ·{' '}
                            <span className="font-mono-num">{draft.visitDate}</span>
                            {draft._offlineLocal ? ' · Saved Offline' : ' · Draft'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResumeDraft(draft)}
                          className="min-h-[40px] px-3.5 py-1.5 bg-slate-100 hover:bg-teal-50 text-teal-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <FileEdit className="w-3.5 h-3.5" />
                          Resume
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Recent Recorded Visits */}
              <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Recent Home Visits
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRoleMode('supervisor');
                      setView('supervisor');
                    }}
                    className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                  >
                    Open Supervisor Dashboard
                  </button>
                </div>

                {visits.length === 0 ? (
                  <p className="text-sm text-slate-600">
                    {seeding ? 'Loading sample village visit records...' : 'No visits recorded yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {visits.slice(0, 5).map((v) => {
                      const ben = beneficiaries.find((b) => b.id === v.beneficiaryId);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            if (ben) setInspectingBeneficiary(ben);
                          }}
                          className="w-full text-left py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-sm font-semibold text-slate-900">
                                {v.beneficiaryName}
                              </span>
                              <span className="text-xs text-slate-500">
                                {getVisitTypeLabel(v.visitType, lang)}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500">
                              <span className="font-mono-num">{v.visitDate}</span> · House{' '}
                              <span className="font-mono-num">{v.householdId}</span>
                              {v.structuredData?.householdVisitId ? (
                                <span className="font-mono-num">
                                  {' '}
                                  · {v.structuredData.householdVisitId}
                                </span>
                              ) : null}{' '}
                              · <span className="capitalize">{v.status}</span>
                              {v.hasHighRiskAlert && (
                                <span className="text-red-700 font-semibold ml-1.5">
                                  · High-Risk Alert
                                </span>
                              )}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* VIEW: SELECT BENEFICIARY FOR VISIT */}
        {view === 'select_beneficiary' && (
          <BeneficiarySelector
            lang={lang}
            visitType={selectedVisitType}
            beneficiaries={beneficiaries}
            onCreateBeneficiary={handleCreateBeneficiary}
            onSelect={(b) => {
              setSelectedBeneficiary(b);
              setView('visit_workflow');
            }}
            onBack={() => setView('home')}
            mode="select_for_visit"
          />
        )}

        {/* VIEW: VOICE-TO-RECORD VISIT WORKFLOW */}
        {view === 'visit_workflow' && selectedBeneficiary && (
          <VoiceVisitWorkflow
            lang={lang}
            visitType={selectedVisitType}
            beneficiary={selectedBeneficiary}
            existingDraft={activeDraft}
            alertRules={alertRules}
            drugKitItems={drugKitItems}
            isOnline={isOnline}
            isDemoMode={isDemoVisit}
            workerUid={activeWorkerUid}
            workerName={userProfile?.displayName || activeWorkerEmail || 'ASHA Worker'}
            onSaveVisit={handleSaveVisit}
            onCancel={() => {
              setActiveDraft(null);
              setIsDemoVisit(false);
              setView('home');
            }}
          />
        )}

        {/* VIEW: MULTI-BENEFICIARY HOUSEHOLD VISIT DEMO & WORKFLOW */}
        {view === 'household_multi_visit' && (
          <HouseholdMultiVisitWorkflow
            lang={lang}
            alertRules={alertRules}
            isOnline={isOnline}
            defaultVillage={userProfile?.assignedVillage || 'Shirurwadi PHC Sector'}
            autoRunSample={householdAutoRunSample}
            onSaveHouseholdRecords={handleSaveHouseholdMultiVisit}
            onBackToHome={() => {
              setHouseholdAutoRunSample(false);
              setView('home');
            }}
            onViewBeneficiaries={() => {
              setHouseholdAutoRunSample(false);
              setView('beneficiaries');
            }}
            onOpenSupervisor={() => {
              setHouseholdAutoRunSample(false);
              setActiveRoleMode('supervisor');
              setView('supervisor');
            }}
            onInspectBeneficiary={(ben) => setInspectingBeneficiary(ben)}
          />
        )}

        {/* VIEW: BENEFICIARY DIRECTORY */}
        {view === 'beneficiaries' && (
          <BeneficiarySelector
            lang={lang}
            beneficiaries={beneficiaries}
            onCreateBeneficiary={handleCreateBeneficiary}
            onSelect={(b) => setInspectingBeneficiary(b)}
            mode="directory"
          />
        )}

        {/* VIEW: DRUG-KIT STOCK TRACKER */}
        {view === 'drug_kit' && (
          <DrugKitTracker
            lang={lang}
            items={drugKitItems}
            onAdjustStock={handleAdjustStock}
          />
        )}

        {/* VIEW: SUPERVISOR DASHBOARD */}
        {view === 'supervisor' && (
          <SupervisorDashboard
            lang={lang}
            visits={visits}
            beneficiaries={beneficiaries}
            alertRules={alertRules}
            isSupervisor={canAccessSupervisorView}
            isGlobalSupervisor={isGlobalSupervisor}
            signedInEmail={activeWorkerEmail}
            onEnableSupervisorMode={() => setActiveRoleMode('supervisor')}
            onReviewVisit={handleReviewVisit}
            onUpdateAlertRule={handleUpdateAlertRule}
            onInspectBeneficiary={(b) => setInspectingBeneficiary(b)}
          />
        )}
      </main>

      {/* Beneficiary History Modal */}
      {inspectingBeneficiary && (
        <BeneficiaryProfileModal
          lang={lang}
          beneficiary={inspectingBeneficiary}
          visits={visits.filter((v) => v.beneficiaryId === inspectingBeneficiary.id)}
          onClose={() => setInspectingBeneficiary(null)}
          onStartVisit={(vt, ben) => {
            setInspectingBeneficiary(null);
            setSelectedVisitType(vt);
            setSelectedBeneficiary(ben);
            setActiveDraft(null);
            setIsDemoVisit(false);
            setView('visit_workflow');
          }}
          onResumeDraft={(draft, ben) => {
            setInspectingBeneficiary(null);
            setSelectedVisitType(draft.visitType);
            setSelectedBeneficiary(ben);
            setActiveDraft(draft);
            setIsDemoVisit(false);
            setView('visit_workflow');
          }}
        />
      )}

      {/* Mobile Fixed Bottom Thumb Tab Bar (4 destinations, 64px height) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {(
            [
              { id: 'home', label: t(lang, 'navHome'), icon: HomeIcon },
              { id: 'beneficiaries', label: t(lang, 'navBeneficiaries'), icon: Users },
              { id: 'drug_kit', label: t(lang, 'navDrugKit'), icon: Package },
              { id: 'supervisor', label: t(lang, 'navSupervisor'), icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive =
              view === item.id ||
              (item.id === 'home' &&
                (view === 'select_beneficiary' ||
                  view === 'visit_workflow' ||
                  view === 'household_multi_visit'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'supervisor') {
                    setActiveRoleMode('supervisor');
                  }
                  setView(item.id);
                }}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isActive ? 'text-teal-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none truncate max-w-[80px]">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
