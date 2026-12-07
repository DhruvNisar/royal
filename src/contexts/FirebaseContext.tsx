import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import {
  hydrateOrBootstrapUserProfile,
  resetCloudSyncCache,
  syncProfileToCloud,
  syncRecentTransactionsToCloud,
} from '../services/cloudSync';
import { storageManager } from '../services/storage';
import { UserProfile } from '../types';

export type CloudSyncStatus = 'guest' | 'syncing' | 'synced' | 'error';

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  cloudSyncStatus: CloudSyncStatus;
  lastSyncedAt: number | null;
  cloudHydrationVersion: number;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  scheduleProfileSync: (profile: UserProfile) => void;
  syncProfileNow: (profile: UserProfile) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const SYNC_DEBOUNCE_MS = 1800;

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('guest');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [cloudHydrationVersion, setCloudHydrationVersion] = useState<number>(0);

  const debounceTimerRef = useRef<number | null>(null);
  const pendingProfileRef = useRef<UserProfile | null>(null);
  const isHydratedRef = useRef<boolean>(false);

  const clearPendingTimer = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async nextUser => {
      clearPendingTimer();
      setAuthError(null);

      if (!nextUser) {
        isHydratedRef.current = false;
        resetCloudSyncCache();
        setUser(null);
        setCloudSyncStatus('guest');
        setAuthReady(true);
        return;
      }

      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser.emailVerified) {
        setCloudSyncStatus('error');
        setAuthError('A verified Google account email is required for cloud sync.');
        return;
      }

      setCloudSyncStatus('syncing');
      try {
        const localProfile = storageManager.getProfile();
        const hydrated = await hydrateOrBootstrapUserProfile(
          nextUser.uid,
          localProfile,
          nextUser.displayName
        );
        storageManager.saveProfile(hydrated);
        isHydratedRef.current = true;
        setCloudHydrationVersion(v => v + 1);
        setCloudSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch (error) {
        console.error('Failed to hydrate cloud profile:', error);
        setCloudSyncStatus('error');
        setAuthError('Cloud profile sync encountered an issue. Local play continues safely.');
      }
    });

    return () => {
      clearPendingTimer();
      unsubscribe();
    };
  }, []);

  const syncProfileNow = useCallback(
    async (profile: UserProfile) => {
      if (!user || !user.emailVerified || !isHydratedRef.current) return;
      clearPendingTimer();
      setCloudSyncStatus('syncing');
      try {
        await syncProfileToCloud(user.uid, profile, true);
        const recentTx = storageManager.getTransactions();
        await syncRecentTransactionsToCloud(user.uid, recentTx);
        setCloudSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } catch (error) {
        console.error('Cloud sync failed:', error);
        setCloudSyncStatus('error');
      }
    },
    [user]
  );

  const scheduleProfileSync = useCallback(
    (profile: UserProfile) => {
      if (!user || !user.emailVerified || !isHydratedRef.current) return;
      pendingProfileRef.current = profile;
      clearPendingTimer();

      debounceTimerRef.current = window.setTimeout(async () => {
        const latest = pendingProfileRef.current;
        if (!latest || !user || !user.emailVerified) return;
        setCloudSyncStatus('syncing');
        try {
          const didWrite = await syncProfileToCloud(user.uid, latest, false);
          if (didWrite) {
            const recentTx = storageManager.getTransactions();
            await syncRecentTransactionsToCloud(user.uid, recentTx);
          }
          setCloudSyncStatus('synced');
          setLastSyncedAt(Date.now());
        } catch (error) {
          console.error('Debounced cloud sync failed:', error);
          setCloudSyncStatus('error');
        }
      }, SYNC_DEBOUNCE_MS);
    },
    [user]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
      } else {
        setAuthError('Could not complete Google sign-in. Please allow popups and try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    clearPendingTimer();
    try {
      await signOut(auth);
      resetCloudSyncCache();
      isHydratedRef.current = false;
      setCloudSyncStatus('guest');
      setLastSyncedAt(null);
    } catch (error) {
      console.error('Sign out failed:', error);
      setAuthError('Failed to sign out. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        authLoading,
        authError,
        cloudSyncStatus,
        lastSyncedAt,
        cloudHydrationVersion,
        signInWithGoogle,
        signOutUser,
        scheduleProfileSync,
        syncProfileNow,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}
