import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Card, ChatMessage, UserProfile } from '../types';
import {
  sanitizeAvatar,
  sanitizeRoomCode,
  sanitizeRoomName,
  sanitizeUsername,
} from './cloudSync';
import {
  getGameConfig,
  isValidMultiplayerGameType,
  MultiplayerGameType,
} from './multiplayerGames';
import {
  advanceDiceArenaStep,
  advanceHiLoStep,
  buildInitialRoundTransaction,
  finalizePokerShowdown,
  finalizeTeenPattiResolution,
  performBlackjackAction,
  performPokerAction,
  performTeenPattiAction,
  resolveDiceArenaStep,
  resolveHiLoStep,
  resolveHorseRace,
  resolveRouletteSpin,
  submitPlayerAction,
} from './cloudMultiplayerEngines';

export type { MultiplayerGameType };
export {
  advanceDiceArenaStep,
  advanceHiLoStep,
  finalizePokerShowdown,
  finalizeTeenPattiResolution,
  performBlackjackAction,
  performPokerAction,
  performTeenPattiAction,
  resolveDiceArenaStep,
  resolveHiLoStep,
  resolveHorseRace,
  resolveRouletteSpin,
  submitPlayerAction,
};

export type CloudRoomStatus = 'waiting' | 'in_game' | 'finished' | 'closed';
export type GamePhase = 'playing' | 'round_over' | 'aborted';
export type GameStage =
  | 'player_turns'
  | 'dealer_turn'
  | 'preflop'
  | 'flop'
  | 'turn'
  | 'river'
  | 'betting'
  | 'spinning'
  | 'rolling'
  | 'revealing'
  | 'racing'
  | 'sideshow'
  | 'showdown';

export interface CloudRoomSettings {
  betTimerSec?: number;
  totalRounds?: number;
}

export interface CloudRoom {
  id: string;
  code: string;
  name: string;
  gameId: MultiplayerGameType;
  hostId: string;
  minBet: number;
  maxPlayers: number;
  status: CloudRoomStatus;
  isPublic: boolean;
  memberCount: number;
  roundNumber: number;
  settings?: CloudRoomSettings;
  createdAt: number;
  updatedAt: number;
}

export interface CloudMember {
  uid: string;
  roomId: string;
  name: string;
  avatar: string;
  chips: number;
  isHost: boolean;
  isReady: boolean;
  online: boolean;
  lastSeen: number;
  joinedAt: number;
}

export interface CloudGameSeat {
  uid: string;
  name: string;
  avatar: string;
  cards: Card[];
  splitCards?: Card[];
  splitBet?: number;
  splitStatus?: 'playing' | 'stood' | 'busted' | 'blackjack';
  activeHandIndex?: 0 | 1;
  chipsRemaining?: number;
  isSeen?: boolean;
  streak?: number;
  bestStreak?: number;
  bet: number;
  streetBet: number;
  status: 'playing' | 'stood' | 'busted' | 'blackjack' | 'folded' | 'all_in';
  hasActed: boolean;
  score: number;
  handRank: string;
  outcome: 'pending' | 'win' | 'lose' | 'push' | 'blackjack';
  payout: number;
  netDelta: number;
}

export interface CloudGameState {
  roomId: string;
  gameId: MultiplayerGameType;
  roundId: string;
  roundNumber: number;
  phase: GamePhase;
  stage: GameStage;
  minBet: number;
  pot: number;
  currentBet: number;
  currentTurnUid: string;
  turnOrder: string[];
  deck: Card[];
  dealerCards: Card[];
  communityCards: Card[];
  seats: Record<string, CloudGameSeat>;
  winnerUids: string[];
  lastAction: string;
  payload?: Record<string, unknown>;
  updatedAt: number;
}

export interface CloudPrivateHand {
  roomId: string;
  uid: string;
  roundId: string;
  cards: Card[];
  updatedAt: number;
}

export interface CloudPlayerAction {
  roomId: string;
  uid: string;
  roundId: string;
  gameId: MultiplayerGameType;
  actionType: 'roulette_bets' | 'dice_pick' | 'hilo_pick' | 'horse_pick' | 'teen_patti_seen';
  locked: boolean;
  totalBet: number;
  payload: Record<string, unknown>;
  updatedAt: number;
}

