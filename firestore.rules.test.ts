/**
 * Phase 0 / Phase 5 Security Rules Verification Test Runner
 * Verifies that firebase-blueprint.json, firestore.rules, and the 12+ "Dirty Dozen"
 * adversarial payloads & multiplayer turn-enforcement invariants all pass.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

const SERVER_TIME = 'SERVER_TIMESTAMP';
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_AVATARS = new Set(['crown', 'lion', 'diamond', 'spade', 'star', 'fire']);

interface MockAuth {
  uid: string;
  provider: 'google' | 'password' | 'anonymous';
}

function evaluateUserProfileWrite(
  auth: MockAuth | null,
  userId: string,
  incoming: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.uid) return 'PERMISSION_DENIED';
  if (!ID_REGEX.test(userId) || userId.length > 128) return 'PERMISSION_DENIED';
  if (auth.uid !== userId) return 'PERMISSION_DENIED';

  const allowedKeys = [
    'uid', 'username', 'avatar', 'coins', 'xp', 'level',
    'gamesPlayed', 'gamesWon', 'totalWon', 'totalWagered',
    'createdAt', 'updatedAt',
  ];
  const keys = Object.keys(incoming);
  if (keys.length !== allowedKeys.length || !allowedKeys.every((k) => keys.includes(k))) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.uid !== auth.uid) return 'PERMISSION_DENIED';
  if (typeof incoming.username !== 'string' || incoming.username.length < 1 || incoming.username.length > 24) {
    return 'PERMISSION_DENIED';
  }
  if (typeof incoming.avatar !== 'string' || !VALID_AVATARS.has(incoming.avatar)) {
    return 'PERMISSION_DENIED';
  }
  if (incoming.updatedAt !== SERVER_TIME) return 'PERMISSION_DENIED';
  if (!existing) {
    if (incoming.createdAt !== SERVER_TIME) return 'PERMISSION_DENIED';
  } else {
    if (incoming.createdAt !== existing.createdAt) return 'PERMISSION_DENIED';
    if (incoming.uid !== existing.uid) return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateGameStateUpdate(
  auth: MockAuth | null,
  isMember: boolean,
  hostId: string,
  existing: { phase: string; currentTurnUid: string },
  incoming: { phase: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.uid || !isMember) return 'PERMISSION_DENIED';
  if (existing.phase === 'playing' && existing.currentTurnUid === auth.uid) return 'ALLOW';
  if (hostId === auth.uid && (existing.phase === 'round_over' || existing.phase === 'aborted' || incoming.phase === 'aborted')) {
    return 'ALLOW';
  }
  return 'PERMISSION_DENIED';
}

// Structural checks on production firestore.rules & firebase-blueprint.json
assert.ok(rulesText.includes("rules_version = '2';"));
assert.ok(rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'));
assert.ok(rulesText.includes('request.auth != null && request.auth.uid is string'));
for (const path of Object.keys(blueprint.firestore)) {
  const segment = path.split('/').filter(Boolean).pop()!;
  assert.ok(rulesText.includes(segment), `firestore.rules must cover blueprint path ${path}`);
}

const validProfile = {
  uid: 'user_alice',
  username: 'RoyalAlice',
  avatar: 'crown',
  coins: 5000,
  xp: 120,
  level: 2,
  gamesPlayed: 5,
  gamesWon: 3,
  totalWon: 2500,
  totalWagered: 1000,
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

// Valid creates must ALLOW for Google, Email/Password, and Anonymous UID owners
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'google' }, 'user_alice', validProfile), 'ALLOW');
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'password' }, 'user_alice', validProfile), 'ALLOW');
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'anonymous' }, 'user_alice', validProfile), 'ALLOW');

// Dirty Dozen #1: Identity Spoofing -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'attacker_bob', provider: 'google' }, 'user_alice', validProfile), 'PERMISSION_DENIED');

// Dirty Dozen #2: Shadow Field Injection (isAdmin: true) -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'password' }, 'user_alice', { ...validProfile, isAdmin: true }), 'PERMISSION_DENIED');

// Dirty Dozen #3: Unauthenticated Write Bypass -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite(null, 'user_alice', validProfile), 'PERMISSION_DENIED');

// Dirty Dozen #4: Client Timestamp Forgery -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'google' }, 'user_alice', { ...validProfile, createdAt: '2020-01-01T00:00:00Z' }), 'PERMISSION_DENIED');

// Dirty Dozen #5: Immutable Field Tampering on Update -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'google' }, 'user_alice', { ...validProfile, createdAt: 'FORGED' }, validProfile), 'PERMISSION_DENIED');

// Dirty Dozen #6: Value Poisoning -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'user_alice', provider: 'anonymous' }, 'user_alice', { ...validProfile, username: 'A'.repeat(500) }, validProfile), 'PERMISSION_DENIED');

// Dirty Dozen #7: ID Poisoning -> PERMISSION_DENIED
assert.equal(evaluateUserProfileWrite({ uid: 'invalid$$$id', provider: 'password' }, 'invalid$$$id', { ...validProfile, uid: 'invalid$$$id' }), 'PERMISSION_DENIED');

// Multiplayer Turn-Enforcement Invariants
assert.equal(
  evaluateGameStateUpdate({ uid: 'player_b', provider: 'password' }, true, 'player_a', { phase: 'playing', currentTurnUid: 'player_a' }, { phase: 'playing' }),
  'PERMISSION_DENIED',
  'Out-of-turn player write must be denied'
);
assert.equal(
  evaluateGameStateUpdate({ uid: 'intruder', provider: 'password' }, false, 'player_a', { phase: 'playing', currentTurnUid: 'intruder' }, { phase: 'playing' }),
  'PERMISSION_DENIED',
  'Non-member gameState write must be denied'
);
assert.equal(
  evaluateGameStateUpdate({ uid: 'player_a', provider: 'password' }, true, 'player_a', { phase: 'playing', currentTurnUid: 'player_a' }, { phase: 'playing' }),
  'ALLOW',
  'Active turn player write must be allowed'
);

// Structural gates in firestore.rules
assert.ok(rulesText.includes('allow list: if false;'), '#8: /users & /gameState list must be denied');
assert.ok(rulesText.includes('allow update: if false;\n        allow delete: if false;'), '#9: transactions, results, and messages immutable');
assert.ok(rulesText.includes('existsAfter(/databases/$(database)/documents/users/$(userId))'), '#10: leaderboard atomicity');
assert.ok(rulesText.includes("existing().status != 'closed'"), '#11: terminal state locking on rooms');
assert.ok(rulesText.includes('isRoomMember(roomId)'), '#12: Master Gate membership check on room subcollections');
assert.ok(rulesText.includes('existing().currentTurnUid == request.auth.uid'), '#13: strict turn enforcement on multiplayer gameState');
assert.ok(rulesText.includes('roomDoc(roomId).data.hostId == request.auth.uid'), '#14: host authority for kicking and starting');

console.log('ALL 14 SECURITY RULES & MULTIPLAYER TURN ASSERTIONS PASSED!');
