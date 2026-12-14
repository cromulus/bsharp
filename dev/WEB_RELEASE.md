# Web release and recovery

The web application is deployed at https://bsharp.cromie.org through the existing Dokploy Compose application on Atlas. Android Play Store releases follow [RELEASE.md](RELEASE.md) separately.

## Release checks

1. Run `make check test-unit android-deploy`, `python3 -m unittest discover -s tests -p sync_service_test.py`, the transfer/adventure browser tests, and `npx playwright test --config tests/playwright.sync.config.ts`. The sync suite starts its own private test service on ports 8080/8081; stop other local servers first.
2. Build the web image from the root Dockerfile and the sync image with `docker build -f server/Dockerfile .`. Record the source archive hash and both image IDs.
3. Exercise both images together on a temporary private Docker network and temporary database volume. Verify release metadata, API health, authenticated reads/writes, rejected unauthorized requests, revision conflicts, and deletion of the disposable test pairing.
4. Save the current Dokploy Compose definition, resolved Compose file, NGINX configuration, and running image ID before updating the existing application. Retain the previous image and all data volumes.
5. Deploy the new images with `pull_policy: never` when they were built locally on the deployment host. Keep the service named `web` so existing domain routing remains attached. Its image contains the NGINX API configuration; remove any older mount over `/etc/nginx/conf.d/default.conf`.
6. Attach `web` and `sync` to a private project network. Only `web` joins the ingress network. Mount the persistent `bsharp-sync-data` volume at `/data` in `sync`; set `APP_ORIGIN=https://bsharp.cromie.org`. Never publish port 8081.
7. After deployment, check both container health states, the public `/static/release.json`, `/api/health`, and authenticated API behavior. Run the paired-browser scenarios against the public site in Chromium and WebKit using isolated test profiles; remove those disposable server records afterward. Compare served assets with the built release.

The public app intentionally needs no account. Access to each encrypted profile requires its bearer token; decryption additionally requires the browser-held key. Do not put pairing URLs, tokens, or keys in release evidence or logs.

## Database backup

Use SQLite's online backup API from the sync container to create a consistent snapshot, then copy it to the normal protected backup destination. Do not copy only `sync.sqlite3` while writes are active: recent transactions may be in its WAL. Browser exports remain useful independent backups; the server never receives decryption keys.

## Rollback

Restore the saved Dokploy Compose definition and deploy it with volume deletion disabled. The prior web image resumes serving the app. Retain `bsharp-sync-data` even if the old version has no sync service. Browser-local progress is not removed by a server rollback; newer clients retain pending changes while the API is unavailable.

For the initial sync release, host recovery files are under `/var/lib/nmc/releases/bsharp/20261214-sync1/rollback/`. The encrypted database uses a new volume; the pre-existing `bsharp-data` volume is preserved. An installed offline app updates only after all its windows close, so verify the release with a fresh browser context as well as the network response.

See [AI_ADVENTURES.md](AI_ADVENTURES.md) for the next release's design. This release does not call OpenAI or enable paid generation.
