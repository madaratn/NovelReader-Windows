import type { Page } from '@playwright/test'

// A stand-in for the engine's manga side (src/lib/manga-ext.ts): Keiyoushi's catalogue as the engine
// gives it, extensions put in the engine when asked, and three sources' lists, titles, chapters and
// pictures. For the tests of Books › Manga & manhwa with the sites added from "More sources…".
//   Asura Scans (English, for everyone), Toonily (English, mixed: not for children), Team X (Arabic),
//   Many Tongues (one address for several languages), and two that must never show: one filed
//   for adults only, one filed as mixed whose name says it is for adults.
const APK = 'https://github.com/keiyoushi/extensions/releases/download/x/'
export const SOURCES = { asura: '6247824327199706550', toonily: '5190569675461947007', teamx: '700', many: '224' }
const svg = (label: string, h = 1100) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}" viewBox="0 0 800 ${h}"><rect width="800" height="${h}" fill="hsl(${label.length * 53 % 360} 50% 40%)"/><text x="400" y="${h / 2}" font-size="64" text-anchor="middle" fill="#fff">${label}</text></svg>`

/** `old`: an engine from before these sources. Returns what was asked of the engine, as it goes. */
export async function fakeMangaEngine(page: Page, opts: { old?: boolean, installed?: string[] } = {}) {
  await page.route('http://127.0.0.1:4567/api/v1/**', r => { const u = new URL(r.request().url()); return r.fulfill({ contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: svg(u.pathname.endsWith('/image') ? 'page ' + (Number(u.searchParams.get('index')) + 1) : 'cover') }) })
  await page.evaluate(({ APK, SOURCES, opts }) => {
    const w = window as any
    const ext = (name: string, lang: string, id: string, rating: number, sources?: any[]) => {
      const file = 'tachiyomi-' + lang + '.' + name.toLowerCase().replace(/\W/g, '') + '-v1.6.1'
      return { name, pkg: 'eu.kanade.tachiyomi.extension.' + lang + '.' + name.toLowerCase().replace(/\W/g, ''), lang, nsfw: rating >= 3, rating, apk: APK + file + '.apk', jar: APK + file + '.jar', icon: '', version: '1.6.1', installed: false, sources: sources || [{ name, lang, id, baseUrl: 'https://' + name.toLowerCase().replace(/\W/g, '') + '.test' }] }
    }
    const repo = [ext('Asura Scans', 'en', SOURCES.asura, 1), ext('Toonily', 'en', SOURCES.toonily, 2), ext('Grown Ups', 'en', '111', 3), ext('Manhwa18 Club', 'en', '112', 2), ext('Team X', 'ar', SOURCES.teamx, 1),
      ext('Many Tongues', 'all', '', 1, [{ name: 'Many Tongues', lang: 'all', id: SOURCES.many, baseUrl: 'https://many.test' }]), ext('Zebra Scans', 'en', '901', 1), ext('Scans du Midi', 'fr', '902', 1)]
    const st = w.__mangaEngine = { asked: [] as any[], have: new Set<string>(opts.installed || []) }
    const titles = (sid: string) => [1, 2, 3].map(n => ({ url: '/series/' + n, title: (sid === SOURCES.asura ? 'Blade ' : sid === SOURCES.teamx ? 'سيف ' : 'Story ') + n, thumbnail_url: 'https://cdn.test/' + sid + '/' + n + '.jpg', genre: 'Action, Fantasy', status: 1, description: 'The tale of number ' + n + '.', author: 'Kim', artist: 'Lee', initialized: true }))
    w.novelReader.miwayomiFetch = async (path: string, method = 'GET', body?: any) => {
      st.asked.push({ path, method, body })
      const u = new URL('http://e' + path), q = (k: string) => u.searchParams.get(k)
      if (u.pathname === '/api/v1/health') return { status: 'ok' }
      if (u.pathname === '/api/v1/extensions/repo') return { repo: q('url'), extensions: opts.old ? repo.map(({ rating, jar, icon, ...e }: any) => e) : repo }
      if (u.pathname === '/api/v1/sources') return { manga: [...st.have].map(id => ({ id, name: 'x', lang: 'en', type: 'manga' })), anime: [] }
      if (u.pathname === '/api/v1/extensions/install') { for (const e of repo) if (e.apk === body?.apk) for (const s of e.sources) st.have.add(s.id); return { ok: true } }
      const m = /^\/api\/v1\/manga\/(\d+)\/(\w+)$/.exec(u.pathname)
      if (m) {
        const sid = m[1]
        if (!st.have.has(sid)) throw new Error('Miwayomi HTTP 404 — {"error":"Source not found"}')
        if (m[2] === 'popular') return { hasNextPage: false, mangas: titles(sid) }
        if (m[2] === 'latest') return { hasNextPage: false, mangas: titles(sid).reverse() }
        if (m[2] === 'search') return { hasNextPage: false, mangas: titles(sid).filter(t => t.title.toLowerCase().includes(String(q('query')).toLowerCase())) }
        if (m[2] === 'details') return { ...titles(sid)[Number(String(q('url')).split('/').pop()) - 1], originalLanguage: sid === SOURCES.asura ? 'ko' : 'ja' }
        // (The newest first, as sources give them; the newest not open yet.)
        if (m[2] === 'chapters') return { chapters: [4, 3, 2, 1].map(c => ({ url: q('url') + '/c/' + c, name: 'Chapter ' + c, date_upload: 1767225600000 + c, chapter_number: c, scanlator: 'The Team', ...(c === 4 ? { locked: true } : {}) })) }
        if (m[2] === 'pages') return { pages: [1, 2, 3].map(i => ({ index: i - 1, number: i, url: '', imageUrl: 'https://img.test' + q('url') + '/' + i + '.webp' })) }
      }
      throw new Error('Miwayomi HTTP 404 — {"error":"unknown"}')
    }
  }, { APK, SOURCES, opts })
  return { asked: () => page.evaluate(() => (window as any).__mangaEngine.asked as { path: string, method: string, body?: any }[]) }
}
