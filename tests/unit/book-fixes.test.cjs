// Repaired book sources (src/sandbox/book-fixes.ts), run against pages recorded from the real
// sites (tests/unit/fixtures/books, trimmed): Kol Novel rewritten for its new site, Rewayat
// Club patched, Sunovels' chapter pages. A repair only applies to the version it was made for.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const cheerio = require('cheerio')
const dayjs = require('dayjs')
const libs = require('../../electron/plugin-libs.cjs')
const F = n => path.join(__dirname, 'fixtures', 'books', n)
const raw = { name: 'raw', setup(b) { b.onResolve({ filter: /\?raw$/ }, a => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' })); b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' })) } }
let fixSource
test.before(async () => {
  const out = await esbuild.build({ entryPoints: [path.join(__dirname, '../../src/sandbox/book-fixes.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', plugins: [raw] })
  const m = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require); fixSource = m.exports.fixSource
})
// A source run the way the app runs it, its requests answered from recorded pages.
function run(code, pages) {
  const asked = []
  const fetchApi = async (url, init) => { asked.push(String(url)); const body = pages[String(url)]; return body == null ? new Response('missing', { status: 404 }) : new Response(body, { status: 200, headers: { 'content-type': String(url).includes('api.') ? 'application/json' : 'text/html' } }) }
  const req = n => ({ cheerio, dayjs, '@libs/fetch': { fetchApi, fetchText: async u => (await fetchApi(u)).text() }, '@libs/novelStatus': { NovelStatus: libs.NovelStatus }, '@libs/filterInputs': { FilterTypes: libs.FilterTypes, Filters: {} }, '@libs/storage': libs.makeStorage(), '@libs/defaultCover': { defaultCover: '' }, '@libs/isAbsoluteUrl': { isUrlAbsolute: u => /^https?:/.test(u) } })[n] || (() => { throw Error('Unsupported plugin dependency: ' + n) })()
  const module = { exports: {} }
  new Function('module', 'exports', 'require', 'fetch', code)(module, module.exports, req, fetchApi)
  return { p: module.exports.default || module.exports, asked }
}
const KOL_URL = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/arabic/KolNovel[lightnovelwp].js'
const read = n => fs.readFileSync(F(n), 'utf8')

test('Kol Novel: the official 1.1.23 code is replaced by the rewrite; another version is left alone', () => {
  const official = 'var r=(null===(a=e.options)||void 0===a?void 0:a.versionIncrements)||0;this.version="1.1.".concat(13+r);({versionIncrements:10})'
  assert.match(fixSource(KOL_URL, official), /class KolNovel/)
  assert.match(fixSource(KOL_URL.replace('[', '%5B').replace(']', '%5D'), official), /class KolNovel/)
  assert.equal(fixSource(KOL_URL, official.replace('versionIncrements:10', 'versionIncrements:11')), official.replace('versionIncrements:10', 'versionIncrements:11'))
  assert.equal(fixSource(KOL_URL.replace('KolNovel', 'Other'), official), official)
})

test('Kol Novel (rewritten): list, search, a novel with its chapters page by page, a chapter', async () => {
  const novelUrl = 'https://kolnovel.com/series/%d9%85%d9%86%d8%b8%d9%88%d8%b1-%d9%82%d8%a7%d8%b1%d8%a6-%d9%83%d9%84%d9%8a-%d8%a7%d9%84%d8%b9%d9%84%d9%85/'
  const chapterUrl = 'https://kolnovel.com/shaag24%d9%85%d9%86%d8%b8%d9%88%d8%b1-%d9%82%d8%a7%d8%b1%d8%a6-%d9%83%d9%84%d9%8a-%d8%a7%d9%84%d8%b9%d9%84%d9%85z435ggye-304981/'
  const pages = { 'https://kolnovel.com/series/': read('kolnovel-list.html'), 'https://kolnovel.com/series/?paged=2': read('kolnovel-list.html'), 'https://kolnovel.com/?s=the': read('kolnovel-search.html'), [novelUrl]: read('kolnovel-novel.html'), [novelUrl + '?chapter_volume=__kol_all__&chapter_search=&chapter_order=oldest&chapter_page=1']: read('kolnovel-novel.html'), [chapterUrl]: read('kolnovel-chapter.html') }
  const { p, asked } = run(fs.readFileSync(path.join(__dirname, '../../src/sandbox/fixes/kolnovel.js'), 'utf8'), pages)
  assert.equal(p.id, 'kolnovel')
  const list = await p.popularNovels(1, {})
  assert.equal(list.length, 3)
  assert.ok(list.every(x => x.name && x.path.startsWith('series/') && /^https:\/\/kolnovel\.com\/wp-content\//.test(x.cover)), JSON.stringify(list[0]))
  assert.equal((await p.popularNovels(2, {})).length, 3); assert.ok(asked.includes('https://kolnovel.com/series/?paged=2'))
  const found = await p.searchNovels('the', 1)
  assert.equal(found.length, 2); assert.equal(found[0].name, 'the dominating'); assert.equal(found[0].path, 'series/the-dominating/')
  const novel = await p.parseNovel(novelUrl.replace('https://kolnovel.com/', ''))
  assert.equal(novel.name, 'منظور قارئ كلي العلم')
  assert.equal(novel.totalPages, 2); assert.deepEqual(novel.chapters, [])
  assert.equal(novel.status, 'Ongoing'); assert.equal(novel.author, 'singNsong')
  assert.match(novel.cover, /Omniscient_readers_viewpoint\.webp$/); assert.match(novel.summary, /دُوكْجا/); assert.match(novel.genres, /أكشن/)
  const { chapters } = await p.parsePage(novel.path, '1')
  assert.equal(chapters.length, 3)
  // (Recorded with the oldest first: chapters 25 to 27 on that page.)
  assert.deepEqual(chapters.map(c => c.chapterNumber), [25, 26, 27])
  assert.deepEqual(chapters[2], { name: 'الفصل 27 - وقت الحساب (4)', path: 'shaag24%d9%85%d9%86%d8%b8%d9%88%d8%b1-%d9%82%d8%a7%d8%b1%d8%a6-%d9%83%d9%84%d9%8a-%d8%a7%d9%84%d8%b9%d9%84%d9%85z435ggye-304981/', chapterNumber: 27, releaseTime: '2026-11-26T11:42:28+02:00' })
  const html = await p.parseChapter(chapters[2].path)
  assert.match(html, /بعد بضع دقائق/); assert.match(html, /ترجمة: Bolay/)
  assert.doesNotMatch(html, /<script|kol-app-banner/)
})

test('Rewayat Club 1.0.4, patched: the title and cover again, and its chapters page by page', async () => {
  const official = read('rewayatclub-1.0.4.js'), url = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/arabic/rewayatclub.js'
  const fixed = fixSource(url, official)
  assert.notEqual(fixed, official)
  assert.equal(fixSource(url, official.replace('"1.0.4"', '"1.0.5"')), official.replace('"1.0.4"', '"1.0.5"')) // updated upstream: its own code
  const pages = { 'https://rewayat.club/novel/legend-of-swordsman': read('rewayatclub-novel.html'), 'https://api.rewayat.club/api/chapters/legend-of-swordsman/?ordering=number&page=1': read('rewayatclub-chapters-1.json') }
  const before = await run(official, pages).p.parseNovel('novel/legend-of-swordsman')
  assert.equal(before.name, 'Untitled') // what the official code finds today
  const { p } = run(fixed, pages)
  const novel = await p.parseNovel('novel/legend-of-swordsman')
  assert.equal(novel.name, 'أسطورة السياف')
  assert.equal(novel.cover, 'https://media.rewayat.club/novel/Legend%20Of%20Swordsman/poster/Legend-of-Swordsman.cover.jpg')
  assert.equal(novel.totalPages, Math.ceil(4102 / 24))
  const page = await p.parsePage('novel/legend-of-swordsman', '1')
  assert.ok(page.chapters.length > 3)
  assert.deepEqual(page.chapters[0].path, 'novel/legend-of-swordsman/1')
})

test('Sunovels 1.0.2 (not changed): its chapters come from its pages', async () => {
  const pages = { 'https://sunovels.com/novel/reverend-insanity?activeTab=chapters&page=0': read('sunovels-chapters-0.html') }
  const { p } = run(read('sunovels-1.0.2.js'), pages)
  const page = await p.parsePage('novel/reverend-insanity', '1')
  assert.equal(page.chapters.length, 3)
  assert.deepEqual({ ...page.chapters[0], releaseTime: undefined }, { name: '1 الفصل', path: 'novel/reverend-insanity/1', releaseTime: undefined, chapterNumber: 1 })
})
