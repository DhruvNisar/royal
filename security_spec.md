# ROYAL ACE — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Private Profile Ownership & PII Isolation**: `/users/{userId}` can ONLY be read, created, or updated by the authenticated, email-verified user whose `request.auth.uid == userId`. Collection listing (`/users`) is unconditionally denied.
2. **Wallet Transaction Master Gate & Immutability**: `/users/{userId}/transactions/{transactionId}` requires the parent `/users/{userId}` document to exist, enforces `uid == request.auth.uid == userId`, is strictly append-only (`update` and `delete` denied), and enforces `createdAt == request.time`.
3. **Split Public Leaderboard with Zero PII**: `/leaderboard/{userId}` stores only public nickname, avatar key, level, and aggregate win stats (never email, phone, or private account data). Writes require `isOwner(userId)` and atomic/existing `/users/{userId}` via `existsAfter()`. Public listing requires `resource.data.isPublic == true`.
4. **Multiplayer Room Lifecycle & Terminal Locking**: `/rooms/{roomId}` enforces `hostId == request.auth.uid` on creation, `status == 'waiting'` initially, immutable `hostId`/`roomId`/`code`/`createdAt`, action-scoped updates (`status` transitions by host only), and strict terminal locking once `status == 'closed'`.
5. **Master Gate Membership & Instant Revocation**: `/rooms/{roomId}/members/{memberId}` requires the parent room to exist and not be `'closed'`. `/rooms/{roomId}/messages/{messageId}` requires both parent room existence AND active membership (`exists(/databases/$(database)/documents/rooms/$(roomId)/members/$(request.auth.uid))`), so leaving a room synchronously revokes all message reads and writes.
6. **Temporal & Structural Integrity**: Every `createdAt`/`updatedAt` field must equal `request.time`, every string has explicit `.size()` bounds, every document ID is validated via `isValidId()`, and every `create`/`update` enforces strict `hasOnly()` key allowlists.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)

| # | Attack Category | Target Path | Malicious Payload / Action | Expected Guard |
|---|---|---|---|---|
| 1 | **Identity Spoofing** | `/users/victim_uid` (create) | `{ uid: "victim_uid", ... }` signed in as `attacker_uid` | `isOwner(userId)` + `incoming().uid == request.auth.uid` |
| 2 | **Shadow / Ghost Field Injection** | `/users/attacker_uid` (create/update) | `{ ...validProfile, isAdmin: true }` | `keys().hasOnly(...)` / `affectedKeys().hasOnly(...)` |
| 3 | **Unverified Email Bypass** | `/users/attacker_uid` (create) | Valid payload with `email_verified: false` | `isVerifiedUser()` requires `request.auth.token.email_verified == true` |
| 4 | **Client Timestamp Forgery** | `/users/attacker_uid` (create) | `{ ...validProfile, createdAt: "2020-01-01T00:00:00Z" }` | `incoming().createdAt == request.time` |
| 5 | **Immutable Field Tampering** | `/users/attacker_uid` (update) | Updating `createdAt` or `uid` on existing profile | `affectedKeys().hasOnly(...)` + `incoming().uid == existing().uid` |
| 6 | **Value Poisoning / Oversized String** | `/users/attacker_uid` (update) | `{ username: "A".repeat(500), updatedAt: request.time }` | `isValidUserProfile(incoming())` enforces `username.size() <= 24` |
| 7 | **ID Poisoning Attack** | `/rooms/invalid$$$id` (create) | Document ID containing special chars or >128 bytes | `isValidId(roomId)` regex `^[a-zA-Z0-9_\-]+$` |
| 8 | **Cross-User PII Read / Scraping** | `/users/victim_uid` (get) or `/users` (list) | Authenticated non-owner reads another user's private doc | `allow get: if isOwner(userId); allow list: if false;` |
| 9 | **Ledger Tampering** | `/users/attacker_uid/transactions/tx1` (update/delete) | Attempting to modify or erase wallet transaction history | `allow update, delete: if false;` |
| 10 | **Orphaned Leaderboard Write** | `/leaderboard/ghost_uid` (create) | Writing leaderboard entry without an existing `/users/ghost_uid` doc | `existsAfter(/databases/$(database)/documents/users/$(userId))` |
| 11 | **Terminal State Violation** | `/rooms/room_1` (update) | Host tries to reopen a `'closed'` room back to `'waiting'` | `existing().status != 'closed'` terminal lock |
| 12 | **Non-Member Chat Injection** | `/rooms/room_1/messages/msg_1` (create) | Authenticated user who is NOT in `/rooms/room_1/members` posts message | Master Gate `isRoomMember(roomId)` |
