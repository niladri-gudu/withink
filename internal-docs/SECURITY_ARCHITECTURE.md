# Withink — Security Architecture

Last updated: 2026-12-11 · Branch `dev` · HEAD `b37b7a3`

This document describes the security architecture **as implemented**, not as
intended. Statements marked _verified_ were confirmed by reading the code paths
named and by the tests listed in `SECURITY_AUDIT_REPORT.md`. Statements marked
_unverified_ or _limitation_ are not guarantees.

---

## 1. Trust boundaries

```
┌──────────────────────────── client (browser / Expo) ────────────────────────────┐
│ Diary Password ──PBKDF2──► wrapper key ──AES-GCM unwrap──► master key (AES-256)  │
│ master key ──AES-GCM──► metadata / document / queue / memory index ciphertext   │
└───────────────┬──────────────────────────────────────────────────────────────────┘
                │ HTTPS: ciphertext content + plaintext metadata + session cookie
┌───────────────▼──────────────── server (Next.js / Better Auth) ─────────────────┐
│ Mongo: entries (ciphertext for ZK), users, sessions, settings, notebooks, push  │
│ Redis: derived caches (entry version, encryption settings, rate limits)         │
│ R2: media objects under `<env>-{journal,avatars,system}/<userId>/`              │
│ Deletion-log bucket (separate, append-only; no journal content)                 │
│ Outbound: Expo push, Web Push, optional Sentry, Vercel logs/Speed Insights      │
└──────────────────────────────────────────────────────────────────────────────────┘
```

- The **server is never trusted with plaintext** for a zero-knowledge (ZK)
  account. It stores and returns opaque ciphertext blobs.
- The **client is untrusted** for every write: server actions/APIs re-derive the
  user id from the session and refuse plaintext content fields for ZK accounts.
- Legacy (pre-ZK) accounts are the exception: their rows are encrypted with a
  server-held key (`ENCRYPTION_KEY`, AES-256-GCM `iv:authTag:ciphertext`) and the
  server can read them. That is a migration state, not a privacy guarantee.

## 2. Encryption

| Element | Implementation | Verified |
| --- | --- | --- |
| Master key | AES-256-GCM, random 32 bytes, generated client-side (`generateMasterKey`), extractable | yes |
| Password KDF | PBKDF2-HMAC-SHA256, per-account 16-byte salt, per-account iteration count (default **600,000**; legacy **100,000**; clamped 100k–2M) | yes |
| Password wrap | `verificationCiphertext = AES-GCM(masterKeyHex, deriveKDF(password))`, format `ivHex:ciphertextHex` | yes |
| Unlock | derive → AES-GCM decrypt verifier → import master key; failure evicts the cached wrapper key | yes |
| Content | Each of `title`, `contentHtml`, `contentText`, `contentJson` encrypted independently with a fresh 12-byte IV; ciphertext includes the 16-byte GCM tag | yes |
| Unlock proof | HKDF-SHA256(master key, info `withink-unlock-proof-v1`) → 32-byte hex; server stores only `sha256(proof)` | yes |
| Recovery key | 160-bit base32 code; HKDF-SHA256 → AES-GCM key wrapping the master key; server stores ciphertext, salt, and `sha256(code)` | yes |
| Password rotation | Requires a valid unlock proof; re-wraps the **same** master key under a new salt/password; entries unchanged | yes |
| Recovery reset | Verifies code hash + unlock proof, re-wraps under the new password, rotates salt/iterations; master key unchanged | yes |

Key points:

- The diary password and master key **never leave the device**. The server sees
  only the wrapped verifier, the recovery wrap, and hashes of the code/proof.
- The recovery code and unlock proof are high-entropy, so HKDF/SHA-256 (fast)
  is acceptable; the password is human-chosen, so PBKDF2 (slow) is used.
- There is **no insecure fallback**: a ZK account's content write must be
  ciphertext-shaped or empty (`isEncryptedOrEmpty`), enforced both in Server
  Actions and the HTTP sync route.

## 3. Key and plaintext lifecycle

**Key material**

- The derived wrapper key lives only in a memory-only cache keyed by
  `(iterations, salt, sha256(password))`; it is never persisted and is cleared
  on lock. A wrong attempt is evicted so it cannot poison a later correct one.
- The master key lives only in React state/refs. `lock()` clears it, clears the
  wrapper cache, the decrypted timeline cache, the media cache, and the memory
  instrument.
