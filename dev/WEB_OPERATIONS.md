# Hosted web operations

Release: 2026.12.14-adventure.1. Preserve the existing hostname, browser storage,
SQLite volume, and encryption keys. Back up SQLite with its online backup API.
The web container uses nginx auth_request; only the approval landing page, its
script, the public service-worker migration script, health checks, and admission endpoints work before approval.

## Owner setup and recovery

From trusted host access, run inside the sync container:

```sh
python /app/manage.py --origin https://bsharp.cromie.org --output /data/owner-setup.txt
```

Keep that file private. Open its one-use URL on the primary phone/browser containing
existing progress, or encode it as a private QR. It expires after 30 minutes.
No public first-visitor claim exists. Recovery restores owner grants, not browser
profile encryption keys: preserve local progress and backups. Delete the setup
file after use. Reissue through trusted host access if it expires.

In Grown-ups → Invitations, create a general invitation or a selected-child QR.
The receiver requests an independent account or child sharing. Check the matching
phrase, select the child for a general sharing request, and approve. Independent
accounts start without the inviter's profiles. Shared devices receive only the
approved child's encrypted key envelope. Existing legacy sync pairs require an
explicit owner claim before new grants can use them. Nothing uploads all local
children merely because a device is admitted.

Sessions expire after 90 days. Recovery can admit the owner's device again; other
devices request fresh approval. Revocation blocks future server access, not data
already downloaded. An older cached app can remain usable offline until updated. Online upgrades replace its navigation handler so approval QR links reach the server without clearing local profiles. If scanning initially displays the older app, refresh once after the update or close all BSharp windows and scan again.
New approved devices also keep offline practice; current authorization is checked
on reconnection. Home Screen app storage may differ from Safari: paste the setup
or invitation URL into that app's waiting page if needed.

## OpenAI activation

Generation is deliberately disabled without all three prerequisites:

- OPENAI_API_KEY supplied as a deployment secret.
- BSHARP_AI_ZDR_VERIFIED=1 only after verifying the API project's child-data and endpoint eligibility. store:false is not ZDR.
- BSHARP_AI_MONTHLY_CENTS set to the owner's chosen allowance.

Each profile additionally requires owner opt-in in Invitations. The encrypted
profile remains encrypted; opted-in requests send a small explicit name, choices,
and first-response summary to the server/provider. Installed local speech voices
provide narration; no cloud speech or microphone is used.

BSHARP_AI_REQUEST_RESERVE_CENTS defaults to 100 (minimum 100). This is a conservative
per-job admission reservation, not actual invoice reconciliation. Before activation,
verify a worst-case price bound for the configured model/output limits and increase
that reservation as needed. Failed/unknown jobs keep their reservation and are not
automatically retried. A separate spend ledger survives profile deletion. Identical
chapter jobs cannot produce duplicate charges. Use provider-side project limits too.

BSHARP_TEXT_MODEL and BSHARP_IMAGE_MODEL override the verified implementation
defaults. Recheck model availability, prices, moderation, and ZDR endpoint coverage
at activation. Production's private network currently has no outbound internet;
add a dedicated egress network to the sync service when enabling generation. Never
publish the sync port. Provider failures retain the authored story and earned prize.

## Verification and rollback

Run make check test-unit android-deploy, the Python service suites, approval browser
suite, and existing sync browser suite. Stage both images with a disposable volume
and verify unauthenticated assets are denied, owner recovery succeeds, and approved
assets load. Use /healthz for nginx health; release.json requires a session.

Back up raw/resolved compose, image IDs, and SQLite before deployment. Bring up the
new backend first and test a trusted owner session before switching the web gate.
Retain the previous image tags and volume. Rolling back the gate weakens access to
the previous release's behavior; coordinate rollback with the owner and retain new
SQLite tables rather than restoring an old backup over new practice unnecessarily.
