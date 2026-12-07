import React, { useEffect, useState } from 'react';
import {
  X,
  Mail,
  Lock,
  Eye,
  EyeOff,
  UserCheck,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';
import { soundManager } from '../../services/sound';

export type AuthModalMode = 'signin' | 'register' | 'forgot' | 'upgrade';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: AuthModalMode;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'signin',
}) => {
  const {
    user,
    isGuest,
    authLoading,
    authError,
    clearAuthError,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    signInAsGuest,
    linkGuestWithEmail,
    linkGuestWithGoogle,
  } = useFirebase();

  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<
    'none' | 'email' | 'google' | 'guest' | 'reset'
  >('none');

  // Reset transient feedback whenever modal opens or initialMode changes
  useEffect(() => {
    if (isOpen) {
      setMode(initialMode === 'upgrade' && !isGuest ? 'register' : initialMode);
      setLocalError(null);
      setSuccessMessage(null);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);
      setActiveAction('none');
      clearAuthError();
    }
  }, [isOpen, initialMode, isGuest, clearAuthError]);

  // Close cleanly on Escape key when not actively submitting
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !authLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, authLoading, onClose]);

  if (!isOpen) return null;

  const displayedError = localError || authError;

  const switchMode = (nextMode: AuthModalMode) => {
    soundManager.playButtonClick();
    setMode(nextMode);
    setLocalError(null);
    setSuccessMessage(null);
    clearAuthError();
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    soundManager.playButtonClick();
    setLocalError(null);
    setSuccessMessage(null);
    clearAuthError();

    if (mode === 'forgot') {
      setActiveAction('reset');
      const res = await sendPasswordReset(email);
      setActiveAction('none');
      if (res.success) {
        setSuccessMessage(
          res.message ||
            'Password reset email sent! Check your inbox and spam folder.'
        );
      } else if (res.error) {
        setLocalError(res.error);
      }
      return;
    }

    if (mode === 'upgrade' && isGuest) {
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match. Please confirm your password.');
        return;
      }

      setActiveAction('email');
      const res = await linkGuestWithEmail(email, password, confirmPassword);
      setActiveAction('none');
      if (res.success) {
        onClose();
      } else if (res.error) {
        setLocalError(res.error);
      }
      return;
    }

    if (mode === 'register') {
      if (password.length < 6) {
        setLocalError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match. Please confirm your password.');
        return;
      }

      setActiveAction('email');
      const res = await registerWithEmail(email, password, confirmPassword);
      setActiveAction('none');
      if (res.success) {
        onClose();
      } else if (res.error) {
        setLocalError(res.error);
      }
      return;
    }

    // Sign In mode
    setActiveAction('email');
    const res = await signInWithEmail(email, password);
    setActiveAction('none');
    if (res.success) {
      onClose();
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleGoogleSignIn = async () => {
    soundManager.playButtonClick();
    setLocalError(null);
    setSuccessMessage(null);
    clearAuthError();
    setActiveAction('google');
    const res =
      mode === 'upgrade' && isGuest
        ? await linkGuestWithGoogle()
        : await signInWithGoogle();
    setActiveAction('none');
    if (res.success) {
      onClose();
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const handleGuestSignIn = async () => {
    soundManager.playButtonClick();
    setLocalError(null);
    setSuccessMessage(null);
    clearAuthError();
    setActiveAction('guest');
    const res = await signInAsGuest();
    setActiveAction('none');
    if (res.success) {
      onClose();
    } else if (res.error) {
      setLocalError(res.error);
    }
  };

  const needsConfirmPassword = mode === 'register' || mode === 'upgrade';
  const passwordsMismatch =
    needsConfirmPassword &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="royal-auth-modal-title"
      onClick={e => {
        if (e.target === e.currentTarget && !authLoading) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md bg-[#12141c] border border-amber-500/35 rounded-3xl shadow-2xl shadow-black/80 text-slate-100 max-h-[92vh] overflow-y-auto">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 pt-5 pb-4 border-b border-slate-800/90">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-600 via-yellow-400 to-amber-200 p-[1.5px] shadow-md shadow-amber-500/20">
              <div className="w-full h-full rounded-[10px] bg-[#0e1017] flex items-center justify-center">
                <span className="font-serif font-black text-amber-300 text-lg leading-none">
                  ♠
                </span>
              </div>
            </div>
            <div>
              <h2
                id="royal-auth-modal-title"
                className="font-serif font-black text-base sm:text-lg tracking-wide gold-text-gradient uppercase leading-tight"
              >
                {mode === 'signin'
                  ? 'Royal Ace Sign In'
                  : mode === 'register'
                  ? 'Create Royal Account'
                  : mode === 'upgrade'
                  ? 'Upgrade Guest Account'
                  : 'Reset Password'}
              </h2>
              <p className="text-[11px] text-slate-400">
                Cloud bankroll sync, live leaderboards & multiplayer
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={authLoading}
            onClick={() => {
              soundManager.playButtonClick();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors disabled:opacity-50"
            aria-label="Close sign in dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          {/* Existing Anonymous Guest Switch / Upgrade Notice */}
          {user && isGuest && (
            <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-200/90">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {mode === 'upgrade'
                  ? 'Link your current Guest session to Email or Google to permanently keep your virtual chips, stats, and player ID.'
                  : 'You are in a temporary Guest session. Use "Save Guest" to keep your current chips, or Sign In to switch to an existing account without overwriting wallets.'}
              </span>
            </div>
          )}

          {/* Mode Tabs */}
          {mode !== 'forgot' ? (
            <div
              className={`grid ${
                user && isGuest ? 'grid-cols-3' : 'grid-cols-2'
              } gap-1.5 p-1 rounded-xl bg-[#0b0d13] border border-slate-800`}
            >
              {user && isGuest && (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => switchMode('upgrade')}
                  className={`py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all ${
                    mode === 'upgrade'
                      ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Save Guest
                </button>
              )}
              <button
                type="button"
                disabled={authLoading}
                onClick={() => switchMode('signin')}
                className={`py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider transition-all ${
                  mode === 'signin'
                    ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={() => switchMode('register')}
                className={`py-2 rounded-lg text-[11px] sm:text-xs font-bold uppercase tracking-wider transition-all ${
                  mode === 'register'
                    ? 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Create
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={authLoading}
              onClick={() => switchMode('signin')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          )}

          {/* Inline Error Alert (never closes modal) */}
          {displayedError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-950/50 border border-red-500/45 flex items-start gap-2.5 text-xs text-red-200 leading-relaxed"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{displayedError}</span>
            </div>
          )}

          {/* Inline Success Feedback */}
          {successMessage && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-950/50 border border-emerald-500/45 flex items-start gap-2.5 text-xs text-emerald-200 leading-relaxed"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Email & Password Form */}
          <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
            <div className="space-y-1">
              <label
                htmlFor="auth-email"
                className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={e => {
                    setEmail(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  placeholder="player@royalace.com"
                  disabled={authLoading}
                  className="w-full bg-[#171a25] border border-slate-700/90 focus:border-amber-400 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-colors disabled:opacity-60"
                  required
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="auth-password"
                    className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold"
                  >
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      disabled={authLoading}
                      onClick={() => switchMode('forgot')}
                      className="text-[11px] font-semibold text-amber-400 hover:text-amber-300 transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      needsConfirmPassword ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={e => {
                      setPassword(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder={
                      needsConfirmPassword
                        ? 'At least 6 characters'
                        : 'Enter your password'
                    }
                    disabled={authLoading}
                    className="w-full bg-[#171a25] border border-slate-700/90 focus:border-amber-400 rounded-xl pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-colors disabled:opacity-60"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(prev => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300 p-0.5 transition-colors"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {needsConfirmPassword && (
              <div className="space-y-1">
                <label
                  htmlFor="auth-confirm-password"
                  className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={e => {
                      setConfirmPassword(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="Re-enter your password"
                    disabled={authLoading}
                    className={`w-full bg-[#171a25] border rounded-xl pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-colors disabled:opacity-60 ${
                      passwordsMismatch
                        ? 'border-red-500/80 focus:border-red-400'
                        : 'border-slate-700/90 focus:border-amber-400'
                    }`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(prev => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300 p-0.5 transition-colors"
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    title={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {passwordsMismatch && (
                  <p className="text-[11px] text-red-400">
                    Passwords do not match.
                  </p>
                )}
              </div>
            )}

            {mode === 'forgot' && (
              <p className="text-xs text-slate-400 leading-relaxed">
                Enter the email address associated with your ROYAL ACE account
                and we will send a password reset link.
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-serif font-black text-xs uppercase tracking-widest shadow-lg shadow-amber-500/25 transition-all active:scale-[0.99] disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {(activeAction === 'email' || activeAction === 'reset') && (
                <Loader2 className="w-4 h-4 animate-spin" />
              )}
              <span>
                {mode === 'signin'
                  ? activeAction === 'email'
                    ? 'Signing In...'
                    : 'Sign In with Email'
                  : mode === 'register'
                  ? activeAction === 'email'
                    ? 'Creating Account...'
                    : 'Create Account'
                  : mode === 'upgrade'
                  ? activeAction === 'email'
                    ? 'Linking Email...'
                    : 'Link Email & Save Guest Chips'
                  : activeAction === 'reset'
                  ? 'Sending Link...'
                  : 'Send Password Reset Link'}
              </span>
            </button>
          </form>

          {/* Divider */}
          {mode !== 'forgot' && (
            <>
              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-slate-800" />
                <span className="px-3 text-[10px] uppercase tracking-widest text-slate-500 font-semibold">
                  {mode === 'upgrade' ? 'Or link with' : 'Or continue with'}
                </span>
                <div className="flex-1 border-t border-slate-800" />
              </div>

              {/* Google Sign-In & Play as Guest */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#181b26] hover:bg-[#1f2332] border border-slate-700 hover:border-amber-500/50 text-slate-100 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all disabled:opacity-60"
                >
                  {activeAction === 'google' ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  ) : (
                    <svg
                      className="w-4 h-4 shrink-0"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.27v3.1A12 12 0 0 0 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.27v-3.1H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.37l4.01-3.1Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.63l4.01 3.1c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  )}
                  <span>
                    {mode === 'upgrade'
                      ? activeAction === 'google'
                        ? 'Linking Google...'
                        : 'Link Guest Session with Google'
                      : activeAction === 'google'
                      ? 'Connecting Google...'
                      : 'Continue with Google'}
                  </span>
                </button>

                {mode !== 'upgrade' && (
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGuestSignIn}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-700/80 hover:border-amber-500/40 text-slate-200 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60"
                  >
                    {activeAction === 'guest' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                    ) : (
                      <UserCheck className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                    <span>
                      {isGuest
                        ? 'Continue Current Guest Session'
                        : activeAction === 'guest'
                        ? 'Starting Guest Session...'
                        : 'Play as Guest'}
                    </span>
                  </button>
                )}

                <p className="text-[11px] text-slate-400 text-center leading-relaxed px-1">
                  {mode === 'upgrade'
                    ? 'Linking preserves your exact Guest Player ID and virtual chip balance. If the email or Google account is already registered, linking is declined so no existing wallet is ever overwritten.'
                    : 'Guest play assigns a unique session ID with no personal info required. Guest progress stays active across refreshes, but may be temporary if you sign out or clear browser data.'}
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
