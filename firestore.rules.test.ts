// Verification specification for SterlingQuant Firestore Security Rules
// Ensures all 12 Dirty Dozen adversarial payloads are blocked by firestore.rules.

export const DIRTY_DOZEN_TESTS = [
  { id: 1, name: 'Unauthenticated read on /users/u1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email create on /users/u1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-user read on /users/u2/journal/j1', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing uid: u2 at /users/u1', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow field injection isAdmin: true', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Oversized displayName > 80 chars', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Immutable ownerId mutation on update', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Invalid pair enum BTC/USD', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Oversized notes > 1000 chars', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Terminal SignalSnapshot status reopen', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Path ID poisoning invalid characters', expected: 'PERMISSION_DENIED' },
] as const;
