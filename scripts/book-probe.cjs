// Records what some book sources receive from their sites, as the PC app fetches them
// (Chromium network, site checks, sandboxed sources), so they can be repaired offline:
// popular list -> a search -> the first novel -> its first chapter, with every request and
// the start of every answer.
//   xvfb-run -a electron --no-sandbox scripts/book-probe.cjs <outDir> <ids, comma separated>
const fs = require('fs')
const path = require('path')
const { app, session, BrowserWindow } = require('electron')
const runner = require('../electron/plugin-runner.cjs')
const MANIFEST = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json'
const args = process.argv.slice(1).filter(a => !a.startsWith('--') && !/book-probe\.cjs$/.test(a))
const [OUT = 'probe-out', IDS = ''] = args
app.on('window-all-closed', () => {})
const limit = (p, ms, what) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error('timeout ' + what)), ms))])
;(async () => {
  await app.whenReady()
  fs.mkdirSync(OUT, { recursive: true })
  const web = require('../electron/book-web.cjs').createBookWeb({ session, BrowserWindow, showWhenStuck: false, log: m => console.log('   ', m) })
  let requests = []
  const recFetch = async (url, init) => {
    const t = Date.now()
    try {
      const r = await web.fetch(url, init)
      let body = ''; try { body = await r.clone().text() } catch (e) { body = '(unreadable: ' + e.message + ')' }
      const headers = {}; r.headers.forEach((v, k) => { if (/^(content-type|location|server|cf-ray|set-cookie|x-|refresh)/i.test(k)) headers[k] = v.slice(0, 300) })
      requests.push({ url: String(url), method: (init && init.method) || 'GET', sent: init && init.body ? String(init.body).slice(0, 2000) : undefined, status: r.status, final: r.url, headers, ms: Date.now() - t, length: body.length, body: body.slice(0, 350000) })
      return r
    } catch (e) { requests.push({ url: String(url), method: (init && init.method) || 'GET', error: String(e && e.message || e), ms: Date.now() - t }); throw e }
  }
  runner.configure({ ...web, fetch: recFetch })
  const all = await (await fetch(MANIFEST)).json()
  // Pages asked as they are ("https://…", "|"-separated header lines after it, e.g. Cookie: a=b).
  for (const item of IDS.split(',').map(s => s.trim()).filter(s => /^https?:\/\//.test(s))) {
    const [url, ...lines] = item.split('|'), headers = {}
    for (const l of lines) { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim()] = l.slice(i + 1).trim() }
    requests = []
    try { await limit(recFetch(url, { headers }), 60000, 'page') } catch (e) { console.log(url, e.message) }
    fs.writeFileSync(path.join(OUT, 'page-' + url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]/gi, '_').slice(0, 120) + '.json'), JSON.stringify({ url, headers, requests }, null, 1))
    console.log('page', url, requests.map(r => r.status || r.error).join(' '))
  }
  const wanted = IDS.split(',').map(s => s.trim().toLowerCase()).filter(s => s && !/^https?:/.test(s))
  const list = all.filter(p => wanted.includes(String(p.id).toLowerCase()))
  console.log('probing', list.length, 'of', wanted.length, 'sources')
  for (const plugin of list) {
    requests = []
    const out = { id: plugin.id, name: plugin.name, site: plugin.site, version: plugin.version, url: plugin.url, steps: [] }
    const step = async (name, f) => { const t = Date.now(); try { const v = await f(); out.steps.push({ name, ok: true, ms: Date.now() - t, value: v }); return v } catch (e) { out.steps.push({ name, ok: false, ms: Date.now() - t, error: String(e && e.message || e).slice(0, 500) }); return null } }
    const popular = await step('popular', async () => (await limit(runner.popular(plugin, { page: 1 }), 60000, 'popular')).slice(0, 5))
    const found = await step('search', async () => (await limit(runner.search(plugin, 'the'), 60000, 'search')).slice(0, 5))
    const first = (popular && popular[0]) || (found && found[0])
    if (first) {
      const novel = await step('novel', async () => { const n = await limit(runner.parseNovel(plugin, first.path), 90000, 'novel'); return { name: n && n.name, chapters: (n && n.chapters || []).length, first: n && n.chapters && n.chapters[0] } })
      if (novel && novel.first) await step('chapter', async () => { const h = String(await limit(runner.parseChapter(plugin, novel.first.path), 60000, 'chapter') || ''); return { length: h.length, start: h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) } })
    }
    out.requests = requests
    fs.writeFileSync(path.join(OUT, String(plugin.id).replace(/[^a-z0-9._-]/gi, '_') + '.json'), JSON.stringify(out, null, 1))
    console.log(plugin.id, out.steps.map(s => s.name + (s.ok ? '✓' : '✗')).join(' '), requests.length, 'requests')
  }
  app.exit(0)
})().catch(e => { console.error(e); app.exit(1) })
