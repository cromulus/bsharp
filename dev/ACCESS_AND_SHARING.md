# QR access, accounts, and child-profile sharing

Status: implemented for web release 2026.12.14-adventure.1. See [WEB_OPERATIONS.md](WEB_OPERATIONS.md) for owner setup and recovery. The sections below describe the access contract; offline copies cannot be retroactively erased.

## Access rule

All access to BSharp practice and AI features requires an approved QR invitation or an approved QR grant to a specific child profile. An unapproved visitor can reach only the invitation/request/waiting experience. Scanning never grants immediate access.

A person's invitation QR offers two paths:

| Choice | Request | Effect after the inviter approves |
| --- | --- | --- |
| My own account | Create an independent account | The recipient gets an empty account and can create their own child profiles; the inviter's data is not copied |
| Share a child's profile | Pair this device with a child selected by the inviter | The device receives access to that child only, with bidirectional sync |

The inviter approves the exact request and its scope from an authenticated device. A short matching phrase identifies the pending request when people are together; a name alone is not authentication. If a general invitation QR is used for sharing, the inviter selects the child before approval. A QR created from a particular child's profile can preselect that child, but still requires approval before access or key exchange.

Pending requests show a clear waiting state and can be rejected or expire. Reusing or photographing the QR can create a new request while it remains valid, but cannot reuse someone else's approval. Invitations expire after 24 hours; an explicit early-cancel control remains future work. Each approval is bound to the requesting device/account and consumed once, atomically.

## Profiles are the sync boundary

For example, the parent's phone has Alex and Sam. Phone A is granted Alex; phone B is granted Sam. Both phones can record practice. Alex's progress on phone A and the parent's phone converges in both directions. Sam's progress on phone B and the parent's phone does the same. Phone A receives no Sam data, and phone B receives no Alex data.

Each child profile has its own stable identity and grants. Multiple devices may have a grant to the same profile. A device may hold several independently approved profile grants. Device-local numeric profile IDs remain local implementation details.

A profile grant covers its name, practice settings, learning events, history, story choices, preferences, stickers, and prizes. It does not grant access to siblings, the owner's account settings, billing, or permission to invite/re-share. Owning an account and having permission to invite others are separate capabilities; initially the owner explicitly assigns invitation authority.

Joining a shared profile requires an explicit destination: add it to this device or replace a selected local profile after preview and confirmation. Never silently overwrite another child. A locally disconnected profile retains saved progress but cannot make further remote requests or generate AI content without a valid grant.

## Authentication and encryption

The QR contains an opaque request capability with an expiry, not the inviter's login session or a child's existing sync bearer token/decryption key. The pending page must not disclose private profile details. Keep request capabilities out of analytics and request logs.

Use authenticated device/account sessions, server-side grant checks, and separate owner/inviter authority. The hold-to-open Grown-ups UI is an accidental-tap guard, not authentication. A client-side checkbox, copied backup, or localStorage edit cannot approve access.

After approval, securely provision the profile key to the approved device—for example, encrypt it to that device's ephemeral public key from the approving device. Bind the key exchange to the approved request and profile. Ordinary sync remains encrypted; the server does not need the child's profile key to decide which authenticated device may read or write its ciphertext. New-account invitations never transfer a profile key.

Enforce authentication and per-profile authorization on app entry, sync reads/writes, history and media access, AI jobs, and job results. The request/approval landing flow is the only public experience. Recheck authorization when a queued AI job starts. AI generation additionally requires parent opt-in, eligible API data handling, and the configured spending allowance.

Revoking a device stops its future server access and new paid generation for the affected profile; other profiles and devices keep their own grants. Re-sharing requires fresh authorization. Already downloaded data cannot be remotely erased with certainty, and offline software cannot instantly learn of a revocation. Allow approved devices to practice offline, then enforce current grants on reconnection. These limits must be clear in parent controls.

## Migration and recovery

Do not turn on the production gate until the owner has a working authenticated session, a tested invitation QR, and a recovery path established through trusted deployment access. Claiming the initial owner must never be a public first-visitor-wins action.

Preserve existing browser-local child profiles and exports. An old snapshot QR or sync link is not an account invitation. Pairing links already distributed cannot become unrestricted app-access credentials. After approval, offer a reviewed migration of selected existing profiles and provision fresh device grants; do not upload every profile just because the account was admitted.

Keep new accounts independent. If a person with their own account later receives a child-profile grant, attach that grant explicitly to their account/device without merging account ownership or unrelated children.

## Acceptance

- Direct navigation, an old sync link, a copied QR, a pending request, or a client-side flag cannot bypass the approval gate.
- Only the inviter with authority over the request can approve it; duplicate approvals are idempotent and cannot create duplicate accounts or broaden access.
- Approval of an independent account reveals no inviter profile, key, history, or collection.
- Profile pairing reveals only the approved child; neither path grants owner or invitation privileges implicitly.
- Both ends can change the shared profile. Offline edits, concurrent trials, story decisions, and reward retries merge without silently dropping earned progress or duplicating events.
- Revoking Child A's device grant does not revoke Child B's grants or erase either child's saved progress.
- The same authorization applies to plain practice, sync, generated text/images/audio, and saved media. No new paid job executes for a pending or revoked grant.
- Migration and owner recovery are tested before access restrictions are deployed.
