import React, { useEffect, useRef, useState } from 'react';
import { ChatMessage, UserProfile } from '../types';
import { soundManager } from '../services/sound';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  CloudGameState,
  CloudMember,
  CloudPlayerAction,
  CloudPrivateHand,
  CloudRoom,
  CloudRoundResult,
  HOST_OFFLINE_THRESHOLD_MS,
  claimHostIfOffline,
  createCloudRoom,
  endCloudRoom,
  joinCloudRoom,
  kickMemberFromRoom,
  leaveOrCloseCloudRoom,
  reconnectSavedCloudRoom,
  sendCloudChatMessage,
  sendPresenceHeartbeat,
  setSavedActiveRoomId,
  startMultiplayerRound,
  subscribePublicCloudRooms,
  subscribeToFullCloudRoom,
  toggleMemberReady,
  verifyMemberStillInRoom,
} from '../services/cloudMultiplayer';
import {
  getGameConfig,
  MULTIPLAYER_GAME_CATALOG,
  MultiplayerGameType,
} from '../services/multiplayerGames';
import { MultiplayerGameTable } from '../components/multiplayer/MultiplayerGameTable';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  Cloud,
  Copy,
  Crown,
  Globe,
  Loader2,
  Lock,
  LogIn,
  MessageSquare,
  Play,
  Plus,
  Send,
  Share2,
  ShieldCheck,
  UserMinus,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';

interface MultiplayerPageProps {
  profile: UserProfile;
  onUpdateProfile: () => void;
  onOpenFirebaseGuide: () => void;
  onOpenAuthModal: () => void;
  onBackToLobby: () => void;
}

function getAvatarEmoji(avatar: string): string {
  switch (avatar) {
    case 'crown':
      return '👑';
    case 'lion':
      return '🦁';
    case 'diamond':
      return '💎';
    case 'star':
      return '⭐';
    case 'fire':
      return '🔥';
    default:
      return '♠';
  }
}

