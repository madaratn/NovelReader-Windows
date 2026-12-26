// Starts the packaged video engine in the permission box, the way NovelReader does
// (electron/engine-box.cjs), and checks that it answers. Runs in the Windows job once the
// installer is built, on release/win-unpacked: the bundled Java 21, the engine's jar and the
// policy where the app looks for them, a data folder with a space and an accent.
// Then a manga source for real, in that box, on Windows: one of Keiyoushi's extensions put in
// the engine (its published JAR as it is), its list, a title, a chapter, a page's picture through
// the engine. (A site out of reach from the build machine is said, not counted against the app.)
// Usage: node scripts/engine-box-smoke.cjs [resources folder]
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, spawnSync } = require('child_process')
const { createEngineBox } = require('../electron/engine-box.cjs')

const res = path.resolve(process.argv[2] || 'release/win-unpacked/resources')
const engine = path.join(res, 'engine')
const jar = path.join(engine, 'miwayomi-all.jar'), policy = path.join(engine, 'engine-sandbox.policy')
const java = path.join(engine, 'jre', 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
const root = path.join(os.tmpdir(), 'NR engine box Bén ' + process.pid), data = path.join(root, 'miwayomi')
const PORT = 4599, base = 'http://127.0.0.1:' + PORT
const sleep = ms => new Promise(r => setTimeout(r, ms))

function lines(stream, onLine) {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', d => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const l = rest.slice(0, i).replace(/\r$/, ''); rest = rest.slice(i + 1); if (l) onLine(l) } })
}

async function main() {
  for (const f of [jar, policy, java]) if (!fs.existsSync(f)) throw new Error('missing ' + f)
  fs.mkdirSync(data, { recursive: true })
  const box = createEngineBox({ file: path.join(root, 'engine-box.json'), policy })
  const s = box.start({ jar, data })
  if (!s.boxed) throw new Error('the box was not applied')
  const p = spawn(java, [...s.args, '-jar', jar, '--host', '127.0.0.1', '--port', String(PORT), '--no-open', '--data', data], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  const out = []
  lines(p.stdout, l => out.push(l))
  lines(p.stderr, l => { if (!box.line(l)) out.push(l) })
  let exited = null
  p.on('exit', (code, signal) => { exited = { code, signal } })
  try {
    const until = Date.now() + 150000
    for (;;) {
      if (exited) throw new Error('the engine stopped in the box: ' + JSON.stringify(exited) + '\n' + out.slice(-40).join('\n'))
      try { const r = await fetch(base + '/api/v1/health'); if (r.ok) { box.answered(); break } } catch {}
      if (Date.now() > until) throw new Error('no answer within 150 s\n' + out.slice(-40).join('\n'))
      await sleep(1000)
    }
    const installed = await (await fetch(base + '/api/v1/extensions/installed')).json()
    const sources = await (await fetch(base + '/api/v1/sources')).json()
    const st = box.status()
    console.log('ok   the engine answers in the box (data: ' + data + ')')
    const short = x => JSON.stringify(x).slice(0, 80)
    console.log('ok   /extensions/installed: ' + short(installed) + ' · /sources: ' + short(sources))
    if (!out.some(l => /A command line option has enabled the Security Manager/.test(l))) throw new Error('Java did not say that the Security Manager is on:\n' + out.slice(0, 20).join('\n'))
    console.log('ok   Java runs with the Security Manager')
    await manga(out)
    // The engine's own code is never refused (its jar has every right); anything else is listed.
    const own = path.basename(jar, '.jar'), show = r => r.count + '× ' + r.right + ' · ' + (r.at || '-') + ' · ' + (r.ext || '-')
    const mine = st.refusals.filter(r => r.ext === own)
    if (mine.length) throw new Error('the engine itself was refused:\n' + mine.map(show).join('\n'))
    console.log('ok   nothing of the engine itself refused' + (st.refusals.length ? '; other refusals: ' + st.refusals.map(show).join(' | ') : ''))
  } finally {
    if (!exited) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true })
      else p.kill()
      for (let i = 0; i < 50 && !exited; i++) await sleep(100)
    }
    try { fs.rmSync(root, { recursive: true, force: true }) } catch {}
  }
}

