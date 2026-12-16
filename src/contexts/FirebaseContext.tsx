import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from '../lib/firebase';
import type { Timeframe, TradeJournalEntry, TradeSignal } from '../types/trading';

export interface TraderProfile {
  uid: string;
  displayName: string;
  email: string;
  defaultRiskPct: number;
  preferredTimeframe: Timeframe;
}

interface FirebaseContextValue {
  authReady: boolean;
  user: User | null;
  profile: TraderProfile | null;
  journalEntries: TradeJournalEntry[];
  mirroredSignals: TradeSignal[];
  authError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  updateProfilePrefs: (
    prefs: Partial<Pick<TraderProfile, 'displayName' | 'defaultRiskPct' | 'preferredTimeframe'>>
  ) => Promise<void>;
  saveJournalEntry: (entry: Omit<TradeJournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateJournalEntry: (
    entryId: string,
    patch: Partial<Pick<TradeJournalEntry, 'outcome' | 'pnlPips' | 'rMultiple' | 'notes'>>
  ) => Promise<void>;
  deleteJournalEntry: (entryId: string) => Promise<void>;
  mirrorSignalsToCloud: (signals: TradeSignal[]) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<TraderProfile | null>(null);
  const [journalEntries, setJournalEntries] = useState<TradeJournalEntry[]>([]);
  const [mirroredSignals, setMirroredSignals] = useState<TradeSignal[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const mirroredCacheRef = React.useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setJournalEntries([]);
        setMirroredSignals([]);
        mirroredCacheRef.current.clear();
        return;
      }

      const profilePath = `users/${nextUser.uid}`;
      try {
        const ref = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          const newProfile = {
            uid: sanitizeId(nextUser.uid),
            displayName: (nextUser.displayName || nextUser.email?.split('@')[0] || 'Trader').slice(0, 80),
            email: (nextUser.email || 'trader@sterlingquant.app').slice(0, 160),
            defaultRiskPct: 1.0,
            preferredTimeframe: 'M15' as Timeframe,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(ref, newProfile);
          setProfile({
            uid: newProfile.uid,
            displayName: newProfile.displayName,
            email: newProfile.email,
            defaultRiskPct: newProfile.defaultRiskPct,
            preferredTimeframe: newProfile.preferredTimeframe,
          });
        } else {
          const d = snap.data();
          setProfile({
            uid: String(d.uid),
            displayName: String(d.displayName),
            email: String(d.email),
            defaultRiskPct: Number(d.defaultRiskPct ?? 1.0),
            preferredTimeframe: (d.preferredTimeframe as Timeframe) || 'M15',
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, profilePath);
      }
    });
    return unsub;
  }, []);

  // Subscribe to user's private Trade Journal
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || !profile) return;
    const journalPath = `users/${uid}/journal`;
    const q = query(
      collection(db, 'users', uid, 'journal'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: TradeJournalEntry[] = snap.docs.map((d) => {
          const data = d.data();
          const created = data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString();
          const updated = data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : created;
          return {
            id: d.id,
            ownerId: String(data.ownerId),
            pair: data.pair,
            direction: data.direction,
            entryMode: data.entryMode,
            entryPrice: Number(data.entryPrice),
            stopLoss: Number(data.stopLoss),
            takeProfit1: Number(data.takeProfit1),
            takeProfit2: Number(data.takeProfit2),
            outcome: data.outcome,
            pnlPips: Number(data.pnlPips),
            rMultiple: Number(data.rMultiple),
            session: data.session,
            notes: String(data.notes ?? ''),
            signalId: data.signalId ? String(data.signalId) : undefined,
            createdAt: created,
            updatedAt: updated,
          };
        });
        setJournalEntries(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, journalPath);
      }
    );
    return unsub;
  }, [authReady, uid, profile]);

  // Subscribe to cross-session mirrored signal snapshots
  useEffect(() => {
    if (!authReady || !uid || !profile) return;
    const snapPath = `users/${uid}/signalSnapshots`;
    const q = query(
      collection(db, 'users', uid, 'signalSnapshots'),
      where('ownerId', '==', uid),
      orderBy('signalTimestamp', 'desc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: TradeSignal[] = snap.docs.map((d) => {
          const data = d.data();
          mirroredCacheRef.current.set(d.id, `${data.status}_${data.activeStopLoss}_${data.pnlPips}`);
          return {
            id: d.id,
            pair: data.pair,
            direction: data.direction,
            classification: data.classification,
            entryMode: data.classification === 'M15 CONFIRMED' ? 'M15_CONFIRMED' : 'M5_CONFIRMED',
            status: data.status,
            entryPrice: Number(data.entryPrice),
            stopLoss: Number(data.stopLoss),
            activeStopLoss: Number(data.activeStopLoss),
            takeProfit1: Number(data.takeProfit1),
            takeProfit2: Number(data.takeProfit2),
            riskPips: Math.abs(Number(data.entryPrice) - Number(data.stopLoss)) * (data.pair === 'USD/JPY' ? 100 : 10000),
            slBufferPips: 10,
            spreadPips: 1.0,
            pnlPips: Number(data.pnlPips),
            rMultiple: Number(data.rMultiple),
            session: data.session,
            createdAt: Number(data.signalTimestamp),
            expiresAt: Number(data.signalTimestamp) + 90 * 60 * 1000,
            rationale: String(data.rationale ?? ''),
          };
        });
        setMirroredSignals(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, snapPath);
      }
    );
    return unsub;
  }, [authReady, uid, profile]);

  const signIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    }
  }, []);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
  }, []);

  const updateProfilePrefs = useCallback(
    async (
      prefs: Partial<Pick<TraderProfile, 'displayName' | 'defaultRiskPct' | 'preferredTimeframe'>>
    ) => {
      if (!user) return;
      const path = `users/${user.uid}`;
      const sanitized: Partial<Pick<TraderProfile, 'displayName' | 'defaultRiskPct' | 'preferredTimeframe'>> = {};
      if (prefs.displayName !== undefined) {
        const trimmed = prefs.displayName.trim().slice(0, 80);
        if (trimmed.length >= 1) sanitized.displayName = trimmed;
      }
      if (prefs.defaultRiskPct !== undefined && Number.isFinite(prefs.defaultRiskPct)) {
        sanitized.defaultRiskPct = Math.min(5.0, Math.max(0.1, Number(prefs.defaultRiskPct)));
      }
      if (prefs.preferredTimeframe !== undefined) {
        sanitized.preferredTimeframe = prefs.preferredTimeframe;
      }
      if (Object.keys(sanitized).length === 0) return;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) => (prev ? { ...prev, ...sanitized } : prev));
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const saveJournalEntry = useCallback(
    async (entry: Omit<TradeJournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!user) return;
      const entryId = sanitizeId(`j_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const path = `users/${user.uid}/journal/${entryId}`;
      try {
        const payload: Record<string, unknown> = {
          id: entryId,
          ownerId: user.uid,
          pair: entry.pair,
          direction: entry.direction,
          entryMode: entry.entryMode,
          entryPrice: Number(entry.entryPrice),
          stopLoss: Number(entry.stopLoss),
          takeProfit1: Number(entry.takeProfit1),
          takeProfit2: Number(entry.takeProfit2),
          outcome: entry.outcome,
          pnlPips: Number(entry.pnlPips),
          rMultiple: Number(entry.rMultiple),
          session: entry.session,
          notes: (entry.notes || '').slice(0, 1000),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (entry.signalId) {
          payload.signalId = sanitizeId(entry.signalId);
        }
        await setDoc(doc(db, 'users', user.uid, 'journal', entryId), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [user]
  );

  const updateJournalEntry = useCallback(
    async (
      entryId: string,
      patch: Partial<Pick<TradeJournalEntry, 'outcome' | 'pnlPips' | 'rMultiple' | 'notes'>>
    ) => {
      if (!user) return;
      const safeId = sanitizeId(entryId);
      const path = `users/${user.uid}/journal/${safeId}`;
      try {
        const sanitizedPatch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (patch.outcome !== undefined) sanitizedPatch.outcome = patch.outcome;
        if (patch.pnlPips !== undefined) sanitizedPatch.pnlPips = Number(patch.pnlPips);
        if (patch.rMultiple !== undefined) sanitizedPatch.rMultiple = Number(patch.rMultiple);
        if (patch.notes !== undefined) sanitizedPatch.notes = String(patch.notes).slice(0, 1000);
        await updateDoc(doc(db, 'users', user.uid, 'journal', safeId), sanitizedPatch);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const deleteJournalEntry = useCallback(
    async (entryId: string) => {
      if (!user) return;
      const safeId = sanitizeId(entryId);
      const path = `users/${user.uid}/journal/${safeId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'journal', safeId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [user]
  );

  const mirrorSignalsToCloud = useCallback(
    async (signals: TradeSignal[]) => {
      if (!user || !profile || signals.length === 0) return;
      for (const sig of signals.slice(0, 15)) {
        const safeId = sanitizeId(sig.id);
        const fingerprint = `${sig.status}_${sig.activeStopLoss}_${sig.pnlPips}`;
        if (mirroredCacheRef.current.get(safeId) === fingerprint) continue;

        const path = `users/${user.uid}/signalSnapshots/${safeId}`;
        try {
          const ref = doc(db, 'users', user.uid, 'signalSnapshots', safeId);
          const existing = mirroredCacheRef.current.has(safeId);
          if (!existing) {
            await setDoc(ref, {
              id: safeId,
              ownerId: user.uid,
              pair: sig.pair,
              direction: sig.direction,
              classification: sig.classification,
              status: sig.status,
              entryPrice: Number(sig.entryPrice),
              stopLoss: Number(sig.stopLoss),
              activeStopLoss: Number(sig.activeStopLoss),
              takeProfit1: Number(sig.takeProfit1),
              takeProfit2: Number(sig.takeProfit2),
              pnlPips: Number(sig.pnlPips),
              rMultiple: Number(sig.rMultiple),
              session: sig.session,
              rationale: (sig.rationale || '').slice(0, 500),
              signalTimestamp: Number(sig.createdAt),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(ref, {
              status: sig.status,
              activeStopLoss: Number(sig.activeStopLoss),
              pnlPips: Number(sig.pnlPips),
              rMultiple: Number(sig.rMultiple),
              updatedAt: serverTimestamp(),
            });
          }
          mirroredCacheRef.current.set(safeId, fingerprint);
        } catch (err) {
          // Terminal snapshot updates or quota pauses are handled cleanly
          console.warn(`[mirrorSignals] skipped ${path}:`, err instanceof Error ? err.message : err);
        }
      }
    },
    [user, profile]
  );

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        user,
        profile,
        journalEntries,
        mirroredSignals,
        authError,
        signIn,
        signOut,
        updateProfilePrefs,
        saveJournalEntry,
        updateJournalEntry,
        deleteJournalEntry,
        mirrorSignalsToCloud,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider');
  return ctx;
}
