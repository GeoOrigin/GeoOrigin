# GeoOrigin Firestore Security Specification

## Data Invariants
1. `dailyDays/{date}/submissions/{playerId}` documents must strictly match `{date}` (`YYYY-MM-DD`) and `{playerId}` (`^[a-zA-Z0-9_\-]+$`), enforce integer bounds (`0 <= totalScore <= 600`, `0 <= totalAttempts <= 35`, `0 <= solvedCount <= 5`), reject unknown shadow fields, and stamp `submittedAt == request.time`.
2. `analyticsDaily/{date}` and `analyticsInventions/{inventionId}` may only be read or deleted by a verified owner (`isAdmin()`). Unauthenticated game clients may only create `0..1` initialized counters or atomically increment counters by `+0` or `+1` per request (preventing counter resets or negative tampering).
3. `analyticsDaily/{date}/visitors/{visitorHash}` enforces Master Gate / Atomicity (`existsAfter(/databases/$(database)/documents/analyticsDaily/$(date))`), strictly checks 16-char lowercase hex hashes (`^[a-f0-9]{16}$`), stamps `firstSeenAt == request.time`, and restricts reads/lists to `isAdmin()`.
4. Owner privileges require `request.auth != null`, `request.auth.token.email == 'linus.klitzner@gmail.com'`, and `request.auth.token.email_verified == true` (or explicit membership in `/admins/{uid}`). Unverified emails are always denied.
5. All unknown collections fall back to `allow read, write: if false`.

## Dirty Dozen Adversarial Payloads
1. Shadow field injection on submission create (`{ ..., isAdmin: true }`) -> `PERMISSION_DENIED`.
2. Out-of-bounds score manipulation (`{ totalScore: 9999 }`) -> `PERMISSION_DENIED`.
3. Client timestamp spoofing (`{ submittedAt: "2020-01-01T00:00:00Z" }`) -> `PERMISSION_DENIED`.
4. Path-mismatch spoofing (`date: "2026-12-01"` inside `/dailyDays/2026-11-30/submissions/abc123`) -> `PERMISSION_DENIED`.
5. Oversized ID poisoning (`playerId` length > 80 or invalid chars `../admin`) -> `PERMISSION_DENIED`.
6. Unauthenticated read of private owner metrics (`/analyticsDaily/2026-11-30`) -> `PERMISSION_DENIED`.
7. Unauthenticated list scraping of `/analyticsInventions` -> `PERMISSION_DENIED`.
8. Counter reset/rollback attack on `analyticsDaily` (`pageViews: 0` when existing is `50`) -> `PERMISSION_DENIED`.
9. Massive increment attack on `analyticsDaily` (`pageViews: existing + 500`) -> `PERMISSION_DENIED`.
10. Spoofed unverified admin email (`email: 'linus.klitzner@gmail.com', email_verified: false`) -> `PERMISSION_DENIED`.
11. Self-promotion write to `/admins/{attackerUid}` by non-admin -> `PERMISSION_DENIED`.
12. Orphaned visitor record write without parent `analyticsDaily/{date}` document -> `PERMISSION_DENIED`.
