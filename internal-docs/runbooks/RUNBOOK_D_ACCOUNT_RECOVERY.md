# Runbook D — Account Recovery

Status: **Documented.** The recovery flow itself is verified in real Chromium
(Phase 4A/4B.1 and the Phase 4C DR drill). Support procedures are operational.

---

## 1. The promise and the boundary

A user who forgets their Diary Password recovers with their **one-time Recovery
Key** and sets a new Diary Password. Existing entries decrypt because recovery
**re-wraps the same master key** — it never re-encrypts entries.

Operators **cannot** recover a zero-knowledge diary. The backend holds only
ciphertext and wrapping material; there is no server-side master key, Diary
Password, or Recovery Key. Never ask a user for their Recovery Key, Diary
Password, or master key, and never request that they paste ciphertext.

### What an operator can and cannot do

| Situation | Operator can | Operator cannot |
|---|---|---|
| User forgot Diary Password, has Recovery Key | Guide them to the in-app recovery screen. | Reset the password for them or read entries. |
| User lost the Recovery Key | Explain that ZK data is unrecoverable without it. | Bypass encryption. |
| Account row / settings lost to infra failure | Restore the account + `clientencryptionsettings` from a verified backup (Runbook A). | Decrypt anything after restore. |
| Corrupted recovery wrap | Restore the settings row from backup, or ask the user to replace the key from an unlocked device. | Forge a wrap. |
| User has an old device still unlocked | They can create/replace a Recovery Key in Settings. | Extract the master key from their device. |

---

## 2. User-facing recovery flow (verified)

1. Sign in on the new device with the account email/password.
2. The diary shows the Diary Password gate.
3. Choose **“Forgot your Diary Password?”**.
4. Enter the Recovery Key (format `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`;
   letters A–Z and digits 2–7) and a new Diary Password (twice).
5. **Reset Diary Password**. The app unwraps the master key with the recovery
   key, re-wraps it under the new password, verifies the bound unlock proof, and
   mints an unlock session.
6. Entries decrypt with their original ciphertext. Reloading requires the **new**
   password; the old password is rejected.

Prerequisites: an authenticated session (sign in first), and recovery material
on file (`recoveryCiphertext`, `recoverySalt`, `recoveryCodeHash`).

---

## 3. Legacy accounts (no bound unlock proof)

Older zero-knowledge accounts may lack `unlockProofHash`. Expected behaviour:

- The reset verifies the recovery-code hash, then **compare-and-set binds** the
  missing proof (never overwriting an existing one). After that, recovery works
  like a modern account.
- If the account has no recovery material at all, the UI explains that there is
  no recovery key on file and disables reset. Do not invent a bypass; the data is
  unrecoverable without the key.
- The email-code “security upgrade” card is the alternate binding path when the
  diary is already unlocked on that device.

---

## 4. Failure handling

| Symptom | Likely cause | Action |
|---|---|---|
| “Incorrect Recovery Key” | Wrong/corrupted code | Re-check characters; hyphens are cosmetic; retry. |
| Format error before submit | Malformed code | Code must be 32 base32 chars. |
| “No recovery key on file” | Never created / material cleared | Cannot recover; explain. |
| Generic crypto error | Corrupted `recoveryCiphertext` | Restore settings row from backup, then retry. |
| “Too many attempts” | Rate limiter | Wait for the window; do not disable the limiter. |
| Recovery fails after infra restore | Restored DB missing the settings row | Re-check the restore/consistency report. |

Rate limits: code guesses and proof guesses are throttled separately. Do not
raise or bypass them during support.

---

## 5. Password replacement

- Recovery **replaces** the Diary Password wrap; it does not rotate the master
  key. Entries are not re-encrypted (ciphertext fingerprints are unchanged).
- The old Diary Password stops working server-side immediately.
- A stolen old device that still holds an unlocked session or cached wrap can
  still decrypt its local copy; recovery-key replacement is **not** a
  compromise-recovery mechanism and does not rotate the master key. If a device
  is compromised, the user should sign out / delete the account.

---

## 6. User communication templates

- **Forgot password:** “Your journal can only be unlocked on your device. If you
  saved your Recovery Key, open the app, choose ‘Forgot your Diary Password?’,
  and enter it with a new password. We can never see or reset it for you.”
- **Lost Recovery Key:** “Without your Recovery Key or an unlocked device, the
  encrypted entries cannot be recovered by anyone, including us. This is the
  trade-off that keeps your diary private.”
- **After infra recovery:** “Your account was restored from an encrypted backup.
  Your Recovery Key and Diary Password work exactly as before.”

---

## 7. After an infrastructure restore

Run the Phase 4C DR drill on synthetic data before promotion (Runbook C §5), then
have an internal test account that owns a Recovery Key complete the flow against
the restored environment. Verify:

- The account row and `clientencryptionsettings` exist.
- `recoveryCiphertext`, `recoverySalt`, `recoveryCodeHash` are present.
- The recovery screen accepts the key and a new password.
- An entry decrypts and its ciphertext fingerprint matches the backup manifest.

## 8. Do not

- Do not store a user's Recovery Key or Diary Password in a ticket, CRM, or chat.
- Do not add a server-side "master key" or escrow to make support easier.
- Do not disable the reset rate limiter.
