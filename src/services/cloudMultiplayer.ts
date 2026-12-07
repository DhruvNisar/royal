import {
  collection,
  doc,
  getDoc,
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
  calculateBlackjackScore,
  createDeck,
  evaluate7CardPokerHand,
  isNaturalBlackjack,
} from '../utils/cards';
import {
  sanitizeAvatar,
  sanitizeRoomCode,
  sanitizeRoomName,
  sanitizeUsername,
} from './cloudSync';

export type MultiplayerGameType = 'poker' | 'blackjack';
export type CloudRoomStatus = 'waiting' | 'in_game' | 'finished' | 'closed';
export type GamePhase = 'playing' | 'round_over' | 'aborted';
export type GameStage =
  | 'player_turns'
  | 'dealer_turn'
  | 'preflop'
  | 'flop'
  | 'turn'
  | 'river'
  | 'showdown';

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

const ROOM_EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours for stale waiting rooms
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

function cleanCard(card: Card): Card {
  return {
    id: card.id,
    suit: card.suit,
    rank: card.rank,
    value: card.value,
  };
}

function parseTimestampMs(val: unknown, fallback = Date.now()): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return fallback;
}

function parseRoomDoc(id: string, data: Record<string, unknown>): CloudRoom {
  const rawStatus = String(data.status || 'waiting');
  const status: CloudRoomStatus =
    rawStatus === 'in_game' || rawStatus === 'finished' || rawStatus === 'closed'
      ? rawStatus
      : 'waiting';
  return {
    id,
    code: String(data.code || ''),
    name: sanitizeRoomName(typeof data.name === 'string' ? data.name : undefined),
    gameId: data.gameId === 'blackjack' ? 'blackjack' : 'poker',
    hostId: String(data.hostId || ''),
    minBet: clampInt(typeof data.minBet === 'number' ? data.minBet : 50, 10, 10000),
    maxPlayers: clampInt(typeof data.maxPlayers === 'number' ? data.maxPlayers : 6, 2, 6),
    status,
    isPublic: Boolean(data.isPublic),
    memberCount: clampInt(typeof data.memberCount === 'number' ? data.memberCount : 1, 0, 6),
    roundNumber: clampInt(typeof data.roundNumber === 'number' ? data.roundNumber : 0, 0, 10000),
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
  }
): Promise<CloudRoom> {
  const code = generateRoomCode();
  const roomId = `room_${code}`;
  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);

  const safeName = sanitizeRoomName(options.name);
  const safeMinBet = clampInt(options.minBet, 10, 10000);
  const safeMaxPlayers = clampInt(options.maxPlayers ?? 6, 2, 6);
  const isPublic = options.isPublic !== false;
  const safeUsername = sanitizeUsername(profile.username);
  const safeAvatar = sanitizeAvatar(profile.avatar);
  const safeChips = clampInt(profile.coins, 0, 100000000);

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

      // Reconnecting existing seated player (allowed even during active game)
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

      // New joiner validations
      if (room.status !== 'waiting') {
        return {
          success: false as const,
          error: 'This game round has already started. Wait for the host to return to the lobby.',
        };
      }

      if (Date.now() - room.createdAt > ROOM_EXPIRY_MS && room.memberCount <= 1) {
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
    const [roomSnap, memberSnap] = await Promise.all([getDoc(roomRef), getDoc(memberRef)]);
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
    onRoom: (room: CloudRoom | null) => void;
    onMembers: (members: CloudMember[]) => void;
    onGameState: (state: CloudGameState | null) => void;
    onResults: (results: CloudRoundResult[]) => void;
    onMessages: (messages: ChatMessage[]) => void;
    onError?: (err: Error) => void;
  }
): Unsubscribe {
  const unsubRoom = onSnapshot(
    doc(db, 'rooms', roomId),
    snap => {
      if (!snap.exists()) {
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
      callbacks.onMembers(members);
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
        gameId: d.gameId === 'blackjack' ? 'blackjack' : 'poker',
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
          gameId: data.gameId === 'blackjack' ? 'blackjack' : 'poker',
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

  // Pre-fetch member list to pick a deterministic next host if the host is leaving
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

// ============================================================================
// REAL-TIME TURN-BASED GAME ENGINE (Blackjack 21 & Texas Hold'em)
// ============================================================================

function settleBlackjackState(
  roomId: string,
  roundId: string,
  roundNumber: number,
  minBet: number,
  deck: Card[],
  dealerCards: Card[],
  turnOrder: string[],
  seats: Record<string, CloudGameSeat>,
  lastActionPrefix: string
): {
  nextState: Record<string, unknown>;
  resultDoc: Record<string, unknown>;
} {
  const workingDeck = [...deck];
  const finalDealerCards = [...dealerCards];

  // Dealer only needs to draw if at least one player didn't bust
  const hasLivePlayer = turnOrder.some(uid => {
    const s = seats[uid];
    return s && s.status !== 'busted';
  });

  if (hasLivePlayer) {
    while (calculateBlackjackScore(finalDealerCards).score < 17 && workingDeck.length > 0 && finalDealerCards.length < 12) {
      const drawn = workingDeck.pop();
      if (drawn) finalDealerCards.push(cleanCard(drawn));
    }
  }

  const dealerEval = calculateBlackjackScore(finalDealerCards);
  const dealerNatural = isNaturalBlackjack(finalDealerCards);

  const settledSeats: Record<string, CloudGameSeat> = {};
  const winnerUids: string[] = [];
  const winnerNames: string[] = [];
  let totalTableStakes = 0;

  for (const uid of turnOrder) {
    const seat = { ...seats[uid] };
    totalTableStakes += seat.bet;
    const playerEval = calculateBlackjackScore(seat.cards);
    const playerNatural = isNaturalBlackjack(seat.cards);
    seat.score = playerEval.score;

    if (playerEval.isBust) {
      seat.outcome = 'lose';
      seat.payout = 0;
      seat.netDelta = -seat.bet;
      seat.handRank = `Bust (${playerEval.score})`;
    } else if (playerNatural && !dealerNatural) {
      seat.outcome = 'blackjack';
      seat.payout = Math.floor(seat.bet * 2.5);
      seat.netDelta = seat.payout - seat.bet;
      seat.handRank = 'Natural Blackjack (21)';
      winnerUids.push(uid);
      winnerNames.push(seat.name);
    } else if (dealerNatural && !playerNatural) {
      seat.outcome = 'lose';
      seat.payout = 0;
      seat.netDelta = -seat.bet;
      seat.handRank = `${playerEval.score} vs Dealer BJ`;
    } else if (dealerEval.isBust || playerEval.score > dealerEval.score) {
      seat.outcome = 'win';
      seat.payout = seat.bet * 2;
      seat.netDelta = seat.bet;
      seat.handRank = `Beat Dealer (${playerEval.score} vs ${dealerEval.score})`;
      winnerUids.push(uid);
      winnerNames.push(seat.name);
    } else if (playerEval.score === dealerEval.score) {
      seat.outcome = 'push';
      seat.payout = seat.bet;
      seat.netDelta = 0;
      seat.handRank = `Push (${playerEval.score})`;
    } else {
      seat.outcome = 'lose';
      seat.payout = 0;
      seat.netDelta = -seat.bet;
      seat.handRank = `${playerEval.score} vs Dealer ${dealerEval.score}`;
    }

    settledSeats[uid] = seat;
  }

  const summary =
    winnerNames.length > 0
      ? `Dealer ${dealerEval.isBust ? 'Busted' : dealerEval.score} — Winners: ${winnerNames.join(', ')}`
      : `Dealer won with ${dealerEval.score} (No player beat the house)`;

  return {
    nextState: {
      roomId,
      gameId: 'blackjack',
      roundId,
      roundNumber,
      phase: 'round_over',
      stage: 'showdown',
      minBet,
      pot: totalTableStakes,
      currentBet: 0,
      currentTurnUid: '',
      turnOrder,
      deck: workingDeck,
      dealerCards: finalDealerCards,
      communityCards: [],
      seats: settledSeats,
      winnerUids,
      lastAction: `${lastActionPrefix} ${summary}`.slice(0, 160),
      updatedAt: serverTimestamp(),
    },
    resultDoc: {
      roomId,
      roundId,
      roundNumber,
      gameId: 'blackjack',
      summary: summary.slice(0, 200),
      pot: totalTableStakes,
      winnerNames: winnerNames.slice(0, 6),
      createdAt: serverTimestamp(),
    },
  };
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

      const nextRoundNumber = room.roundNumber + 1;
      const roundId = `rnd_${nextRoundNumber}_${Date.now().toString(36)}`;
      const turnOrder = members.slice(0, 6).map(m => m.uid);
      const deck = createDeck(room.gameId === 'blackjack' ? 2 : 1).map(cleanCard);

      if (room.gameId === 'blackjack') {
        const dealerCards: Card[] = [deck.pop()!, deck.pop()!];
        const seats: Record<string, CloudGameSeat> = {};
        let totalPot = 0;

        for (const m of members.slice(0, 6)) {
          const cards = [deck.pop()!, deck.pop()!];
          const ev = calculateBlackjackScore(cards);
          const nat = isNaturalBlackjack(cards);
          totalPot += room.minBet;
          seats[m.uid] = {
            uid: m.uid,
            name: m.name,
            avatar: m.avatar,
            cards,
            bet: room.minBet,
            streetBet: room.minBet,
            status: nat ? 'blackjack' : 'playing',
            hasActed: nat,
            score: ev.score,
            handRank: nat ? 'Natural 21!' : `${ev.score}`,
            outcome: 'pending',
            payout: 0,
            netDelta: 0,
          };
        }

        const firstTurnUid = turnOrder.find(id => seats[id].status === 'playing') || '';
        tx.update(roomRef, {
          status: 'in_game',
          roundNumber: nextRoundNumber,
          updatedAt: serverTimestamp(),
        });

        if (!firstTurnUid) {
          const settled = settleBlackjackState(
            roomId,
            roundId,
            nextRoundNumber,
            room.minBet,
            deck,
            dealerCards,
            turnOrder,
            seats,
            'Instant Blackjack!'
          );
          tx.set(gameStateRef, settled.nextState);
          tx.set(doc(db, 'rooms', roomId, 'results', roundId), settled.resultDoc);
        } else {
          tx.set(gameStateRef, {
            roomId,
            gameId: 'blackjack',
            roundId,
            roundNumber: nextRoundNumber,
            phase: 'playing',
            stage: 'player_turns',
            minBet: room.minBet,
            pot: totalPot,
            currentBet: 0,
            currentTurnUid: firstTurnUid,
            turnOrder,
            deck,
            dealerCards,
            communityCards: [],
            seats,
            winnerUids: [],
            lastAction: `Round #${nextRoundNumber} dealt! ${seats[firstTurnUid].name}'s turn.`,
            updatedAt: serverTimestamp(),
          });
        }

        return { success: true };
      }

      // Texas Hold'em Poker setup
      const seats: Record<string, CloudGameSeat> = {};
      let pot = 0;
      for (const m of members.slice(0, 6)) {
        const cards = [deck.pop()!, deck.pop()!];
        pot += room.minBet;
        seats[m.uid] = {
          uid: m.uid,
          name: m.name,
          avatar: m.avatar,
          cards,
          bet: room.minBet,
          streetBet: 0,
          status: 'playing',
          hasActed: false,
          score: 0,
          handRank: '',
          outcome: 'pending',
          payout: 0,
          netDelta: 0,
        };
      }

      const firstTurnUid = turnOrder[0];
      tx.update(roomRef, {
        status: 'in_game',
        roundNumber: nextRoundNumber,
        updatedAt: serverTimestamp(),
      });

      tx.set(gameStateRef, {
        roomId,
        gameId: 'poker',
        roundId,
        roundNumber: nextRoundNumber,
        phase: 'playing',
        stage: 'preflop',
        minBet: room.minBet,
        pot,
        currentBet: 0,
        currentTurnUid: firstTurnUid,
        turnOrder,
        deck,
        dealerCards: [],
        communityCards: [],
        seats,
        winnerUids: [],
        lastAction: `Hand #${nextRoundNumber} dealt (${room.minBet} ante). ${seats[firstTurnUid].name} to act.`,
        updatedAt: serverTimestamp(),
      });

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

export async function performBlackjackAction(
  roomId: string,
  uid: string,
  action: 'hit' | 'stand' | 'double'
): Promise<{ success: boolean; error?: string }> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(gameStateRef);
      if (!snap.exists()) return { success: false, error: 'No active game round.' };
      const state = snap.data() as Omit<CloudGameState, 'updatedAt'>;

      if (state.phase !== 'playing' || state.gameId !== 'blackjack') {
        return { success: false, error: 'Round is not accepting Blackjack moves.' };
      }
      if (state.currentTurnUid !== uid) {
        return { success: false, error: 'It is not your turn.' };
      }

      const seats: Record<string, CloudGameSeat> = {};
      for (const k of Object.keys(state.seats)) {
        seats[k] = { ...state.seats[k], cards: [...state.seats[k].cards] };
      }
      const seat = seats[uid];
      if (!seat || seat.status !== 'playing') {
        return { success: false, error: 'Your hand is already complete.' };
      }

      const deck = [...state.deck];
      let pot = state.pot;
      let actionDesc = '';

      if (action === 'hit') {
        const drawn = deck.pop();
        if (drawn) seat.cards.push(cleanCard(drawn));
        const ev = calculateBlackjackScore(seat.cards);
        seat.score = ev.score;
        seat.hasActed = true;
        if (ev.isBust) {
          seat.status = 'busted';
          seat.handRank = `Bust (${ev.score})`;
          actionDesc = `${seat.name} hit and busted (${ev.score}).`;
        } else if (ev.score === 21) {
          seat.status = 'stood';
          seat.handRank = '21!';
          actionDesc = `${seat.name} hit to 21!`;
        } else {
          seat.handRank = `${ev.score}`;
          actionDesc = `${seat.name} hit (${ev.score}).`;
        }
      } else if (action === 'double') {
        if (seat.cards.length !== 2) {
          return { success: false, error: 'Double down is only allowed on your first two cards.' };
        }
        pot += seat.bet;
        seat.bet *= 2;
        seat.streetBet = seat.bet;
        const drawn = deck.pop();
        if (drawn) seat.cards.push(cleanCard(drawn));
        const ev = calculateBlackjackScore(seat.cards);
        seat.score = ev.score;
        seat.hasActed = true;
        seat.status = ev.isBust ? 'busted' : 'stood';
        seat.handRank = ev.isBust ? `Bust (${ev.score})` : `Doubled (${ev.score})`;
        actionDesc = `${seat.name} doubled down (${ev.score}).`;
      } else {
        seat.status = 'stood';
        seat.hasActed = true;
        const ev = calculateBlackjackScore(seat.cards);
        seat.score = ev.score;
        seat.handRank = `Stood (${ev.score})`;
        actionDesc = `${seat.name} stood on ${ev.score}.`;
      }

      // If player hit and is still playing (< 21), it remains their turn
      if (seat.status === 'playing') {
        tx.set(gameStateRef, {
          ...state,
          pot,
          deck,
          seats,
          lastAction: actionDesc.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      // Advance to next active player
      const currentIdx = state.turnOrder.indexOf(uid);
      let nextTurnUid = '';
      for (let i = currentIdx + 1; i < state.turnOrder.length; i++) {
        const candidateUid = state.turnOrder[i];
        if (seats[candidateUid]?.status === 'playing') {
          nextTurnUid = candidateUid;
          break;
        }
      }

      if (nextTurnUid) {
        tx.set(gameStateRef, {
          ...state,
          pot,
          deck,
          seats,
          currentTurnUid: nextTurnUid,
          lastAction: `${actionDesc} ${seats[nextTurnUid].name}'s turn.`.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      // All players done -> Dealer draws & settles round!
      const settled = settleBlackjackState(
        roomId,
        state.roundId,
        state.roundNumber,
        state.minBet,
        deck,
        state.dealerCards,
        state.turnOrder,
        seats,
        actionDesc
      );
      tx.set(gameStateRef, settled.nextState);
      tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), settled.resultDoc);
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Action rejected — verify it is your turn and try again.' };
    }
  }
}

export async function performPokerAction(
  roomId: string,
  uid: string,
  action: 'fold' | 'check_call' | 'raise'
): Promise<{ success: boolean; error?: string }> {
  const gameStateRef = doc(db, 'rooms', roomId, 'gameState', 'current');

  try {
    return await runTransaction(db, async tx => {
      const snap = await tx.get(gameStateRef);
      if (!snap.exists()) return { success: false, error: 'No active poker hand.' };
      const state = snap.data() as Omit<CloudGameState, 'updatedAt'>;

      if (state.phase !== 'playing' || state.gameId !== 'poker') {
        return { success: false, error: 'Hand is not accepting Poker moves.' };
      }
      if (state.currentTurnUid !== uid) {
        return { success: false, error: 'It is not your turn.' };
      }

      const seats: Record<string, CloudGameSeat> = {};
      for (const k of Object.keys(state.seats)) {
        seats[k] = { ...state.seats[k], cards: [...state.seats[k].cards] };
      }

      const seat = seats[uid];
      if (!seat || seat.status === 'folded') {
        return { success: false, error: 'You are not active in this hand.' };
      }

      let pot = state.pot;
      let currentBet = state.currentBet;
      const deck = [...state.deck];
      const communityCards = [...state.communityCards];
      let stage: GameStage = state.stage;
      let actionDesc = '';

      if (action === 'fold') {
        seat.status = 'folded';
        seat.hasActed = true;
        seat.handRank = 'Folded';
        actionDesc = `${seat.name} folded.`;
      } else if (action === 'check_call') {
        const toCall = Math.max(0, currentBet - seat.streetBet);
        seat.streetBet += toCall;
        seat.bet += toCall;
        pot += toCall;
        seat.hasActed = true;
        actionDesc = toCall > 0 ? `${seat.name} called ${toCall}.` : `${seat.name} checked.`;
      } else {
        const raiseIncrement = state.minBet;
        const nextBetTarget = currentBet + raiseIncrement;
        const delta = Math.max(0, nextBetTarget - seat.streetBet);
        currentBet = nextBetTarget;
        seat.streetBet = nextBetTarget;
        seat.bet += delta;
        pot += delta;
        seat.hasActed = true;
        // Everyone else still active must respond to the raise
        for (const otherUid of state.turnOrder) {
          if (otherUid !== uid && seats[otherUid]?.status === 'playing') {
            seats[otherUid].hasActed = false;
          }
        }
        actionDesc = `${seat.name} raised to ${currentBet}.`;
      }

      const activeUids = state.turnOrder.filter(id => seats[id]?.status === 'playing');

      // Case 1: Everyone else folded -> sole survivor takes pot!
      if (activeUids.length === 1) {
        const winnerUid = activeUids[0];
        const winnerSeat = seats[winnerUid];
        for (const id of state.turnOrder) {
          const s = seats[id];
          if (id === winnerUid) {
            s.outcome = 'win';
            s.payout = pot;
            s.netDelta = pot - s.bet;
            s.handRank = 'Won by Fold';
          } else {
            s.outcome = 'lose';
            s.payout = 0;
            s.netDelta = -s.bet;
          }
        }
        const summary = `${winnerSeat.name} won ${pot.toLocaleString()} chips (opponents folded).`;
        tx.set(gameStateRef, {
          ...state,
          phase: 'round_over',
          stage: 'showdown',
          pot,
          currentBet,
          currentTurnUid: '',
          deck,
          communityCards,
          seats,
          winnerUids: [winnerUid],
          lastAction: `${actionDesc} ${summary}`.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
          roomId,
          roundId: state.roundId,
          roundNumber: state.roundNumber,
          gameId: 'poker',
          summary: summary.slice(0, 200),
          pot,
          winnerNames: [winnerSeat.name],
          createdAt: serverTimestamp(),
        });
        return { success: true };
      }

      // Check if current betting street is complete
      const streetComplete = activeUids.every(
        id => seats[id].hasActed && seats[id].streetBet === currentBet
      );

      if (streetComplete) {
        // Advance street or go to Showdown
        if (stage === 'preflop') {
          stage = 'flop';
          for (let i = 0; i < 3; i++) {
            const c = deck.pop();
            if (c) communityCards.push(cleanCard(c));
          }
        } else if (stage === 'flop') {
          stage = 'turn';
          const c = deck.pop();
          if (c) communityCards.push(cleanCard(c));
        } else if (stage === 'turn') {
          stage = 'river';
          const c = deck.pop();
          if (c) communityCards.push(cleanCard(c));
        } else {
          // Final Showdown using real 7-card Texas Hold'em evaluator
          let bestScore = -1;
          let winnerUids: string[] = [];

          for (const id of activeUids) {
            const ev = evaluate7CardPokerHand([...seats[id].cards, ...communityCards]);
            seats[id].score = ev.score;
            seats[id].handRank = ev.name;
            if (ev.score > bestScore) {
              bestScore = ev.score;
              winnerUids = [id];
            } else if (ev.score === bestScore) {
              winnerUids.push(id);
            }
          }

          const share = Math.floor(pot / Math.max(1, winnerUids.length));
          const winnerNames: string[] = [];

          for (const id of state.turnOrder) {
            const s = seats[id];
            if (winnerUids.includes(id)) {
              s.outcome = winnerUids.length > 1 ? 'push' : 'win';
              s.payout = share;
              s.netDelta = share - s.bet;
              winnerNames.push(s.name);
            } else {
              s.outcome = 'lose';
              s.payout = 0;
              s.netDelta = -s.bet;
            }
          }

          const winningHandName = seats[winnerUids[0]]?.handRank || 'Best Hand';
          const summary =
            winnerNames.length > 1
              ? `Split Pot (${pot.toLocaleString()}): ${winnerNames.join(' & ')} (${winningHandName})`
              : `${winnerNames[0]} won ${pot.toLocaleString()} chips with ${winningHandName}!`;

          tx.set(gameStateRef, {
            ...state,
            phase: 'round_over',
            stage: 'showdown',
            pot,
            currentBet: 0,
            currentTurnUid: '',
            deck,
            communityCards,
            seats,
            winnerUids,
            lastAction: summary.slice(0, 160),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'rooms', roomId, 'results', state.roundId), {
            roomId,
            roundId: state.roundId,
            roundNumber: state.roundNumber,
            gameId: 'poker',
            summary: summary.slice(0, 200),
            pot,
            winnerNames: winnerNames.slice(0, 6),
            createdAt: serverTimestamp(),
          });
          return { success: true };
        }

        // Reset betting for new street
        currentBet = 0;
        for (const id of activeUids) {
          seats[id].streetBet = 0;
          seats[id].hasActed = false;
        }
        const firstNext = activeUids[0];
        tx.set(gameStateRef, {
          ...state,
          stage,
          pot,
          currentBet,
          currentTurnUid: firstNext,
          deck,
          communityCards,
          seats,
          lastAction: `${actionDesc} Dealing ${stage.toUpperCase()}. ${seats[firstNext].name} to act.`.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
        return { success: true };
      }

      // Find next active player clockwise in turnOrder
      const startIdx = state.turnOrder.indexOf(uid);
      let nextTurnUid = activeUids[0];
      for (let step = 1; step <= state.turnOrder.length; step++) {
        const candidate = state.turnOrder[(startIdx + step) % state.turnOrder.length];
        if (seats[candidate]?.status === 'playing') {
          nextTurnUid = candidate;
          break;
        }
      }

      tx.set(gameStateRef, {
        ...state,
        stage,
        pot,
        currentBet,
        currentTurnUid: nextTurnUid,
        deck,
        communityCards,
        seats,
        lastAction: `${actionDesc} ${seats[nextTurnUid].name}'s turn.`.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      return { success: true };
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/gameState/current`);
    } catch {
      return { success: false, error: 'Move rejected — verify it is your turn and try again.' };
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
