import { VisitRecord } from '../types';

const OFFLINE_QUEUE_KEY = 'swasthyavaani_offline_visits_v1';

export function loadOfflineVisits(): VisitRecord[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineVisit(visit: VisitRecord): VisitRecord[] {
  const existing = loadOfflineVisits();
  const next = [
    { ...visit, _offlineLocal: true },
    ...existing.filter((item) => item.id !== visit.id),
  ];
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not save offline draft to localStorage:', err);
  }
  return next;
}

export function removeOfflineVisit(visitId: string): VisitRecord[] {
  const next = loadOfflineVisits().filter((item) => item.id !== visitId);
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage error
  }
  return next;
}
