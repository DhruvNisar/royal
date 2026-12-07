import React from 'react';
import { X, Server, Database, CheckCircle, LogIn, Cloud } from 'lucide-react';
import { soundManager } from '../../services/sound';
import { useFirebase } from '../../contexts/FirebaseContext';
import { FIREBASE_PROJECT_ID } from '../../firebase';

interface FirebaseSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FirebaseSetupModal: React.FC<FirebaseSetupModalProps> = ({ isOpen, onClose }) => {
  const { user, authLoading, signInWithGoogle } = useFirebase();

  if (!isOpen) return null;

  const isCloudActive = Boolean(user && user.emailVerified);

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
                  ? 'Active Mode: Firebase Cloud Realtime Sync'
                  : 'Active Mode: Local Multi-Tab Sync (Guest)'}
              </div>
              <div className="text-xs opacity-85 mt-0.5">
                {isCloudActive
                  ? 'Your profile, bankroll, public leaderboard rank, and multiplayer rooms are synchronized in real time via Cloud Firestore.'
                  : 'Sign in with Google to unlock cross-device cloud multiplayer rooms, live global leaderboard rankings, and automatic bankroll cloud backup.'}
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
              friends. Signed-in players sync live across any device through Cloud Firestore; guest
              sessions continue to work across tabs on the same browser.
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
                Authentication:{' '}
                <span className="text-slate-200">
                  {isCloudActive ? `Signed in as ${user?.email || user?.displayName}` : 'Not signed in (Guest)'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-2">
          {!isCloudActive && (
            <button
              type="button"
              disabled={authLoading}
              onClick={() => {
                soundManager.playButtonClick();
                void signInWithGoogle();
              }}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 font-bold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{authLoading ? 'Signing In...' : 'Sign in with Google'}</span>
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