export const MultiplayerPage: React.FC<MultiplayerPageProps> = ({
  profile,
  onUpdateProfile,
  onOpenFirebaseGuide,
  onOpenAuthModal,
  onBackToLobby,
}) => {
  const { user, authReady, authLoading } = useFirebase();
  const userUid = user?.uid ?? null;
  const isAuthenticated = Boolean(authReady && userUid);

  const [activeRoom, setActiveRoom] = useState<CloudRoom | null>(null);
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [gameState, setGameState] = useState<CloudGameState | null>(null);
  const [privateHand, setPrivateHand] = useState<CloudPrivateHand | null>(null);
  const [playerActions, setPlayerActions] = useState<Record<string, CloudPlayerAction>>({});
  const [results, setResults] = useState<CloudRoundResult[]>([]);
  const [roomsList, setRoomsList] = useState<CloudRoom[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  // Create / Join form states (supports all 7 games)
  const [roomCodeInput, setRoomCodeInput] = useState<string>('');
  const [newRoomName, setNewRoomName] = useState<string>('Royal VIP Table');
  const [newRoomGame, setNewRoomGame] = useState<MultiplayerGameType>('blackjack');
  const [newRoomMinBet, setNewRoomMinBet] = useState<number>(50);
  const [newRoomMaxPlayers, setNewRoomMaxPlayers] = useState<number>(5);
  const [newRoomTimerSec, setNewRoomTimerSec] = useState<number>(20);
  const [newRoomTotalRounds, setNewRoomTotalRounds] = useState<number>(5);
  const [newRoomIsPublic, setNewRoomIsPublic] = useState<boolean>(true);
  const [showLobbyRules, setShowLobbyRules] = useState<boolean>(false);

  const [chatInput, setChatInput] = useState<string>('');
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isShared, setIsShared] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [reconnecting, setReconnecting] = useState<boolean>(false);

  const activeRoomId = activeRoom?.id ?? null;
  const latestCoinsRef = useRef<number>(profile.coins);
  latestCoinsRef.current = profile.coins;
  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  activeRoomIdRef.current = activeRoomId;
  const hasConfirmedSelfRef = useRef<boolean>(false);
  const kickVerifyInFlightRef = useRef<boolean>(false);
  const joinInFlightRef = useRef<boolean>(false);
  const createInFlightRef = useRef<boolean>(false);

  const selectedGameConfig = getGameConfig(newRoomGame);

  const handleSelectNewGame = (gameId: MultiplayerGameType) => {
    soundManager.playButtonClick();
    const cfg = getGameConfig(gameId);
    setNewRoomGame(gameId);
    setNewRoomMaxPlayers(cfg.defaultMaxPlayers);
    setNewRoomMinBet(cfg.defaultMinBet);
    setNewRoomTimerSec(cfg.defaultBetTimerSec);
    setNewRoomTotalRounds(cfg.defaultTotalRounds);
  };

  // Attempt automatic reconnection if user refreshed while seated in an active room
  useEffect(() => {
    if (!isAuthenticated || !userUid) {
      setActiveRoom(null);
      setMembers([]);
      setGameState(null);
      setPrivateHand(null);
      setPlayerActions({});
      setResults([]);
      setChatMessages([]);
      return;
    }

    let cancelled = false;
    setReconnecting(true);
    void reconnectSavedCloudRoom(userUid, profile).then(rejoinedRoom => {
      if (cancelled) return;
      if (rejoinedRoom && !activeRoomIdRef.current) {
        setActiveRoom(rejoinedRoom);
        setInfoMessage(`Reconnected to ${rejoinedRoom.name} (${rejoinedRoom.code}).`);
      }
      setReconnecting(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, userUid]);

  // Subscribe to public waiting rooms list
  useEffect(() => {
    if (!isAuthenticated) {
      setRoomsList([]);
      return;
    }
    const unsub = subscribePublicCloudRooms(
      rooms => setRoomsList(rooms),
      () => setErrorMessage('Unable to sync public multiplayer rooms right now.')
    );
    return () => unsub();
  }, [isAuthenticated]);

  // Subscribe to active room metadata, members, gameState, privateHand, playerActions, results, and chat
  useEffect(() => {
    if (!isAuthenticated || !userUid || !activeRoomId) return;

    let cancelled = false;
    hasConfirmedSelfRef.current = false;
    kickVerifyInFlightRef.current = false;

    const unsub = subscribeToFullCloudRoom(activeRoomId, {
      currentUid: userUid,
      onRoom: roomMeta => {
        if (cancelled) return;
        if (!roomMeta) {
          setSavedActiveRoomId(userUid, null);
          setActiveRoom(null);
          setMembers([]);
          setGameState(null);
          setPrivateHand(null);
          setPlayerActions({});
          setResults([]);
          setChatMessages([]);
          setInfoMessage('This multiplayer room was closed by the host.');
          return;
        }
        setActiveRoom(prev => {
          if (prev && prev.status === 'waiting' && roomMeta.status === 'in_game') {
            soundManager.playCardDeal();
          }
          return roomMeta;
        });
      },
      onMembers: (nextMembers, meta) => {
        if (cancelled) return;
        setMembers(nextMembers);

        const selfPresent = nextMembers.some(m => m.uid === userUid);
        if (selfPresent) {
          hasConfirmedSelfRef.current = true;
          return;
        }

        // Never kick on cached/initial partial snapshots before server truth is confirmed.
        if (meta.fromCache || !hasConfirmedSelfRef.current || kickVerifyInFlightRef.current) {
          return;
        }

        kickVerifyInFlightRef.current = true;
        void verifyMemberStillInRoom(activeRoomId, userUid).then(status => {
          kickVerifyInFlightRef.current = false;
          if (cancelled || activeRoomIdRef.current !== activeRoomId) return;
          if (status === 'removed') {
            setSavedActiveRoomId(userUid, null);
            setActiveRoom(null);
            setMembers([]);
            setGameState(null);
            setPrivateHand(null);
            setPlayerActions({});
            setResults([]);
            setChatMessages([]);
            setErrorMessage('You were removed from the room by the host.');
          }
        });
      },
      onGameState: nextState => {
        if (!cancelled) setGameState(nextState);
      },
      onPrivateHand: nextHand => {
        if (!cancelled) setPrivateHand(nextHand);
      },
      onPlayerActions: nextActions => {
        if (!cancelled) setPlayerActions(nextActions);
      },
      onResults: nextResults => {
        if (!cancelled) setResults(nextResults);
      },
      onMessages: nextMessages => {
        if (!cancelled) setChatMessages(nextMessages);
      },
      onError: () => {
        if (!cancelled) {
          setErrorMessage('Real-time sync interrupted. Reconnecting automatically...');
        }
      },
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [isAuthenticated, userUid, activeRoomId]);

  // Presence heartbeat every 20 seconds + mobile foreground visibility refresh
  useEffect(() => {
    if (!isAuthenticated || !userUid || !activeRoomId) return;

    void sendPresenceHeartbeat(activeRoomId, userUid, true, latestCoinsRef.current);
    const interval = window.setInterval(() => {
      void sendPresenceHeartbeat(activeRoomId, userUid, true, latestCoinsRef.current);
    }, 20_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void sendPresenceHeartbeat(activeRoomId, userUid, true, latestCoinsRef.current);
      }
    };

    const handleBeforeUnload = () => {
      void sendPresenceHeartbeat(activeRoomId, userUid, false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      void sendPresenceHeartbeat(activeRoomId, userUid, false);
    };
  }, [isAuthenticated, userUid, activeRoomId]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid || createInFlightRef.current) return;
    createInFlightRef.current = true;
    soundManager.playButtonClick();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsBusy(true);
    try {
      const room = await createCloudRoom(userUid, profile, {
        name: newRoomName,
        gameId: newRoomGame,
        minBet: newRoomMinBet,
        maxPlayers: newRoomMaxPlayers,
        isPublic: newRoomIsPublic,
        settings: {
          betTimerSec: newRoomTimerSec,
          totalRounds: newRoomTotalRounds,
        },
      });
      setActiveRoom(room);
      setChatMessages([]);
      setGameState(null);
      setPrivateHand(null);
      setPlayerActions({});
      setResults([]);
    } catch {
      setErrorMessage('Could not create room. Please check your connection and try again.');
    } finally {
      createInFlightRef.current = false;
      setIsBusy(false);
    }
  };

  const handleJoinCode = async (code: string) => {
    if (!userUid || !code.trim() || joinInFlightRef.current) return;
    joinInFlightRef.current = true;
    soundManager.playButtonClick();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsBusy(true);
    try {
      const res = await joinCloudRoom(userUid, profile, code);
      if (res.success && res.room) {
        setActiveRoom(res.room);
        setRoomCodeInput('');
        if (res.reconnected) {
          setInfoMessage(`Reconnected to ${res.room.name}.`);
        }
      } else {
        setErrorMessage(res.error || 'Could not join room.');
      }
    } finally {
      joinInFlightRef.current = false;
      setIsBusy(false);
    }
  };

  const handleToggleReady = async () => {
    if (!activeRoom || !user) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    const myMember = members.find(m => m.uid === user.uid);
    const nextReady = !(myMember?.isReady ?? false);
    try {
      await toggleMemberReady(activeRoom.id, user.uid, nextReady, profile);
    } catch {
      setErrorMessage('Failed to update ready state.');
    }
  };

  const handleStartGame = async () => {
    if (!activeRoom || !user) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    setIsBusy(true);
    try {
      const res = await startMultiplayerRound(activeRoom.id, user.uid);
      if (!res.success && res.error) {
        setErrorMessage(res.error);
      } else {
        soundManager.playCardDeal();
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleKickPlayer = async (targetUid: string) => {
    if (!activeRoom || !user) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    const res = await kickMemberFromRoom(activeRoom.id, user.uid, targetUid);
    if (!res.success && res.error) {
      setErrorMessage(res.error);
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom || !user) return;
    soundManager.playButtonClick();
    const roomIdToLeave = activeRoom.id;
    const uidLeaving = user.uid;
    setErrorMessage(null);
    setInfoMessage(null);
    setActiveRoom(null);
    setMembers([]);
    setGameState(null);
    setPrivateHand(null);
    setPlayerActions({});
    setResults([]);
    setChatMessages([]);
    setIsBusy(true);
    try {
      await leaveOrCloseCloudRoom(roomIdToLeave, uidLeaving);
    } finally {
      setIsBusy(false);
    }
  };

  const handleEndRoom = async () => {
    if (!activeRoom || !user || activeRoom.hostId !== user.uid) return;
    soundManager.playButtonClick();
    const roomIdToClose = activeRoom.id;
    const hostUid = user.uid;
    setErrorMessage(null);
    setInfoMessage('Multiplayer room closed.');
    setActiveRoom(null);
    setMembers([]);
    setGameState(null);
    setPrivateHand(null);
    setPlayerActions({});
    setResults([]);
    setChatMessages([]);
    setIsBusy(true);
    try {
      await endCloudRoom(roomIdToClose, hostUid);
    } finally {
      setIsBusy(false);
    }
  };

  const handleClaimHost = async () => {
    if (!activeRoom || !user) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    const res = await claimHostIfOffline(activeRoom.id, user.uid);
    if (res.success) {
      setInfoMessage('You are now the room host.');
    } else if (res.error) {
      setErrorMessage(res.error);
    }
  };

  const handleCopyCode = () => {
    if (!activeRoom) return;
    void navigator.clipboard.writeText(activeRoom.code);
    setIsCopied(true);
    soundManager.playButtonClick();
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleShareInvite = async () => {
    if (!activeRoom) return;
    soundManager.playButtonClick();
    const cfg = getGameConfig(activeRoom.gameId);
    const text = `Join my ROYAL ACE ${cfg.name} table "${activeRoom.name}"! Room Code: ${activeRoom.code}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `ROYAL ACE — ${cfg.name}`,
          text,
        });
        setIsShared(true);
        setTimeout(() => setIsShared(false), 2000);
        return;
      } catch {
        // User cancelled share sheet or not supported in iframe -> copy invite text
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setIsShared(true);
      setInfoMessage('Invite message & room code copied to clipboard!');
      setTimeout(() => setIsShared(false), 2000);
    } catch {
      handleCopyCode();
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !user || !chatInput.trim()) return;
    const text = chatInput;
    setChatInput('');
    try {
      await sendCloudChatMessage(activeRoom.id, user.uid, profile.username, text);
    } catch {
      setErrorMessage('Failed to send chat message.');
    }
  };

  const handleQuickEmote = async (emoteText: string) => {
    if (!activeRoom || !user) return;
    try {
      await sendCloudChatMessage(activeRoom.id, user.uid, profile.username, emoteText);
    } catch {
      setErrorMessage('Failed to send reaction.');
    }
  };

  const isHost = Boolean(activeRoom && user && activeRoom.hostId === user.uid);
  const myMember = user ? members.find(m => m.uid === user.uid) : undefined;
  const hostMember = activeRoom ? members.find(m => m.uid === activeRoom.hostId) : undefined;
  const isHostOffline = Boolean(
    activeRoom &&
      user &&
      !isHost &&
      (!hostMember ||
        !hostMember.online ||
        Date.now() - hostMember.lastSeen > HOST_OFFLINE_THRESHOLD_MS)
  );
  const allPlayersReady = members.length >= 2 && members.every(m => m.isReady);
  const activeGameConfig = activeRoom ? getGameConfig(activeRoom.gameId) : null;

  const seatOptions = Array.from(
    { length: selectedGameConfig.maxPlayers - selectedGameConfig.minPlayers + 1 },
    (_, i) => selectedGameConfig.minPlayers + i
  );

  return (
    <div className="min-h-screen bg-[#08090d] text-slate-100 pb-20 md:pb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-6">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                soundManager.playButtonClick();
                onBackToLobby();
              }}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline text-xs">Lobby</span>
            </button>
            <div>
              <h1 className="text-2xl sm:text-3xl font-serif font-black text-slate-100 flex items-center gap-2">
                <Users className="w-6 h-6 text-amber-400" />
                <span>Multiplayer Live Lounge</span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                {isAuthenticated
                  ? '7 real-time online multiplayer games synced via Firebase Cloud Firestore — Blackjack, Hold\'em, Teen Patti, Roulette, Dice Arena, Royal Hi-Lo & Horse Racing.'
                  : 'Sign in with Google, Email & Password, or Guest to create or join real-time multiplayer rooms across all 7 games.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {isAuthenticated && (
              <div className="px-3 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" />
                <span>7 Games Live</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                soundManager.playButtonClick();
                onOpenFirebaseGuide();
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Cloud className="w-4 h-4 text-amber-400" />
              <span>Cloud Info</span>
            </button>
          </div>
        </div>

        {/* Alerts */}
        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/45 text-xs text-red-200 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-red-300 hover:text-white text-[11px] font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {infoMessage && (
          <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/35 text-xs text-emerald-200 flex items-center justify-between gap-3">
            <span>{infoMessage}</span>
            <button
              type="button"
              onClick={() => setInfoMessage(null)}
              className="text-emerald-300 hover:text-white text-[11px] font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Auth Gate */}
        {!isAuthenticated ? (
          <div className="bg-[#12141c] border border-amber-500/30 rounded-3xl p-8 sm:p-10 text-center max-w-xl mx-auto space-y-5 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-8 h-8 text-amber-400" />
            </div>
            <div className="space-y-2">
              <h2 className="font-serif font-black text-2xl text-slate-100">
                Sign In to Enter Online Multiplayer
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Play 7 synchronized casino multiplayer games across mobile, tablet, and desktop with private card isolation, live room codes, real-time presence, and table chat.
              </p>
            </div>
            <button
              type="button"
              disabled={authLoading}
              onClick={() => {
                soundManager.playButtonClick();
                onOpenAuthModal();
              }}
              className="px-7 py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase tracking-widest shadow-xl shadow-amber-500/25 inline-flex items-center gap-2 transition-transform active:scale-95 disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              <span>{authLoading ? 'Connecting...' : 'Sign In / Create Account'}</span>
            </button>
          </div>
        ) : reconnecting ? (
          <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-slate-300">
            <Loader2 className="w-7 h-7 text-amber-400 animate-spin" />
            <p className="text-sm font-medium">Reconnecting to your live multiplayer table...</p>
          </div>
        ) : !activeRoom ? (
          /* Lobby Browser: 7-Game Selector + Create Room + Join by Code + Public Tables */
          <div className="space-y-6">
            {/* 7-Game Visual Selector Strip */}
            <div className="bg-[#12141c] border border-amber-500/25 rounded-2xl p-5 shadow-xl space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif font-bold text-base text-slate-100">
                    Choose Online Multiplayer Game (7 Available)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Select any game below to configure seats, stakes, and timers for your room.
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-bold">
                  Selected: {selectedGameConfig.name}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {MULTIPLAYER_GAME_CATALOG.map(game => {
                  const active = newRoomGame === game.id;
                  return (
                    <button
                      key={game.id}
                      type="button"
                      onClick={() => handleSelectNewGame(game.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all space-y-1 ${
                        active
                          ? 'bg-gradient-to-br from-amber-500/20 to-amber-600/10 border-amber-400 shadow-lg shadow-amber-500/15'
                          : 'bg-[#171a25] border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-serif font-bold text-xs ${
                            active ? 'text-amber-300' : 'text-slate-100'
                          }`}
                        >
                          {game.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/50 text-[9px] font-mono font-bold text-emerald-300 shrink-0">
                          {game.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{game.tagline}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Create Room Form */}
              <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plus className="w-5 h-5 text-amber-400" />
                    <h2 className="font-serif font-bold text-base text-slate-100">
                      Create {selectedGameConfig.shortName} Room
                    </h2>
                  </div>
                </div>

                <form onSubmit={handleCreateRoom} className="space-y-4">
                  <div>
                    <label className="text-xs text-slate-400 uppercase font-semibold">Room Name</label>
                    <input
                      type="text"
                      value={newRoomName}
                      onChange={e => setNewRoomName(e.target.value)}
                      maxLength={48}
                      className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2 text-sm text-slate-100 mt-1 outline-none"
                      placeholder="e.g. High Rollers Suite"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 uppercase font-semibold">Min Stake</label>
                      <select
                        value={newRoomMinBet}
                        onChange={e => setNewRoomMinBet(parseInt(e.target.value, 10))}
                        className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-2.5 py-2 text-xs text-slate-100 mt-1 outline-none"
                      >
                        <option value={20}>20 Coins</option>
                        <option value={25}>25 Coins</option>
                        <option value={50}>50 Coins</option>
                        <option value={100}>100 Coins</option>
                        <option value={500}>500 Coins</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-slate-400 uppercase font-semibold">Max Seats</label>
                      <select
                        value={newRoomMaxPlayers}
                        onChange={e => setNewRoomMaxPlayers(parseInt(e.target.value, 10))}
                        className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-2.5 py-2 text-xs text-slate-100 mt-1 outline-none"
                      >
                        {seatOptions.map(n => (
                          <option key={n} value={n}>
                            {n} Players
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(selectedGameConfig.supportsTimer || selectedGameConfig.supportsMultiRound) && (
                    <div className="grid grid-cols-2 gap-3">
                      {selectedGameConfig.supportsTimer && (
                        <div>
                          <label className="text-xs text-slate-400 uppercase font-semibold">
                            Bet Timer
                          </label>
                          <select
                            value={newRoomTimerSec}
                            onChange={e => setNewRoomTimerSec(parseInt(e.target.value, 10))}
                            className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-2.5 py-2 text-xs text-slate-100 mt-1 outline-none"
                          >
                            <option value={15}>15 seconds</option>
                            <option value={20}>20 seconds</option>
                            <option value={25}>25 seconds</option>
                            <option value={30}>30 seconds</option>
                          </select>
                        </div>
                      )}
                      {selectedGameConfig.supportsMultiRound && (
                        <div>
                          <label className="text-xs text-slate-400 uppercase font-semibold">
                            Match Rounds
                          </label>
                          <select
                            value={newRoomTotalRounds}
                            onChange={e => setNewRoomTotalRounds(parseInt(e.target.value, 10))}
                            className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-2.5 py-2 text-xs text-slate-100 mt-1 outline-none"
                          >
                            <option value={3}>3 Rounds</option>
                            <option value={5}>5 Rounds</option>
                            <option value={7}>7 Rounds</option>
                            <option value={10}>10 Rounds</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="text-xs text-slate-400 uppercase font-semibold">Room Visibility</label>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => setNewRoomIsPublic(true)}
                        className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                          newRoomIsPublic
                            ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300'
                            : 'bg-[#171a25] border-slate-800 text-slate-400'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Public</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewRoomIsPublic(false)}
                        className={`py-2 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                          !newRoomIsPublic
                            ? 'bg-amber-950/60 border-amber-500/60 text-amber-300'
                            : 'bg-[#171a25] border-slate-800 text-slate-400'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Private Code</span>
                      </button>
                    </div>
                  </div>

                  {/* Game Rules Preview */}
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-[11px] text-slate-300 space-y-1">
                    <div className="font-bold text-amber-300 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{selectedGameConfig.name} Rules</span>
                    </div>
                    {selectedGameConfig.rulesSummary.map((rule, i) => (
                      <p key={i} className="text-slate-400 leading-snug">
                        • {rule}
                      </p>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 transition-transform active:scale-95 disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isBusy ? 'Creating...' : `Create ${selectedGameConfig.shortName} Room`}</span>
                  </button>
                </form>
              </div>

              {/* Join Room by Code */}
              <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center gap-2">
                  <LogIn className="w-5 h-5 text-amber-400" />
                  <h2 className="font-serif font-bold text-base text-slate-100">Join by Room Code</h2>
                </div>

                <form
                  onSubmit={e => {
                    e.preventDefault();
                    void handleJoinCode(roomCodeInput);
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="text-xs text-slate-400 uppercase font-semibold">
                      Enter 6-Character Invite Code
                    </label>
                    <input
                      type="text"
                      value={roomCodeInput}
                      onChange={e =>
                        setRoomCodeInput(
                          e.target.value
                            .toUpperCase()
                            .replace(/[^A-Z0-9]/g, '')
                            .slice(0, 6)
                        )
                      }
                      className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2.5 text-sm text-slate-100 mt-1 font-mono uppercase tracking-widest text-center outline-none"
                      placeholder="e.g. ACE777"
                      maxLength={6}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isBusy || roomCodeInput.trim().length < 6}
                    className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-bold text-xs uppercase tracking-wider transition-colors disabled:opacity-50"
                  >
                    {isBusy ? 'Joining...' : 'Join Room'}
                  </button>
                </form>

                <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-400 space-y-1.5 leading-relaxed">
                  <span className="font-semibold text-slate-200 block">How Live Tables Work:</span>
                  <p>
                    1. Pick any of the 7 games above, create a Public or Private room, and share the 6-character code.
                  </p>
                  <p>
                    2. All seated players tap <span className="text-emerald-300 font-semibold">Mark Ready</span>, then the Host starts the live round.
                  </p>
                  <p>
                    3. Private hole/Teen Patti cards stay isolated per player while shared spins, dice rolls, cards, and races stay synced across every device.
                  </p>
                </div>
              </div>

              {/* Public Waiting Rooms */}
              <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif font-bold text-base text-slate-100">Open Public Tables</h2>
                  <span className="text-xs text-emerald-400 font-mono">{roomsList.length} live</span>
                </div>

                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {roomsList.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 italic">
                      No open public rooms right now. Create one to invite friends!
                    </div>
                  ) : (
                    roomsList.map(r => {
                      const isFull = r.memberCount >= r.maxPlayers;
                      const cfg = getGameConfig(r.gameId);
                      return (
                        <div
                          key={r.id}
                          className="p-3.5 rounded-xl bg-[#171a25] border border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-slate-100 truncate">{r.name}</div>
                            <div className="text-[10px] text-slate-400 uppercase mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-amber-300 font-semibold">{cfg.name}</span>
                              <span>·</span>
                              <span>{r.minBet} coins</span>
                              <span>·</span>
                              <span>
                                {r.memberCount}/{r.maxPlayers} seated
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isBusy || isFull}
                            onClick={() => void handleJoinCode(r.code)}
                            className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold text-xs disabled:opacity-40 shrink-0"
                          >
                            {isFull ? 'Full' : 'Join'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Active Room View (Waiting Lobby OR Live Game Table + Chat Sidebar) */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left 2 Columns: Room Banner + Lobby or Active Synchronized Table */}
            <div className="lg:col-span-2 space-y-5">
              {/* Room Header Banner */}
              <div className="bg-[#12141c] border border-amber-500/30 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-serif font-black text-xl text-slate-100">{activeRoom.name}</h2>
                    <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[10px] font-bold uppercase">
                      {activeGameConfig?.name || activeRoom.gameId}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-semibold uppercase flex items-center gap-1">
                      {activeRoom.isPublic ? (
                        <>
                          <Globe className="w-3 h-3 text-emerald-400" /> Public
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3 text-amber-400" /> Private
                        </>
                      )}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                    <span>Min Stake: {activeRoom.minBet} coins</span>
                    <span>·</span>
                    <span>
                      Seats: {members.length}/{activeRoom.maxPlayers}
                    </span>
                    {activeGameConfig?.supportsTimer && activeRoom.settings?.betTimerSec && (
                      <>
                        <span>·</span>
                        <span>Timer: {activeRoom.settings.betTimerSec}s</span>
                      </>
                    )}
                    {activeGameConfig?.supportsMultiRound && activeRoom.settings?.totalRounds && (
                      <>
                        <span>·</span>
                        <span>{activeRoom.settings.totalRounds} Rounds</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="text-amber-300 font-semibold">
                      {activeRoom.status === 'in_game' ? 'Live Round Active' : 'Waiting Lobby'}
                    </span>
                  </div>
                </div>

                {/* Room Code + Share + Leave/End Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-[#181a25] border border-amber-500/40 rounded-xl px-3 py-1.5">
                    <div className="flex flex-col mr-1">
                      <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold">
                        Room Code
                      </span>
                      <span className="font-mono font-black text-amber-400 text-sm tracking-widest">
                        {activeRoom.code}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      title="Copy Invite Code"
                    >
                      {isCopied ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareInvite()}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300"
                      title="Share Invite"
                    >
                      {isShared ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {isHost && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleEndRoom()}
                      className="px-3 py-2 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-700/70 text-red-200 text-xs font-semibold flex items-center gap-1"
                      title="Close room for all players"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>End Room</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleLeaveRoom()}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold"
                  >
                    Leave
                  </button>
                </div>
              </div>

              {/* Offline Host Recovery Banner */}
              {isHostOffline && (
                <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/45 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
                  <div className="flex items-center gap-2">
                    <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      The current room host appears offline. You can claim host controls to continue the table.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleClaimHost()}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
                  >
                    Claim Host
                  </button>
                </div>
              )}

              {/* Live Game Table OR Waiting Lobby */}
              {activeRoom.status === 'in_game' && gameState && user ? (
                <MultiplayerGameTable
                  room={activeRoom}
                  members={members}
                  gameState={gameState}
                  privateHand={privateHand}
                  playerActions={playerActions}
                  results={results}
                  currentUid={user.uid}
                  onUpdateProfile={onUpdateProfile}
                  onActionError={setErrorMessage}
                />
              ) : (
                <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-serif font-bold text-base text-slate-100">
                        Waiting Lobby ({members.length} / {activeRoom.maxPlayers} Players)
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {members.length < 2
                          ? `Share room code ${activeRoom.code} — at least 2 players are required to start ${activeGameConfig?.name || 'the game'}.`
                          : allPlayersReady
                          ? isHost
                            ? 'Everyone is ready! Click Start Game to launch the live round.'
                            : 'Everyone is ready! Waiting for the host to start.'
                          : 'Waiting for all seated players to mark Ready.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowLobbyRules(prev => !prev)}
                        className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-amber-300 text-xs font-semibold flex items-center gap-1"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Rules</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleReady()}
                        className={`px-4 py-2 rounded-xl font-bold text-xs uppercase transition-all ${
                          myMember?.isReady
                            ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                            : 'bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700'
                        }`}
                      >
                        {myMember?.isReady ? 'Ready ✓' : 'Mark Ready'}
                      </button>

                      {isHost && (
                        <button
                          type="button"
                          disabled={isBusy || !allPlayersReady}
                          onClick={() => void handleStartGame()}
                          className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase shadow-md shadow-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
                          title={
                            allPlayersReady
                              ? `Launch synchronized ${activeGameConfig?.name}`
                              : 'Requires at least 2 players and all players marked Ready'
                          }
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          <span>Start Game</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {showLobbyRules && activeGameConfig && (
                    <div className="p-3.5 rounded-xl bg-slate-900/90 border border-amber-500/30 text-xs text-slate-300 space-y-1">
                      <div className="font-bold text-amber-300">{activeGameConfig.name} — Quick Rules</div>
                      {activeGameConfig.rulesSummary.map((rule, i) => (
                        <p key={i} className="text-slate-400">
                          • {rule}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Seated Players Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {members.map(m => {
                      const isMe = user && m.uid === user.uid;
                      return (
                        <div
                          key={m.uid}
                          className={`p-4 rounded-xl border flex flex-col items-center justify-center text-center space-y-1.5 relative ${
                            m.isReady
                              ? 'bg-emerald-950/20 border-emerald-500/40'
                              : 'bg-[#161824] border-slate-800'
                          }`}
                        >
                          {isHost && !isMe && (
                            <button
                              type="button"
                              onClick={() => void handleKickPlayer(m.uid)}
                              className="absolute top-2 right-2 p-1 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-950/40 transition-colors"
                              title={`Remove ${m.name}`}
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <div className="relative">
                            <div className="w-12 h-12 rounded-full bg-slate-900 border border-amber-400/50 flex items-center justify-center text-xl">
                              {getAvatarEmoji(m.avatar)}
                            </div>
                            {m.isHost && (
                              <div
                                className="absolute -top-1 -right-1 p-0.5 rounded-full bg-amber-400 text-slate-950"
                                title="Room Host"
                              >
                                <Crown className="w-3 h-3" />
                              </div>
                            )}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#161824] ${
                                m.online ? 'bg-emerald-400' : 'bg-slate-500'
                              }`}
                              title={m.online ? 'Online' : 'Offline'}
                            />
                          </div>

                          <div className="font-semibold text-xs text-slate-100 truncate max-w-full">
                            {m.name} {isMe ? '(You)' : ''}
                          </div>

                          <div className="text-[10px] text-amber-400 font-mono">
                            {m.chips.toLocaleString()} chips
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[9px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${
                                m.isReady
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {m.isReady ? 'Ready' : 'Not Ready'}
                            </span>
                            <span
                              className={`text-[9px] font-semibold uppercase ${
                                m.online ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              {m.online ? 'Online' : 'Away'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Live Synchronized Table Chat */}
            <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-5 shadow-xl flex flex-col justify-between h-[480px]">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-amber-400" />
                  <h3 className="font-serif font-bold text-sm text-slate-100">Live Table Chat</h3>
                </div>
                <span className="text-[10px] font-mono text-emerald-400">
                  {members.filter(m => m.online).length} online
                </span>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 py-2.5 pr-1 text-xs">
                {chatMessages.length === 0 ? (
                  <div className="text-slate-500 italic text-center py-10">
                    Table chat is live. Send a greeting to seated players!
                  </div>
                ) : (
                  chatMessages.map(msg => (
                    <div
                      key={msg.id}
                      className={`p-2.5 rounded-xl ${
                        user && msg.senderId === user.uid
                          ? 'bg-amber-500/10 border border-amber-500/30 text-slate-100 ml-4'
                          : 'bg-[#181a26] border border-slate-800 text-slate-200 mr-4'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-amber-400/90 mb-0.5">
                        {msg.senderName}
                      </div>
                      <div className="break-words">{msg.text}</div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5 py-2 overflow-x-auto border-t border-slate-800">
                {['Good Luck! 🍀', 'Nice Hand! 👏', 'All In! 🔥', 'GG! 🏆'].map(emote => (
                  <button
                    key={emote}
                    type="button"
                    onClick={() => void handleQuickEmote(emote)}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] whitespace-nowrap font-medium"
                  >
                    {emote}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendChat} className="flex items-center gap-1.5 pt-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  maxLength={200}
                  placeholder="Chat with table..."
                  className="flex-1 bg-[#171a25] border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-500"
                />
                <button
                  type="submit"
                  className="p-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
