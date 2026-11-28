// Sources that list their chapters page by page (LNReader's totalPages + parsePage): the PC
// runner (electron/plugin-runner.cjs) asks every page; the phone's runtime does the same.
const test = require('node:test')
const assert = require('node:assert')
const { _allChapters: allChapters } = require('../../electron/plugin-runner.cjs')
const ch = (p, i) => ({ name: 'Chapter ' + i, path: '/n/' + i, page: p })

test('chapter pages: a known number of pages, asked a few at a time, in order, without twice the same chapter', async () => {
  const asked = []
  const p = { parsePage: async (path, page) => { asked.push([path, page]); await new Promise(r => setTimeout(r, 20 * (4 - Number(page)))); const n = Number(page); return { chapters: [ch(n, n * 2 - 1), ch(n, n * 2), ...(n === 2 ? [ch(n, 2)] : [])] } } }
  const novel = await allChapters(p, '/novel/x', { name: 'X', totalPages: 3, chapters: [] })
  assert.deepEqual(novel.chapters.map(c => c.path), ['/n/1', '/n/2', '/n/3', '/n/4', '/n/5', '/n/6'])
  assert.deepEqual(asked.map(a => a[1]).sort(), ['1', '2', '3'])
  assert.equal(novel.name, 'X')
})

test('chapter pages: the first page already given is not asked again; one page only: nothing to ask', async () => {
  const asked = []
  const p = { parsePage: async (path, page) => { asked.push(page); return { chapters: [ch(2, 3)] } } }
  assert.deepEqual((await allChapters(p, '/x', { totalPages: 2, chapters: [ch(1, 1), ch(1, 2)] })).chapters.map(c => c.path), ['/n/1', '/n/2', '/n/3'])
  assert.deepEqual(asked, ['2'])
  const one = { totalPages: 1, chapters: [ch(1, 1)] }
  assert.equal(await allChapters(p, '/x', one), one)
  assert.equal(await allChapters({}, '/x', one), one) // no parsePage
})

test('chapter pages: no number of pages (the page changed): pages one after another until nothing new', async () => {
  const asked = []
  const p = { parsePage: async (path, page) => { asked.push(page); const n = Number(page); return { chapters: n <= 3 ? [ch(n, n)] : n === 4 ? [ch(3, 3)] : [] } } }
  const novel = await allChapters(p, '/x', { name: 'Untitled', totalPages: NaN, chapters: [] })
  assert.deepEqual(novel.chapters.map(c => c.path), ['/n/1', '/n/2', '/n/3'])
  assert.deepEqual(asked, ['1', '2', '3', '4']) // page 4 brought nothing new: stop
})
