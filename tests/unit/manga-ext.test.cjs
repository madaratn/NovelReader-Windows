// Manga sources run by the engine (src/lib/manga-ext.ts, through src/lib/manga.ts): the catalogue
// as offered, a source put in the engine when first used, its lists, a title, its chapters in
// reading order, a chapter's pictures through the engine.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const store = new Map()
global.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
global.window = global; window.dispatchEvent = () => true; window.addEventListener = () => {}
global.Event = global.Event || class { constructor(type) { this.type = type } }
global.document = { documentElement: { lang: 'en', classList: { toggle() {}, contains: () => false } } }
// (One bundle of the three modules, so that they share what they know: `ext` is manga-ext's own.)
const code = esbuild.buildSync({ stdin: { contents: "export * from './src/lib/manga'\nexport * as ext from './src/lib/manga-ext'\nexport { loadParental } from './src/features/parental'", resolveDir: path.join(__dirname, '../..'), loader: 'ts' }, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const fresh = () => { const x = { exports: {} }; new Function('module', 'exports', 'require', code)(x, x.exports, require); return x.exports }

const APK = 'https://github.com/keiyoushi/extensions/releases/download/x/'
const REPO = [
  { name: 'Asura Scans', pkg: 'eu.kanade.tachiyomi.extension.en.asurascans', lang: 'en', nsfw: false, rating: 1, apk: APK + 'tachiyomi-en.asurascans-v1.6.73.apk', jar: APK + 'tachiyomi-en.asurascans-v1.6.73.jar', icon: 'https://cdn.test/asura.png', version: '1.6.73', installed: false, sources: [{ name: 'Asura Scans', lang: 'en', id: '6247824327199706550', baseUrl: 'https://asurascans.com' }] },
  { name: 'Toonily', pkg: 'eu.kanade.tachiyomi.extension.en.toonily', lang: 'en', nsfw: false, rating: 2, apk: APK + 'tachiyomi-en.toonily-v1.6.87.apk', jar: '', icon: '', version: '1.6.87', installed: false, sources: [{ name: 'Toonily', lang: 'en', id: '5190569675461947007', baseUrl: 'https://toonily.com' }] },
  { name: 'Grown Ups', pkg: 'eu.kanade.tachiyomi.extension.en.grownups', lang: 'en', nsfw: true, rating: 3, apk: APK + 'tachiyomi-en.grownups-v1.6.1.apk', jar: '', icon: '', version: '1.6.1', installed: false, sources: [{ name: 'Grown Ups', lang: 'en', id: '111', baseUrl: 'https://adults.test' }] },
  { name: 'Many Tongues', pkg: 'eu.kanade.tachiyomi.extension.all.manytongues', lang: 'all', nsfw: false, rating: 1, apk: APK + 'tachiyomi-all.manytongues-v1.6.2.apk', jar: APK + 'tachiyomi-all.manytongues-v1.6.2.jar', icon: '', version: '1.6.2', installed: false, sources: [{ name: 'Many Tongues', lang: 'es-419', id: '222', baseUrl: 'https://many.test' }, { name: 'Many Tongues', lang: 'fr', id: '223', baseUrl: 'https://many.test' }, { name: 'Many Tongues', lang: 'all', id: '224', baseUrl: 'https://many.test' }] },
  // (Filed as mixed by its extension, but its name says what it is: not offered.)
  { name: 'Manhwa18 Club', pkg: 'eu.kanade.tachiyomi.extension.en.manhwaclub', lang: 'en', nsfw: false, rating: 2, apk: APK + 'tachiyomi-en.manhwaclub-v1.6.1.apk', jar: '', icon: '', version: '1.6.1', installed: false, sources: [{ name: 'Manhwa18 Club', lang: 'en', id: '444', baseUrl: 'https://manhwa18.club' }] },
  { name: 'Not from the web', pkg: 'x.local', lang: 'en', nsfw: false, rating: 1, apk: 'local.apk', jar: '', icon: '', version: '1', installed: false, sources: [{ name: 'Local', lang: 'en', id: '333', baseUrl: '' }] },
]
/** A small engine: `have` lists the sources in it; what is asked is kept in `asked`. */
function engine(o = {}) {
  const asked = [], have = new Set(o.have || [])
  window.novelReader = { profileList: async () => ({ list: [{ id: 'p', kids: !!o.kids, genres: [] }], current: 'p', pin: true }), miwayomiFetch: async (p, method = 'GET', body) => {
    asked.push({ path: p, method, body })
    const u = new URL('http://e' + p), q = k => u.searchParams.get(k)
    if (u.pathname === '/api/v1/extensions/repo') return o.old ? { extensions: REPO.map(({ rating, jar, icon, ...e }) => e) } : { repo: q('url'), extensions: REPO }
    if (u.pathname === '/api/v1/sources') return { manga: [...have].map(id => ({ id, name: 'x', lang: 'en', type: 'manga' })), anime: [] }
    if (u.pathname === '/api/v1/extensions/install') { if (o.refuse) return { ok: false, error: 'download failed (404)' }; for (const e of REPO) if (e.apk === body.apk) for (const s of e.sources) have.add(s.id); return { ok: true } }
    const m = /^\/api\/v1\/manga\/(\d+)\/(\w+)$/.exec(u.pathname)
    if (m) {
      if (!have.has(m[1])) throw new Error('Miwayomi HTTP 404 — {"error":"Source not found"}')
      if (o.fail) throw new Error(o.fail)
      const title = (n, extra = {}) => ({ url: '/series/' + n, title: 'Title ' + n, thumbnail_url: 'https://cdn.site/' + n + '.jpg', genre: 'Action, Fantasy', status: 1, description: ' About ' + n + '. ', author: 'Han', artist: 'Han', initialized: true, ...extra })
      if (m[2] === 'popular' || m[2] === 'search') return { hasNextPage: q('page') === '1', mangas: [title(1), title(2, { contentRating: 'Adults' }), title(3, { contentRating: 'Mature' }), { url: '', title: 'no address' }, title(4, { thumbnail_url: null })] }
      if (m[2] === 'latest') { if (o.noLatest) throw new Error('Miwayomi HTTP 500 — {"error":"UnsupportedOperationException: Not used"}'); return { hasNextPage: false, mangas: [title(9)] } }
      if (m[2] === 'details') return title(1, o.details || {})
      if (m[2] === 'chapters') return { chapters: o.chapters || [] }
      if (m[2] === 'pages') return { pages: o.pages || [] }
    }
    throw new Error('Miwayomi HTTP 404 — {"error":"unknown"}')
  } }
  return { asked, have }
}
const asura = lib => lib.extPlugin({ id: '6247824327199706550', name: 'Asura Scans', lang: 'en', site: 'https://asurascans.com', pkg: REPO[0].pkg, ext: 'Asura Scans', apk: REPO[0].apk, jar: REPO[0].jar, icon: REPO[0].icon, version: '1.6.73', rating: 1 }, 'en')

test('the catalogue: every source of what is not for adults, in the app\'s language codes; nothing from an engine that cannot say who a source is for', async () => {
  store.clear()
  let ext = fresh().ext; engine()
  const list = await ext.mangaCatalogue()
  assert.deepEqual(list.map(s => s.name + ' ' + s.lang + ' ' + s.rating), ['Asura Scans en 1', 'Toonily en 2', 'Many Tongues es-la 1', 'Many Tongues fr 1', 'Many Tongues all 1'])
  assert.deepEqual([list[0].id, list[0].site, list[0].pkg, list[0].jar.slice(-4), list[0].icon], ['6247824327199706550', 'https://asurascans.com', REPO[0].pkg, '.jar', 'https://cdn.test/asura.png'])
  assert.equal(list.some(s => /Grown|Local|18/.test(s.name)), false, 'adults only (filed so, or by its own name), or not from the web: never listed')
  // The recommended ones go by the end of the extension's name.
  assert.equal(ext.pkgEnd(list[0]), 'en.asurascans')
  for (const [code, names] of Object.entries(ext.RECOMMENDED)) { assert.match(code, /^(en|fr|ar)$/); assert.equal(new Set(names).size, names.length); for (const n of names) assert.match(n, /^[a-z]{2,3}\.[a-z0-9]+$/) }
  assert.equal(ext.RECOMMENDED.en[0], 'en.asurascans')
  assert.equal(ext.ratingAllowed(1) && ext.ratingAllowed(2) && !ext.ratingAllowed(3) && !ext.ratingAllowed(0), true)
  // An engine from before these sources.
  ext = fresh().ext; engine({ old: true })
  await assert.rejects(ext.mangaCatalogue(), /need the latest version of the app/)
  // An empty answer is not a catalogue: said, and asked again next time.
  ext = fresh().ext; const e = engine(); const real = window.novelReader.miwayomiFetch
  window.novelReader.miwayomiFetch = async () => []
  await assert.rejects(ext.mangaCatalogue(), /could not be read/)
  window.novelReader.miwayomiFetch = real
  assert.equal((await ext.mangaCatalogue()).length, 5); assert.equal(e.asked.length, 1)
  delete window.novelReader
})

test('a source as a book source: its own address, its language, known as a manga source; the ones added are searched with MangaDex', () => {
  store.clear()
  const lib = fresh(), p = asura(lib)
  assert.deepEqual([p.id, p.url, p.name, p.lang, p.code, p.site, p.kind, p.provider, p.sourceId, p.pkg], ['kei.6247824327199706550', 'builtin:manga/kei#6247824327199706550', 'Asura Scans', 'English', 'en', 'https://asurascans.com', 'manga', 'kei', '6247824327199706550', REPO[0].pkg])
  assert.equal(lib.isManga(p), true); assert.equal(lib.isManga({ url: p.url }), true, 'from its address alone, as kept in the library')
  // A site in several languages is searched with the language it was added for.
  const many = lib.extPlugin({ id: '224', name: 'Many Tongues', lang: 'all', site: 'https://many.test', pkg: REPO[3].pkg, ext: 'Many Tongues', apk: REPO[3].apk, jar: '', icon: '', version: '1', rating: 1 }, 'fr')
  assert.deepEqual([many.lang, many.code], ['Français', 'fr'])
  assert.equal(lib.mangaSources().length, lib.MANGA_LANGS.length)
  lib.addMangaSource(p); lib.addMangaSource(many); lib.addMangaSource(p)
  assert.deepEqual(lib.myMangaSources().map(x => x.name), ['Asura Scans', 'Many Tongues'])
  assert.deepEqual(lib.mangaSources().slice(-2).map(x => x.id), ['kei.6247824327199706550', 'kei.224'])
  lib.removeMangaSource('kei.224')
  assert.deepEqual(lib.myMangaSources().map(x => x.name), ['Asura Scans'])
  // What is saved is read with care (another device's file, an older version's).
  store.set('mangaSources', JSON.stringify([p, { id: 'kei.1', name: '', url: 'builtin:manga/kei#1', code: 'en' }, { id: 'evil', name: 'x', url: 'https://x', code: 'en' }, null, { ...p, id: 'kei.9', url: 'builtin:manga/kei#9', code: 'xx' }]))
  assert.deepEqual(lib.myMangaSources().map(x => x.id), ['kei.6247824327199706550'])
  store.set('mangaSources', 'not json'); assert.deepEqual(lib.myMangaSources(), [])
})

test('a source is put in the engine the first time it is used, with the JAR its catalogue gives; its lists come with covers through the engine', async () => {
  store.clear()
  const lib = fresh(), p = asura(lib), { asked } = engine()
  const list = await lib.mangaPopular(p, 1)
  assert.deepEqual(asked.map(a => a.method + ' ' + a.path.split('?')[0]), ['GET /api/v1/sources', 'GET /api/v1/extensions/repo', 'POST /api/v1/extensions/install', 'GET /api/v1/manga/6247824327199706550/popular'])
  assert.deepEqual(asked[2].body, { repoUrl: 'https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb', apk: REPO[0].apk, jar: REPO[0].jar })
  // (A title for adults is left out; one without an address too.)
  assert.deepEqual(list.map(x => x.name + ' ' + x.path), ['Title 1 /series/1', 'Title 3 /series/3', 'Title 4 /series/4'])
  assert.equal(list[0].cover, 'http://127.0.0.1:4567/api/v1/proxy?sourceId=6247824327199706550&url=https%3A%2F%2Fcdn.site%2F1.jpg')
  assert.equal(list[2].cover, ''); assert.equal(list.more, true)
  // Then nothing but the question itself.
  asked.length = 0
  const found = await lib.mangaSearch(p, 'solo leveling', 2)
  assert.deepEqual(asked.map(a => a.path), ['/api/v1/manga/6247824327199706550/search?query=solo%20leveling&page=2'])
  assert.equal(found.more, false)
  assert.deepEqual((await lib.mangaPopular(p, 1, true)).map(x => x.name), ['Title 9'])
  delete window.novelReader
})

test('a child\'s profile: only the sources for everyone, and no title rated mature', async () => {
  store.clear()
  let lib = fresh(); engine({ have: ['6247824327199706550'], kids: true })
  await lib.loadParental()
  assert.equal(lib.ext.ratingAllowed(2), false); assert.equal(lib.ext.ratingAllowed(1), true)
  assert.deepEqual((await lib.mangaPopular(asura(lib), 1)).map(x => x.name), ['Title 1', 'Title 4'])
  const toonily = lib.extPlugin({ id: '5190569675461947007', name: 'Toonily', lang: 'en', site: 'https://toonily.com', pkg: REPO[1].pkg, ext: 'Toonily', apk: REPO[1].apk, jar: '', icon: '', version: '1', rating: 2 }, 'en')
  await assert.rejects(lib.mangaPopular(toonily, 1), /not available on this profile/)
  lib.addMangaSource(toonily); lib.addMangaSource(asura(lib))
  assert.deepEqual(lib.myMangaSources().map(x => x.name), ['Asura Scans'])
  lib = fresh(); engine()
  await lib.loadParental()
  assert.equal((await lib.mangaPopular(toonily, 1)).length, 3)
  delete window.novelReader; store.clear()
})

test('what goes wrong is said in the source\'s own words; an extension gone from the engine is put back once', async () => {
  store.clear()
  let lib = fresh(), p = asura(lib), e = engine({ have: ['6247824327199706550'], fail: 'Miwayomi HTTP 500 — {"error":"canceled due to java.io.IOException: HTTP error 403"}' })
  await assert.rejects(lib.mangaPopular(p, 1), /^Error: HTTP error 403$/)
  lib = fresh(); e = engine({ have: ['6247824327199706550'], fail: "Error invoking remote method 'anime:miwayomiFetch': Error: Miwayomi HTTP 500 — {\"error\":\"Cloudflare said \\\"no\\\"\"}" })
  await assert.rejects(lib.mangaPopular(p, 1), /^Error: Cloudflare said "no"$/)
  // The engine lost the extension after the app had seen it there.
  lib = fresh(); e = engine({ have: ['6247824327199706550'] })
  await lib.mangaPopular(p, 1); e.have.clear(); e.asked.length = 0
  assert.equal((await lib.mangaPopular(p, 1)).length, 3)
  assert.deepEqual(e.asked.map(a => a.path.split('?')[0]), ['/api/v1/manga/6247824327199706550/popular', '/api/v1/sources', '/api/v1/extensions/repo', '/api/v1/extensions/install', '/api/v1/manga/6247824327199706550/popular'])
  // A source the catalogue no longer has; an install the engine refuses.
  lib = fresh(); engine()
  await assert.rejects(lib.mangaPopular({ ...p, id: 'kei.999', url: 'builtin:manga/kei#999', sourceId: '999', pkg: 'gone', name: 'Gone' }, 1), /no longer offered/)
  lib = fresh(); engine({ refuse: true })
  await assert.rejects(lib.mangaPopular(p, 1), /download failed \(404\)/)
  // No list of what is new: the popular one.
  lib = fresh(); engine({ have: ['6247824327199706550'], noLatest: true })
  assert.equal((await lib.mangaPopular(p, 1, true)).length, 3)
  delete window.novelReader
})

test('a title: its chapters in reading order, none that is locked, one per number among several teams; how it is read said among its genres', async () => {
  store.clear()
  const ch = (url, n, extra = {}) => ({ url, name: n == null ? 'Extra' : 'Chapter ' + n, date_upload: 1767225600000, chapter_number: n == null ? -1 : n, scanlator: null, ...extra })
  // (As sources give them: the newest first.)
  const chapters = [ch('/c/5', 5, { locked: true }), ch('/c/4', 4), ch('/c/3b', 3, { scanlator: 'Small Team' }), ch('/c/3', 3, { scanlator: 'Big Team' }), ch('/c/x', null), ch('/c/2', 2, { scanlator: 'Big Team', name: '' }), ch('/c/1b', 1, { scanlator: 'Big Team', name: 'Chapter 1 (part 2)' }), ch('/c/1', 1, { scanlator: 'Big Team', date_upload: 0 })]
  let lib = fresh(), p = asura(lib); const lastAsked = engine({ have: ['6247824327199706550'], chapters, details: { originalLanguage: 'ko' } })
  const d = await lib.mangaDetails(p, '/series/1', 'Title 1')
  assert.deepEqual(lastAsked.asked.slice(-2).map(a => a.path).sort(), ['/api/v1/manga/6247824327199706550/chapters?url=%2Fseries%2F1&title=Title%201', '/api/v1/manga/6247824327199706550/details?url=%2Fseries%2F1&title=Title%201'])
  assert.deepEqual(d.chapters.map(c => c.path), ['/c/1', '/c/1b', '/c/2', '/c/x', '/c/3', '/c/4'])
  assert.deepEqual([d.chapters[2].name, d.chapters[2].chapterNumber, d.chapters[2].scanlator, d.chapters[3].chapterNumber, d.chapters[3].name], ['Chapter 2', 2, 'Big Team', undefined, 'Extra'])
  assert.equal(d.chapters[0].releaseTime, ''); assert.equal(d.chapters[1].releaseTime, '2026-01-01T00:00:00.000Z')
  assert.deepEqual([d.name, d.path, d.summary, d.author, d.status, d.genres, d.notice], ['Title 1', '/series/1', 'About 1.', 'Han', 'Ongoing', 'Manhwa, Action, Fantasy', undefined])
  assert.equal(d.cover, 'http://127.0.0.1:4567/api/v1/proxy?sourceId=6247824327199706550&url=https%3A%2F%2Fcdn.site%2F1.jpg')
  // How it is read, when the source says only that.
  for (const [details, kind] of [[{ readingMode: 'RightToLeft' }, 'Manga, '], [{ readingMode: 'LongStrip' }, 'Manhwa, '], [{ originalLanguage: 'ja', genre: 'Manga, Action' }, ''], [{}, ''], [{ originalLanguage: 'zh-Hans' }, 'Manhua, ']]) {
    lib = fresh(); engine({ have: ['6247824327199706550'], details, chapters: [ch('/c/1', 1)] })
    assert.equal((await lib.mangaDetails(asura(lib), '/series/1')).genres, details.genre || kind + 'Action, Fantasy', JSON.stringify(details))
  }
  // Nothing to read: said, with why.
  lib = fresh(); engine({ have: ['6247824327199706550'], chapters: [ch('/c/2', 2, { locked: true })] })
  assert.equal((await lib.mangaDetails(asura(lib), '/series/1')).notice, 'Asura Scans only has chapters to buy or not yet open for this title.')
  lib = fresh(); engine({ have: ['6247824327199706550'], chapters: [] })
  assert.equal((await lib.mangaDetails(asura(lib), '/series/1')).notice, 'Asura Scans has no chapter to read for this title.')
  lib = fresh(); engine({ have: ['6247824327199706550'], details: { contentRating: 'Adults' } })
  await assert.rejects(lib.mangaDetails(asura(lib), '/series/1'), /not available here/)
  delete window.novelReader
})

test('a chapter: its pictures in order, each through the engine as the source asks for it', async () => {
  store.clear()
  let lib = fresh(), p = asura(lib), e = engine({ have: ['6247824327199706550'], pages: [{ index: 0, number: 1, url: '', imageUrl: 'https://cdn.site/c/1/001.webp?x=1&y=2' }, { index: 1, number: 2, url: 'https://site/read/1/2', imageUrl: 'https://cdn.site/c/1/002.webp' }, { index: 2, number: 3, url: 'https://site/read/1/3', imageUrl: null }, { index: 3 }] })
  const html = await lib.mangaChapter(p, '/c/1')
  assert.equal(e.asked.at(-1).path, '/api/v1/manga/6247824327199706550/pages?url=%2Fc%2F1&name=&manga=&title=')
  // (With the title it belongs to, for the engine to find the chapter again when the source needs more than its address.)
  await lib.mangaChapter(p, '/c/1', { path: '/series/1', name: 'Title 1' })
  assert.equal(e.asked.at(-1).path, '/api/v1/manga/6247824327199706550/pages?url=%2Fc%2F1&name=&manga=%2Fseries%2F1&title=Title%201')
  const pics = [...html.matchAll(/<img src="([^"]+)"/g)].map(m => m[1])
  assert.deepEqual(pics, [
    'http://127.0.0.1:4567/api/v1/manga/6247824327199706550/image?index=0&page=&url=https%3A%2F%2Fcdn.site%2Fc%2F1%2F001.webp%3Fx%3D1%26y%3D2',
    'http://127.0.0.1:4567/api/v1/manga/6247824327199706550/image?index=1&page=https%3A%2F%2Fsite%2Fread%2F1%2F2&url=https%3A%2F%2Fcdn.site%2Fc%2F1%2F002.webp',
    'http://127.0.0.1:4567/api/v1/manga/6247824327199706550/image?index=2&page=&url=https%3A%2F%2Fsite%2Fread%2F1%2F3',
  ])
  lib = fresh(); engine({ have: ['6247824327199706550'], pages: [] })
  await assert.rejects(lib.mangaChapter(asura(lib), '/c/1'), /no pictures/)
  delete window.novelReader
})
