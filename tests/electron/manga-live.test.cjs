// Manga & manhwa for real in the PC app's shell: MangaDex read by the app's own code
// (src/lib/manga.ts) in a window like the app's (a file:// page, the app's preload, its
// "manga:fetch" in the main process, its rules for what the pages ask for themselves:
// electron/page-headers.cjs), down to a cover and a page shown as pictures.
//   electron tests/electron/manga-live.test.cjs            (xvfb-run -a on Linux)
// MangaDex out of reach is a warning (their site, this network), not a failure; reached but
// unreadable, or pictures that do not show, fails, and what was asked and answered is printed.
const { app, BrowserWindow, ipcMain, net } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const esbuild = require('esbuild')
const { createMangaFetch, userAgent } = require('../../electron/manga-fetch.cjs')
const { installPageHeaders } = require('../../electron/page-headers.cjs')

app.whenReady().then(async () => {
  let code = 0
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-manga-'))
    app.setPath('userData', path.join(dir, 'user'))
    esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/manga.ts')], bundle: true, format: 'iife', platform: 'browser', outfile: path.join(dir, 'manga.js'), logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' } })
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>manga</title><script src="manga.js"></script>')
    createMangaFetch({ app, ipcMain })
    const win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '../../electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
    installPageHeaders(win.webContents.session, app)
    // What the picture requests leave with and what the site answers, to say why when one fails.
    const seen = [], pick = (h, names) => Object.fromEntries(Object.entries(h || {}).filter(([k]) => names.includes(k.toLowerCase())).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(' | ') : v]))
    const PICS = { urls: ['https://uploads.mangadex.org/*'] }, wr = win.webContents.session.webRequest
    wr.onSendHeaders(PICS, d => seen.push({ ev: 'send', url: d.url, type: d.resourceType, h: pick(d.requestHeaders, ['user-agent', 'referer', 'origin', 'sec-fetch-site', 'sec-fetch-dest', 'sec-ch-ua', 'accept']) }))
    wr.onHeadersReceived(PICS, (d, cb) => { seen.push({ ev: 'answer', status: d.statusCode, h: pick(d.responseHeaders, ['content-type', 'content-length', 'cross-origin-resource-policy', 'cache-control', 'server']) }); cb({}) })
    wr.onErrorOccurred(PICS, d => seen.push({ ev: 'error', error: d.error }))
    const probe = async (url, headers) => { try { const r = await net.fetch(url, { headers }), b = Buffer.from(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), bytes: b.length, text: /text|json/.test(r.headers.get('content-type') || '') ? b.toString('utf8').slice(0, 80) : '' } } catch (e) { return { error: String(e && e.message || e) } } }
    let told = false
    const why = async () => {
      if (told) return; told = true
      console.log('picture requests:', JSON.stringify(seen.slice(0, 6)))
      const url = (seen.find(x => x.ev === 'send') || {}).url
      if (url) console.log('the same picture asked from the main process under the app\'s name:', JSON.stringify(await probe(url.replace(/\?plain=1$/, ''), { 'User-Agent': userAgent(app) })))
    }
    await win.loadFile(path.join(dir, 'index.html'))
    // (Pages come from volunteers' servers, one per chapter: one that is down says nothing of the app.
    // The check fails when no language shows a page, and always when a cover does not show.)
    let pagesAsked = 0, pagesShown = 0
    for (const lang of ['en', 'fr', 'ar']) {
      const r = await win.webContents.executeJavaScript(`window.__nrMangaCheck(${JSON.stringify(lang)})`)
      console.log('manga (MangaDex, ' + lang + ') in Electron ' + process.versions.electron + ':', JSON.stringify(r))
      if (r.error && /could not be reached|HTTP 5\d\d|busy/i.test(r.error) || !r.error && !r.popular) { console.log('::warning::MangaDex (' + lang + ') could not be reached from here: ' + (r.error || 'empty list')); continue }
      if (r.error) { console.error('MangaDex (' + lang + ') is not read by the PC app: ' + r.error); code = 1; continue }
      if (!(r.cover && r.cover.ok) || !(r.plain && r.plain.ok) ) { console.error('MangaDex (' + lang + '): its pictures do not show in the PC app'); code = 1; await why() }
      if (r.pages) {
        pagesAsked++
        if (r.page && r.page.ok) pagesShown++
        else console.log('::warning::MangaDex (' + lang + '): the first pages of a chapter do not show. ' + r.pageUrl + ' asked from the main process, as the reader does next: ' + JSON.stringify(await probe(r.pageUrl, { 'User-Agent': userAgent(app), Referer: 'https://mangadex.org/' })))
      }
      // (The lists leave out what MangaDex only links to the publisher's site for.)
      if (r.tried > 2) { console.error('MangaDex (' + lang + '): the popular list starts with ' + (r.tried - 1) + ' titles that cannot be read'); code = 1 }
    }
    if (pagesAsked && !pagesShown) { console.error('MangaDex: no page of any language shows in the PC app'); code = 1 }
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* Windows keeps the cache files open until the app is closed */ }
  } catch (e) { console.error('manga in Electron:', e && e.stack || e); code = 1 }
  app.exit(code)
})