export interface CloudRoundResult {
  id: string;
  roomId: string;
  roundId: string;
  roundNumber: number;
  gameId: MultiplayerGameType;
  summary: string;
  pot: number;
  winnerNames: string[];
  createdAt: number;
}

const ROOM_EXPIRY_MS = 2 * 60 * 60 * 1000;
export const HOST_OFFLINE_THRESHOLD_MS = 45_000;

function clampInt(value: number | undefined, min: number, max: number): number {
  const n = Math.round(Number.isFinite(value) ? (value as number) : min);
  return Math.max(min, Math.min(max, n));
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function parseTimestampMs(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return fallback;
}

function parseGameId(raw: unknown): MultiplayerGameType {
  return isValidMultiplayerGameType(raw) ? raw : 'blackjack';
}

function parseRoomDoc(id: string, data: Record<string, unknown>): CloudRoom {
  const rawStatus = String(data.status || 'waiting');
  const status: CloudRoomStatus =
    rawStatus === 'in_game' || rawStatus === 'finished' || rawStatus === 'closed'
      ? rawStatus
      : 'waiting';
  const rawSettings = data.settings as Record<string, unknown> | undefined;
  const settings: CloudRoomSettings | undefined =
    rawSettings && typeof rawSettings === 'object'
      ? {
          ...(typeof rawSettings.betTimerSec === 'number'
            ? { betTimerSec: clampInt(rawSettings.betTimerSec, 10, 60) }
            : {}),
          ...(typeof rawSettings.totalRounds === 'number'
            ? { totalRounds: clampInt(rawSettings.totalRounds, 1, 15) }
            : {}),
        }
      : undefined;

  return {
    id,
    code: String(data.code || ''),
    name: sanitizeRoomName(typeof data.name === 'string' ? data.name : undefined),
    gameId: parseGameId(data.gameId),
    hostId: String(data.hostId || ''),
    minBet: clampInt(typeof data.minBet === 'number' ? data.minBet : 50, 10, 10000),
    maxPlayers: clampInt(typeof data.maxPlayers === 'number' ? data.maxPlayers : 6, 2, 8),
    status,
    isPublic: Boolean(data.isPublic),
    memberCount: clampInt(typeof data.memberCount === 'number' ? data.memberCount : 1, 0, 8),
    roundNumber: clampInt(typeof data.roundNumber === 'number' ? data.roundNumber : 0, 0, 10000),
    ...(settings ? { settings } : {}),
    createdAt: parseTimestampMs(data.createdAt),
    updatedAt: parseTimestampMs(data.updatedAt),
  };
}

function parseMemberDoc(id: string, data: Record<string, unknown>): CloudMember {
  const joinedAt = parseTimestampMs(data.joinedAt);
  return {
    uid: String(data.uid || id),
    roomId: String(data.roomId || ''),
    name: sanitizeUsername(typeof data.name === 'string' ? data.name : undefined),
    avatar: sanitizeAvatar(typeof data.avatar === 'string' ? data.avatar : undefined),
    chips: clampInt(typeof data.chips === 'number' ? data.chips : 0, 0, 100000000),
    isHost: Boolean(data.isHost),
    isReady: Boolean(data.isReady),
    online: data.online !== false,
    lastSeen: parseTimestampMs(data.lastSeen, joinedAt),
    joinedAt,
  };
}

export function getSavedActiveRoomId(uid: string): string | null {
  try {
    return localStorage.getItem(`royal_ace_active_room_${uid}`);
  } catch {
    return null;
  }
}

export function setSavedActiveRoomId(uid: string, roomId: string | null): void {
  try {
    const key = `royal_ace_active_room_${uid}`;
    if (roomId) {
      localStorage.setItem(key, roomId);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function subscribePublicCloudRooms(
  onRooms: (rooms: CloudRoom[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms'),
    where('isPublic', '==', true),
    where('status', '==', 'waiting'),
    limit(25)
  );

  return onSnapshot(
    q,
    snapshot => {
      const now = Date.now();
      const rooms: CloudRoom[] = snapshot.docs
        .map(d => parseRoomDoc(d.id, d.data() as Record<string, unknown>))
        .filter(r => r.memberCount > 0 && now - r.createdAt < ROOM_EXPIRY_MS);
      rooms.sort((a, b) => b.createdAt - a.createdAt);
      onRooms(rooms);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'rooms');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createCloudRoom(
  uid: string,
  profile: UserProfile,
  options: {
    name: string;
    gameId: MultiplayerGameType;
    minBet: number;
    maxPlayers?: number;
    isPublic?: boolean;
    settings?: CloudRoomSettings;
  }
): Promise<CloudRoom> {
  const cfg = getGameConfig(options.gameId);
  const code = generateRoomCode();
  const roomId = `room_${code}`;
  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);

  const safeName = sanitizeRoomName(options.name);
  const safeMinBet = clampInt(options.minBet, 10, 10000);
  const safeMaxPlayers = clampInt(
    options.maxPlayers ?? cfg.defaultMaxPlayers,
    cfg.minPlayers,
    cfg.maxPlayers
  );
  const isPublic = options.isPublic !== false;
  const safeUsername = sanitizeUsername(profile.username);
  const safeAvatar = sanitizeAvatar(profile.avatar);
  const safeChips = clampInt(profile.coins, 0, 100000000);

  const cleanSettings: CloudRoomSettings = {};
  if (cfg.supportsTimer) {
    cleanSettings.betTimerSec = clampInt(
      options.settings?.betTimerSec ?? cfg.defaultBetTimerSec,
      10,
      60
    );
  }
  if (cfg.supportsMultiRound) {
    cleanSettings.totalRounds = clampInt(
      options.settings?.totalRounds ?? cfg.defaultTotalRounds,
      1,
      10
    );
  }
  const hasSettings = Object.keys(cleanSettings).length > 0;

  const batch = writeBatch(db);
  batch.set(roomRef, {
    roomId,
    code,
    name: safeName,
    gameId: options.gameId,
    hostId: uid,
    minBet: safeMinBet,
    maxPlayers: safeMaxPlayers,
    status: 'waiting',
    isPublic,
    memberCount: 1,
    roundNumber: 0,
    ...(hasSettings ? { settings: cleanSettings } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    uid,
    roomId,
    name: safeUsername,
    avatar: safeAvatar,
    chips: safeChips,
    isHost: true,
    isReady: true,
    online: true,
    lastSeen: serverTimestamp(),
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }

  setSavedActiveRoomId(uid, roomId);
  const now = Date.now();
  return {
    id: roomId,
    code,
    name: safeName,
    gameId: options.gameId,
    hostId: uid,
    minBet: safeMinBet,
    maxPlayers: safeMaxPlayers,
    status: 'waiting',
    isPublic,
    memberCount: 1,
    roundNumber: 0,
    ...(hasSettings ? { settings: cleanSettings } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export async function joinCloudRoom(
  uid: string,
  profile: UserProfile,
  rawCode: string
): Promise<{ success: boolean; room?: CloudRoom; reconnected?: boolean; error?: string }> {
  const code = sanitizeRoomCode(rawCode);
  if (code.length !== 6) {
    return { success: false, error: 'Please enter a valid 6-character room code.' };
  }

  const roomId = `room_${code}`;
  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);

  const safeUsername = sanitizeUsername(profile.username);
  const safeAvatar = sanitizeAvatar(profile.avatar);
  const safeChips = clampInt(profile.coins, 0, 100000000);

  try {
    const result = await runTransaction(db, async tx => {
      const roomSnap = await tx.get(roomRef);
      if (!roomSnap.exists()) {
        return {
          success: false as const,
          error: 'Room code not found. Double-check the 6-character code.',
        };
      }

      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
      if (room.status === 'closed') {
        return {
          success: false as const,
          error: 'This room has already been closed by the host.',
        };
      }

      const memberSnap = await tx.get(memberRef);

      if (memberSnap.exists()) {
        tx.update(memberRef, {
          name: safeUsername,
          avatar: safeAvatar,
          chips: safeChips,
          online: true,
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          success: true as const,
          room,
          reconnected: true,
        };
      }

      if (room.status !== 'waiting') {
        return {
          success: false as const,
          error: 'This game round has already started. Wait for the host to return to the lobby.',
        };
      }

      const latestServerActivityMs = Math.max(room.createdAt, room.updatedAt);
      const ROOM_JOIN_EXPIRY_MS = 24 * 60 * 60 * 1000;
      if (Date.now() - latestServerActivityMs > ROOM_JOIN_EXPIRY_MS && room.memberCount <= 1) {
        return {
          success: false as const,
          error: 'This waiting room has expired. Create a new room to play.',
        };
      }

      if (room.memberCount >= room.maxPlayers) {
        return {
          success: false as const,
          error: `This table is full (${room.maxPlayers}/${room.maxPlayers} players seated).`,
        };
      }

      tx.set(memberRef, {
        uid,
        roomId,
        name: safeUsername,
        avatar: safeAvatar,
        chips: safeChips,
        isHost: false,
        isReady: false,
        online: true,
        lastSeen: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(roomRef, {
        memberCount: room.memberCount + 1,
        updatedAt: serverTimestamp(),
      });

      return {
        success: true as const,
        room: { ...room, memberCount: room.memberCount + 1 },
        reconnected: false,
      };
    });

    if (result.success && result.room) {
      setSavedActiveRoomId(uid, result.room.id);
    }
    return result;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
    } catch {
      return {
        success: false,
        error: 'Unable to join room right now. It may be full, closed, or already started.',
      };
    }
  }
}

export async function verifyMemberStillInRoom(
  roomId: string,
  uid: string
): Promise<'member' | 'removed' | 'error'> {
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  try {
    const snap = await getDocFromServer(memberRef);
    return snap.exists() ? 'member' : 'removed';
  } catch {
    return 'error';
  }
}

export async function reconnectSavedCloudRoom(
  uid: string,
  profile: UserProfile
): Promise<CloudRoom | null> {
  const savedRoomId = getSavedActiveRoomId(uid);
  if (!savedRoomId || !savedRoomId.startsWith('room_')) return null;

  const code = savedRoomId.replace(/^room_/, '');
  const roomRef = doc(db, 'rooms', savedRoomId);
  const memberRef = doc(db, 'rooms', savedRoomId, 'members', uid);

  try {
    const [roomSnap, memberSnap] = await Promise.all([
      getDocFromServer(roomRef).catch(() => getDoc(roomRef)),
      getDocFromServer(memberRef).catch(() => getDoc(memberRef)),
    ]);
    if (!roomSnap.exists() || !memberSnap.exists()) {
      setSavedActiveRoomId(uid, null);
      return null;
    }
    const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
    if (room.status === 'closed') {
      setSavedActiveRoomId(uid, null);
      return null;
    }
    const rejoined = await joinCloudRoom(uid, profile, code);
    if (rejoined.success && rejoined.room) {
      return rejoined.room;
    }
    setSavedActiveRoomId(uid, null);
    return null;
  } catch {
    return null;
  }
}

export function subscribeToFullCloudRoom(
  roomId: string,
  callbacks: {
    currentUid?: string;
    onRoom: (room: CloudRoom | null) => void;
    onMembers: (members: CloudMember[], meta: { fromCache: boolean }) => void;
    onGameState: (state: CloudGameState | null) => void;
    onPrivateHand?: (hand: CloudPrivateHand | null) => void;
    onPlayerActions?: (actions: Record<string, CloudPlayerAction>) => void;
    onResults: (results: CloudRoundResult[]) => void;
    onMessages: (messages: ChatMessage[]) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const unsubRoom = onSnapshot(
    doc(db, 'rooms', roomId),
    snap => {
      if (!snap.exists()) {
        if (snap.metadata.fromCache) return;
        callbacks.onRoom(null);
        return;
      }
      const room = parseRoomDoc(snap.id, snap.data() as Record<string, unknown>);
      if (room.status === 'closed') {
        callbacks.onRoom(null);
        return;
      }
      callbacks.onRoom(room);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.GET, `rooms/${roomId}`);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const membersQuery = query(
    collection(db, 'rooms', roomId, 'members'),
    where('roomId', '==', roomId),
    limit(10)
  );
  const unsubMembers = onSnapshot(
    membersQuery,
    snap => {
      const members = snap.docs.map(d => parseMemberDoc(d.id, d.data() as Record<string, unknown>));
      members.sort((a, b) => (a.isHost === b.isHost ? a.joinedAt - b.joinedAt : a.isHost ? -1 : 1));
      callbacks.onMembers(members, { fromCache: snap.metadata.fromCache });
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/members`);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const unsubGameState = onSnapshot(
    doc(db, 'rooms', roomId, 'gameState', 'current'),
    snap => {
      if (!snap.exists()) {
        callbacks.onGameState(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      callbacks.onGameState({
        roomId: String(d.roomId || roomId),
        gameId: parseGameId(d.gameId),
        roundId: String(d.roundId || ''),
        roundNumber: clampInt(typeof d.roundNumber === 'number' ? d.roundNumber : 1, 1, 10000),
        phase: (d.phase as GamePhase) || 'playing',
        stage: (d.stage as GameStage) || 'player_turns',
        minBet: clampInt(typeof d.minBet === 'number' ? d.minBet : 50, 10, 10000),
        pot: clampInt(typeof d.pot === 'number' ? d.pot : 0, 0, 10000000),
        currentBet: clampInt(typeof d.currentBet === 'number' ? d.currentBet : 0, 0, 1000000),
        currentTurnUid: String(d.currentTurnUid || ''),
        turnOrder: Array.isArray(d.turnOrder) ? (d.turnOrder as string[]) : [],
        deck: Array.isArray(d.deck) ? (d.deck as Card[]) : [],
        dealerCards: Array.isArray(d.dealerCards) ? (d.dealerCards as Card[]) : [],
        communityCards: Array.isArray(d.communityCards) ? (d.communityCards as Card[]) : [],
        seats: (d.seats as Record<string, CloudGameSeat>) || {},
        winnerUids: Array.isArray(d.winnerUids) ? (d.winnerUids as string[]) : [],
        lastAction: String(d.lastAction || ''),
        payload:
          d.payload && typeof d.payload === 'object'
            ? (d.payload as Record<string, unknown>)
            : undefined,
        updatedAt: parseTimestampMs(d.updatedAt),
      });
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.GET, `rooms/${roomId}/gameState/current`);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  // Owner-only private hand subscription (hole cards for Poker / 3 cards for Teen Patti)
  let unsubPrivateHand: Unsubscribe = () => {};
  if (callbacks.currentUid && callbacks.onPrivateHand) {
    const uid = callbacks.currentUid;
    unsubPrivateHand = onSnapshot(
      doc(db, 'rooms', roomId, 'privateHands', uid),
      snap => {
        if (!snap.exists()) {
          callbacks.onPrivateHand?.(null);
          return;
        }
        const d = snap.data() as Record<string, unknown>;
        callbacks.onPrivateHand?.({
          roomId: String(d.roomId || roomId),
          uid: String(d.uid || uid),
          roundId: String(d.roundId || ''),
          cards: Array.isArray(d.cards) ? (d.cards as Card[]) : [],
          updatedAt: parseTimestampMs(d.updatedAt),
        });
      },
      () => {
        // Private hand doc does not exist until first round is dealt
        callbacks.onPrivateHand?.(null);
      }
    );
  }

  // Simultaneous player submissions (Roulette bets, Dice picks, Hi-Lo picks, Horse picks, Teen Patti Seen)
  let unsubActions: Unsubscribe = () => {};
  if (callbacks.onPlayerActions) {
    const actionsQuery = query(
      collection(db, 'rooms', roomId, 'actions'),
      where('roomId', '==', roomId),
      limit(10)
    );
    unsubActions = onSnapshot(
      actionsQuery,
      snap => {
        const map: Record<string, CloudPlayerAction> = {};
        snap.docs.forEach(docSnap => {
          const d = docSnap.data() as Record<string, unknown>;
          map[docSnap.id] = {
            roomId: String(d.roomId || roomId),
            uid: String(d.uid || docSnap.id),
            roundId: String(d.roundId || ''),
            gameId: parseGameId(d.gameId),
            actionType: (d.actionType as CloudPlayerAction['actionType']) || 'dice_pick',
            locked: Boolean(d.locked),
            totalBet: clampInt(typeof d.totalBet === 'number' ? d.totalBet : 0, 0, 1000000),
            payload:
              d.payload && typeof d.payload === 'object'
                ? (d.payload as Record<string, unknown>)
                : {},
            updatedAt: parseTimestampMs(d.updatedAt),
          };
        });
        callbacks.onPlayerActions?.(map);
      },
      () => {
        callbacks.onPlayerActions?.({});
      }
    );
  }

  const resultsQuery = query(
    collection(db, 'rooms', roomId, 'results'),
    where('roomId', '==', roomId),
    limit(15)
  );
  const unsubResults = onSnapshot(
    resultsQuery,
    snap => {
      const results: CloudRoundResult[] = snap.docs.map(d => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          roomId: String(data.roomId || roomId),
          roundId: String(data.roundId || d.id),
          roundNumber: clampInt(typeof data.roundNumber === 'number' ? data.roundNumber : 1, 1, 10000),
          gameId: parseGameId(data.gameId),
          summary: String(data.summary || ''),
          pot: clampInt(typeof data.pot === 'number' ? data.pot : 0, 0, 10000000),
          winnerNames: Array.isArray(data.winnerNames) ? (data.winnerNames as string[]) : [],
          createdAt: parseTimestampMs(data.createdAt),
        };
      });
      results.sort((a, b) => b.roundNumber - a.roundNumber);
      callbacks.onResults(results);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/results`);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  const messagesQuery = query(
    collection(db, 'rooms', roomId, 'messages'),
    where('roomId', '==', roomId),
    limit(50)
  );
  const unsubMessages = onSnapshot(
    messagesQuery,
    snap => {
      const messages: ChatMessage[] = snap.docs.map(d => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          senderId: String(data.senderId || ''),
          senderName: sanitizeUsername(typeof data.senderName === 'string' ? data.senderName : undefined),
          text: String(data.text || ''),
          timestamp: parseTimestampMs(data.createdAt),
        };
      });
      messages.sort((a, b) => a.timestamp - b.timestamp);
      callbacks.onMessages(messages);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, `rooms/${roomId}/messages`);
      } catch (wrapped) {
        callbacks.onError?.(wrapped as Error);
      }
    }
  );

  return () => {
    unsubRoom();
    unsubMembers();
    unsubGameState();
    unsubPrivateHand();
    unsubActions();
    unsubResults();
    unsubMessages();
  };
}

export async function sendPresenceHeartbeat(
  roomId: string,
  uid: string,
  online: boolean,
  chips?: number
): Promise<void> {
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  const payload: Record<string, unknown> = {
    online,
    lastSeen: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof chips === 'number') {
    payload.chips = clampInt(chips, 0, 100000000);
  }
  try {
    await updateDoc(memberRef, payload);
  } catch {
    // Ignore transient heartbeat failures if room just closed or member left
  }
}

export async function toggleMemberReady(
  roomId: string,
  uid: string,
  nextReady: boolean,
  profile: UserProfile
): Promise<void> {
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  try {
    await updateDoc(memberRef, {
      isReady: nextReady,
      chips: clampInt(profile.coins, 0, 100000000),
      name: sanitizeUsername(profile.username),
      avatar: sanitizeAvatar(profile.avatar),
      online: true,
      lastSeen: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/members/${uid}`);
  }
}

export async function kickMemberFromRoom(
  roomId: string,
  hostUid: string,
  targetUid: string
): Promise<{ success: boolean; error?: string }> {
  if (hostUid === targetUid) {
    return { success: false, error: 'Host cannot kick themselves.' };
  }
  const roomRef = doc(db, 'rooms', roomId);
  const targetRef = doc(db, 'rooms', roomId, 'members', targetUid);

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, targetSnap] = await Promise.all([tx.get(roomRef), tx.get(targetRef)]);
      if (!roomSnap.exists()) return { success: false, error: 'Room no longer exists.' };
      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
      if (room.hostId !== hostUid) {
        return { success: false, error: 'Only the room host can remove players.' };
      }
      if (!targetSnap.exists()) {
        return { success: false, error: 'Player is no longer in the room.' };
      }
      tx.delete(targetRef);
      tx.update(roomRef, {
        memberCount: Math.max(1, room.memberCount - 1),
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/members/${targetUid}`);
    } catch {
      return { success: false, error: 'Could not remove player from room.' };
    }
  }
}

export async function leaveOrCloseCloudRoom(roomId: string, uid: string): Promise<void> {
  setSavedActiveRoomId(uid, null);
  const roomRef = doc(db, 'rooms', roomId);
  const myMemberRef = doc(db, 'rooms', roomId, 'members', uid);

  let otherMembers: CloudMember[] = [];
  try {
    const snap = await getDocs(
      query(collection(db, 'rooms', roomId, 'members'), where('roomId', '==', roomId), limit(10))
    );
    otherMembers = snap.docs
      .map(d => parseMemberDoc(d.id, d.data() as Record<string, unknown>))
      .filter(m => m.uid !== uid)
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.joinedAt - b.joinedAt;
      });
  } catch {
    otherMembers = [];
  }

  const candidateNextHost = otherMembers[0] ?? null;

  try {
    await runTransaction(db, async tx => {
      const [roomSnap, mySnap] = await Promise.all([tx.get(roomRef), tx.get(myMemberRef)]);
      if (!roomSnap.exists() || !mySnap.exists()) return;

      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
      if (room.status === 'closed') return;

      const nextHostRef = candidateNextHost
        ? doc(db, 'rooms', roomId, 'members', candidateNextHost.uid)
        : null;
      const nextHostSnap = nextHostRef ? await tx.get(nextHostRef) : null;

      const remainingCount = Math.max(0, room.memberCount - 1);
      tx.delete(myMemberRef);

      if (remainingCount === 0 || (room.hostId === uid && (!nextHostSnap || !nextHostSnap.exists()))) {
        tx.update(roomRef, {
          memberCount: 0,
          status: 'closed',
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (room.hostId === uid && nextHostRef && nextHostSnap?.exists()) {
        tx.update(roomRef, {
          hostId: candidateNextHost.uid,
          memberCount: remainingCount,
          updatedAt: serverTimestamp(),
        });
        tx.update(nextHostRef, {
          isHost: true,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      tx.update(roomRef, {
        memberCount: remainingCount,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    console.warn('Leave room transaction encountered an issue:', error);
  }
}

export async function claimHostIfOffline(
  roomId: string,
  uid: string
): Promise<{ success: boolean; error?: string }> {
  const roomRef = doc(db, 'rooms', roomId);
  const myMemberRef = doc(db, 'rooms', roomId, 'members', uid);

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, mySnap] = await Promise.all([tx.get(roomRef), tx.get(myMemberRef)]);
      if (!roomSnap.exists() || !mySnap.exists()) {
        return { success: false, error: 'You are not seated in this room.' };
      }
      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
      if (room.hostId === uid) return { success: true };

      const oldHostRef = doc(db, 'rooms', roomId, 'members', room.hostId);
      const oldHostSnap = await tx.get(oldHostRef);

      if (oldHostSnap.exists()) {
        const oldHost = parseMemberDoc(oldHostSnap.id, oldHostSnap.data() as Record<string, unknown>);
        const isStale = !oldHost.online || Date.now() - oldHost.lastSeen > HOST_OFFLINE_THRESHOLD_MS;
        if (!isStale) {
          return { success: false, error: 'Current host is still active online.' };
        }
        tx.update(oldHostRef, { isHost: false, updatedAt: serverTimestamp() });
      }

      tx.update(roomRef, {
        hostId: uid,
        updatedAt: serverTimestamp(),
      });
      tx.update(myMemberRef, {
        isHost: true,
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
    } catch {
      return { success: false, error: 'Could not transfer host right now.' };
    }
  }
}

export async function endCloudRoom(roomId: string, hostUid: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async tx => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const room = parseRoomDoc(snap.id, snap.data() as Record<string, unknown>);
      if (room.hostId !== hostUid || room.status === 'closed') return;
      tx.update(roomRef, {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
  setSavedActiveRoomId(hostUid, null);
}

export async function returnRoomToLobby(roomId: string, hostUid: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async tx => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const room = parseRoomDoc(snap.id, snap.data() as Record<string, unknown>);
      if (room.hostId !== hostUid || room.status === 'closed') return;
      tx.update(roomRef, {
        status: 'waiting',
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function abortCurrentRound(
  roomId: string,
  hostUid: string,
  reason = 'Host ended the stalled round.'
): Promise<void> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists() || !stateSnap.exists()) return;
      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);
      if (room.hostId !== hostUid) return;
      const current = stateSnap.data() as Record<string, unknown>;
      tx.set(gameStateRef, {
        ...current,
        phase: 'aborted',
        currentTurnUid: '',
        lastAction: reason.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
  }
}

export async function startMultiplayerRound(
  roomId: string,
  hostUid: string
): Promise<{ success: boolean; error?: string }> {
  const membersSnap = await getDocs(
    query(collection(db, 'rooms', roomId, 'members'), where('roomId', '==', roomId), limit(10))
  );
  const members = membersSnap.docs
    .map(d => parseMemberDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => (a.isHost === b.isHost ? a.joinedAt - b.joinedAt : a.isHost ? -1 : 1));

  if (members.length < 2) {
    return {
      success: false,
      error: 'At least 2 players must join the room before starting a live multiplayer game.',
    };
  }

  const unready = members.filter(m => !m.isReady);
  if (unready.length > 0) {
    return {
      success: false,
      error: `Waiting for ${unready.map(u => u.name).join(', ')} to click Ready.`,
    };
  }

  const roomRef = doc(db, 'rooms', roomId);
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const [roomSnap, stateSnap] = await Promise.all([tx.get(roomRef), tx.get(gameStateRef)]);
      if (!roomSnap.exists()) return { success: false, error: 'Room does not exist.' };
      const room = parseRoomDoc(roomSnap.id, roomSnap.data() as Record<string, unknown>);

      if (room.hostId !== hostUid) {
        return { success: false, error: 'Only the room host can start the game.' };
      }
      if (room.status === 'closed') {
        return { success: false, error: 'This room is closed.' };
      }
      if (stateSnap.exists() && stateSnap.data().phase === 'playing') {
        return { success: false, error: 'A round is already in progress.' };
      }

      const prevPayload = stateSnap.exists()
        ? ((stateSnap.data() as Record<string, unknown>).payload as Record<string, unknown> | undefined)
        : undefined;

      const nextRoundNumber = room.roundNumber + 1;
      const roundId = `rnd_${nextRoundNumber}_${Date.now().toString(36)}`;

      const built = buildInitialRoundTransaction(
        room,
        members,
        nextRoundNumber,
        roundId,
        prevPayload
      );

      tx.update(roomRef, {
        status: 'in_game',
        roundNumber: nextRoundNumber,
        updatedAt: serverTimestamp(),
      });

      tx.set(gameStateRef, built.gameStateDoc);

      for (const ph of built.privateHands) {
        tx.set(doc(db, 'rooms', roomId, 'privateHands', ph.uid), {
          roomId,
          uid: ph.uid,
          roundId,
          cards: ph.cards,
          updatedAt: serverTimestamp(),
        });
      }

      if (built.instantResultDoc) {
        tx.set(doc(db, 'rooms', roomId, 'results', roundId), built.instantResultDoc);
      }

      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Could not start multiplayer round. Please try again.' };
    }
  }
}

export async function sendCloudChatMessage(
  roomId: string,
  uid: string,
  senderName: string,
  text: string
): Promise<void> {
  const cleaned = text.trim().slice(0, 200);
  if (!cleaned) return;
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const msgRef = doc(db, 'rooms', roomId, 'messages', msgId);
  try {
    await setDoc(msgRef, {
      roomId,
      senderId: uid,
      senderName: sanitizeUsername(senderName),
      text: cleaned,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/messages/${msgId}`);
  }
}
