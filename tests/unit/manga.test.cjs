// Books › Manga & manhwa (src/lib/manga.ts): MangaDex's chapters as the app lists them, its
// descriptions as shown, its sources as book sources, and the answers the reader gets.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const store = new Map()
global.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
global.window = global; window.dispatchEvent = () => true; window.addEventListener = () => {}
global.document = { documentElement: { lang: 'en', classList: { toggle() {}, contains: () => false } } }
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/manga.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { chaptersOf, plainText, mangaPlugin, mangaSources, isManga, mangaChapter, mangaDetails, MANGA_LANGS } = m.exports

const ch = (id, n, group, extra = {}) => ({ id, attributes: { chapter: n, title: '', pages: 5, readableAt: '2026-01-0' + (Number(n) || 1) + 'T00:00:00Z', ...extra }, relationships: [{ type: 'scanlation_group', attributes: { name: group } }] })

test('chapters: one per number (the group that translated most), in order, none that is only a link elsewhere', () => {
  const list = chaptersOf([
    ch('a3', '3', 'Main'), ch('a1', '1', 'Main'), ch('b2', '2', 'Other'), ch('a2', '2', 'Main'),
    ch('x4', '4', 'Official', { externalUrl: 'https://elsewhere.test/4', pages: 0 }), ch('a10', '10', 'Main'),
    ch('s', null, 'Main'), ch('a2.5', '2.5', 'Other'),
  ])
  assert.deepEqual(list.map(c => c.path), ['/chapter/a1', '/chapter/a2', '/chapter/a2.5', '/chapter/a3', '/chapter/a10', '/chapter/s'])
  assert.equal(list[0].name, 'Chapter 1')
  assert.equal(list.at(-1).name, 'One-shot')
  assert.equal(list[2].chapterNumber, 2.5)
  assert.equal(list[1].scanlator, 'Main')
})

test('the same number from two groups as busy as each other: the newer one', () => {
  const list = chaptersOf([ch('old', '7', 'A', { readableAt: '2025-01-01T00:00:00Z' }), ch('new', '7', 'B', { readableAt: '2026-01-01T00:00:00Z' })])
  assert.deepEqual(list.map(c => c.path), ['/chapter/new'])
})

test('a description without its links and credits', () => {
  assert.equal(plainText('A boy finds a **lantern**.\n\n---\n**Links:**\n- [Official](https://x.test)'), 'A boy finds a lantern.')
  assert.equal(plainText('See [the site](https://x.test) for more.'), 'See the site for more.')
})

