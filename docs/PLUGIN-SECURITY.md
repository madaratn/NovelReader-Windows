# Book-plugin security: family beta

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
- Android release builds currently depend on WebView debugging for the CI device smoke test; turn off debugging for distributed builds **only when the smoke harness has been migrated to tests that do not require it**.

## Video extensions (Aniyomi) on the PC: the permission box

Video extensions are JVM code loaded into the engine (`miwayomi-all.jar`, bundled Java 21). Since 0.59 the PC starts the engine with Java's Security Manager and `scripts/engine-sandbox.policy` (`electron/engine-box.cjs`):

- the engine's jar keeps every right; an extension (`<data>/extensions/*.jar`) keeps the network, its data folder, the temporary folder, reading the engine's jar and the properties, and the reflection extensions need. It **cannot read other files, list folders, start programs or create class loaders**;
- it cannot reach the PC's own services that would do for it what the box refuses: the engine's API (4567), its share for the phone (4580) and FlareSolverr (8191, whose browser opens local files too). The engine asks FlareSolverr for web addresses only, as its own step. The engine's API has no relaunch route any more (it restarted the engine without the box), and an installed extension keeps a plain file name (a `\` was a folder on Windows);
- the engine's own steps on extensions (loading, fixing, unloading, a missing intermediate certificate, FlareSolverr) run with the engine's rights (`doPrivileged`), because a thread created during an extension's call keeps that extension's limits;
- every refusal is logged by Java and listed in the problem report; if the engine stops before it answered in the box, it starts without it until the app restarts, and the person is told; a switch in Settings › Video turns the box off;
- checked by `scripts/engine-box-check.cjs` (Windows paths with spaces and accents) and `scripts/engine-box-smoke.cjs` (the packaged engine starts in the box) in the Windows job, and by the box scans of `source-scan.yml` (`sandbox: true`: 68 sources played with the box, 69 without, in the study).

Limits: the box is **not an OS sandbox**. Extensions share the engine's process and memory (reflection is granted, so they can read the engine's objects), they still reach the PC's other local servers (each of them takes a random port and a token, or serves only its own files), the Security Manager is deprecated and was removed in Java 24 (JEP 486), so the engine has to stay on Java 21 or move to another isolation (a separate process with an OS sandbox). On Android the box does not exist; extensions run in the app's process, limited by Android's app sandbox (no access to the person's files).

## Next necessary engineering phase

1. Implement a **separate restricted process/runtime** for executable book-source code. On Android, use a dedicated native isolation boundary with no Capacitor bridge exposed to arbitrary JavaScript (not a same-WebView iframe). On desktop, use an OS-sandboxed worker/subprocess with a minimal RPC API; avoid passing sensitive filesystem or Electron handles.
2. Proxy extension network access through a host-controlled API with explicit permissions, origin/domain rules, strict time/size limits, no cookies/credentials and private-network blocking.
3. Validate manifest publisher, extension package hash/signature and version before execution. Cache and audit exact hashes, and require reapproval on publisher changes.
4. Run tests against representative multilingual LNReader sources on real Android and Windows devices, including offline, errors, redirects, and slow sources.
5. Remove WebView remote debugging from shipped Android APKs with a dedicated debug/smoke build strategy **without weakening the exact-artifact publication gate**.
6. Video extensions: move the PC's permission box to a separate process with an OS sandbox before the engine leaves Java 21.

## Family guidance

Until proper runtime isolation ships, **only use NovelReader with sources whose publisher you personally trust**. Keep backups. Do not share sync QR codes, expose the PC relay over the internet or install APKs from unknown distributors. No DRM or paywall bypass is part of this change.
