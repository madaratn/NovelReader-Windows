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
