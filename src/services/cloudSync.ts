import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatMessage,
  MultiplayerPlayer,
  MultiplayerRoom,
  UserProfile,
  WalletTransaction,
} from '../types';

const VALID_AVATARS = ['crown', 'lion', 'diamond', 'spade', 'star', 'fire'] as const;
const VALID_TX_TYPES = [
  'bet',
  'win',
  'daily_reward',
  'quest',
  'reload',
  'split_bet',
  'insurance',
  'refund',
] as const;

export type ValidAvatar = (typeof VALID_AVATARS)[number];

export interface CloudLeaderboardRecord {
  uid: string;
  username: string;
  avatar: string;
  level: number;
  totalWon: number;
  gamesPlayed: number;
  gamesWon: number;
  isPublic: boolean;
  updatedAt?: Timestamp | null;
}

export function sanitizeAvatar(avatar: string | undefined): ValidAvatar {
  if (avatar && (VALID_AVATARS as readonly string[]).includes(avatar)) {
    return avatar as ValidAvatar;
  }
  return 'crown';
}

export function sanitizeUsername(name: string | undefined, fallback = 'RoyalPlayer'): string {
  const cleaned = (name || '').trim().slice(0, 24);
  return cleaned.length >= 1 ? cleaned : fallback;
}

export function sanitizeRoomName(name: string | undefined): string {
  const cleaned = (name || '').trim().slice(0, 48);
  return cleaned.length >= 1 ? cleaned : 'VIP Poker Lounge';
}

export function sanitizeRoomCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function clampInt(value: number | undefined, min: number, max: number): number {
  const n = Math.round(Number.isFinite(value) ? (value as number) : min);
  return Math.max(min, Math.min(max, n));
}

function sanitizeGameSlug(game: string): string {
  const cleaned = game
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .slice(0, 40);
  return cleaned.length >= 1 ? cleaned : 'system';
}

function sanitizeDocId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length >= 1 ? cleaned : `id_${Date.now()}`;
}

function normalizeProfileMetrics(profile: UserProfile) {
  const gamesPlayed = clampInt(profile.gamesPlayed, 0, 10000000);
  const gamesWon = clampInt(profile.gamesWon, 0, gamesPlayed);
  return {
    username: sanitizeUsername(profile.username),
    avatar: sanitizeAvatar(profile.avatar),
    coins: clampInt(profile.coins, 0, 100000000),
    xp: clampInt(profile.xp, 0, 100000000),
    level: clampInt(profile.level, 1, 1000),
    gamesPlayed,
    gamesWon,
    totalWon: clampInt(profile.totalWon, 0, 1000000000),
    totalWagered: clampInt(profile.totalWagered, 0, 1000000000),
  };
}

function fingerprintProfile(uid: string, profile: UserProfile): string {
  const m = normalizeProfileMetrics(profile);
  return `${uid}|${m.username}|${m.avatar}|${m.coins}|${m.xp}|${m.level}|${m.gamesPlayed}|${m.gamesWon}|${m.totalWon}|${m.totalWagered}`;
}

let lastSyncedFingerprint: string | null = null;

export function resetCloudSyncCache() {
  lastSyncedFingerprint = null;
}

export interface BootstrapProfileOptions {
  displayName?: string | null;
  email?: string | null;
  isAnonymous?: boolean;
}

function deriveDefaultUsername(
  uid: string,
  options?: BootstrapProfileOptions
): string {
  if (options?.displayName && options.displayName.trim()) {
    return sanitizeUsername(options.displayName, 'RoyalPlayer');
  }
  if (options?.email && options.email.includes('@')) {
    const localPart = options.email.split('@')[0];
    return sanitizeUsername(localPart, 'RoyalPlayer');
  }
  if (options?.isAnonymous) {
    return sanitizeUsername(`Guest_${uid.slice(0, 6).toUpperCase()}`, 'RoyalGuest');
  }
  return 'RoyalHighRoller';
}