- `sessionStorage`/`localStorage` are actively purged of the legacy
  `withink_master_key` key on boot.
- Native: the master key is memory-only except for the **opt-in biometric
  slot**, which stores the raw key in SecureStore with
  `requireAuthentication` + `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. The OS biometric
  gate, not the diary password, protects that slot (documented tradeoff).

**Plaintext locations** (all released on lock unless noted)

- React state / component props (editor, timeline, flashbacks).
- Module-level decrypted timeline cache, keyed by the `CryptoKey` object so a
  new unlock cannot reuse it.
- Memory Instrument corpus (decrypted in memory; the persisted index is
  encrypted).
- Media lightbox cache; cloud-restore backup (stores the **old encrypted**
  document in localStorage, not plaintext).
- Server-side plaintext exists only for legacy accounts and during the
  one-shot migration fetch.

**Limitations**

- JavaScript/Hermes garbage collection cannot guarantee that plaintext is
  zeroed. Releasing references is best-effort; crash dumps and the OS page file
  are outside the app's control.
- The mobile KDF WebView and editor WebView keep decrypted material/password
  strings in their heaps for their lifetime; the crypto bridge is mounted for
  the app session.
- Native authentication stores device push data in SecureStore; `profile`
  (email/name/salt) and `notebooks` names are plaintext in SQLite, while all
  journal fields are ciphertext.

## 4. Ciphertext at rest

**Web (IndexedDB `diary_cache`, v7)**

| Store | Contents | Protection |
| --- | --- | --- |
| `metadata_cache` | encrypted timeline row | AES-GCM |
| `document_cache` | encrypted full document | AES-GCM |
| `sync_queue` | encrypted pending write | AES-GCM |
| `memory_index` | encrypted Memory Instrument index | AES-GCM |
| `sync_conflicts` | server ciphertext snapshot | ciphertext |
| `sync_index` | `{date, updatedAt, v, rev}` | plaintext (mirrors Mongo) |
| `profile` | account id, encryption settings, display hint | plaintext (non-secret) |
| `notebooks` | notebook names | plaintext, account-scoped |

Journal-store keys are prefixed `<accountId>\0<key>`. The active account id is
mirrored in `localStorage` (`withink-active-account`) so every bundle instance
agrees. The profile record is intentionally unscoped: it describes which
account the browser currently belongs to.

**Native (SQLite `withink.db`, `local_kv(store,key,value)`)**

- `metadata`, `document`, `sync_queue`, `memory_index` values are AES-GCM
  ciphertext.
- `sync_index`, `profile` (email/name/salt), `notebooks` are plaintext.
- The SQLite file itself is not encrypted; field-level encryption is the
  boundary. There is **no per-account key prefix**; isolation relies on
  clearing the store on sign-out.

**Server (Mongo)**

- Entries: `title`, `contentHtml`, `contentText`, `contentJson` are ciphertext
  for ZK accounts; `date`, `mood`, `wordCount`, `rev`, `notebookId`,
  `createdAt`, `updatedAt`, tombstone `deletedAt` are plaintext.
- A deleted entry is a tombstone: content is cleared, `deletedAt` set, `rev`
  incremented. Tombstones are retained until the maintenance window purges them
  (comfortably longer than any realistic offline period).
- Letters follow the same pattern; `sealed`/`unlockDate` are enforced
  server-side for ZK reads.

## 5. Server-visible metadata

The server can see: account email/name, session, plan/billing, entry dates,
mood, word counts, timestamps, revision, notebook association, media object
keys, device push tokens, notification preferences, and scrubbed error reports.

The server cannot see (ZK accounts): titles, bodies, documents, the master key,
the diary password, the recovery code (only its hash), or the unlock proof (only
a hash of it).

## 6. Account isolation

- Every repository query is scoped by the authenticated `userId`
  (`findOne({ userId, ... })`, `deleteMany({ userId })`). Client-supplied ids
  (notebook, letter, media key) are ownership-checked or coerced to the user's
  own default.
- Local journal stores are account-namespaced. `setAccountScope` bumps a
  monotonic **scope epoch** on a genuine account change; async flush/pull loops
  capture the epoch and abort before writing if it moved, so a request started
  for account A cannot land in account B's namespace.
- Sign-out flushes or refuses pending edits, then clears only the current
  account's local rows (including the encrypted memory index), the profile
  record, and service-worker caches. Another account's encrypted rows and
  pending queue are preserved.
- Sync is single-flight; a pull never fetches or prunes a date with a pending
  local edit.

## 7. Synchronization, conflicts, recovery

- **Push**: decrypt the encrypted queue item locally, re-encrypt each field for
  the wire, send `baseRev`, and on success compare-and-delete the queue item
  (a newer edit stays queued and its observed revision is advanced). Terminal
  rejections keep the encrypted item but stop claiming it is syncing.
- **Pull**: compare the server manifest against the plaintext sync index;
  tombstones are authoritative and prune immediately; pending dates are never
  fetched/pruned; each ingested row is decrypted **strictly** — a corrupt or
  wrong-key row fails ingestion (the local copy is kept and the pull retries)
  rather than writing a blank document.
- **Conflicts**: server rejects stale `baseRev` (or a write over a tombstone)
  with `conflict`/`deleted` + `serverRev`; both versions are preserved until the
  user chooses. "Use this device" re-pushes over the server revision (restoring
  explicitly after a deletion); "use latest" adopts the server snapshot.
- **Deletion**: local four-store purge plus the conflict snapshot; the server
  writes the tombstone and an immutable event to the independent deletion-log
  bucket. Restores are recorded too, so a disaster-recovery fold cannot
  resurrect a deliberately deleted page.
- **Backups**: the R2 mirror and deletion log are separate from Mongo; restore
  must apply the deletion log. Backup content is ciphertext for ZK accounts.

## 8. Deletion responsibilities

| Operation | Client | Server | Independent systems |
| --- | --- | --- | --- |
| Entry delete | purge metadata/document/queue/index/conflict | tombstone + clear content + rev bump | `entry.deleted` event |
| Entry restore | re-push with `restore` | un-tombstone + rev bump | `entry.restored` event |
| Sign-out | flush/refuse pending; clear current account + SW caches | invalidate/no session | — |
| Account delete | clear current account cache | re-auth; cancel billing; delete entries, settings, feedback, letters, billing, notebooks, push tokens/subscriptions/notification settings; invalidate Redis; purge R2 namespaces; delete Better Auth records | `account.deleted` event retained |

`account.deleted` is written **before** the destructive steps so a later restore
cannot resurrect the account. If the deletion log is unconfigured/unreachable,
deletion still succeeds but recovery must report PARTIAL.

## 9. Outbound data inventory

| Destination | Data | Plaintext? |
| --- | --- | --- |
| First-party `/api/*` | encrypted entry/letter fields + metadata; media | ciphertext content |
| Expo push / Web Push | static reminder copy, token | no journal content |
| Cloudflare R2 | media bytes | user images |
| Sentry (optional) | scrubbed error events; request bodies disabled; console breadcrumbs dropped | scrubbed |
| `/api/monitoring/errors` → server log | message/stack scrubbed; URL reduced to origin+path (query/hash dropped) | scrubbed |
| Vercel Speed Insights | web-vitals timings | no content |
| Dodo (inbound webhook) | billing metadata | no content |

No analytics SDK, LLM call, or third-party script other than Sentry (conditional)
and Speed Insights exists in the app source. The Memory Instrument and local
search make no network calls.

## 10. Assumptions and known limitations

1. Plaintext cannot be guaranteed wiped from a garbage-collected runtime or the
   OS page file.
2. Native biometric unlock stores the raw master key in the OS keystore; the OS
   gate is the boundary.
3. Native SQLite is field-encrypted but not file-encrypted, has no per-account
   key prefix, and relies on clearing on sign-out. Android Auto Backup may
   include the database unless the generated backup rules exclude it — verify
   the prebuild output before release.
4. The Memory Instrument index is encrypted with the journal master key rather
   than a purpose-derived sub-key (no demonstrated break; hygiene).
5. Legacy (pre-ZK) accounts are server-readable by design; the migration path
   now fails closed if a legacy row cannot be authenticated.
6. Media upload quota uses a client-declared size and the Redis counter fails
   open if Redis is unavailable.
7. A typed search term reaches the server only for legacy server search; ZK
   search is entirely local.
8. Session cookie cache is 60 s, so sign-out/password-reset revocation can take
   up to a minute to propagate to other tabs.
9. Cron routes still accept the secret as a query parameter (header preferred).
10. Recovery, conflict resolution, and deletion rely on the documented backup
    and retention runbooks; the app cannot prove remote backup retention.