// A manga source in the boxed engine. An engine from before the manga sources (no word on who
// an extension is for) is left alone.
const REPO = 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb'
const AWAY = /HTTP error (403|429|5\d\d)|Cloudflare|challenge|timed? ?out|Unable to resolve|UnknownHost|Failed to connect|Connection (reset|refused)|SSL|handshake|unexpected end of stream|stream was reset|fetch failed|aborted/i
async function manga(out) {
  const ask = async (p, init) => { const r = await fetch(base + p, { ...init, signal: AbortSignal.timeout(120000) }), text = await r.text(); let data; try { data = JSON.parse(text) } catch { data = text } if (!r.ok) throw new Error(String(data && data.error || text).slice(0, 300)); return data }
  const q = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')
  let list
  try { list = (await ask('/api/v1/extensions/repo?' + q({ url: REPO }))).extensions || [] } catch (e) { console.log('::warning::the manga catalogue could not be read from here: ' + e.message); return }
  if (!list.some(e => Number(e.rating) > 0)) { console.log('ok   (this engine is from before the manga sources: nothing more to check)'); return }
  if (out.some(l => /zstd could not be made ready/.test(l))) throw new Error('zstd is not ready in the engine:\n' + out.filter(l => /zstd/.test(l)).join('\n'))
  console.log('ok   the manga catalogue: ' + list.length + ' extensions, each with who it is for')
  const tried = []
  for (const end of ['all.mangaplus', 'en.asurascans', 'en.mangapill', 'all.webtoons']) {
    const ext = list.find(e => String(e.pkg || '').endsWith('.' + end)), src = ext && (ext.sources.find(s => s.lang === 'en') || ext.sources[0])
    if (!src) { tried.push(end + ': not in the catalogue'); continue }
    try {
      const inst = await ask('/api/v1/extensions/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repoUrl: REPO, apk: ext.apk, jar: ext.jar || undefined }) })
      if (inst && inst.ok === false) throw new Error('install: ' + inst.error)
      if (!((await ask('/api/v1/sources')).manga || []).some(s => String(s.id) === String(src.id))) throw new Error('installed, but its source is not in the engine')
      const S = '/api/v1/manga/' + src.id + '/'
      const titles = (await ask(S + 'popular?page=1')).mangas || []
      if (!titles.length) throw new Error('empty list')
      let read = null
      for (const m of titles.slice(0, 4)) {
        const name = { title: m.title || '' }
        await ask(S + 'details?' + q({ url: m.url, ...name }))
        const chapters = ((await ask(S + 'chapters?' + q({ url: m.url, ...name }))).chapters || []).filter(c => !c.locked)
        if (!chapters.length) continue
        const c = chapters[chapters.length - 1], pages = (await ask(S + 'pages?' + q({ url: c.url, name: c.name || '', manga: m.url, ...name }))).pages || []
        if (!pages.length) throw new Error('no pictures in «' + m.title + '»')
        const pg = pages[0], r = await fetch(base + S + 'image?' + q({ index: 0, page: pg.imageUrl ? (pg.url || '') : '', url: pg.imageUrl || pg.url }), { signal: AbortSignal.timeout(120000) }), bytes = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || ''
        if (!r.ok || !/^image\//.test(type) || bytes.length < 500) throw new Error('the page did not come as a picture: ' + r.status + ' ' + type + ' ' + bytes.length + ' B ' + bytes.toString('latin1', 0, 160))
        read = '«' + m.title + '» ' + chapters.length + ' chapters, ' + pages.length + ' pictures, the first ' + type + ' ' + bytes.length + ' B'
        break
      }
      if (!read) throw new Error('no title with chapters to read among the first')
      console.log('ok   a manga source in the box: ' + src.name + ' (' + ext.jar.split('/').pop() + '): ' + titles.length + ' titles, ' + read)
      return
    } catch (e) {
      const said = String(e && e.message || e)
      tried.push(end + ': ' + said)
      // (Only what the site or the network can be the cause of is passed over.)
      if (!AWAY.test(said)) throw new Error('a manga source is not read in the boxed engine: ' + end + ': ' + said + '\n' + out.slice(-30).join('\n'))
    }
  }
  console.log('::warning::no manga source could be reached from here: ' + tried.join(' | '))
}

main().then(() => process.exit(0), e => { console.log('FAIL ' + (e && e.message || e)); process.exit(1) })
