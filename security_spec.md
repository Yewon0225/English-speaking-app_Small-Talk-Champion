# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}` and `/users/{userId}/savedSentences/{sentenceId}` is strictly private to the authenticated user whose `request.auth.uid == userId`. No cross-user reads, lists, creates, updates, or deletes are permitted.
2. **Verified Email Requirement**: All write operations require `request.auth.token.email_verified == true`.
3. **Master Gate Relational Integrity**: A `savedSentences` document under `/users/{userId}/savedSentences/{sentenceId}` can only be read (`get`), created, or deleted if the parent `/users/{userId}` document exists.
4. **No Shadow Fields**: Both `create` and `update` enforce strict allowlists (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly(...)` on update) preventing ghost or privilege-escalation fields (`isAdmin`, `role`, etc.).
5. **Immutable Identity & Timestamps**: `uid` and `createdAt` cannot be modified after creation. `createdAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on creation and update.
6. **Bounded Resource Sizes**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars). All strings and lists (`completedVerbIds` <= 50, `verbStars` <= 50 keys, `pronunciationScores` <= 50 keys) enforce strict maximum sizes.
7. **Secure List Queries**: `/users` cannot be listed. `/users/{userId}/savedSentences` can only be listed by `isOwner(userId)` where `resource.data.uid == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Profile Read**: Unauthenticated client attempts `get` on `/users/userA`.
2. **Cross-User Profile Read (PII/Data Leak)**: `userB` attempts `get` on `/users/userA`.
3. **User Collection Scraping**: `userA` attempts `list` on `/users`.
4. **Unverified Email Write**: `userA` with `email_verified: false` attempts `create` on `/users/userA`.
5. **Identity Spoofing on Create**: `userA` attempts `create` on `/users/userA` with `uid: "userB"`.
6. **Shadow Field Injection on Create**: `userA` attempts `create` on `/users/userA` with extra field `isAdmin: true`.
7. **Timestamp Forgery on Create**: `userA` attempts `create` on `/users/userA` with client-forged `createdAt` not equal to `request.time`.
8. **Immutable Field Tampering on Update**: `userA` attempts `update` on `/users/userA` modifying `uid` or `createdAt`.
9. **Value Poisoning on Update**: `userA` attempts `update` on `/users/userA` setting `xp: "999999"` (wrong type) or `displayName` > 100 chars.
10. **Unbounded Array / List Poisoning**: `userA` attempts `update` on `/users/userA` with `completedVerbIds` containing > 50 elements or non-integer first element.
11. **Orphaned Subcollection Write**: `userA` attempts `create` on `/users/userA/savedSentences/sent1` when parent `/users/userA` does not exist.
12. **Path Variable ID Poisoning & Invalid Enum**: `userA` attempts `create` on `/users/userA/savedSentences/bad$id!` or with `type: "admin_note"` or `english` > 300 chars.