test('MangaDex in each language is a book source of its own, named in its language, known as a manga source', () => {
  assert.equal(mangaSources().length, MANGA_LANGS.length)
  const fr = mangaPlugin('fr')
  assert.deepEqual([fr.id, fr.name, fr.lang, fr.url], ['mangadex.fr', 'MangaDex · Français', 'Français', 'builtin:manga/mangadex#fr'])
  assert.ok(isManga(fr))
  // (Also as saved in a library, with only its address left.)
  assert.ok(isManga({ url: 'builtin:manga/mangadex#ar' }))
  assert.ok(!isManga({ url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/english/royalroad.js' }))
})

test('a chapter as pictures from MangaDex@Home (the smaller ones on mobile data), asked through the app on the PC', async () => {
  const asked = []
  window.novelReader = { mangaFetch: async url => { asked.push(url); return { status: 200, text: JSON.stringify({ result: 'ok', baseUrl: 'https://node.test/t', chapter: { hash: 'hh', data: ['1.png', '2.png'], dataSaver: ['1.jpg', '2.jpg'] } }) } } }
  const html = await mangaChapter(mangaPlugin('en'), '/chapter/c0000001-0000-4000-8000-000000000001')
  assert.equal(asked[0], 'https://api.mangadex.org/at-home/server/c0000001-0000-4000-8000-000000000001')
  assert.match(html, /<img src="https:\/\/node\.test\/t\/data\/hh\/1\.png" alt=""><img src="https:\/\/node\.test\/t\/data\/hh\/2\.png" alt="">/)
  window.novelReader.mangaFetch = async () => ({ status: 429, text: '' })
  await assert.rejects(mangaChapter(mangaPlugin('en'), '/chapter/c0000001-0000-4000-8000-000000000001'), /MangaDex is busy/)
  delete window.novelReader
})

test('a title rated for adults is not opened', async () => {
  window.novelReader = { mangaFetch: async () => ({ status: 200, text: JSON.stringify({ result: 'ok', data: { id: 'x', attributes: { title: { en: 'X' }, contentRating: 'erotica' }, relationships: [] } }) }) }
  await assert.rejects(mangaDetails(mangaPlugin('en'), '/title/11111111-1111-4111-8111-111111111111'), /not available here/)
  delete window.novelReader
})

test('an answer that is not MangaDex\'s data says what came instead (a refusal, a page of something else)', async () => {
  const chapter = () => mangaChapter(mangaPlugin('en'), '/chapter/c0000001-0000-4000-8000-000000000001')
  // What MangaDex answers to whatever calls itself a browser.
  window.novelReader = { mangaFetch: async () => ({ status: 403, text: 'Bot challenge not passed, refresh this page.' }) }
  await assert.rejects(chapter(), /^Error: MangaDex HTTP 403: Bot challenge not passed, refresh this page\.$/)
  window.novelReader.mangaFetch = async () => ({ status: 200, text: '<html><body><h1>Just a   moment...</h1>' + 'x'.repeat(300) + '</body></html>' })
  await assert.rejects(chapter(), e => /could not be read\. \(HTTP 200: Just a moment\.\.\. x+\)$/.test(e.message) && e.message.length < 140)
  window.novelReader.mangaFetch = async () => ({ status: 200, text: '' })
  await assert.rejects(chapter(), /could not be read\. \(HTTP 200\)$/)
  // MangaDex's own errors stay as they were.
  window.novelReader.mangaFetch = async () => ({ status: 400, text: JSON.stringify({ result: 'error', errors: [{ detail: 'bad id' }] }) })
  await assert.rejects(chapter(), /^Error: MangaDex HTTP 400$/)
  window.novelReader.mangaFetch = async () => ({ status: 0, text: '', error: 'ENOTFOUND' })
  await assert.rejects(chapter(), /could not be reached.*\(ENOTFOUND\)$/)
  delete window.novelReader
})

// A small MangaDex: "official" is only links to its publisher's site, "gone" lost its latest
// chapter (the site no longer gives it) but has others to read, "plain" is read as it is.
const fresh = () => { const x = { exports: {} }; new Function('module', 'exports', 'require', code)(x, x.exports, require); return x.exports }
const mini = (o = {}) => {
  const asked = []
  const title = (id, last) => ({ id, attributes: { title: { en: id }, latestUploadedChapter: last, availableTranslatedLanguages: ['en', 'fr', 'ja', 'es-la'], contentRating: 'safe', description: {}, tags: [] }, relationships: [{ type: 'cover_art', attributes: { fileName: 'c.png' } }] })
  const rows = [title('official', 'ext-9'), title('plain', 'ok-1'), title('gone', 'removed-1'), title('empty', null)]
  window.novelReader = { mangaFetch: async url => {
    const u = new URL(url); asked.push(u)
    const ok = body => ({ status: 200, text: JSON.stringify({ result: 'ok', ...body }) })
    if (u.pathname === '/manga') return ok({ data: o.rows || rows, total: 4 })
    if (u.pathname === '/chapter') return o.busy ? { status: 429, text: '' } : ok({ data: [{ id: 'ext-9', attributes: { externalUrl: 'https://publisher.test/9', pages: 0 } }, { id: 'ok-1', attributes: { pages: 12 } }].filter(c => u.searchParams.getAll('ids[]').includes(c.id)) })
    const m = /^\/manga\/([\w-]+)\/feed$/.exec(u.pathname)
    if (m && u.searchParams.get('limit') === '1') return ok({ data: [], total: m[1] === 'gone' ? 3 : 0 })
    if (m) return ok({ data: o.feed || [], total: (o.feed || []).length })
    if (/^\/manga\/[\w-]+$/.test(u.pathname)) return ok({ data: title('11111111-1111-4111-8111-111111111111', null) })
    return { status: 404, text: '' }
  } }
  return asked
}
const names = list => list.map(x => x.name)

test('the lists leave out what cannot be read here: one question for the latest chapters, one per title in doubt, and it is remembered', async () => {
  store.clear()
  let lib = fresh(), asked = mini()
  const list = await lib.mangaPopular(lib.mangaPlugin('en'), 1)
  assert.deepEqual(names(list), ['plain', 'gone'])
  assert.equal(list.more, false, 'fewer than a full page from the site: no other page')
  assert.deepEqual(asked.map(u => u.pathname), ['/manga', '/chapter', '/manga/official/feed', '/manga/gone/feed', '/manga/empty/feed'])
  assert.deepEqual(asked[1].searchParams.getAll('ids[]'), ['ext-9', 'ok-1', 'removed-1'])
  assert.deepEqual([asked[2].searchParams.get('includeExternalUrl'), asked[2].searchParams.get('includeEmptyPages'), asked[2].searchParams.getAll('translatedLanguage[]').join()], ['0', '0', 'en'])
  assert.deepEqual(Object.keys(JSON.parse(store.get('mangaUnreadable'))).sort(), ['empty|en', 'official|en'])
  // Again: nothing more is asked than the list itself.
  asked.length = 0
  assert.deepEqual(names(await lib.mangaPopular(lib.mangaPlugin('en'), 1, true)), ['plain', 'gone'])
  assert.deepEqual(asked.map(u => u.pathname), ['/manga'])
  // In another language everything is asked again (a title can be read in one and not the other).
  asked.length = 0
  await lib.mangaPopular(lib.mangaPlugin('fr'), 1)
  assert.equal(asked.filter(u => u.pathname === '/chapter').length, 1)
  assert.equal(asked.find(u => /feed$/.test(u.pathname)).searchParams.getAll('translatedLanguage[]').join(), 'fr')
  // After a restart, what could not be read is still known (three days), the rest is asked again.
  lib = fresh(); asked = mini()
  assert.deepEqual(names(await lib.mangaPopular(lib.mangaPlugin('en'), 1)), ['plain', 'gone'])
  assert.deepEqual(asked.map(u => u.pathname), ['/manga', '/chapter', '/manga/gone/feed'])
  const saved = JSON.parse(store.get('mangaUnreadable')); for (const k of Object.keys(saved)) saved[k] -= 4 * 86400000
  store.set('mangaUnreadable', JSON.stringify(saved))
  lib = fresh(); asked = mini()
  await lib.mangaPopular(lib.mangaPlugin('en'), 1)
  assert.deepEqual(asked.map(u => u.pathname), ['/manga', '/chapter', '/manga/official/feed', '/manga/gone/feed', '/manga/empty/feed'])
  delete window.novelReader
})

test('a search across the sources lists what the site lists; the manga page\'s own search, only what can be read; nothing learnt, everything shown', async () => {
  store.clear()
  let lib = fresh(), asked = mini()
  assert.deepEqual(names(await lib.mangaSearch(lib.mangaPlugin('en'), 'x')), ['official', 'plain', 'gone', 'empty'])
  assert.deepEqual(asked.map(u => u.pathname), ['/manga'])
  assert.deepEqual(names(await lib.mangaSearch(lib.mangaPlugin('en'), 'x', 1, { readable: true })), ['plain', 'gone'])
  // The site too busy to say: the list comes whole (a title says so itself when opened), and it is asked again next time.
  store.clear(); lib = fresh(); asked = mini({ busy: true })
  assert.deepEqual(names(await lib.mangaPopular(lib.mangaPlugin('en'), 1)), ['official', 'plain', 'gone', 'empty'])
  assert.equal(store.get('mangaUnreadable'), undefined)
  // A full page from the site: there may be another, however few are kept.
  const full = Array.from({ length: 24 }, (_, i) => ({ id: 't' + i, attributes: { title: { en: 't' + i }, latestUploadedChapter: 'ext-9' }, relationships: [] }))
  store.clear(); lib = fresh(); mini({ rows: full })
  const page = await lib.mangaPopular(lib.mangaPlugin('en'), 1)
  assert.deepEqual([page.length, page.more], [0, true])
  delete window.novelReader
})

test('a title with nothing to read says why, and where else the site lists it; then it leaves the lists', async () => {
  store.clear()
  let lib = fresh(), asked = mini({ feed: [{ id: 'e1', attributes: { chapter: '1', externalUrl: 'https://publisher.test/1', pages: 0 } }] })
  const d = await lib.mangaDetails(lib.mangaPlugin('en'), '/title/11111111-1111-4111-8111-111111111111')
  assert.deepEqual(d.chapters, [])
  assert.equal(d.notice, 'MangaDex only links to the publisher’s site for this title in English: its chapters cannot be read here. It is also listed in: Français, Español.')
  assert.deepEqual(Object.keys(JSON.parse(store.get('mangaUnreadable'))), ['11111111-1111-4111-8111-111111111111|en'])
  lib = fresh(); mini({ feed: [] })
  assert.equal((await lib.mangaDetails(lib.mangaPlugin('fr'), '/title/11111111-1111-4111-8111-111111111111')).notice, 'MangaDex has no chapter of this title to read in Français. It is also listed in: English, Español.')
  // With chapters: no notice, and it is known as readable again.
  lib = fresh(); mini({ feed: [{ id: 'c1', attributes: { chapter: '1', pages: 8, readableAt: '2026-01-01T00:00:00Z' }, relationships: [] }] })
  const ok = await lib.mangaDetails(lib.mangaPlugin('en'), '/title/11111111-1111-4111-8111-111111111111')
  assert.equal(ok.chapters.length, 1); assert.equal(ok.notice, undefined)
  assert.deepEqual(Object.keys(JSON.parse(store.get('mangaUnreadable'))), ['11111111-1111-4111-8111-111111111111|fr'])
  delete window.novelReader
})
