# Security of the sources, the updates and the phone link

## What this change guarantees

Book-source JavaScript may be **downloaded and evaluated only if its URL belongs to the exact LNReader plugin publisher/path already used by NovelReader**:

`https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/**/*.js`

The policy runs before code evaluation on **Android/iOS and Windows**, and at the book-source list/import UI boundary. It also:

- rejects HTTP, lookalike hosts, userinfo, query strings, fragments and encoded/traversing paths; it requests `redirect: 'error'` and checks final URLs when the platform exposes them. Android CapacitorHttp reports its local interceptor URL, not necessarily the ultimate network redirect, so this is **not a guarantee against every native redirect**;
- caps downloaded JavaScript to 2 MiB and explicitly omits browser credentials in download requests;
- refuses custom or third-party LNReader plugin URLs by default in the family beta;
- includes unit and Playwright tests, using both browser and Electron policy implementations.

A publisher allowlist alone is a **temporary risk reduction**, not a code-signature check and **not a security sandbox**. Since 0.76 the code itself is also checked: see below.

## Checked code (since 0.76)

A book source's code runs only when its **SHA-256 is in the list of approved versions** published by this repository, on all platforms (`src/lib/book-pins.ts` on Android and in the PC's interface, `electron/book-pins.cjs` in the PC's main process, where sources run):

- The workflow **"Book source check"** (`.github/workflows/book-pins.yml`, `scripts/book-pins.mjs`) reads every source of the LNReader branch every 6 hours and computes its SHA-256 (the UTF-8 text the apps run). A version not seen before **waits 3 days unchanged**; **7 days** when it reaches a site its previous version did not reach, or uses a browser feature it did not use (`eval`, `new Function`, `WebSocket`, `XMLHttpRequest`, cookies, storage, `postMessage`…). A version that changes again starts waiting again. A bad version that LNReader takes back within that time therefore never runs here. The workflow's **approve** field (source ids, or `all`) approves a waiting version at once; the job summary lists what waits and why.
- The list (`pins.json`) and **unchanged copies of the approved versions** (`code/<sha256>.js`, the last two of each source; LNReader's branch keeps only its latest version) are published on the branch **`catalog/book-pins`**, with their history. The first list (10 December 2026) approved every version the apps were running.
- The apps keep the list (asked again after 6 hours, after 10 minutes when a source's current code is not in it) and never replace it with an older one. **Current code approved**: it runs. **Not approved yet**: the approved copy is downloaded and runs only if its SHA-256 matches. **A new source** (no approved version) does not run: it is left out of search and Discover, and Settings › Sources says until when it is checked. **No list at all** (never reached): nothing runs.
- Tests: `tests/unit/book-pins.test.cjs` (the workflow's rules, the PC), `tests/ui/book-pins.spec.ts` (Sources, search, the copy), `tests/android/books.spec.ts` (the copy really runs on the phone).

Limits: the wait and the flags are **not a review** of the code. A malicious version that stays unnoticed upstream for 3 days (7 if flagged) is approved, and the flags only see addresses and features written plainly in the code. The list is served by GitHub like the code (no signature of its own): it protects against what LNReader's branch serves, not against this repository. If GitHub pauses the schedule (no activity in the repository for 60 days), the sources keep their last approved version until it runs again.

## Critical limitations — DO NOT represent this as safe for untrusted extensions

- The official publisher's branch can change. Its code is **pinned by SHA-256 since 0.76** (above), after a wait that is not a review: an upstream compromise that stays unnoticed for the length of the wait remains a supply-chain risk.
- Book plugins now run outside the app's page (`src/sandbox/plugin-sandbox.ts`): on Windows in a hidden sandboxed window (`electron/plugin-sandbox.cjs`: no Node, no access to the app, every request of that window refused), on Android/iOS in a sandboxed frame that only starts a worker (no native bridge, none of the app's storage, CSP `connect-src 'none'`). Their requests go through the app, which applies its rules. This is browser isolation, not a separate OS process on the phone: **still never execute third-party book JS outside the allowlist.**
- The policy is **only for LNReader book plugins**. Aniyomi-compatible video extensions run in the video engine (Kotlin/Java): see below.
- WebView remote debugging is off in the APKs installed on phones: `MainActivity` turns it on only on an emulator, where the CI smoke test runs.

## Video extensions (Aniyomi) on the PC: the permission box

Video extensions are JVM code loaded into the engine (`miwayomi-all.jar`, bundled Java 21). Since 0.59 the PC starts the engine with Java's Security Manager and `scripts/engine-sandbox.policy` (`electron/engine-box.cjs`):

- the engine's jar keeps every right; an extension (`<data>/extensions/*.jar`) keeps the network, its data folder, the temporary folder, reading the engine's jar and the properties, and the reflection extensions need. It **cannot read other files, list folders, start programs or create class loaders**;
- it cannot reach the PC's own services that would do for it what the box refuses: the engine's API (4567), its share for the phone (4580) and FlareSolverr (8191, whose browser opens local files too). The engine asks FlareSolverr for web addresses only, as its own step. The engine's API has no relaunch route any more (it restarted the engine without the box), and an installed extension keeps a plain file name (a `\` was a folder on Windows);
- the engine's own steps on extensions (loading, fixing, unloading, a missing intermediate certificate, FlareSolverr) run with the engine's rights (`doPrivileged`), because a thread created during an extension's call keeps that extension's limits;
- every refusal is logged by Java and listed in the problem report; if the engine stops before it answered in the box, it starts without it until the app restarts, and the person is told; a switch in Settings › Video turns the box off;
- checked by `scripts/engine-box-check.cjs` (Windows paths with spaces and accents) and `scripts/engine-box-smoke.cjs` (the packaged engine starts in the box) in the Windows job, and by the box scans of `source-scan.yml` (`sandbox: true`: 68 sources played with the box, 69 without, in the study).

Limits: the box is **not an OS sandbox**. Extensions share the engine's process and memory (reflection is granted, so they can read the engine's objects), they still reach the PC's other local servers (each of them takes a random port and a token, or serves only its own files), the Security Manager is deprecated and was removed in Java 24 (JEP 486), so the engine has to stay on Java 21 or move to another isolation (a separate process with an OS sandbox). On Android the box does not exist; extensions run in the app's process, limited by Android's app sandbox (no access to the person's files).

