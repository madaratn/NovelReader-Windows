// Manga & manhwa for real in the PC app's shell: MangaDex read by the app's own code
// (src/lib/manga.ts) in a window like the app's (a file:// page, the app's preload, its
// "manga:fetch" in the main process), down to a cover and a page shown as pictures.
//   electron tests/electron/manga-live.test.cjs            (xvfb-run -a on Linux)
// MangaDex out of reach is a warning (their site, this network), not a failure; reached but
// unreadable, or pictures that do not show, fails.
const { app, BrowserWindow, ipcMain } = require('electron')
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
    await win.loadFile(path.join(dir, 'index.html'))
    for (const lang of ['en', 'fr', 'ar']) {
      const r = await win.webContents.executeJavaScript(`window.__nrMangaCheck(${JSON.stringify(lang)})`)
      console.log('manga (MangaDex, ' + lang + ') in Electron ' + process.versions.electron + ':', JSON.stringify(r))
      if (r.error && /could not be reached|HTTP 5\d\d|busy/i.test(r.error) || !r.error && !r.popular) { console.log('::warning::MangaDex (' + lang + ') could not be reached from here: ' + (r.error || 'empty list')); continue }
      if (r.error) { console.error('MangaDex (' + lang + ') is not read by the PC app: ' + r.error); code = 1; continue }
      if (!(r.cover && r.cover.ok) || r.pages && !(r.page && r.page.ok)) { console.error('MangaDex (' + lang + '): its pictures do not show in the PC app'); code = 1 }
    }
    fs.rmSync(dir, { recursive: true, force: true })
  } catch (e) { console.error('manga in Electron:', e && e.stack || e); code = 1 }
  app.exit(code)
})
