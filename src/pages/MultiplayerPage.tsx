import React, { useEffect, useRef, useState } from 'react';
import { ChatMessage, UserProfile } from '../types';
import { soundManager } from '../services/sound';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  CloudGameState,
  CloudMember,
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
  startMultiplayerRound,
  subscribePublicCloudRooms,
  subscribeToFullCloudRoom,
  toggleMemberReady,
} from '../services/cloudMultiplayer';
import { MultiplayerGameTable } from '../components/multiplayer/MultiplayerGameTable';
import {
  AlertCircle,
  ArrowLeft,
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
  const isAuthenticated = Boolean(authReady && user);

  const [activeRoom, setActiveRoom] = useState<CloudRoom | null>(null);
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [gameState, setGameState] = useState<CloudGameState | null>(null);
  const [results, setResults] = useState<CloudRoundResult[]>([]);
  const [roomsList, setRoomsList] = useState<CloudRoom[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  // Create / Join form states
  const [roomCodeInput, setRoomCodeInput] = useState<string>('');
  const [newRoomName, setNewRoomName] = useState<string>('Royal VIP Table');
  const [newRoomGame, setNewRoomGame] = useState<'poker' | 'blackjack'>('blackjack');
  const [newRoomMinBet, setNewRoomMinBet] = useState<number>(50);
  const [newRoomMaxPlayers, setNewRoomMaxPlayers] = useState<number>(4);
  const [newRoomIsPublic, setNewRoomIsPublic] = useState<boolean>(true);

  const [chatInput, setChatInput] = useState<string>('');
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [reconnecting, setReconnecting] = useState<boolean>(false);

  const activeRoomId = activeRoom?.id ?? null;
  const latestCoinsRef = useRef<number>(profile.coins);
  latestCoinsRef.current = profile.coins;

  // Attempt automatic reconnection if user refreshed while seated in an active room
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setActiveRoom(null);
      setMembers([]);
      setGameState(null);
      setResults([]);
      setChatMessages([]);
      return;
    }

    let cancelled = false;
    setReconnecting(true);
    void reconnectSavedCloudRoom(user.uid, profile).then(rejoinedRoom => {
      if (cancelled) return;
      if (rejoinedRoom) {
        setActiveRoom(rejoinedRoom);
        setInfoMessage(`Reconnected to ${rejoinedRoom.name} (${rejoinedRoom.code}).`);
      }
      setReconnecting(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, user?.uid]);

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

  // Subscribe to active room metadata, members, private gameState, results, and chat
  useEffect(() => {
    if (!isAuthenticated || !user || !activeRoomId) return;

    const unsub = subscribeToFullCloudRoom(activeRoomId, {
      onRoom: roomMeta => {
        if (!roomMeta) {
          setActiveRoom(null);
          setMembers([]);
          setGameState(null);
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
      onMembers: nextMembers => {
        setMembers(nextMembers);
        // Detect if current user was kicked by host
        if (nextMembers.length > 0 && !nextMembers.some(m => m.uid === user.uid)) {
          setActiveRoom(null);
          setMembers([]);
          setGameState(null);
          setResults([]);
          setChatMessages([]);
          setErrorMessage('You were removed from the room.');
        }
      },
      onGameState: nextState => {
        setGameState(nextState);
      },
      onResults: nextResults => {
        setResults(nextResults);
      },
      onMessages: nextMessages => {
        setChatMessages(nextMessages);
      },
      onError: () => {
        setErrorMessage('Real-time sync interrupted. Reconnecting automatically...');
      },
    });

    return () => unsub();
  }, [isAuthenticated, user, activeRoomId]);

  // Presence heartbeat every 20 seconds + offline flag on page close / unmount
  useEffect(() => {
    if (!isAuthenticated || !user || !activeRoomId) return;

    void sendPresenceHeartbeat(activeRoomId, user.uid, true, latestCoinsRef.current);
    const interval = window.setInterval(() => {
      void sendPresenceHeartbeat(activeRoomId, user.uid, true, latestCoinsRef.current);
    }, 20_000);

    const handleBeforeUnload = () => {
      void sendPresenceHeartbeat(activeRoomId, user.uid, false);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      void sendPresenceHeartbeat(activeRoomId, user.uid, false);
    };
  }, [isAuthenticated, user, activeRoomId]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsBusy(true);
    try {
      const room = await createCloudRoom(user.uid, profile, {
        name: newRoomName,
        gameId: newRoomGame,
        minBet: newRoomMinBet,
        maxPlayers: newRoomMaxPlayers,
        isPublic: newRoomIsPublic,
      });
      setActiveRoom(room);
      setChatMessages([]);
      setGameState(null);
      setResults([]);
    } catch {
      setErrorMessage('Could not create room. Please check your connection and try again.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleJoinCode = async (code: string) => {
    if (!user || !code.trim()) return;
    soundManager.playButtonClick();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsBusy(true);
    try {
      const res = await joinCloudRoom(user.uid, profile, code);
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
    navigator.clipboard.writeText(activeRoom.code);
    setIsCopied(true);
    soundManager.playButtonClick();
    setTimeout(() => setIsCopied(false), 2000);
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
                  ? 'Real-time Firebase Cloud Firestore tables — play synchronized Blackjack 21 & Texas Hold\'em with live players.'
                  : 'Sign in with Google, Email & Password, or Guest to create or join real-time multiplayer rooms.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {isAuthenticated && (
              <div className="px-3 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" />
                <span>Cloud Live</span>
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

        {/* Auth Gate — Real online multiplayer requires an authenticated Firebase session */}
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
                Create or join real-time rooms across devices with live player presence, strict turn enforcement, synchronized cards, and table chat. No bots or fake tables — only live authenticated players.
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
          /* Lobby Browser: Create Room + Join by Code + Public Rooms */
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Create Room Form */}
            <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-amber-400" />
                <h2 className="font-serif font-bold text-base text-slate-100">Create Multiplayer Room</h2>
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

                <div>
                  <label className="text-xs text-slate-400 uppercase font-semibold">Game Mode</label>
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => setNewRoomGame('blackjack')}
                      className={`py-2 rounded-xl text-xs font-bold transition-all ${
                        newRoomGame === 'blackjack'
                          ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                          : 'bg-[#171a25] border border-slate-800 text-slate-400'
                      }`}
                    >
                      Blackjack 21
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewRoomGame('poker')}
                      className={`py-2 rounded-xl text-xs font-bold transition-all ${
                        newRoomGame === 'poker'
                          ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                          : 'bg-[#171a25] border border-slate-800 text-slate-400'
                      }`}
                    >
                      Texas Hold'em
                    </button>
                  </div>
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
                      <option value={2}>2 Players</option>
                      <option value={3}>3 Players</option>
                      <option value={4}>4 Players</option>
                      <option value={6}>6 Players</option>
                    </select>
                  </div>
                </div>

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

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 text-slate-950 font-serif font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/20 transition-transform active:scale-95 disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {isBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isBusy ? 'Creating...' : 'Create Live Room'}</span>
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
                    onChange={e => setRoomCodeInput(e.target.value.toUpperCase())}
                    className="w-full bg-[#171a25] border border-slate-800 focus:border-amber-500 rounded-xl px-3 py-2.5 text-sm text-slate-100 mt-1 font-mono uppercase tracking-widest text-center outline-none"
                    placeholder="e.g. ACE777"
                    maxLength={6}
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
                  1. Create a Public or Private room and share the 6-character room code with a friend.
                </p>
                <p>
                  2. Both players mark <span className="text-emerald-300 font-semibold">Ready</span>, then the Host starts the live round.
                </p>
                <p>
                  3. Every card draw, bet, fold, and showdown syncs instantly across devices via Cloud Firestore transactions.
                </p>
              </div>
            </div>

            {/* Public Waiting Rooms */}
            <div className="bg-[#12141c] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif font-bold text-base text-slate-100">Open Public Tables</h2>
                <span className="text-xs text-emerald-400 font-mono">{roomsList.length} live</span>
              </div>

              <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                {roomsList.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 italic">
                    No open public rooms right now. Create one to invite friends!
                  </div>
                ) : (
                  roomsList.map(r => {
                    const isFull = r.memberCount >= r.maxPlayers;
                    return (
                      <div
                        key={r.id}
                        className="p-3.5 rounded-xl bg-[#171a25] border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-slate-100 truncate">{r.name}</div>
                          <div className="text-[10px] text-slate-400 uppercase mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-amber-300 font-semibold">
                              {r.gameId === 'blackjack' ? 'Blackjack 21' : "Texas Hold'em"}
                            </span>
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
                      {activeRoom.gameId === 'poker' ? "Texas Hold'em" : 'Blackjack 21'}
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
                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2.5">
                    <span>Min Stake: {activeRoom.minBet} coins</span>
                    <span>·</span>
                    <span>
                      Seats: {members.length}/{activeRoom.maxPlayers}
                    </span>
                    <span>·</span>
                    <span className="text-amber-300 font-semibold">
                      {activeRoom.status === 'in_game' ? 'Live Round Active' : 'Waiting Lobby'}
                    </span>
                  </div>
                </div>

                {/* Room Code + Leave/End Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-2 bg-[#181a25] border border-amber-500/40 rounded-xl px-3 py-1.5">
                    <div className="flex flex-col">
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
                    <span>The current room host appears offline. You can claim host controls to continue the table.</span>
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
                          ? `Share room code ${activeRoom.code} — at least 2 players are required to deal.`
                          : allPlayersReady
                          ? isHost
                            ? 'Everyone is ready! Click Start Game to deal cards.'
                            : 'Everyone is ready! Waiting for the host to start.'
                          : 'Waiting for all seated players to mark Ready.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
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
                              ? 'Deal synchronized multiplayer hand'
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

                  {/* Seated Players Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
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
                {['Good Luck! 🍀', 'Nice Hand! 👏', 'Raise it! 🔥', 'GG! 🏆'].map(emote => (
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
