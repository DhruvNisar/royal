import React from 'react';
import { X, Server, Database, CheckCircle, LogIn, Cloud } from 'lucide-react';
import { soundManager } from '../../services/sound';
import { useFirebase } from '../../contexts/FirebaseContext';
import { FIREBASE_PROJECT_ID } from '../../firebase';

interface FirebaseSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAuthModal: () => void;
}

export const FirebaseSetupModal: React.FC<FirebaseSetupModalProps> = ({
  isOpen,
  onClose,
  onOpenAuthModal,
}) => {
  const { user, authMethod, isGuest, authLoading } = useFirebase();

  if (!isOpen) return null;

  const isCloudActive = Boolean(user);

  const authSummary = !user
    ? 'Not signed in (Local Browser Only)'
    : isGuest
    ? `Guest Session (Temporary · UID ${user.uid.slice(0, 10)}...)`
    : authMethod === 'google'
    ? `Google Account (${user.email || user.displayName})`
    : `Email & Password (${user.email || user.uid.slice(0, 10)})`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-xl bg-[#13151d] border border-amber-500/30 rounded-2xl shadow-2xl p-5 sm:p-6 text-slate-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-amber-400" />
            <h2 className="font-serif font-bold text-lg">Multiplayer & Cloud Sync</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              soundManager.playButtonClick();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-4 space-y-4 text-xs sm:text-sm text-slate-300 leading-relaxed">
          {/* Status Badge */}
          <div
            className={`p-3 rounded-xl border flex items-start gap-3 ${
              isCloudActive
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
            }`}
          >
            {isCloudActive ? (
              <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Cloud className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-bold text-sm">
                {isCloudActive
                  ? isGuest
                    ? 'Active Mode: Firebase Cloud Sync (Temporary Guest)'
                    : 'Active Mode: Firebase Cloud Realtime Sync'
                  : 'Active Mode: Local Multi-Tab Sync'}
              </div>
              <div className="text-xs opacity-85 mt-0.5">
                {isCloudActive
                  ? isGuest
                    ? 'You are connected with a unique Firebase Guest UID. Multiplayer rooms and session progress sync in real time, though guest progress may be temporary.'
                    : 'Your profile, bankroll, public leaderboard rank, and multiplayer rooms are synchronized in real time via Cloud Firestore.'
                  : 'Sign in with Google, Email & Password, or Play as Guest to unlock cross-device cloud multiplayer rooms and Cloud Firestore sync.'}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-serif font-bold text-amber-300 text-sm uppercase tracking-wide">
              How Multiplayer Works in ROYAL ACE
            </h3>
            <p>
              Create a room and share its 6-character code (for example{' '}
              <code className="bg-slate-800 px-1.5 py-0.5 rounded text-amber-300">ACE777</code>) with
              friends. Signed-in players (Google, Email/Password, or Firebase Guest) sync live across
              devices through Cloud Firestore.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-slate-200 text-xs">
              <Database className="w-4 h-4 text-amber-400" />
              <span>Connected Cloud Backend</span>
            </div>
            <div className="text-xs text-slate-400 space-y-1">
              <div>
                Project:{' '}
                <code className="text-amber-300 font-mono">{FIREBASE_PROJECT_ID}</code>
              </div>
              <div>
                Authentication: <span className="text-slate-200">{authSummary}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-2">
          {(!isCloudActive || isGuest) && (
            <button
              type="button"
              disabled={authLoading}
              onClick={() => {
                soundManager.playButtonClick();
                onOpenAuthModal();
              }}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{isGuest ? 'Sign In / Create Account' : 'Sign In Options'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              soundManager.playButtonClick();
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
};
