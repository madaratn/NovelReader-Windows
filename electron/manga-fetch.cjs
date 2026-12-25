// MangaDex's API for the page (src/lib/manga.ts): the page does not ask it itself (an app's page
// has no right to it across sites), so it comes through here: plain GETs, to that address only,
// answered as text.
const HOSTS = new Set(['api.mangadex.org'])
const MAX = 20e6
// MangaDex refuses whatever calls itself a browser ("Bot challenge not passed", HTTP 403), its
// API and its pictures alike: the app says its own name, here and on the pictures the pages
// ask for themselves (page-headers.cjs, comic-image.cjs).
const userAgent = app => 'NovelReader/' + app.getVersion() + ' (+https://github.com/madaratn/NovelReader-Windows)'
const PICTURES = ['https://uploads.mangadex.org/*']
const isMangaPicture = url => { try { const u = new URL(String(url || '')); return u.protocol === 'https:' && u.hostname === 'uploads.mangadex.org' } catch { return false } }

function createMangaFetch({ app, ipcMain, fetch = globalThis.fetch }) {
  ipcMain.handle('manga:fetch', async (_e, url) => {
    let u
    try { u = new URL(String(url || '')) } catch { throw new Error('not a manga source address') }
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.username || u.password || u.port) throw new Error('not a manga source address')
    let r, text
    // (Out of reach is an answer, not a crash: the page says it in the person's language.)
    try {
      r = await fetch(u.href, {
        headers: { 'User-Agent': userAgent(app), Accept: 'application/json' },
        redirect: 'error', signal: AbortSignal.timeout(30000),
      })
      text = await r.text()
    } catch (e) {
      return { status: 0, text: '', error: String(e && e.cause && (e.cause.code || e.cause.message) || e && (e.name === 'TimeoutError' ? 'timeout' : e.message) || e).slice(0, 120) }
    }
    if (text.length > MAX) throw new Error('answer too large')
    return { status: r.status, text, retryAfter: r.headers.get('retry-after') || '' }
  })
}
module.exports = { createMangaFetch, HOSTS, PICTURES, isMangaPicture, userAgent }
