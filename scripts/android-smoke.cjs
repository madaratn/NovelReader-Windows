// Runs inside the installed Android app (through the WebView debugger, raw
// DevTools protocol): checks the interface is up, then a real search -> novel ->
// chapter on live book sources.
const MANIFEST = 'https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json'
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function connect() {
  for (let i = 0; i < 30; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:9222/json')).json()
      const p = pages.find(x => x.type === 'page' && /localhost/.test(x.url))
      if (p) return p.webSocketDebuggerUrl
    } catch {}
    await sleep(2000)
  }
  throw new Error('No app page in the WebView debugger')
}
;(async () => {
  // The app (or its page) going away in the middle used to end this script without a
  // word and with success: nothing after that point had been checked. It is a failure
  // (unless this script took the page away itself, see "page process gone" below).
  let ws, finished = false, id = 0; const waiting = new Map()
  async function attach() {
    const next = new WebSocket(await connect())
    await new Promise((ok, ko) => { next.onopen = ok; next.onerror = ko })
    next.onmessage = m => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id) } }
    next.onclose = () => { if (!finished && ws === next) { console.error('The app went away before the end of the checks (the connection to its page closed)'); process.exit(3) } }
    ws = next
  }
  await attach()
  const evaluate = (fn, arg) => new Promise((ok, ko) => {
    const n = ++id; waiting.set(n, d => d.error ? ko(new Error(d.error.message)) : d.result.exceptionDetails ? ko(new Error(JSON.stringify(d.result.exceptionDetails).slice(0, 400))) : ok(d.result.result.value))
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: `(${fn})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true, userGesture: true } }))
  })
  let shell
  for (let i = 0; i < 30; i++) {
    shell = await evaluate(() => ({ ready: !!document.querySelector('#root')?.children.length && !!window.novelReader, android: document.documentElement.classList.contains('android'), text: document.body.innerText.slice(0, 160) }))
    if (shell.ready) break
    await sleep(1000)
  }
  console.log('interface:', JSON.stringify(shell))
  if (!shell.ready || !shell.android) throw new Error('Interface or Android bridge missing')
  // Watch party on a real Android system:
  // - an invitation (novelreader://party/CODE) reaches the running app and opens the panel on
  //   that code (intent filter of the manifest, LinkPlugin.java, the page's own handling);
  // - the microphone of the voice channel is declared, and the page gets it once allowed.
  let party = { link: null, mic: null }
  try {
    const sh = c => require('child_process').execSync(c, { timeout: 30000 }).toString()
    sh("adb shell am start -W -a android.intent.action.VIEW -d 'novelreader://party/ABC234' com.madaratn.novelreader")
    for (let i = 0; i < 10 && !(party.link && party.link.panel); i++) { await sleep(1000); party.link = await evaluate(() => ({ panel: !!document.querySelector('.wp-panel'), code: document.querySelector('.wp-join input')?.value || '' })) }
    await evaluate(() => { const b = document.querySelectorAll('.wp-panel header .wp-x'); b[b.length - 1]?.click() })
    const declared = /android\.permission\.RECORD_AUDIO/.test(sh('adb shell dumpsys package com.madaratn.novelreader'))
    sh('adb shell pm grant com.madaratn.novelreader android.permission.RECORD_AUDIO')
    const got = await evaluate(async () => { try { const st = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true, video: false }), new Promise((_, ko) => setTimeout(() => ko(new Error('no answer in 20 s')), 20000))]); const n = st.getAudioTracks().filter(t => t.readyState === 'live').length; st.getTracks().forEach(t => t.stop()); return { tracks: n } } catch (e) { return { error: String(e && e.name || e) + ': ' + String(e && e.message || '') } } })
    party.mic = { declared, ...got }
  } catch (e) { party.error = String(e && e.message || e).slice(0, 300) }
  // - in a party the app keeps going out of sight (PartyService.java, a foreground service with
  //   its notification) and the screen stays on; both end with the party.
  try {
    const sh = c => require('child_process').execSync(c, { timeout: 30000 }).toString()
    const service = () => /PartyService/.test(sh('adb shell dumpsys activity services com.madaratn.novelreader'))
    await evaluate(() => window.novelReader.partyAlive(true, { title: 'Watch together', text: 'Smoke test', leave: 'Leave' }))
    await sleep(2500)
    const on = service(), screen = /KEEP_SCREEN_ON/.test(sh('adb shell dumpsys window windows'))
    await evaluate(() => window.novelReader.partyAlive(false))
    await sleep(2500)
    party.alive = { on, screen, off: !service() }
  } catch (e) { party.alive = { error: String(e && e.message || e).slice(0, 300) } }
  // - while reading, the brightness chosen for it is the window's own (and the phone's again after).
  const reading = {}
  try {
    const sh = c => require('child_process').execSync(c, { timeout: 30000 }).toString()
    const set = () => (/sbrt=([\d.]+)/.exec(sh('adb shell dumpsys window windows')) || [])[1] || ''
    await evaluate(() => window.novelReader.screenBrightness(0.5))
    await sleep(1500)
    const on = set()
    await evaluate(() => window.novelReader.screenBrightness(-1))
    await sleep(1500)
    reading.brightness = { on, off: set() }
  } catch (e) { reading.brightness = { error: String(e && e.message || e).slice(0, 300) } }
  console.log('reading screen:', JSON.stringify(reading))
  // - the literature voices (VoicesPlugin.java, onnxruntime-android): the engine loads on this
  //   phone; once the voices' release has the model (its own workflow publishes it), the model is
  //   downloaded and checked, and a sentence is made.
  const voices = {}
  try {
    voices.model = await evaluate(() => window.novelReader.voicesModel())
    const url = 'https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/kokoro-v1.0.int8.onnx'
    for (let i = 0; i < 20 && !voices.published; i++) { voices.published = (await fetch(url, { method: 'HEAD' }).catch(() => ({ ok: false }))).ok; if (!voices.published) await sleep(30000) }
    if (voices.published) {
      const t = Date.now()
      voices.install = await evaluate(u => window.novelReader.voicesInstall({ url: u, sha256: '6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb', size: 92361271 }), url)
      voices.installMs = Date.now() - t
      voices.ready = (await evaluate(() => window.novelReader.voicesModel())).ready
      const t2 = Date.now()
      voices.speech = await evaluate(async () => { const a = await window.novelReader.voicesSynth({ ids: [50, 83, 54, 156, 31, 3, 16, 157, 25, 16, 72, 55, 16, 50, 156, 69, 123, 62, 4], style: Array(256).fill(0.05), speed: 1 }); let peak = 0; for (const v of a) peak = Math.max(peak, Math.abs(v)); return { seconds: +(a.length / 24000).toFixed(2), peak: +peak.toFixed(3) } })
      voices.speechMs = Date.now() - t2
      // The reader's own way: its files downloaded by the page (the app's HTTP, kept in the page's
      // storage), then a sentence through the whole chain with a real voice.
      voices.page = await Promise.race([sleep(240000).then(() => ({ ok: false, error: 'no answer in 240 s' })), evaluate(async () => {
        const t0 = Date.now()
        try {
          await window.__nrVoicesInstall()
          const t1 = Date.now(), r = await window.__nrVoicesSay('"Who goes there?" asked the old knight, raising his lantern toward the gate.', 'bm_george')
          return { ok: true, ...r, download: Math.round((t1 - t0) / 100) / 10, ms: Date.now() - t1 }
        } catch (e) { return { ok: false, error: String(e && e.message || e).slice(0, 300), seconds: Math.round((Date.now() - t0) / 100) / 10 } }
      })])
    }
  } catch (e) { voices.error = String(e && e.message || e).slice(0, 300) }
  console.log('literature voices:', JSON.stringify(voices))
  // - manga and manhwa (src/lib/manga.ts): the real MangaDex as the app reads it on a phone: its
  //   lists through the app's HTTP, a title, a chapter, and a cover and a page shown as pictures.
  const manga = {}
  for (const code of ['en', 'fr']) {
    manga[code] = await Promise.race([sleep(150000).then(() => ({ error: 'no answer in 150 s' })), evaluate(c => window.__nrMangaCheck ? window.__nrMangaCheck(c) : { error: 'no check in this build' }, code)]).catch(e => ({ error: String(e && e.message || e).slice(0, 300) }))
    console.log('manga (MangaDex, ' + code + '):', JSON.stringify(manga[code]))
  }
  // - manga sources from the catalogue (src/lib/manga-ext.ts): one of Keiyoushi's extensions put in
  //   the phone's engine (it runs there as Android code, with Android's own picture classes) and
  //   read by the app, down to a cover and a page's picture through the engine. The first of
  //   these well-known sites that answers is enough.
  const mangaExt = []
  for (const want of ['en.asurascans', 'all.mangaplus', 'en.mangapill', 'all.webtoons', 'en.weebcentral']) {
    const r = await Promise.race([sleep(200000).then(() => ({ error: 'no answer in 200 s' })), evaluate(w => window.__nrMangaExtCheck ? window.__nrMangaExtCheck(w, 'en') : { error: 'no check in this build' }, want)]).catch(e => ({ error: String(e && e.message || e).slice(0, 300) }))
    mangaExt.push({ want, ...r })
    console.log('manga source (' + want + '):', JSON.stringify(r))
    if (!r.error && r.pages > 0 && r.page && r.page.ok) break
  }
  console.log('watch party:', JSON.stringify(party))
  const r = await evaluate(async (manifest) => {
    const all = await (await fetch(manifest)).json()
    const list = (Array.isArray(all) ? all : all.plugins).filter(p => /english/i.test(p.lang))
    const prefer = ['novelfull', 'freewebnovel', 'novelbin', 'royalroad', 'lightnovelworld', 'novelhall', 'wuxiaworld', 'boxnovel']
    const picks = [...new Set([...prefer.map(id => list.find(p => p.id.toLowerCase().includes(id))).filter(Boolean), ...list])].slice(0, 12)
    const log = []
    for (const p of picks) {
      try {
        const res = await window.novelReader.searchPlugin(p, 'shadow')
        if (!res.length) { log.push(p.id + ': 0 results'); continue }
        const novel = await window.novelReader.parseNovel(p, res[0].path)
        const ch = novel.chapters?.[0]
        const text = ch ? await window.novelReader.parseChapter(p, ch.path) : ''
        const plain = String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        log.push(`${p.id}: ${res.length} results, "${novel.name}", ${novel.chapters?.length || 0} chapters, chapter text ${plain.length} chars`)
        if (plain.length > 200) return { ok: true, log, sample: plain.slice(0, 160), book: { source: p, path: res[0].path, name: novel.name, count: novel.chapters.length }, where: window.__nrBookSandbox, frameBridge: window.__nrBookFrameBridge }
      } catch (e) { log.push(p.id + ': ' + String(e?.message || e).slice(0, 160)) }
    }
    return { ok: false, log }
  }, MANIFEST)
  for (const l of r.log) console.log('  ' + l)
  if (r.sample) console.log('chapter sample:', r.sample)
  if (!r.ok) { console.error('No live source could be read on Android'); process.exit(1) }
  // The sources ran in their own worker (sandboxed frame), not in the app page.
  console.log('book sources ran in:', r.where, '(native bridge seen by their frame: ' + r.frameBridge + ')')
  if (r.where !== 'worker') { console.error('Book sources did not run in their sandbox on Android'); process.exit(1) }
  console.log('Books OK')
  // New chapters with the app closed: the hidden page (ChapterCheck.java) is run for
  // real, on a library whose saved copy of that novel misses its last chapter.
  if (r.book && r.book.count >= 2) {
    const bg = await evaluate(async b => {
      const keep = localStorage.getItem('library')
      localStorage.setItem('library', JSON.stringify([{ id: 'smoke-bg', name: b.name, source: b.source, path: b.path, chapters: Array.from({ length: b.count - 1 }, (_, i) => ({ name: 'c' + i, path: '/c' + i })) }]))
      localStorage.removeItem('bgChapterSeen')
      try { const x = await window.Capacitor.Plugins.Notify.chaptersNow(); return { ok: x.ok, result: x.result && JSON.parse(x.result), seen: localStorage.getItem('bgChapterSeen') } }
      catch (e) { return { error: String(e && e.message || e) } }
      finally { if (keep == null) localStorage.removeItem('library'); else localStorage.setItem('library', keep); localStorage.removeItem('bgChapterSeen'); localStorage.removeItem('lastUpdateCheck') }
    }, r.book)
    console.log('closed-app chapter check:', JSON.stringify(bg))
    if (!(bg.ok && bg.result && Array.isArray(bg.result.names) && bg.result.names.includes(r.book.name))) { console.error('The closed-app chapter check did not find the new chapter'); process.exit(1) }
  }
  // Reader text size in Android's real WebView: a long chapter keeps the size set in
  // the reader (no "font boosting" of paragraphs), and follows a change.
  const ts = await evaluate(async () => {
    const sec = document.createElement('section'); sec.className = 'readerpage'; sec.style.setProperty('--r-size', '18px'); sec.style.cssText += ';position:fixed;inset:0;overflow:auto;z-index:9999'
    sec.innerHTML = '<article class="readercontent"><h1>T</h1><div>' + Array.from({ length: 30 }, (_, i) => '<p>' + 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(12) + '</p>').join('') + '<p><span style="font-size:11px" id="ts-span">site size</span></p></div></article>'
    document.body.appendChild(sec)
    await new Promise(r => setTimeout(r, 500))
    const size = s => parseFloat(getComputedStyle(sec.querySelector(s)).fontSize)
    const a = [size('h1'), size('p'), size('#ts-span')]
    sec.style.setProperty('--r-size', '26px'); await new Promise(r => setTimeout(r, 300))
    const b = [size('h1'), size('p'), size('#ts-span')]
    sec.remove()
    return { at18: a, at26: b }
  })
  console.log('reader text size:', JSON.stringify(ts))
  if (ts.at18[1] !== 18 || ts.at26[1] !== 26 || ts.at26[2] !== 26) { console.error('Reader text size is not applied to paragraphs in the WebView'); process.exit(1) }

  // ---- Sweep: every source that works on the PC, through the phone's engine ----
  if (process.env.SWEEP === 'true') {
    const t0 = Date.now()
    // No one is here to tap a Cloudflare check: the engine does not show it (it tries on its own).
    await evaluate(async () => { await fetch('http://127.0.0.1:4567/api/v1/sitecheck/texts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ show: false }) }).catch(() => {}) })
    const status = await evaluate(async () => (await (await fetch('https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/source-status.json')).json()).results.filter(x => x.state === 'ok' && !/torrent/i.test(x.name)))
    console.log('=== SWEEP: ' + status.length + ' sources ok on the PC ===')
    const rows = []
    for (const s of status) {
      if (Date.now() - t0 > 42 * 60000) { console.log('  (time budget reached)'); break }
      const r = await Promise.race([sleep(260000).then(() => ({ ok: false, steps: ["no answer in 260 s"], seconds: 260 })), evaluate(async s => {
        const steps = [], t = Date.now(), raw = window.novelReader
        // Every engine call gets its own limit: one hung source must not stop the sweep.
        const limit = (p, ms, what) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error('timeout: ' + what)), ms))])
        const nr = { miwayomiStatus: () => limit(raw.miwayomiStatus(), 8000, 'status'), miwayomiFetch: (path, m, b) => limit(raw.miwayomiFetch(path, m, b), /install|repo/.test(path) ? 60000 : /\/videos/.test(path) ? 100000 : 40000, path.split('?')[0].split('/').pop()) }
        const fetch = (u, o) => limit(window.fetch(u, o).then(async r => { const hls = /\/hls\?/.test(u); const body = hls ? await r.text() : await r.arrayBuffer(); return { ok: r.ok, status: r.status, text: async () => body, arrayBuffer: async () => body } }), 30000, 'stream')
        const end = (ok, kind) => ({ ok, kind, steps, seconds: Math.round((Date.now() - t) / 1000) })
        try {
          for (let i = 0; i < 30; i++) { if ((await nr.miwayomiStatus()).online) break; await new Promise(r => setTimeout(r, 1000)) }
          window.__repos = window.__repos || {}
          window.__repos[s.repo] = window.__repos[s.repo] || await nr.miwayomiFetch('/api/v1/extensions/repo?url=' + encodeURIComponent(s.repo))
          const e = window.__repos[s.repo].extensions.find(x => x.pkg === s.pkg)
          if (!e) { steps.push('not in repo'); return end(false) }
          const ins = await nr.miwayomiFetch('/api/v1/extensions/install', 'POST', { repoUrl: s.repo, apk: e.apk }).catch(e => ({ ok: false, error: String(e.message || e) }))
          if (!ins.ok) { steps.push('install: ' + String(ins.error).slice(-200)); return end(false) }
          try {
            const src = (await nr.miwayomiFetch('/api/v1/sources')).anime.find(x => x.pkg === s.pkg)
            const q = (s.detail.match(/\((.+)\)$/) || [])[1]
            const page = q ? await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/search?query=' + encodeURIComponent(q) + '&page=1').catch(() => null) : null
            const list = (page && page.animes && page.animes.length ? page : await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/popular?page=1')).animes || []
            if (!list.length) { steps.push('no titles'); return end(false) }
            steps.push(list.length + ' titles')
            // As the app asks (src/lib/media.ts): the title goes with the address, a title listed by
            // seasons is asked for its first season, and the next titles and servers are tried in turn.
            const pick = (r, ...keys) => Array.isArray(r) ? r : (keys.map(k => r && r[k]).find(Array.isArray) || [])
            const at = x => '?url=' + encodeURIComponent(x.url || x.path) + '&title=' + encodeURIComponent(x.title || x.name || '')
            let why = 'no episode'
            for (const a of list.slice(0, 3)) {
              let eps = pick(await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/episodes' + at(a)), 'episodes', 'items')
              if (!eps.length) {
                const seasons = pick(await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/seasons' + at(a)).catch(() => []), 'seasons', 'animes', 'items')
                if (seasons.length) { steps.push(seasons.length + ' seasons'); eps = pick(await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/episodes' + at(seasons[0])), 'episodes', 'items') }
              }
              if (!eps.length) { why = 'no episode'; continue }
              const ep = eps[eps.length - 1]
              const vids = pick(await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/videos?url=' + encodeURIComponent(ep.url)), 'videos', 'items').filter(x => /^https?:/.test(x.videoUrl || ''))
              if (!vids.length) { why = 'no stream'; continue }
              steps.push(vids.length + ' streams')
              for (const v of vids.slice(0, 3)) {
                const raw = v.videoUrl, hls = /\.m3u8|\/playlist/i.test(raw)
                const qs = 'sourceId=' + src.id + '&url=' + encodeURIComponent(raw) + '&headers=' + encodeURIComponent(Object.entries(v.headers || {}).map(([k, x]) => k + ': ' + x).join('\n'))
                const res = await fetch('http://127.0.0.1:4567/api/v1/' + (hls ? 'hls' : 'proxy') + '?' + qs, { headers: hls ? {} : { Range: 'bytes=0-65535' } })
                const body = hls ? await res.text() : await res.arrayBuffer(), size = hls ? body.length : body.byteLength
                const good = res.ok && (hls ? body.includes('#EXT') : size > 1000)
                if (good) { steps.push('stream ' + res.status + ' ✓'); return end(true, hls ? 'hls' : /\.mpd/i.test(raw) ? 'dash' : 'file') }
                // Why the stream failed (the engine's error text), to fix it rather than guess.
                const said = (hls ? body : new TextDecoder().decode(body)).replace(/\s+/g, ' ').slice(0, 160)
                why = 'stream ' + res.status + ' ✗' + (said && !res.ok ? ' (' + said + ')' : '')
              }
            }
            steps.push(why)
            return end(false)
          } finally { await nr.miwayomiFetch('/api/v1/extensions/uninstall', 'POST', { pkg: s.pkg }).catch(() => {}) }
        } catch (e) { steps.push('error: ' + String(e && e.message || e).slice(0, 220)); return end(false) }
      }, s)])
      rows.push({ s, r })
      console.log(`  ${r.ok ? '✓' : '✗'} ${s.name} (${s.version}, ${r.seconds}s) ${r.steps.join(' → ')}`)
    }
    const ok = rows.filter(x => x.r.ok).length
    console.log(`=== SWEEP: ${ok}/${rows.length} work on Android (PC: ${rows.length}) ===`)
    // Read by the Android app (Sources page): what works on a phone, not only on the PC.
    require('fs').writeFileSync('shots/source-status-android.json', JSON.stringify({ at: new Date().toISOString(), tested: rows.length, results: rows.map(x => ({ name: x.s.name, pkg: x.s.pkg, version: x.s.version, state: x.r.ok ? 'ok' : 'dead', detail: x.r.steps.join(' → ') })) }))
    require('fs').writeFileSync('shots/sweep.json', JSON.stringify(rows.map(x => ({ name: x.s.name, version: x.s.version, ok: x.r.ok, steps: x.r.steps })), null, 1))
    console.log('=== engine errors ===')
    console.log(require('child_process').execSync("adb logcat -d | grep -E 'miwayomi\\] (Error|error|RxJava)|LinkageError|NoSuchMethod|NoClassDefFound|ClassNotFound|VerifyError' | tail -80").toString())
  }

  // ---- Diagnosis of one source (workflow input diag_source / diag_query) ----
  if (process.env.DIAG_SOURCE) {
    const d = await evaluate(async ([name, query]) => {
      const nr = window.novelReader, out = []
      for (let i = 0; i < 60; i++) { if ((await nr.miwayomiStatus()).online) break; await new Promise(r => setTimeout(r, 1000)) }
      const status = await (await fetch('https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/source-status.json')).json()
      const s = status.results.find(x => x.name.toLowerCase() === name.toLowerCase())
      if (!s) return ['source not in the scan: ' + name]
      const step = async (label, f) => { const t = Date.now(); try { const r = await f(); out.push(label + ' (' + (Date.now() - t) + ' ms): ' + JSON.stringify(r).slice(0, 1500)); return r } catch (e) { out.push(label + ' FAILED (' + (Date.now() - t) + ' ms): ' + String(e && e.message || e).slice(0, 1500)); return null } }
      const repo = await step('repo', () => nr.miwayomiFetch('/api/v1/extensions/repo?url=' + encodeURIComponent(s.repo)))
      const e = repo && repo.extensions.find(x => x.pkg === s.pkg)
      await step('install', () => nr.miwayomiFetch('/api/v1/extensions/install', 'POST', { repoUrl: s.repo, apk: e.apk }))
      const src = (await nr.miwayomiFetch('/api/v1/sources')).anime.find(x => x.pkg === s.pkg)
      out.push('source: ' + JSON.stringify(src))
      // The list straight from the engine, without the app's time limit (20 s for a search on a phone):
      // how long it really takes, and what it finally says (a Cloudflare check can take up to 45 s).
      const direct = async path => { const r = await fetch('http://127.0.0.1:4567' + path, { signal: AbortSignal.timeout(100000) }); const t = await r.text(); if (!r.ok) throw Error('HTTP ' + r.status + ' ' + t.slice(0, 400)); return JSON.parse(t) }
      const res = await step('search', () => direct('/api/v1/anime/' + src.id + '/search?query=' + encodeURIComponent(query || 'naruto') + '&page=1'))
      let a = res && (res.animes || [])[0]
      if (!a) { const pop = await step('popular', () => direct('/api/v1/anime/' + src.id + '/popular?page=1')); a = pop && (pop.animes || [])[0] }
      if (!a) return out
      const at = x => '?url=' + encodeURIComponent(x.url || x.path) + '&title=' + encodeURIComponent(x.title || x.name || '')
      const er = await step('episodes', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/episodes' + at(a)))
      let eps = er && (er.episodes || er) || []
      if (!eps.length) {
        const ss = await step('seasons', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/seasons' + at(a)))
        const s1 = ss && (ss.seasons || ss.animes || ss)[0]
        if (s1) { const e2 = await step('episodes of season 1', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/episodes' + at(s1))); eps = e2 && (e2.episodes || e2) || [] }
      }
      const ep = eps[eps.length - 1] || eps[0]; if (!ep) return out
      out.push('episode: ' + JSON.stringify(ep).slice(0, 300))
      const vr = await step('videos', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/videos?url=' + encodeURIComponent(ep.url)))
      await step('videos again', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/videos?url=' + encodeURIComponent(ep.url)).then(x => ({ count: (x.videos || x).length })))
      await step('hosters', () => nr.miwayomiFetch('/api/v1/anime/' + src.id + '/hosters?url=' + encodeURIComponent(ep.url)))
      // The stream itself, as the player asks it (first three links): status, type, start of the answer.
      for (const v of ((vr && (vr.videos || vr)) || []).slice(0, 3)) {
        const raw = v.videoUrl || v.url || ''
        const hls = /\.m3u8|\/playlist/i.test(raw)
        const u = 'http://127.0.0.1:4567/api/v1/' + (hls ? 'hls' : 'proxy') + '?sourceId=' + src.id + '&url=' + encodeURIComponent(raw) + '&headers=' + encodeURIComponent(Object.entries(v.headers || {}).map(([k, x]) => k + ': ' + x).join('\n'))
        await step('stream ' + (hls ? 'hls' : 'file'), async () => { const r = await fetch(u, hls ? {} : { headers: { Range: 'bytes=0-2047' } }); const b = hls || !r.ok ? await r.text() : ''; return { status: r.status, type: r.headers.get('content-type'), length: r.headers.get('content-length'), body: b.slice(0, 400), raw: raw.slice(0, 200), headers: v.headers } })
      }
      return out
    }, [process.env.DIAG_SOURCE, process.env.DIAG_QUERY || ''])
    console.log('=== DIAG ' + process.env.DIAG_SOURCE + ' ===')
    for (const l of d) console.log('  ' + l)
    console.log('=== engine log ===')
    console.log(require('child_process').execSync("adb logcat -d | grep -E '\\[miwayomi\\]|\\[novelreader\\]|System\\.err|AndroidRuntime' | grep -vE 'Handling local|SLF4J' | tail -200").toString())
  }

  // ---- Videos: the engine inside the app, with real extensions ----
  const v = await evaluate(async () => {
    const nr = window.novelReader, log = [], t0 = Date.now()
    let st
    for (let i = 0; i < 60; i++) { st = await nr.miwayomiStatus(); if (st.online) break; await new Promise(r => setTimeout(r, 1000)) }
    if (!st.online) return { ok: 0, log: ['engine not running: ' + st.error] }
    log.push('engine up in ' + Math.round((Date.now() - t0) / 1000) + ' s: ' + JSON.stringify(st.health))
    // Sources that worked on the PC in the last source scan, older (14) and newer (16) extensions.
    const status = await (await fetch('https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/source-status.json')).json()
    const ok = status.results.filter(x => x.state === 'ok' && /^(en|all)$/.test(x.lang) && !/torrent/i.test(x.name))
    // (Sites go down for a day: after the first four, more are tried until two stream, within 7 minutes.)
    const pick = [...ok.filter(x => x.version.startsWith('14.')).slice(0, 3), ...ok.filter(x => x.version.startsWith('16.')).slice(0, 12)]
    const repos = {}
    const results = []
    for (const s of pick) {
      if (results.length >= 4 && (results.filter(x => x.ok).length >= 2 || Date.now() - t0 > 7 * 60e3)) break
      const row = { name: s.name, version: s.version, steps: [] }
      results.push(row)
      const t = Date.now()
      try {
        repos[s.repo] = repos[s.repo] || await nr.miwayomiFetch('/api/v1/extensions/repo?url=' + encodeURIComponent(s.repo))
        const e = repos[s.repo].extensions.find(x => x.pkg === s.pkg)
        if (!e) { row.steps.push('not in repo'); continue }
        const ins = await nr.miwayomiFetch('/api/v1/extensions/install', 'POST', { repoUrl: s.repo, apk: e.apk })
        if (!ins.ok) { row.steps.push('install failed: ' + ins.error); continue }
        row.steps.push('installed (' + ins.anime + ' source)')
        const src = (await nr.miwayomiFetch('/api/v1/sources')).anime.find(x => x.pkg === s.pkg)
        const page = await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/popular?page=1')
        const a = page.animes?.[0]
        if (!a) { row.steps.push('popular: empty'); continue }
        row.steps.push('popular ' + page.animes.length + ' ("' + a.title.slice(0, 40) + '")')
        const er = await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/episodes?url=' + encodeURIComponent(a.url)), eps = er.episodes || er
        if (!eps.length) { row.steps.push('no episode'); continue }
        row.steps.push(eps.length + ' episodes')
        const ep = eps[eps.length - 1]
        const vr = await nr.miwayomiFetch('/api/v1/anime/' + src.id + '/videos?url=' + encodeURIComponent(ep.url)), vids = vr.videos || vr
        const vid = vids.find(x => /^https?:/.test(x.videoUrl || ''))
        if (!vid) { row.steps.push('no video link (' + vids.length + ')'); continue }
        row.steps.push(vids.length + ' links')
        // Through the engine's proxy, as the player does.
        // (As the app sees a playlist: src/features/media-player.tsx, isHlsLink.)
        const raw = vid.videoUrl, hls = /\.m3u8|(^|[\/=?&_-])m3u8([\/?&#._-]|$)/i.test(raw) || /\/playlist(?:\/|\?|$)/i.test(raw)
        row.kind = hls ? 'hls' : /\.mpd/i.test(raw) ? 'dash' : 'file'
        const qs = 'sourceId=' + src.id + '&url=' + encodeURIComponent(raw) + '&headers=' + encodeURIComponent(Object.entries(vid.headers || {}).map(([k, x]) => k + ': ' + x).join('\n'))
        const r = await fetch('http://127.0.0.1:4567/api/v1/' + (hls ? 'hls' : 'proxy') + '?' + qs, { headers: hls ? {} : { Range: 'bytes=0-65535' } })
        // Only the start of a file is read. A server that ignores the range sends the whole
        // film: read to its end, it filled the memory of the page until Android killed it,
        // and the app with it (which is how most runs of this script used to end).
        let body = '', size = 0
        if (hls) { body = await r.text(); size = body.length }
        else { const rd = r.body.getReader(); while (size < 65536) { const { done, value } = await rd.read(); if (done) break; size += value.byteLength } try { await rd.cancel() } catch {} }
        const good = r.ok && (hls ? body.includes('#EXT') : size > 1000)
        row.steps.push((hls ? 'HLS playlist ' : 'video bytes ') + r.status + ' ' + size + (good ? ' ✓' : ' ✗'))
        if (good) { row.ok = true; row.play = { sourceId: src.id, sourceName: src.name, url: a.url, title: a.title, episodes: eps.length } }
      } catch (e) { row.steps.push('error: ' + String(e && e.message || e).slice(0, 200)) } finally { row.seconds = Math.round((Date.now() - t) / 1000) }
    }
    return { ok: results.filter(x => x.ok).length, log, results }
  })
  for (const l of v.log) console.log('  ' + l)
  for (const x of v.results || []) console.log(`  ${x.ok ? '✓' : '✗'} ${x.name} (${x.version}, ${x.kind || '-'}, ${x.seconds}s): ${x.steps.join(' → ')}`)
  console.log(`videos: ${v.ok}/${(v.results || []).length} sources stream on Android`)
  const fs = require('fs'); fs.mkdirSync('shots', { recursive: true }); fs.writeFileSync('shots/videos.json', JSON.stringify(v, null, 1))

  // Real player: the first working title, opened from the library like a person would.
  // (DASH manifests are not read by the player, on the PC either.)
  const first = (v.results || []).find(x => x.ok && x.kind === 'hls') || (v.results || []).find(x => x.ok && x.kind === 'file')
  let played = null, stream = null
  if (first) {
    await evaluate(p => {
      localStorage.setItem('onboarded', '1'); localStorage.setItem('lang', 'en')
      localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series')
      localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'smoke1', name: p.title, sourceId: p.sourceId, sourceName: p.sourceName, url: p.url, thumbnail: '', episodes: p.episodes, addedAt: Date.now() }]))
      setTimeout(() => location.reload(), 50); return true
    }, first.play)
    await sleep(6000)
    played = await evaluate(async () => {
      const wait = async (f, ms) => { for (let i = 0; i < ms / 250; i++) { const x = f(); if (x) return x; await new Promise(r => setTimeout(r, 250)) } return null }
      // (In the covers view the button shows "Episodes"; its full name is in aria-label.)
      const btn = await wait(() => [...document.querySelectorAll('.libcard button')].find(b => /Show episodes/.test(b.getAttribute('aria-label') || b.textContent)), 15000)
      if (!btn) return { step: 'no library card', text: document.body.innerText.slice(0, 300) }
      btn.click()
      const go = await wait(() => document.querySelector('.media-hero .primary'), 30000)
      if (!go) return { step: 'no play button', text: document.body.innerText.slice(0, 300) }
      go.click()
      const vid = await wait(() => document.querySelector('.remote-player video'), 60000)
      if (!vid) return { step: 'no player', text: document.body.innerText.slice(0, 400) }
      vid.muted = true; vid.play().catch(() => {})
      const t = await wait(() => vid.currentTime > 2 && vid.currentTime, 60000)
      document.querySelector('.remote-player')?.scrollIntoView({ block: 'start' })
      const box = document.querySelector('.remote-player')?.getBoundingClientRect()
      return { box: box && [Math.round(box.width), Math.round(box.height)], viewport: [innerWidth, innerHeight], step: t ? 'playing' : 'not advancing', currentTime: vid.currentTime, readyState: vid.readyState, error: vid.error && vid.error.message, src: vid.currentSrc.slice(0, 120) }
    })
    console.log('player:', JSON.stringify(played))
    // Full screen (the activity shows the video over everything, in landscape).
    const fs1 = await evaluate(async () => { const v = document.querySelector('.remote-player video'); try { await v.requestFullscreen() } catch (e) { return 'refused: ' + e.message } await new Promise(r => setTimeout(r, 2500)); return { fullscreen: !!document.fullscreenElement, size: [innerWidth, innerHeight], playing: !v.paused, t: v.currentTime } })
    console.log('fullscreen:', JSON.stringify(fs1))
    require('child_process').execSync('adb exec-out screencap -p > shots/android-fullscreen.png')
    await evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); return true })
    // Watch party from the phone: the player's video is captured and sent over a call, as
    // party-stream.ts does (loaded again with permission when it comes from the engine's
    // address), then received on a second connection of the same page: pictures decoded.
    stream = await evaluate(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms))
      const v = document.querySelector('.remote-player video'), out = { src: String(v.currentSrc || '').slice(0, 60) }
      let s = null
      try { s = v.captureStream() } catch (e) { out.first = e.name }
      if (!s || !s.getVideoTracks().length) {
        const t = v.currentTime, src = v.currentSrc
        v.crossOrigin = 'anonymous'; v.src = src; v.currentTime = t; v.muted = true; v.play().catch(() => {})
        for (let i = 0; i < 40 && v.readyState < 3; i++) await sleep(250)
        try { s = v.captureStream() } catch (e) { out.second = e.name }
      }
      const track = s && s.getVideoTracks()[0]
      if (!track) return { ...out, ok: false, why: 'no picture track' }
      out.track = track.readyState
      const a = new RTCPeerConnection(), b = new RTCPeerConnection()
      a.onicecandidate = e => { if (e.candidate) b.addIceCandidate(e.candidate).catch(() => {}) }
      b.onicecandidate = e => { if (e.candidate) a.addIceCandidate(e.candidate).catch(() => {}) }
      a.addTrack(track, s)
      await a.setLocalDescription(await a.createOffer()); await b.setRemoteDescription(a.localDescription)
      await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription)
      await sleep(7000)
      const st = {}
      ;(await b.getStats()).forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'video') { st.decoded = r.framesDecoded; st.width = r.frameWidth; st.height = r.frameHeight; st.decoder = r.decoderImplementation } })
      ;(await a.getStats()).forEach(r => { if (r.type === 'outbound-rtp' && r.kind === 'video') { st.encoded = r.framesEncoded; st.encoder = r.encoderImplementation } })
      a.close(); b.close()
      // The sound of the same capture, as the automatic subtitle timing listens to it (sub-sync-run.ts).
      try {
        const A = window.AudioContext || window.webkitAudioContext
        if (s.getAudioTracks().length && A) {
          const ctx = new A(); if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
          const an = ctx.createAnalyser(); ctx.createMediaStreamSource(s).connect(an)
          const buf = new Float32Array(2048); let peak = 0
          for (let i = 0; i < 20; i++) { await sleep(100); an.getFloatTimeDomainData(buf); for (const x of buf) peak = Math.max(peak, Math.abs(x)) }
          out.sound = { tracks: s.getAudioTracks().length, peak: Math.round(peak * 1000) / 1000, state: ctx.state }; ctx.close()
        } else out.sound = { tracks: s.getAudioTracks().length }
      } catch (e) { out.sound = { error: e.name } }
      return { ...out, ...st, ok: (st.decoded || 0) > 10 }
    })
    console.log('watch party stream from the phone:', JSON.stringify(stream))
  }
  // Cloudflare on Android: the app's solver (hidden WebView, FlareSolverr API) passes a
  // check page, then the engine fetches through it and keeps the clearance.
  const cf = await evaluate(async () => {
    const out = {}
    const stats = async () => (await fetch('http://10.0.2.2:8099/stats')).json().catch(() => null)
    try {
      const t = Date.now()
      const r = await (await fetch('http://127.0.0.1:8191/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cmd: 'request.get', url: 'http://10.0.2.2:8099/page', maxTimeout: 60000 }) })).json()
      out.direct = { status: r.status, message: r.message, real: String(r.solution && r.solution.response || '').includes('REAL CONTENT'), cookies: (r.solution && r.solution.cookies || []).map(c => c.name), seconds: Math.round((Date.now() - t) / 1000) }
      // Through the engine (its Cloudflare interceptor -> solver), then a JSON API on the same site.
      const p1 = await fetch('http://127.0.0.1:4567/api/v1/proxy?url=' + encodeURIComponent('http://10.0.2.2:8099/other-page'))
      out.engine = { status: p1.status, real: (await p1.text()).includes('REAL CONTENT') }
      const before = await stats()
      const p2 = await fetch('http://127.0.0.1:4567/api/v1/proxy?url=' + encodeURIComponent('http://10.0.2.2:8099/api.json'))
      out.api = { status: p2.status, body: (await p2.text()).slice(0, 80) }
      const after = await stats()
      out.newChecksForApi = after && before ? after.challenges - before.challenges : null
      out.stats = after
    } catch (e) { out.error = String(e && e.message || e) }
    return out
  })
  console.log('cloudflare:', JSON.stringify(cf))
  if (!(cf.direct && cf.direct.real && cf.engine && cf.engine.real && cf.api && cf.api.body.includes('"ok":true'))) { console.error('Cloudflare solving failed on Android'); process.exit(1) }

  // Offline videos (engine downloader): a small file through the engine, then read
  // back with a byte range as the player does, listed, deleted.
  const dl = await evaluate(async () => {
    const nr = window.novelReader, out = {}
    try {
      const src = 'http://127.0.0.1:4567/api/v1/health'
      const want = await (await fetch(src)).text()
      const { id } = await nr.dlStart({ kind: 'series', mediaId: 'smoke', mediaName: 'Smoke', episodeUrl: '/e/1', episodeName: 'E1', episodeNo: 1, mediaKey: 'series:smoke:/e/1', candidates: [{ url: src, type: 'file', title: 'test', subtitles: [] }] })
      let item
      for (let i = 0; i < 40; i++) { item = (await nr.dlList()).find(x => x.id === id); if (item && (item.state === 'done' || item.state === 'error')) break; await new Promise(r => setTimeout(r, 500)) }
      out.item = item && { state: item.state, file: item.file, size: item.size, error: item.error }
      const base = await nr.dlBase()
      const full = await fetch(base + '/' + id + '/' + item.file)
      out.full = { status: full.status, same: (await full.text()) === want }
      const part = await fetch(base + '/' + id + '/' + item.file, { headers: { Range: 'bytes=2-5' } })
      const got = await part.text()
      out.part = { status: part.status, same: got === want.slice(2, 6), range: part.headers.get('content-range'), got: got.slice(0, 80), want: want.slice(2, 6), type: part.headers.get('content-type') }
      // Same range on an address the WebView has not cached, and once more from outside (adb).
      const fresh = await fetch(base + '/' + id + '/' + item.file + '?fresh=1', { headers: { Range: 'bytes=2-5' } })
      out.fresh = { status: fresh.status, got: (await fresh.text()).slice(0, 80) }
      out.url = base + '/' + id + '/' + item.file
      out.wantPart = want.slice(2, 6)
      out.meta = (await fetch(base + '/' + id + '/meta.json')).status
      out.usage = await nr.dlUsage()
      out.id = id
    } catch (e) { out.error = String(e && e.message || e) }
    return out
  })
  try {
    require('child_process').execSync('adb forward tcp:14567 tcp:4567')
    const r = await fetch(String(dl.url).replace(':4567/', ':14567/'), { headers: { Range: 'bytes=2-5' } })
    dl.outside = { status: r.status, got: (await r.text()).slice(0, 80), range: r.headers.get('content-range'), length: r.headers.get('content-length') }
  } catch (e) { dl.outside = { error: String(e && e.message || e) } }
  dl.left = await evaluate(async id => { await window.novelReader.dlRemove(id); return (await window.novelReader.dlList()).length }, dl.id)
  console.log('downloads:', JSON.stringify(dl))
  if (!(dl.item && dl.item.state === 'done' && dl.full && dl.full.same && dl.outside && dl.outside.status === 206 && dl.outside.got === dl.wantPart && dl.part && dl.part.status === 206 && dl.part.same && dl.fresh && dl.fresh.got === dl.wantPart && dl.meta === 404 && dl.left === 0)) { console.error('Offline video downloads failed on Android'); process.exit(1) }

  // ---- Firefox's offline translator in the WebView: the real engine (WebAssembly in a
  // worker, the page's content policy) and the real English → French files (the
  // "offline-translator" release), downloaded the way the reader does. A download that fails
  // is only reported (the network); an engine that fails stops the release. ----
  // (Where it was when it stops answering: the last progress, read after the 240 s.)
  const lastStep = () => Promise.race([sleep(5000).then(() => 'the page does not answer either'), evaluate(() => JSON.stringify(window.__otLast || null))]).catch(e => String(e))
  let ot = await Promise.race([sleep(240000).then(() => ({ ok: false, error: 'offline-failed — no answer in 240 s' })), evaluate(async () => {
    const t0 = Date.now(), steps = []
    try {
      const out = await window.__nrOfflineTranslate(['Sunny looked at the <i>dark</i> sky and sighed.', 'He gripped the hilt of his sword and took a step forward.'], 'fr', { from: 'en', onProgress: p => { window.__otLast = { ...p, at: Date.now() - t0 }; if (p.phase === 'translate' && !steps.includes('translate')) steps.push('translate', Math.round((Date.now() - t0) / 1000) + ' s') } })
      const t1 = Date.now()
      const again = await window.__nrOfflineTranslate(['The war was over, but nobody believed it yet.'], 'fr', { from: 'en' })
      return { ok: true, out, again: again[0], seconds: Math.round((t1 - t0) / 100) / 10, secondsAgain: Math.round((Date.now() - t1) / 100) / 10, steps }
    } catch (e) { return { ok: false, error: String(e && e.message || e), seconds: Math.round((Date.now() - t0) / 100) / 10, steps } }
  })])
  if (!ot.ok && /no answer/.test(ot.error || '')) ot = { ...ot, last: await lastStep() }
  console.log('offline translation:', JSON.stringify(ot))
  if (!ot.ok && /^offline-download/.test(ot.error || '')) console.log('::warning::Offline translator files could not be downloaded on the emulator: ' + ot.error)
  else if (!(ot.ok && /<i>[^<]+<\/i>/.test(ot.out[0]) && ot.out[0] !== 'Sunny looked at the <i>dark</i> sky and sighed.' && /[a-zà-ÿ]/i.test(ot.again))) { console.error('Offline translation failed on Android'); process.exit(1) }

  // ---- The audio language listener in the WebView: the real engine (onnxruntime-web, WebAssembly
  // in a worker, the page's content policy) and the real files of the "listen-model" release
  // (26 MB, downloaded the way the app does), on real Hindi speech (sherpa-onnx's test recording,
  // decoded by the page). A download that fails is only reported; a listener that fails stops the
  // release. ----
  let speech = null
  try {
    const fs = require('fs'), os = require('os'), path = require('path')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-speech-')), tar = path.join(dir, 'w.tar.bz2')
    const res = await fetch('https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/spoken-language-identification-test-wavs.tar.bz2')
    if (!res.ok) throw new Error('HTTP ' + res.status)
    fs.writeFileSync(tar, Buffer.from(await res.arrayBuffer()))
    require('child_process').execFileSync('tar', ['xjf', tar, '-C', dir, './spoken-language-identification-test-wavs/hi-hindi.wav'])
    speech = fs.readFileSync(path.join(dir, 'spoken-language-identification-test-wavs', 'hi-hindi.wav')).toString('base64')
  } catch (e) { console.log('::warning::The speech recording could not be downloaded: ' + (e && e.message || e)) }
  if (speech) {
    let lr = await Promise.race([sleep(240000).then(() => ({ ok: false, error: 'no answer in 240 s' })), evaluate(async b64 => {
      const t0 = Date.now()
      window.addEventListener('nr-listen', () => { window.__lsLast = { at: Date.now() - t0, ...window.__nrListenState() } })
      try {
        await window.__nrListenInstall()
        const t1 = Date.now(), bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        const ab = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes.buffer)
        const r = await window.__nrListenPcm(ab.getChannelData(0).slice())
        return { ok: true, heard: r.heard, top: r.langs.slice(0, 3), noSpeech: r.noSpeech, download: Math.round((t1 - t0) / 100) / 10, seconds: Math.round((Date.now() - t1) / 100) / 10 }
      } catch (e) { return { ok: false, error: String(e && e.message || e), seconds: Math.round((Date.now() - t0) / 100) / 10 } }
    }, speech)])
    if (!lr.ok && /no answer/.test(lr.error || '')) lr = { ...lr, last: await Promise.race([sleep(5000).then(() => 'the page does not answer either'), evaluate(() => JSON.stringify(window.__lsLast || null))]).catch(e => String(e)) }
    console.log('listener:', JSON.stringify(lr))
    if (!lr.ok && /HTTP|fetch|network/i.test(lr.error || '') && !/damaged/.test(lr.error || '')) console.log('::warning::The listener files could not be downloaded on the emulator: ' + lr.error)
    else if (!(lr.ok && lr.heard && lr.heard.lang === 'hi')) { console.error('The audio language listener failed on Android'); process.exit(1) }
  }

  // ---- The process that draws the page is taken away. Android does it when memory runs
  // short, and Chromium then closes the whole app unless every page of the app says it
  // copes. The app must stay (same process: the engine and the downloads go on) and the
  // interface must come back by itself. ----
  const sh = c => { try { return require('child_process').execSync(c, { timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).toString() } catch { return '' } }
  const pageProcs = () => sh('adb shell ps -A -o PID,NAME').split('\n').filter(l => /webview:sandboxed_process/.test(l)).map(l => l.trim().split(/\s+/)[0])
  const pid0 = sh('adb shell pidof com.madaratn.novelreader').trim(), procs0 = pageProcs(), old = ws
  let how = 'kill'
  ws = null // (its closing is expected now)
  for (const p of procs0) sh('adb shell su 0 kill -9 ' + p)
  await sleep(2000)
  if (pageProcs().some(p => procs0.includes(p))) { how = 'Page.crash'; try { old.send(JSON.stringify({ id: ++id, method: 'Page.crash' })) } catch {} await sleep(2000) }
  const gone = procs0.length > 0 && !pageProcs().some(p => procs0.includes(p))
  let back = null
  for (let i = 0; i < 4 && !back; i++) {
    await sleep(3000)
    try {
      await attach()
      back = await evaluate(async () => {
        for (let i = 0; i < 60; i++) { if (document.querySelector('#root')?.children.length && window.novelReader) break; await new Promise(r => setTimeout(r, 500)) }
        const st = await window.novelReader.miwayomiStatus().catch(e => ({ error: String(e) }))
        return { ready: !!document.querySelector('#root')?.children.length, engine: !!st.online, sources: st.health && st.health.animeSources }
      })
    } catch (e) { back = null }
  }
  const pid1 = sh('adb shell pidof com.madaratn.novelreader').trim()
  console.log('page process gone:', JSON.stringify({ how, gone, samePid: !!pid0 && pid0 === pid1, back }))
  if (!gone) console.log('::warning::The process that draws the page could not be taken away on this emulator: that check did not run')
  else if (!(back && back.ready && back.engine && pid0 && pid0 === pid1)) { console.error('The app did not survive the loss of the process that draws its page'); process.exit(1) }
  if (!ws) await attach()

  // Read aloud: the phone's voices behind speechSynthesis. Emulator images do not always
  // ship a voice: reported, and checked only when there is one.
  const tts = await evaluate(async () => {
    try {
      const P = window.Capacitor.Plugins.Tts; await new Promise(r => setTimeout(r, 1500))
      const v = await P.voices(); if (!v.ready || !v.voices.length) return { ready: v.ready, voices: v.voices.length }
      const done = await new Promise(ok => { const u = new SpeechSynthesisUtterance('Hello.'); const t = setTimeout(() => ok('no end in 20 s'), 20000); u.onend = () => { clearTimeout(t); ok('end') }; u.onerror = e => { clearTimeout(t); ok('error ' + e.error) }; speechSynthesis.speak(u) })
      return { ready: true, voices: v.voices.length, synth: speechSynthesis.getVoices().length, spoke: done }
    } catch (e) { return { error: String(e && e.message || e) } }
  })
  console.log('read aloud:', JSON.stringify(tts))
  if (tts.error || (tts.voices > 0 && tts.spoke !== 'end')) { console.error('Read aloud failed on Android'); process.exit(1) }

  // ---- Music with the screen off (MediaPlugin.PlaybackService): a station of the Music section
  // plays; the app goes to the background, the screen turns off and Android dozes (a phone left
  // in a pocket). The piece must go on, with the service in the foreground and its wake lock
  // held. The media keys (as a headset or the lock screen) pause it and play it again from
  // there: paused, the service stays a few minutes without the wake lock, so Play works from
  // the background. The notification is in shots/android-music.png. ----
  const music = {}
  const musicNow = () => Promise.race([sleep(15000).then(() => ({ noAnswer: true })), evaluate(() => {
    const b = document.querySelector('.mu-bar-phone'), bar = b && b.querySelector('.mu-mini-bar span')
    return { title: b ? (b.querySelector('.mu-mini-text b') || {}).textContent || '' : '', state: b ? (b.querySelector('button.iconbtn') || { getAttribute: () => '' }).getAttribute('aria-label') : 'no bar', at: bar ? parseFloat(bar.style.width) || 0 : -1, hidden: document.hidden }
  })])
  // Held now (the "Wake Locks" list; "dumpsys power" also keeps a log of past ones).
  const musicWake = () => { const m = /Wake Locks: size=\d+([\s\S]*?)\n\s*\n/.exec(sh('adb shell dumpsys power')); return !!m && /NovelReader:music/.test(m[1]) }
  // The service's own lines in "dumpsys activity services" (several services may be listed).
  const musicService = () => sh('adb shell dumpsys activity services com.madaratn.novelreader').split(/\n\s*\* ServiceRecord/).find(x => /MediaPlugin\$PlaybackService/.test(x)) || ''
  try {
    music.start = await Promise.race([sleep(120000).then(() => ({ error: 'no answer in 120 s' })), evaluate(async () => {
      const wait = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 250))) { const x = f(); if (x) return x } return null }
      const tab = document.querySelector('.m-mode-music')
      if (!tab) return { error: 'no Music tab' }
      tab.click()
      const st = await wait(() => document.querySelector('.mu-st'), 15000)
      if (!st) return { error: 'no station on the Music page' }
      st.click()
      const t = Date.now(), on = await wait(() => document.querySelector('.mu-bar-phone button.iconbtn[aria-label="Pause"]'), 90000)
      return { playing: !!on, station: (st.querySelector('b') || {}).textContent || '', seconds: Math.round((Date.now() - t) / 1000) }
    })])
    if (music.start.playing) {
      await sleep(1500)
      music.serviceWhilePlaying = /isForeground=true/.test(musicService())
      // The covers: the small player's and the record's (shown at once), and those of a list (the
      // queue: shown as they come near the screen).
      music.covers = await Promise.race([sleep(15000).then(() => ({ noAnswer: true })), evaluate(async () => {
        const pic = el => { const b = el ? getComputedStyle(el).backgroundImage : 'none'; return /^url\(/.test(b) ? b.slice(5, 20) : b }
        const out = { bar: pic(document.querySelector('.mu-bar-phone .mu-cov')) }
        document.querySelector('.mu-bar-phone .mu-mini-open').click()
        await new Promise(r => setTimeout(r, 1000))
        out.record = pic(document.querySelector('.mu-disc .mu-cov'))
        const q = [...document.querySelectorAll('.mu-np-row button')].find(b => /Queue/.test(b.textContent))
        if (q) { q.click(); await new Promise(r => setTimeout(r, 1500)); out.queue = pic(document.querySelector('.mu-sheet .mu-cov')) }
        document.querySelector('.mu-sheet [aria-label="Close"]')?.click()
        await new Promise(r => setTimeout(r, 300))
        document.querySelector('.mu-np-top .iconbtn')?.click()
        return out
      })])
      sh('adb shell cmd statusbar expand-notifications'); await sleep(1500)
      sh('adb exec-out screencap -p > shots/android-music.png')
      sh('adb shell cmd statusbar collapse')
      // Home, screen off, then Android's deep sleep (Doze), as after a while in a pocket.
      sh('adb shell input keyevent KEYCODE_HOME'); await sleep(2000)
      sh('adb shell dumpsys battery unplug'); sh('adb shell input keyevent KEYCODE_SLEEP'); await sleep(2000)
      sh('adb shell dumpsys deviceidle enable'); music.idle = sh('adb shell dumpsys deviceidle force-idle').trim().slice(0, 120)
      await sleep(20000)
      const a = await musicNow(); await sleep(8000); const b = await musicNow()
      music.off = { a, b, screen: (sh('adb shell dumpsys power').match(/mWakefulness=\w+/) || [''])[0], wakeLock: musicWake(), service: /isForeground=true/.test(musicService()) }
      music.goesOn = a.state === 'Pause' && b.state === 'Pause' && a.hidden === true && (b.title !== a.title || b.at > a.at) && music.off.wakeLock && music.off.service
      // A headset's buttons (media keys), still in the background with the screen off: they reach
      // the session the system picks for media buttons.
      music.buttonSession = (sh('adb shell dumpsys media_session').split('\n').find(l => /media button session/i.test(l)) || '').trim().slice(0, 200)
      sh('adb shell cmd media_session dispatch pause'); await sleep(3000)
      const p = await musicNow()
      music.keyPause = { state: p.state, wakeLock: musicWake(), service: /isForeground=true/.test(musicService()) }
      sh('adb shell cmd media_session dispatch play'); await sleep(3000)
      const q = await musicNow(); await sleep(3000); const r = await musicNow()
      music.keyPlay = { state: r.state, moves: r.title !== q.title || r.at > q.at, wakeLock: musicWake() }
      music.keyLog = sh("adb logcat -d | grep -E 'media action|MediaSessionService|MediaKey' | tail -8").trim().split('\n').map(l => l.slice(0, 160))
      music.keys = music.keyPause.state === 'Play' && !music.keyPause.wakeLock && music.keyPause.service && q.state === 'Pause' && r.state === 'Pause' && music.keyPlay.moves && music.keyPlay.wakeLock
    }
  } catch (e) { music.error = String(e && e.message || e).slice(0, 300) }
  finally {
    sh('adb shell dumpsys deviceidle unforce'); sh('adb shell dumpsys battery reset')
    sh('adb shell input keyevent KEYCODE_WAKEUP'); sh('adb shell wm dismiss-keyguard'); sh('adb shell am start -n com.madaratn.novelreader/.MainActivity')
  }
  await sleep(3000)
  // Paused: the service goes (its notification stays, and can be swiped away).
  try {
    music.paused = await Promise.race([sleep(15000).then(() => 'no answer'), evaluate(async () => {
      const b = document.querySelector('.mu-bar-phone button.iconbtn[aria-label="Pause"]')
      if (b) b.click()
      await new Promise(r => setTimeout(r, 1500))
      return !!document.querySelector('.mu-bar-phone button.iconbtn[aria-label="Play"]')
    })])
    await sleep(2000)
    music.afterPause = { service: /isForeground=true/.test(musicService()), wakeLock: musicWake() }
  } catch (e) { music.error2 = String(e && e.message || e).slice(0, 200) }
  console.log('music with the screen off:', JSON.stringify(music))
  const covered = x => typeof x === 'string' && x.startsWith('data:image')
  if (!(music.start && music.start.playing && music.serviceWhilePlaying && music.covers && covered(music.covers.bar) && covered(music.covers.record) && covered(music.covers.queue) && music.goesOn && music.keys && music.paused === true && music.afterPause && !music.afterPause.wakeLock)) {
    console.log(sh("adb logcat -d | grep -iE 'music service|music focus|music headphones|music wake|NovelReader|ForegroundService' | tail -40"))
    console.error('Music did not keep playing with the screen off on Android'); process.exit(1)
  }

  // ---- Online music (Music › Discover) with the real services: a radio (Radio Browser), a track
  // (Audius) and a concert (Internet Archive), each played from its own address by the WebView.
  // The services are not ours: what they answer is only reported; the page must show either
  // their answer or that they do not answer. ----
  const online = {}
  try {
    online.result = await Promise.race([sleep(200000).then(() => ({ error: 'no answer in 200 s' })), evaluate(async () => {
      const wait = async (f, ms) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise(r => setTimeout(r, 300))) { const x = f(); if (x) return x } return null }
      const out = {}
      const tab = document.querySelector('.m-bottom .m-tab[aria-label="Discover"], .m-bottom .m-tab[aria-label="Découvrir"]')
      if (!tab) return { error: 'no Discover tab' }
      tab.click()
      const playing = () => document.querySelector('.mu-bar-phone button.iconbtn[aria-label="Pause"]')
      const title = () => ((document.querySelector('.mu-bar-phone .mu-mini-text b') || {}).textContent || '')
      const listed = async () => { const x = await wait(() => document.querySelector('.mu-page .mu-row, .mu-page .mu-group') || document.querySelector('.mu-page [role=alert]'), 40000); return !x ? 'nothing shown' : x.getAttribute('role') === 'alert' ? 'does not answer' : 'listed' }
      const play = async (sel, src) => {
        const pause = playing(); if (pause) { pause.click(); await new Promise(r => setTimeout(r, 800)) }
        const el = document.querySelector(sel); if (!el) return { [src]: 'nothing to play' }
        const t = Date.now(); el.click()
        const on = await wait(playing, 45000)
        return { [src]: on ? 'plays: ' + title() + ' (' + Math.round((Date.now() - t) / 1000) + ' s)' : 'did not play: ' + title() + ' ' + ((document.querySelector('.mu-toast') || {}).textContent || '') }
      }
      // A source's tab: its panel, drawn again (the last tab's list is gone), before anything is looked for.
      const pick = async id => { const b = document.getElementById('mu-src-' + id); if (!b) return false; b.click(); return !!await wait(() => document.querySelector('#mu-src-panel[aria-labelledby="mu-src-' + id + '"]'), 10000) }
      out.radios = await listed()
      if (out.radios === 'listed') Object.assign(out, await play('.mu-page .mu-row .mu-row-main', 'radio'))
      if (!await pick('audius')) return { ...out, error: 'no Audius tab' }
      out.audius = await listed()
      if (out.audius === 'listed') Object.assign(out, await play('.mu-page .mu-row .mu-row-main', 'track'))
      if (!await pick('ia')) return { ...out, error: 'no Concerts tab' }
      out.concerts = await listed()
      if (out.concerts === 'listed') {
        const show = document.querySelector('.mu-page .mu-group')
        if (!show) return { ...out, error: 'no concert to open' }
        show.click()
        const ready = await wait(() => document.querySelector('.mu-page .mu-head') && (document.querySelector('.mu-page .mu-row') || document.querySelector('.mu-page [role=alert]')), 40000)
        out.concert = ready ? (ready.getAttribute('role') === 'alert' ? 'does not answer' : 'opened') : 'nothing shown'
        if (out.concert === 'opened') Object.assign(out, await play('.mu-page .mu-row .mu-row-main', 'concertPiece'))
      }
      const pause = playing(); if (pause) pause.click()
      return out
    })])
  } catch (e) { online.error = String(e && e.message || e).slice(0, 300) }
  console.log('online music:', JSON.stringify(online))
  const shown = x => x === 'listed' || x === 'does not answer'
  if (online.error || !online.result || online.result.error || !shown(online.result.radios) || !shown(online.result.audius) || !shown(online.result.concerts)) {
    console.error('The Discover page of the music did not show its sources on Android'); process.exit(1)
  }

  // Cast: the engine looks for TVs on the network (none on the emulator; must not fail).
  const cs = await evaluate(async () => { const t = Date.now(); try { const l = await window.novelReader.castScan(); return { ok: true, tvs: l.length, seconds: Math.round((Date.now() - t) / 1000) } } catch (e) { return { ok: false, error: String(e.message || e) } } })
  console.log('cast scan:', JSON.stringify(cs))
  if (!cs.ok) { console.error('Cast scan failed on Android'); process.exit(1) }
  // In-app update (native Updater plugin): download the APK of the latest release,
  // then Android's installer must open over the app.
  // The newest APK is looked up from here, with the job's token: asked without one from
  // the emulator, GitHub often answers "rate limit exceeded" to the shared addresses of
  // its own runners, and the whole check failed on that after everything else had passed.
  const newestApk = async () => {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
    for (const auth of token ? [{ Authorization: 'Bearer ' + token }, {}] : [{}]) {
      try {
        const rels = await (await fetch('https://api.github.com/repos/madaratn/NovelReader-Windows/releases?per_page=10', { headers: { Accept: 'application/vnd.github+json', ...auth } })).json()
        if (!Array.isArray(rels)) { console.log('releases:', String(rels?.message || 'not a list').slice(0, 140)); continue }
        const rel = rels.find(r => (r.assets || []).some(a => /^NovelReader-[\d.]+\.apk$/.test(a.name)))
        const apk = rel && rel.assets.find(a => /^NovelReader-[\d.]+\.apk$/.test(a.name))
        if (apk) {
          // The checksum published with it (the app refuses an APK without a matching one).
          const sums = rel.assets.find(a => a.name === 'SHA256SUMS-android.txt')
          const text = sums ? await (await fetch(sums.browser_download_url)).text() : ''
          const sha256 = ((text.split(/\r?\n/).map(l => /^([0-9a-f]{64})\s+\*?(\S+)/i.exec(l.trim())).find(m => m && m[2] === apk.name)) || [])[1] || ''
          return { name: apk.name, url: apk.browser_download_url, size: apk.size, sha256 }
        }
      } catch (e) { console.log('releases:', e.message) }
    }
    return null
  }
  const apk = await newestApk()
  if (!apk) { console.error('The releases could not be listed: the in-app update was not checked'); process.exit(1) }
  const upd = await evaluate(async apk => {
    const up = window.Capacitor?.Plugins?.Updater
    if (!up) return { error: 'Updater plugin missing' }
    const pct = []
    up.addListener('progress', p => pct.push(p.percent))
    // A file that does not match its published checksum is refused (nothing kept to install).
    const wrong = await up.download({ url: apk.url, size: apk.size, sha256: '0'.repeat(64) }).then(() => 'accepted', e => String(e && e.message || e))
    const after = await up.canInstall()
    const t = Date.now()
    const d = await up.download({ url: apk.url, size: apk.size, sha256: apk.sha256 })
    const i = await up.install()
    return { apk: apk.name, size: d.size, seconds: Math.round((Date.now() - t) / 1000), lastPercent: pct[pct.length - 1], install: i, wrongChecksum: wrong, keptAfterWrong: after.downloaded }
  }, apk)
  console.log('update:', JSON.stringify(upd))
  await sleep(4000)
  const top = require('child_process').execSync("adb shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | head -2").toString().trim()
  console.log('foreground:', top)
  require('child_process').execSync('adb exec-out screencap -p > shots/android-update.png')
  const installerOpened = /packageinstaller|PackageInstaller/i.test(top)
  finished = true
  ws.close()
  if (!installerOpened) { console.error('The update did not open Android\'s installer'); process.exit(1) }
  if (!/checksum/.test(String(upd.wrongChecksum || ''))) { console.error('An update that does not match its checksum was not refused: ' + upd.wrongChecksum); process.exit(1) }
  if (!party.link || !party.link.panel || party.link.code !== 'ABC234') { console.error('An invitation link did not open the watch party in the app'); process.exit(1) }
  // (No microphone on some emulators is not the app's doing; a refusal is: the permission is missing or not passed on.)
  if (!party.mic || !party.mic.declared || /NotAllowed|Permission/i.test(String(party.mic.error || ''))) { console.error('The voice channel cannot get the microphone on Android'); process.exit(1) }
  if (!voices.model || !voices.model.engine || voices.error || voices.published && !(voices.ready && voices.speech && voices.speech.seconds > 0.5 && voices.speech.peak > 0.01)) { console.error('The literature voices do not work on Android: ' + JSON.stringify(voices)); process.exit(1) }
  const said = voices.page
  if (said && !said.ok && /HTTP|fetch|network/i.test(said.error || '')) console.log('::warning::The literature voices\' files could not be downloaded by the page on the emulator: ' + said.error)
  else if (said && !(said.ok && said.finite && said.seconds > 2 && said.peak > 0.01 && /nˈIt/.test(said.phonemes))) { console.error('The literature voices do not read on Android: ' + JSON.stringify(said)); process.exit(1) }
  if (!reading.brightness || reading.brightness.error || reading.brightness.on !== '0.5' || reading.brightness.off === '0.5') { console.error('The reading brightness cannot be set on Android: ' + JSON.stringify(reading.brightness)); process.exit(1) }
  if (!party.alive || !party.alive.on || !party.alive.off) { console.error('A watch party does not keep the app going out of sight on Android: ' + JSON.stringify(party.alive)); process.exit(1) }
  if (v.ok < 2) { console.error('Fewer than 2 video sources stream on Android'); process.exit(1) }
  if (!played || played.step !== 'playing') { console.error('The player did not play'); process.exit(1) }
  if (!stream || !stream.ok) { console.error('The phone cannot send its video to a watch party'); process.exit(1) }
  // MangaDex: out of reach from here (or busy) is a warning: their site, this network. Reached but
  // refused or unreadable, or a cover or a page that does not show, is the app's fault (the site
  // refuses whatever calls itself a browser: android/.../MangaDexRequests.java).
  for (const [code, m] of Object.entries(manga)) {
    if (m.error && /could not be reached|HTTP 5\d\d|busy|no answer in/i.test(m.error) || !m.error && !m.popular) { console.log('::warning::MangaDex (' + code + ') could not be reached from the emulator: ' + (m.error || 'empty list')); continue }
    if (m.error) { console.error('MangaDex (' + code + ') is not read by the app on Android: ' + m.error); process.exit(1) }
    if (!(m.cover && m.cover.ok) || m.pages && !(m.page && m.page.ok)) { console.error('MangaDex (' + code + '): its pictures do not show on Android: ' + JSON.stringify(m)); process.exit(1) }
    if (m.tried > 2) { console.error('MangaDex (' + code + '): the popular list starts with titles that cannot be read: ' + JSON.stringify(m)); process.exit(1) }
  }
  // Manga sources from the catalogue. A site out of reach from the emulator is a warning (its
  // site, this network); an extension the phone's engine cannot load, or a source the app cannot
  // read, is the app's fault, whichever of them it happened with.
  const AWAY = /HTTP error (403|429|5\d\d)|HTTP (403|429|5\d\d)|Cloudflare|challenge|timed? ?out|no answer in|Unable to resolve|UnknownHost|Failed to connect|Connection (reset|refused)|SSL|handshake|unexpected end of stream|stream was reset/i
  const extSaid = r => String(r.error || (!r.popular ? 'empty list' : !r.chapters ? (r.titleError || 'no title with chapters') : !r.pages ? 'no pictures' : !(r.page && r.page.ok) ? 'the page did not come as a picture: ' + JSON.stringify(r.page) : ''))
  // (What only the app can be the cause of: the extension's code not fitting the engine's, the catalogue not read.)
  const MINE = /must not be called concurrently|NoSuchMethod|NoSuchField|NoClassDef|ClassNotFound|AbstractMethod|ClassCast|IncompatibleClassChange|VerifyError|LinkageError|lateinit|No source could be created|Could not read manifest|not in the catalogue|could not be read|latest version of the app|no check in this build|install failed/i
  const broken = mangaExt.filter(r => MINE.test(extSaid(r)))
  if (broken.length) { console.error('Manga sources from the catalogue do not run on Android: ' + broken.map(r => r.want + ': ' + extSaid(r)).join(' | ')); process.exit(1) }
  if (!mangaExt.some(r => !extSaid(r))) {
    const mine = mangaExt.filter(r => !AWAY.test(extSaid(r)))
    if (mine.length) { console.error('No manga source of the catalogue is read on Android: ' + mangaExt.map(r => r.want + ': ' + extSaid(r)).join(' | ')); process.exit(1) }
    console.log('::warning::No manga source of the catalogue could be reached from the emulator: ' + mangaExt.map(r => r.want + ': ' + extSaid(r)).join(' | '))
  }
  console.log('Android smoke test OK')
  process.exit(0)
})().catch(e => { console.error(e); process.exit(1) })
