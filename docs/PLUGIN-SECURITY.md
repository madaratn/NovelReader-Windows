# Security of the sources, the updates and the phone link

## What this change guarantees

Book-source JavaScript may be **downloaded and evaluated only if its URL belongs to the exact LNReader plugin publisher/path already used by NovelReader**:

`https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/**/*.js`

The policy runs before code evaluation on **Android/iOS and Windows**, and at the book-source list/import UI boundary. It also:

- rejects HTTP, lookalike hosts, userinfo, query strings, fragments and encoded/traversing paths; it requests `redirect: 'error'` and checks final URLs when the platform exposes them. Android CapacitorHttp reports its local interceptor URL, not necessarily the ultimate network redirect, so this is **not a guarantee against every native redirect**;
- caps downloaded JavaScript to 2 MiB and explicitly omits browser credentials in download requests;
- refuses custom or third-party LNReader plugin URLs by default in the family beta;
- includes unit and Playwright tests, using both browser and Electron policy implementations.

A publisher allowlist is a **temporary risk reduction**, not a code-signature check and **not a security sandbox**.

## Critical limitations — DO NOT represent this as safe for untrusted extensions

- The official publisher's branch/tag can change. Code from it has **not been cryptographically pinned**, and upstream compromise or malicious contributions remain a supply-chain risk.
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
- **Updates checked before they are installed.** Android: the APK's SHA-256 must be listed in the release's `SHA256SUMS-android.txt`, or the update is refused (`src/platform/android-update.ts`, checked natively by `UpdaterPlugin.java`); Android also refuses an APK signed with another certificate. Windows: electron-updater checks the installer's SHA-512 from `latest.yml`; interface updates are checked with the SHA-512 listed in `ui.json` (`electron/ui-update.cjs`) and fall back to the shipped interface if they do not start.
- **The release certificate is pinned in CI** (`build-android.yml`): an APK signed with the private key but not with NovelReader's certificate (SHA-256 `60e6f24a…de9df7`, the one of every release so far) fails the build, so it is never published. A build without the private key (a fork) uses the public test key and cannot publish.
- **Phone link**: the secret is the 10 letters of the link (never sent); every message is sealed with AES-256-GCM under a key derived from it (PBKDF2, 200 000 rounds); a message sent again, or older than 20 minutes, is refused (`electron/engine-share.cjs`, `tests/unit/engine-share.test.cjs`, which also checks that two messages sent at the same millisecond both arrive). Through the internet, the relay only carries these sealed messages.
- **Clear-text HTTP on Android** stays allowed on purpose (`usesCleartextTraffic`): the video engine answers on `http://127.0.0.1`, the phone link reaches the PC on the home network (`http://192.168.…`, any address), and some sources' sites are only on HTTP. The app's updates and the book sources' code come over HTTPS only. `allowBackup` is off: the library is not copied to Google's backups.
- **What leaves the device**, and to whom, is listed in `docs/TRUST.md` (French): no account, no statistics, nothing sent to the author.

Still open (known limits, accepted for a family app):

- Dependencies (`npm audit`, production): `protobufjs` (used by the Chromecast library to read what a TV sends) is forced to 7.6.6, which fixes its advisories. Left: `ip` under the torrent client (`webtorrent` → `bittorrent-tracker`: no fixed version exists; it only classifies tracker addresses) and `css-what` under `cheerio` (fixed only in an ESM-only major version; it parses the selectors of the official book sources' code, in their sandbox).
- Book sources' code is **not pinned to a hash**: the official LNReader branch can change (a compromised upstream could run code in the sandbox, which reaches only public web sites).
- Video extensions (Aniyomi) run in the engine's process: in the Java permission box on the PC, in the app's process on Android. A separate OS-sandboxed process would be the next step, needed before the engine leaves Java 21.
- The checks on real devices (pairing by QR code on the same Wi-Fi, a restart in the middle of a sync, Android TV with a remote) are done by hand: the automated tests cover the protocol, not the radio.

## Family guidance

Until proper runtime isolation ships, **only use NovelReader with sources whose publisher you personally trust**. Keep backups. Do not share sync QR codes, expose the PC relay over the internet or install APKs from unknown distributors. No DRM or paywall bypass is part of this change.