## Where the work stands (review of December 2026, issue #142)

Done:

- **Book sources out of the app's page** (step 1 of the earlier plan, in browser isolation): a hidden sandboxed window on Windows, a sandboxed frame and its worker on Android, no bridge to the app, their requests go through the app, which lets them reach web sites only (never this device or the home network); their code comes from the official LNReader address only, over HTTPS, 2 MiB at most.
- **WebView debugging off** on phones (above).
- **Book sources' code pinned by SHA-256** (0.76, "Checked code" above): each new version waits 3 to 7 days before the apps run it; meanwhile they run the approved copy.
- **Updates checked before they are installed.** Android: the APK's SHA-256 must be listed in the release's `SHA256SUMS-android.txt`, or the update is refused (`src/platform/android-update.ts`, checked natively by `UpdaterPlugin.java`); Android also refuses an APK signed with another certificate. Windows: electron-updater checks the installer's SHA-512 from `latest.yml`; interface updates are checked with the SHA-512 listed in `ui.json` (`electron/ui-update.cjs`) and fall back to the shipped interface if they do not start.
- **The release certificate is pinned in CI** (`build-android.yml`): an APK signed with the private key but not with NovelReader's certificate (SHA-256 `60e6f24a…de9df7`, the one of every release so far) fails the build, so it is never published. A build without the private key (a fork) uses the public test key and cannot publish.
- **Phone link**: the secret is the 10 letters of the link (never sent); every message is sealed with AES-256-GCM under a key derived from it (PBKDF2, 200 000 rounds); a message sent again, or older than 20 minutes, is refused (`electron/engine-share.cjs`, `tests/unit/engine-share.test.cjs`, which also checks that two messages sent at the same millisecond both arrive). Through the internet, the relay only carries these sealed messages.
- **Clear-text HTTP on Android** stays allowed on purpose (`usesCleartextTraffic`): the video engine answers on `http://127.0.0.1`, the phone link reaches the PC on the home network (`http://192.168.…`, any address), and some sources' sites are only on HTTP. The app's updates and the book sources' code come over HTTPS only. `allowBackup` is off: the library is not copied to Google's backups.
- **What leaves the device**, and to whom, is listed in `docs/TRUST.md` (French): no account, no statistics, nothing sent to the author.

Still open (known limits, accepted for a family app):

- Dependencies (`npm audit`, production): `protobufjs` (used by the Chromecast library to read what a TV sends) is forced to 7.6.6, which fixes its advisories. Left: `ip` under the torrent client (`webtorrent` → `bittorrent-tracker`: no fixed version exists; it only classifies tracker addresses) and `css-what` under `cheerio` (fixed only in an ESM-only major version; it parses the selectors of the official book sources' code, in their sandbox).
- Video extensions (Aniyomi) run in the engine's process: in the Java permission box on the PC, in the app's process on Android. A separate OS-sandboxed process would be the next step, needed before the engine leaves Java 21.
- The checks on real devices (pairing by QR code on the same Wi-Fi, a restart in the middle of a sync, Android TV with a remote) are done by hand: the automated tests cover the protocol, not the radio.

## Family guidance

Until proper runtime isolation ships, **only use NovelReader with sources whose publisher you personally trust**. Keep backups. Do not share sync QR codes, expose the PC relay over the internet or install APKs from unknown distributors. No DRM or paywall bypass is part of this change.