/**
 * On sign-in (Google, Email/Password, or Anonymous Guest), reads /users/{uid}.
 * - If found, returns the cloud-hydrated UserProfile for that exact UID.
 * - If not found:
 *   - If localProfile has never been bound to another Firebase UID ('royal_player_*'),
 *     preserves the user's existing local coins/stats so existing player data is not reset.
 *   - If localProfile belongs to a DIFFERENT Firebase UID (e.g. switching from Guest to
 *     a new Email/Google account), starts a clean profile for the new UID without auto-merging.
 */
export async function hydrateOrBootstrapUserProfile(
  uid: string,
  localProfile: UserProfile,
  options?: BootstrapProfileOptions
): Promise<UserProfile> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    const data = snap.data();
    const gamesPlayed = clampInt(data.gamesPlayed, 0, 10000000);
    const gamesWon = clampInt(data.gamesWon, 0, gamesPlayed);
    const createdAtMs =
      data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : localProfile.createdAt;

    const hydrated: UserProfile = {
      id: uid,
      username: sanitizeUsername(data.username, localProfile.username),
      avatar: sanitizeAvatar(data.avatar),
      coins: clampInt(data.coins, 0, 100000000),
      xp: clampInt(data.xp, 0, 100000000),
      level: clampInt(data.level, 1, 1000),
      gamesPlayed,
      gamesWon,
      totalWon: clampInt(data.totalWon, 0, 1000000000),
      totalWagered: clampInt(data.totalWagered, 0, 1000000000),
      createdAt: createdAtMs,
    };

    lastSyncedFingerprint = fingerprintProfile(uid, hydrated);
    return hydrated;
  }

  const isUnclaimedLocalProfile = localProfile.id.startsWith('royal_player_');
  const shouldCarryLocalProgress = isUnclaimedLocalProfile || localProfile.id === uid;
  const fallbackName = deriveDefaultUsername(uid, options);

  const initialUsername = shouldCarryLocalProgress
    ? localProfile.username === 'RoyalHighRoller'
      ? fallbackName
      : sanitizeUsername(localProfile.username, fallbackName)
    : fallbackName;

  const seedProfile: UserProfile = shouldCarryLocalProgress
    ? {
        ...localProfile,
        id: uid,
        username: initialUsername,
        avatar: sanitizeAvatar(localProfile.avatar),
      }
    : {
        id: uid,
        username: initialUsername,
        avatar: options?.isAnonymous ? 'spade' : 'crown',
        level: 1,
        xp: 0,
        coins: 10000,
        totalWon: 0,
        totalWagered: 0,
        gamesPlayed: 0,
        gamesWon: 0,
        createdAt: Date.now(),
      };

  const m = normalizeProfileMetrics(seedProfile);
  const isPublicLeaderboard = !options?.isAnonymous;

  const leaderboardRef = doc(db, 'leaderboard', uid);
  const batch = writeBatch(db);

  batch.set(userRef, {
    uid,
    username: m.username,
    avatar: m.avatar,
    coins: m.coins,
    xp: m.xp,
    level: m.level,
    gamesPlayed: m.gamesPlayed,
    gamesWon: m.gamesWon,
    totalWon: m.totalWon,
    totalWagered: m.totalWagered,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(leaderboardRef, {
    uid,
    username: m.username,
    avatar: m.avatar,
    level: m.level,
    totalWon: m.totalWon,
    gamesPlayed: m.gamesPlayed,
    gamesWon: m.gamesWon,
    isPublic: isPublicLeaderboard,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  lastSyncedFingerprint = fingerprintProfile(uid, seedProfile);
  return {
    ...seedProfile,
    ...m,
  };
}

/**
 * Syncs updated profile & leaderboard metrics to Firestore.
 * Skips no-op writes using an in-memory fingerprint.
 */
export async function syncProfileToCloud(
  uid: string,
  profile: UserProfile,
  force = false,
  isAnonymous = false
): Promise<boolean> {
  const fp = fingerprintProfile(uid, profile);
  if (!force && lastSyncedFingerprint === fp) {
    return false;
  }

  const m = normalizeProfileMetrics(profile);
  const userPath = `users/${uid}`;
  const leaderboardPath = `leaderboard/${uid}`;
  const userRef = doc(db, 'users', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);

  try {
    await updateDoc(userRef, {
      username: m.username,
      avatar: m.avatar,
      coins: m.coins,
      xp: m.xp,
      level: m.level,
      gamesPlayed: m.gamesPlayed,
      gamesWon: m.gamesWon,
      totalWon: m.totalWon,
      totalWagered: m.totalWagered,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  try {
    await setDoc(
      leaderboardRef,
      {
        uid,
        username: m.username,
        avatar: m.avatar,
        level: m.level,
        totalWon: m.totalWon,
        gamesPlayed: m.gamesPlayed,
        gamesWon: m.gamesWon,
        isPublic: !isAnonymous,
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, leaderboardPath);
  }

  lastSyncedFingerprint = fp;
  return true;
}

/**
 * Appends unsynced local wallet transactions to /users/{uid}/transactions/{txId}
 * (strictly append-only, bounded to max 5 per sync cycle to protect quota).
 */
export async function syncRecentTransactionsToCloud(
  uid: string,
  transactions: WalletTransaction[]
): Promise<void> {
  if (!transactions.length) return;

  const storageKey = `royal_ace_synced_tx_${uid}`;
  let syncedIds: string[] = [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) syncedIds = parsed;
    }
  } catch {
    syncedIds = [];
  }

  const syncedSet = new Set(syncedIds);
  const unsynced = transactions.filter(tx => !syncedSet.has(tx.id)).slice(0, 5);
  if (!unsynced.length) return;

  const batch = writeBatch(db);
  const newlyQueued: string[] = [];

  for (const tx of unsynced) {
    if (!(VALID_TX_TYPES as readonly string[]).includes(tx.type)) continue;
    const safeId = sanitizeDocId(tx.id);
    const amount = clampInt(tx.amount, 1, 10000000);
    const balanceAfter = clampInt(tx.balanceAfter, 0, 100000000);
    const description = (tx.description || 'Casino transaction').trim().slice(0, 160) || 'Casino transaction';

    const txRef = doc(db, 'users', uid, 'transactions', safeId);
    batch.set(txRef, {
      uid,
      type: tx.type,
      game: sanitizeGameSlug(tx.game),
      amount,
      balanceAfter,
      description,
      createdAt: serverTimestamp(),
    });
    newlyQueued.push(tx.id);
  }

  if (!newlyQueued.length) return;

  try {
    await batch.commit();
    const updatedSynced = [...newlyQueued, ...syncedIds].slice(0, 150);
    localStorage.setItem(storageKey, JSON.stringify(updatedSynced));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/transactions`);
  }
}

/**
 * One-time bounded fetch of public cloud leaderboard entries (zero PII).
 */
export async function fetchCloudLeaderboard(maxEntries = 50): Promise<CloudLeaderboardRecord[]> {
  const path = 'leaderboard';
  const q = query(
    collection(db, 'leaderboard'),
    where('isPublic', '==', true),
    limit(maxEntries)
  );

  try {
    const snapshot = await getDocs(q);
    const records: CloudLeaderboardRecord[] = snapshot.docs.map(d => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        username: sanitizeUsername(data.username),
        avatar: sanitizeAvatar(data.avatar),
        level: clampInt(data.level, 1, 1000),
        totalWon: clampInt(data.totalWon, 0, 1000000000),
        gamesPlayed: clampInt(data.gamesPlayed, 0, 10000000),
        gamesWon: clampInt(data.gamesWon, 0, 10000000),
        isPublic: Boolean(data.isPublic),
        updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : null,
      };
    });

    records.sort((a, b) => b.totalWon - a.totalWon);
    return records;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// LIVE CLOUD MULTIPLAYER ROOMS (Firestore /rooms, /members, /messages)
// ============================================================================

function generateCloudRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function subscribePublicCloudRooms(
  onRooms: (rooms: MultiplayerRoom[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'rooms'),
    where('isPublic', '==', true),
    where('status', '!=', 'closed'),
    limit(25)
  );

  return onSnapshot(
    q,
    snapshot => {
      const rooms: MultiplayerRoom[] = snapshot.docs.map(d => {
        const data = d.data();
        const createdAtMs =
          data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
        return {
          id: d.id,
          code: String(data.code || ''),
          name: sanitizeRoomName(data.name),
          gameId: data.gameId === 'blackjack' ? 'blackjack' : 'poker',
          hostId: String(data.hostId || ''),
          minBet: clampInt(data.minBet, 10, 10000),
          maxPlayers: clampInt(data.maxPlayers, 2, 6),
          players: [],
          status: data.status === 'in_game' ? 'in_game' : 'waiting',
          createdAt: createdAtMs,
          isPrivate: !data.isPublic,
        };
      });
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
  roomName: string,
  gameId: 'poker' | 'blackjack',
  minBet: number,
  isPublic = true
): Promise<MultiplayerRoom> {
  const code = generateCloudRoomCode();
  const roomId = `room_${code}`;
  const roomRef = doc(db, 'rooms', roomId);
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);

  const safeName = sanitizeRoomName(roomName);
  const safeMinBet = clampInt(minBet, 10, 10000);
  const safeUsername = sanitizeUsername(profile.username);
  const safeAvatar = sanitizeAvatar(profile.avatar);
  const safeChips = clampInt(profile.coins, 0, 100000000);

  const batch = writeBatch(db);
  batch.set(roomRef, {
    roomId,
    code,
    name: safeName,
    gameId,
    hostId: uid,
    minBet: safeMinBet,
    maxPlayers: 6,
    status: 'waiting',
    isPublic,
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
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}`);
  }

  return {
    id: roomId,
    code,
    name: safeName,
    gameId,
    hostId: uid,
    minBet: safeMinBet,
    maxPlayers: 6,
    players: [
      {
        id: uid,
        name: safeUsername,
        avatar: safeAvatar,
        chips: safeChips,
        isHost: true,
        isReady: true,
        lastActive: Date.now(),
      },
    ],
    status: 'waiting',
    createdAt: Date.now(),
    isPrivate: !isPublic,
  };
}

export async function joinCloudRoomByCode(
  uid: string,
  profile: UserProfile,
  rawCode: string
): Promise<{ success: boolean; room?: MultiplayerRoom; error?: string }> {
  const code = sanitizeRoomCode(rawCode);
  if (code.length !== 6) {
    return { success: false, error: 'Please enter a valid 6-character room code.' };
  }

  const roomId = `room_${code}`;
  const roomRef = doc(db, 'rooms', roomId);

  let roomSnap;
  try {
    roomSnap = await getDoc(roomRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${roomId}`);
  }

  if (!roomSnap.exists()) {
    return { success: false, error: 'Room code not found. Check the code and try again.' };
  }

  const data = roomSnap.data();
  if (data.status === 'closed') {
    return { success: false, error: 'This room has already been closed by the host.' };
  }

  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  const safeUsername = sanitizeUsername(profile.username);
  const safeAvatar = sanitizeAvatar(profile.avatar);
  const safeChips = clampInt(profile.coins, 0, 100000000);
  const isHost = data.hostId === uid;

  let existingMember;
  try {
    existingMember = await getDoc(memberRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${roomId}/members/${uid}`);
  }

  if (existingMember.exists()) {
    try {
      await updateDoc(memberRef, {
        name: safeUsername,
        avatar: safeAvatar,
        chips: safeChips,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/members/${uid}`);
    }
  } else {
    try {
      await setDoc(memberRef, {
        uid,
        roomId,
        name: safeUsername,
        avatar: safeAvatar,
        chips: safeChips,
        isHost,
        isReady: isHost,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomId}/members/${uid}`);
    }
  }

  const createdAtMs =
    data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();

  return {
    success: true,
    room: {
      id: roomId,
      code: String(data.code || code),
      name: sanitizeRoomName(data.name),
      gameId: data.gameId === 'blackjack' ? 'blackjack' : 'poker',
      hostId: String(data.hostId || ''),
      minBet: clampInt(data.minBet, 10, 10000),
      maxPlayers: clampInt(data.maxPlayers, 2, 6),
      players: [],
      status: data.status === 'in_game' ? 'in_game' : 'waiting',
      createdAt: createdAtMs,
      isPrivate: !data.isPublic,
    },
  };
}

export function subscribeToCloudRoom(
  roomId: string,
  callbacks: {
    onRoom: (roomMeta: Omit<MultiplayerRoom, 'players'> | null) => void;
    onMembers: (members: MultiplayerPlayer[]) => void;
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
      const data = snap.data();
      if (data.status === 'closed') {
        callbacks.onRoom(null);
        return;
      }
      const createdAtMs =
        data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
      callbacks.onRoom({
        id: snap.id,
        code: String(data.code || ''),
        name: sanitizeRoomName(data.name),
        gameId: data.gameId === 'blackjack' ? 'blackjack' : 'poker',
        hostId: String(data.hostId || ''),
        minBet: clampInt(data.minBet, 10, 10000),
        maxPlayers: clampInt(data.maxPlayers, 2, 6),
        status: data.status === 'in_game' ? 'in_game' : 'waiting',
        createdAt: createdAtMs,
        isPrivate: !data.isPublic,
      });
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
      const members: MultiplayerPlayer[] = snap.docs.map(d => {
        const data = d.data();
        const joinedAtMs =
          data.joinedAt instanceof Timestamp ? data.joinedAt.toMillis() : Date.now();
        return {
          id: String(data.uid || d.id),
          name: sanitizeUsername(data.name),
          avatar: sanitizeAvatar(data.avatar),
          chips: clampInt(data.chips, 0, 100000000),
          isHost: Boolean(data.isHost),
          isReady: Boolean(data.isReady),
          lastActive: joinedAtMs,
        };
      });
      members.sort((a, b) => (a.isHost === b.isHost ? a.lastActive - b.lastActive : a.isHost ? -1 : 1));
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

  const messagesQuery = query(
    collection(db, 'rooms', roomId, 'messages'),
    where('roomId', '==', roomId),
    limit(50)
  );
  const unsubMessages = onSnapshot(
    messagesQuery,
    snap => {
      const messages: ChatMessage[] = snap.docs.map(d => {
        const data = d.data();
        const ts = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
        return {
          id: d.id,
          senderId: String(data.senderId || ''),
          senderName: sanitizeUsername(data.senderName),
          text: String(data.text || ''),
          timestamp: ts,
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
    unsubMessages();
  };
}

export async function toggleCloudMemberReady(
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
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/members/${uid}`);
  }
}

export async function startCloudRoomGame(roomId: string): Promise<void> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await updateDoc(roomRef, {
      status: 'in_game',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function leaveCloudRoom(
  roomId: string,
  uid: string,
  isHost: boolean
): Promise<void> {
  const memberRef = doc(db, 'rooms', roomId, 'members', uid);
  try {
    await deleteDoc(memberRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/members/${uid}`);
  }

  if (isHost) {
    const roomRef = doc(db, 'rooms', roomId);
    try {
      await updateDoc(roomRef, {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
    }
  }
}

export async function sendCloudRoomMessage(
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
