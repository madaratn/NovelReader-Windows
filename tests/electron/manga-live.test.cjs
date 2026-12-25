// Manga & manhwa for real in the PC app's shell: MangaDex read by the app's own code
// (src/lib/manga.ts) in a window like the app's (a file:// page, the app's preload, its
// "manga:fetch" in the main process), down to a cover and a page shown as pictures.
//   electron tests/electron/manga-live.test.cjs            (xvfb-run -a on Linux)
// MangaDex out of reach is a warning (their site, this network), not a failure; reached but
// unreadable, or pictures that do not show, fails.
const { app, BrowserWindow, ipcMain, net } = require('electron')
const fs = require('fs'), path = require('path'), os = require('os')
const esbuild = require('esbuild')
const { createMangaFetch } = require('../../electron/manga-fetch.cjs')

app.whenReady().then(async () => {
  let code = 0
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-manga-'))
    app.setPath('userData', path.join(dir, 'user'))
    esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/manga.ts')], bundle: true, format: 'iife', platform: 'browser', outfile: path.join(dir, 'manga.js'), logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"' } })
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>manga</title><script src="manga.js"></script>')
    createMangaFetch({ app, ipcMain })
    const win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '../../electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
    // What the picture requests look like and what the site answers, to say why when one fails.
    const seen = [], pick = (h, names) => Object.fromEntries(Object.entries(h || {}).filter(([k]) => names.includes(k.toLowerCase())).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(' | ') : v]))
    const PICS = { urls: ['https://uploads.mangadex.org/*'] }, wr = win.webContents.session.webRequest
    let fix = ''
    wr.onBeforeSendHeaders(PICS, (d, cb) => {
      const h = { ...d.requestHeaders }
      if (fix === 'referer') h.Referer = 'https://mangadex.org/'
      seen.push({ ev: 'send', fix, url: d.url, type: d.resourceType, h: pick(h, ['referer', 'origin', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'accept']) }); cb({ requestHeaders: h })
    })
    wr.onHeadersReceived(PICS, (d, cb) => {
      const h = { ...d.responseHeaders }
      seen.push({ ev: 'answer', fix, status: d.statusCode, h: pick(h, ['content-type', 'content-length', 'cross-origin-resource-policy', 'access-control-allow-origin', 'x-content-type-options', 'location', 'server', 'cache-control']) })
      if (fix === 'corp') for (const k of Object.keys(h)) if (/^cross-origin-resource-policy$/i.test(k)) delete h[k]
      cb({ responseHeaders: h })
    })
    wr.onErrorOccurred(PICS, d => seen.push({ ev: 'error', fix, error: d.error }))
    const probe = async (url, headers) => { try { const r = await net.fetch(url, { headers }), b = Buffer.from(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), corp: r.headers.get('cross-origin-resource-policy'), bytes: b.length, head: b.subarray(0, 8).toString('hex') } } catch (e) { return { error: String(e && e.message || e) } } }
    const show = (url, policy) => win.webContents.executeJavaScript(`new Promise(res=>{const im=new Image();${policy ? 'im.referrerPolicy=' + JSON.stringify(policy) + ';' : ''}const tm=setTimeout(()=>res({ok:false,why:'timeout'}),20000);im.onload=()=>{clearTimeout(tm);res({ok:im.naturalWidth>1,w:im.naturalWidth,h:im.naturalHeight})};im.onerror=()=>{clearTimeout(tm);res({ok:false,why:'error'})};im.src=${JSON.stringify(url)}})`)
    let told = false
    const why = async () => {
      if (told) return; told = true
      const url = (seen.find(x => x.ev === 'send') || {}).url
      console.log('cover requests:', JSON.stringify(seen.slice(0, 8)))
      if (!url) return
      const clean = url.replace(/\?plain=1$/, '')
      console.log('cover from the main process:', JSON.stringify(await probe(clean, {})))
      console.log('cover from the main process, as a page of mangadex.org:', JSON.stringify(await probe(clean, { Referer: 'https://mangadex.org/' })))
      console.log('cover read by the page (fetch, no-cors):', JSON.stringify(await win.webContents.executeJavaScript(`fetch(${JSON.stringify(clean + '?f=1')},{mode:'no-cors',referrerPolicy:'no-referrer'}).then(r=>({type:r.type,status:r.status}),e=>({error:String(e)}))`)))
      console.log('cover read by the page (fetch, cors):', JSON.stringify(await win.webContents.executeJavaScript(`fetch(${JSON.stringify(clean + '?f=2')},{referrerPolicy:'no-referrer'}).then(async r=>({type:r.type,status:r.status,bytes:(await r.arrayBuffer()).byteLength}),e=>({error:String(e)}))`)))
      for (const f of ['referer', 'corp']) { fix = f; seen.length = 0; console.log('cover shown with the fix "' + f + '":', JSON.stringify(await show(clean + '?fix=' + f, 'no-referrer')), JSON.stringify(seen.slice(0, 4))) }
      fix = ''
    }
    await win.loadFile(path.join(dir, 'index.html'))
    for (const lang of ['en', 'fr', 'ar']) {
      const r = await win.webContents.executeJavaScript(`window.__nrMangaCheck(${JSON.stringify(lang)})`)
      console.log('manga (MangaDex, ' + lang + ') in Electron ' + process.versions.electron + ':', JSON.stringify(r))
      if (r.error && /could not be reached|HTTP 5\d\d|busy/i.test(r.error) || !r.error && !r.popular) { console.log('::warning::MangaDex (' + lang + ') could not be reached from here: ' + (r.error || 'empty list')); continue }
      if (r.error) { console.error('MangaDex (' + lang + ') is not read by the PC app: ' + r.error); code = 1; continue }
      if (!(r.cover && r.cover.ok) || r.pages && !(r.page && r.page.ok)) { console.error('MangaDex (' + lang + '): its pictures do not show in the PC app'); code = 1; await why() }
    }
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* Windows keeps the cache files open until the app is closed */ }
  } catch (e) { console.error('manga in Electron:', e && e.stack || e); code = 1 }
  app.exit(code)
})
