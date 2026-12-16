# SterlingQuant Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}`, `/users/{userId}/journal/{entryId}`, and `/users/{userId}/signalSnapshots/{snapshotId}` can only be read or mutated by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every subcollection write checks parent user profile existence (`exists(/databases/$(database)/documents/users/$(userId))`) or enforces path-bound owner integrity (`incoming().ownerId == userId`).
3. Terminal trade outcomes (`TP2_HIT`, `SL_HIT`, `EXPIRED`, `CANCELLED`) lock `SignalSnapshot` and `TradeJournalEntry` outcome transitions unless explicitly annotated by the owner's allowed `notes` update on journal entries.
4. `createdAt` and `ownerId`/`uid` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on update.
5. All string fields enforce strict `.size()` bounds and IDs match `^[a-zA-Z0-9_\-]+$`.

## 2. Dirty Dozen Payloads (Expected PERMISSION_DENIED)
1. Unauthenticated read on `/users/u1`
2. Unverified email (`email_verified: false`) create on `/users/u1`
3. Cross-user read on `/users/u2/journal/j1` by `u1`
4. Identity spoofing on create: `uid: "u2"` at `/users/u1`
5. Shadow field injection (`isAdmin: true`) on `/users/u1`
6. Oversized `displayName` (> 80 chars) on `/users/u1`
7. Client-forged `createdAt` (non-`request.time`) on `/users/u1/journal/j1`
8. Mutating `ownerId` on update of `/users/u1/journal/j1`
9. Invalid pair enum (`BTC/USD`) on `/users/u1/journal/j1`
10. Oversized `notes` (> 1000 chars) on `/users/u1/journal/j1`
11. Updating a terminal `SignalSnapshot` (`status: 'TP2_HIT'`) back to `ACTIVE`
12. Path ID poisoning (> 128 chars or invalid chars) on `/users/u1/journal/bad$id`
