import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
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
export type AuthMethod = 'none' | 'google' | 'password' | 'anonymous';

export interface AuthActionResult {
  success: boolean;
  error?: string;
  message?: string;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  authMethod: AuthMethod;
  isGuest: boolean;
  cloudSyncStatus: CloudSyncStatus;
  lastSyncedAt: number | null;
  cloudHydrationVersion: number;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  registerWithEmail: (
    email: string,
    password: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  signInAsGuest: () => Promise<AuthActionResult>;
  linkGuestWithEmail: (
    email: string,
    password: string,
    confirmPassword: string
  ) => Promise<AuthActionResult>;
  linkGuestWithGoogle: () => Promise<AuthActionResult>;
  signOutUser: () => Promise<void>;
  scheduleProfileSync: (profile: UserProfile) => void;
  syncProfileNow: (profile: UserProfile) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

const SYNC_DEBOUNCE_MS = 1800;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function detectAuthMethod(user: User | null): AuthMethod {
  if (!user) return 'none';
  if (user.isAnonymous) return 'anonymous';
  const hasGoogle = user.providerData.some(p => p.providerId === 'google.com');
  if (hasGoogle) return 'google';
  const hasPassword = user.providerData.some(p => p.providerId === 'password');
  if (hasPassword) return 'password';
  return 'password';
}

function getFirebaseErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  return '';
}

function mapFirebaseAuthError(error: unknown, fallback: string): string {
  const code = getFirebaseErrorCode(error);
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/missing-email':
      return 'Please enter your email address.';
    case 'auth/missing-password':
      return 'Please enter your password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in or use Forgot Password.';
    case 'auth/credential-already-in-use':
      return 'This email or Google account is already registered to another ROYAL ACE account. Sign in to switch accounts safely without overwriting either wallet.';
    case 'auth/provider-already-linked':
      return 'This sign-in method is already linked to your account.';
    case 'auth/weak-password':
      return 'Password is too weak. Please choose at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is currently disabled in Firebase Authentication settings.';
    case 'auth/admin-restricted-operation':
      return 'Guest (Anonymous) sign-in is restricted in Firebase Console for this project. Enable Anonymous Sign-In under Authentication → Sign-in method (and ensure "Enable create (sign-up)" is turned on under Authentication → Settings → User actions), or continue with Google or Email.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in popups in Firebase Console (Authentication → Settings → Authorized domains).';
    case 'auth/network-request-failed':
      return 'Network connection error. Please check your internet connection and try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/requires-recent-login':
      return 'For security, please sign in again before performing this action.';
    default:
      return fallback;
  }
}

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

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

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
      setCloudSyncStatus('syncing');

      try {
        const localProfile = storageManager.getProfile();
        const hydrated = await hydrateOrBootstrapUserProfile(nextUser.uid, localProfile, {
          displayName: nextUser.displayName,
          email: nextUser.email,
          isAnonymous: nextUser.isAnonymous,
        });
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
      if (!user || !isHydratedRef.current) return;
      clearPendingTimer();
      setCloudSyncStatus('syncing');
      try {
        await syncProfileToCloud(user.uid, profile, true, user.isAnonymous);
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
      if (!user || !isHydratedRef.current) return;
      pendingProfileRef.current = profile;
      clearPendingTimer();

      debounceTimerRef.current = window.setTimeout(async () => {
        const latest = pendingProfileRef.current;
        if (!latest || !user) return;
        setCloudSyncStatus('syncing');
        try {
          const didWrite = await syncProfileToCloud(user.uid, latest, false, user.isAnonymous);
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

  // 1. Existing Google Sign-In (preserved intact)
  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      return { success: true };
    } catch (error: unknown) {
      const code = getFirebaseErrorCode(error);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
        return { success: false };
      }
      const message = mapFirebaseAuthError(
        error,
        'Could not complete Google sign-in. Please allow popups and try again.'
      );
      setAuthError(message);
      return { success: false, error: message };
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // 2a. Email & Password Sign-In
  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
        const msg = 'Please enter a valid email address.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      if (!password) {
        const msg = 'Please enter your password.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      setAuthLoading(true);
      setAuthError(null);
      try {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
        return { success: true };
      } catch (error: unknown) {
        const message = mapFirebaseAuthError(
          error,
          'Unable to sign in with email and password. Please try again.'
        );
        setAuthError(message);
        return { success: false, error: message };
      } finally {
        setAuthLoading(false);
      }
    },
    []
  );

  // 2b. Email & Password Registration
  const registerWithEmail = useCallback(
    async (
      email: string,
      password: string,
      confirmPassword: string
    ): Promise<AuthActionResult> => {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
        const msg = 'Please enter a valid email address.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      if (password.length < 6) {
        const msg = 'Password must be at least 6 characters long.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      if (password !== confirmPassword) {
        const msg = 'Passwords do not match. Please confirm your password.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      setAuthLoading(true);
      setAuthError(null);
      try {
        await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        return { success: true };
      } catch (error: unknown) {
        const message = mapFirebaseAuthError(
          error,
          'Could not create your account. Please check your details and try again.'
        );
        setAuthError(message);
        return { success: false, error: message };
      } finally {
        setAuthLoading(false);
      }
    },
    []
  );

  // 2c. Forgot Password Reset Email
  const sendPasswordReset = useCallback(async (email: string): Promise<AuthActionResult> => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      const msg = 'Please enter a valid email address to receive a password reset link.';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      return {
        success: true,
        message:
          'Password reset email sent! Check your inbox and spam folder for instructions.',
      };
    } catch (error: unknown) {
      const message = mapFirebaseAuthError(
        error,
        'Could not send password reset email. Please verify your email address and try again.'
      );
      setAuthError(message);
      return { success: false, error: message };
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // 3. Play as Guest (Firebase Anonymous Authentication)
  const signInAsGuest = useCallback(async (): Promise<AuthActionResult> => {
    // Prevent creating duplicate guest accounts if already signed in anonymously
    if (auth.currentUser && auth.currentUser.isAnonymous) {
      return {
        success: true,
        message: 'Continuing your existing guest session.',
      };
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInAnonymously(auth);
      return {
        success: true,
        message: 'Entered as Guest with a unique temporary player session.',
      };
    } catch (error: unknown) {
      const message = mapFirebaseAuthError(
        error,
        'Could not start a guest session right now. Please try again.'
      );
      setAuthError(message);
      return { success: false, error: message };
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // 3b. Safe Guest-to-Registered Upgrade (Email & Password) — preserves exact UID & virtual bankroll
  const linkGuestWithEmail = useCallback(
    async (
      email: string,
      password: string,
      confirmPassword: string
    ): Promise<AuthActionResult> => {
      const current = auth.currentUser;
      if (!current || !current.isAnonymous) {
        const msg = 'No active guest session to upgrade.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      const trimmedEmail = email.trim();
      if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
        const msg = 'Please enter a valid email address.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      if (password.length < 6) {
        const msg = 'Password must be at least 6 characters long.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      if (password !== confirmPassword) {
        const msg = 'Passwords do not match. Please confirm your password.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      setAuthLoading(true);
      setAuthError(null);
      try {
        const credential = EmailAuthProvider.credential(trimmedEmail, password);
        const result = await linkWithCredential(current, credential);
        await result.user.reload();
        const refreshed = auth.currentUser;
        setUser(refreshed ? ({ ...refreshed } as User) : null);

        const localProfile = storageManager.getProfile();
        await syncProfileToCloud(result.user.uid, localProfile, true, false);
        setCloudSyncStatus('synced');
        setLastSyncedAt(Date.now());
        setCloudHydrationVersion(v => v + 1);

        return {
          success: true,
          message:
            'Guest account upgraded! Your chips, stats, and player ID are now permanently saved.',
        };
      } catch (error: unknown) {
        const message = mapFirebaseAuthError(
          error,
          'Could not link this email to your guest session. Please check your details and try again.'
        );
        setAuthError(message);
        return { success: false, error: message };
      } finally {
        setAuthLoading(false);
      }
    },
    []
  );

  // 3c. Safe Guest-to-Registered Upgrade (Google) — preserves exact UID & virtual bankroll
  const linkGuestWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    const current = auth.currentUser;
    if (!current || !current.isAnonymous) {
      const msg = 'No active guest session to upgrade.';
      setAuthError(msg);
      return { success: false, error: msg };
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      const result = await linkWithPopup(current, googleProvider);
      await result.user.reload();
      const refreshed = auth.currentUser;
      setUser(refreshed ? ({ ...refreshed } as User) : null);

      const localProfile = storageManager.getProfile();
      await syncProfileToCloud(result.user.uid, localProfile, true, false);
      setCloudSyncStatus('synced');
      setLastSyncedAt(Date.now());
      setCloudHydrationVersion(v => v + 1);

      return {
        success: true,
        message:
          'Guest account linked with Google! Your chips and progress are now saved permanently.',
      };
    } catch (error: unknown) {
      const code = getFirebaseErrorCode(error);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(null);
        return { success: false };
      }
      const message = mapFirebaseAuthError(
        error,
        'Could not link Google to your guest session. If that Google account already has a ROYAL ACE profile, sign in directly to keep both wallets safe.'
      );
      setAuthError(message);
      return { success: false, error: message };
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

  const authMethod = detectAuthMethod(user);
  const isGuest = Boolean(user?.isAnonymous);

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        authLoading,
        authError,
        authMethod,
        isGuest,
        cloudSyncStatus,
        lastSyncedAt,
        cloudHydrationVersion,
        clearAuthError,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendPasswordReset,
        signInAsGuest,
        linkGuestWithEmail,
        linkGuestWithGoogle,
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
