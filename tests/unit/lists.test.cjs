// Your own lists (src/lib/lists.ts): what a list keeps, how two copies become one (sync), the
// link that carries a list to a friend, and what joins your lists when you open such a link.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

// A browser's storage and window, enough for the lists.
const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const events = []
globalThis.window = { dispatchEvent: e => { events.push(e.type); return true }, addEventListener() {}, removeEventListener() {} }

const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/lists.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const L = m.exports

const film = (id, name, extra = {}) => ({ kind: 'movie', id, name, at: 1000, pos: 1000, ...extra })
const list = (id, name, items, extra = {}) => ({ id, name, at: 100, nameAt: 100, items, gone: {}, ...extra })
const names = l => l.items.map(i => i.name)

test('a title is kept clean: its kind, an https cover only, sizes cut, no control characters', () => {
  const it = L.cleanItem({ kind: 'movie', id: 'movie:42:/m/1', name: ' Avengers:\nEndgame ', cover: 'javascript:alert(1)', year: '2019', sourceId: '42', url: '/m/1', genres: ['Action', 'Superhero', '', 'A', 'B', 'C', 'D', 'E'], at: 5 })
  assert.equal(it.name, 'Avengers: Endgame')
  assert.equal(it.cover, undefined)
  assert.equal(it.year, 2019)
  assert.deepEqual(it.genres, ['Action', 'Superhero', 'A', 'B', 'C', 'D'])
  assert.equal(L.cleanItem({ kind: 'movie', id: 'x', name: 'X', cover: 'https://img.test/a.jpg' }).cover, 'https://img.test/a.jpg')
  assert.equal(L.cleanItem({ kind: 'game', id: 'x', name: 'X' }), null)
  assert.equal(L.cleanItem({ kind: 'movie', id: '', name: 'X' }), null)
  assert.equal(L.cleanItem({ kind: 'book', id: 'x', name: 'y'.repeat(500) }).name.length, 200)
  // (A date far in the future would beat every removal: it is brought back to now.)
  const now = Date.now()
  assert.ok(L.cleanItem({ kind: 'movie', id: 'x', name: 'X', at: now + 365 * 86400e3 }, now).at <= now + 86400e3)
})

test('two copies of a list: every title of both, the ones taken out stay out, the latest name wins', () => {
  const a = list('marvel01', 'Marvel', [film('1', 'Iron Man', { at: 10, pos: 10 }), film('2', 'Thor', { at: 20, pos: 20 })], { gone: { 'movie:3': 50 } })
  const b = list('marvel01', 'Marvel films', [film('3', 'Hulk', { at: 30, pos: 30 }), film('4', 'Black Panther', { at: 40, pos: 40 }), film('1', 'Iron Man', { at: 10, pos: 10, cover: 'https://img.test/im.jpg' })], { nameAt: 200 })
  const r = L.mergeLists([a], [b], {}, {})
  assert.equal(r.lists.length, 1)
  assert.equal(r.lists[0].name, 'Marvel films')
  assert.deepEqual(names(r.lists[0]), ['Iron Man', 'Thor', 'Black Panther'])
  assert.equal(r.lists[0].items[0].cover, 'https://img.test/im.jpg')
  // Added again after it was taken out: it is back.
  const c = list('marvel01', 'Marvel', [film('3', 'Hulk', { at: 60, pos: 60 })])
  assert.deepEqual(names(L.mergeLists([a], [c], {}, {}).lists[0]), ['Iron Man', 'Thor', 'Hulk'])
})

test('a deleted list goes away everywhere, unless it was changed after the deletion', () => {
  const l = list('watch001', 'To watch', [film('1', 'Dune', { at: 10, pos: 10 })])
  assert.equal(L.mergeLists([], [l], { watch001: 500 }, {}).lists.length, 0)
  const changed = list('watch001', 'To watch', [film('1', 'Dune', { at: 10, pos: 10 }), film('2', 'Arrival', { at: 900, pos: 900 })])
  assert.equal(L.mergeLists([changed], [], {}, { watch001: 500 }).lists.length, 1)
  assert.deepEqual(L.mergeLists([], [], { watch001: 500 }, { watch001: 700, other123: 5 }).removed, { watch001: 700, other123: 5 })
  // Anything that is not a list is dropped.
  assert.equal(L.mergeLists([{ id: 'x' }, null, 'list', { id: '../../etc', name: 'X' }], [], {}, {}).lists.length, 0)
})

test('this device: create, add, take out and put back, rename, delete and undo', () => {
  store.clear(); events.length = 0
  const l = L.createList('  Marvel  ', L.itemFromMedia('movie', { id: 'movie:42:/m/1', name: 'Iron Man', sourceId: '42', sourceName: 'Mapple', url: '/m/1', thumbnail: 'https://img.test/im.jpg', releaseDate: '2008-05-02' }))
  assert.equal(l.name, 'Marvel')
  assert.equal(L.readLists().length, 1)
  assert.deepEqual(L.readLists()[0].items[0], { ...L.readLists()[0].items[0], kind: 'movie', id: 'movie:42:/m/1', name: 'Iron Man', cover: 'https://img.test/im.jpg', year: 2008, sourceId: '42', sourceName: 'Mapple', url: '/m/1' })
  assert.ok(events.includes('nr-lists'))
  const thor = L.itemFromMedia('movie', { name: 'Thor', sourceId: '42', url: '/m/2' })
  assert.equal(thor.id, 'movie:42:/m/2')
  assert.equal(L.addToList(l.id, thor), true)
  assert.equal(L.addToList(l.id, thor), false)
  const anime = L.itemFromMedia('anime', { url: '/a/frieren', title: 'Frieren', sourceId: '7' })
  L.addToList(l.id, anime)
  assert.deepEqual(names(L.listById(l.id)), ['Iron Man', 'Thor', 'Frieren'])
  assert.deepEqual(L.listsWith(L.itemKey(thor)).map(x => x.id), [l.id])
  const out = L.removeFromList(l.id, L.itemKey(thor))
  assert.deepEqual(names(L.listById(l.id)), ['Iron Man', 'Frieren'])
  assert.ok(L.listById(l.id).gone[L.itemKey(thor)] > 0)
  L.putTitleBack(l.id, out)
  assert.deepEqual(names(L.listById(l.id)), ['Iron Man', 'Thor', 'Frieren'])
  assert.equal(L.listById(l.id).gone[L.itemKey(thor)], undefined)
  L.renameList(l.id, 'Marvel & co')
  assert.equal(L.listById(l.id).name, 'Marvel & co')
  const gone = L.deleteList(l.id)
  assert.equal(L.readLists().length, 0)
  assert.ok(JSON.parse(store.get('userListsRemoved'))[l.id] > 0)
  L.restoreList(gone)
  assert.equal(L.readLists().length, 1)
  assert.equal(JSON.parse(store.get('userListsRemoved'))[l.id], undefined)
})

test('a novel and a catalogue title, as a list keeps them', () => {
  const n = L.itemFromNovel({ id: 'royalroad:/fiction/1', name: 'Mother of Learning', author: 'nobody103', path: '/fiction/1', source: { id: 'royalroad', name: 'Royal Road' }, cover: 'https://img.test/mol.jpg', genres: ['Fantasy'] })
  assert.deepEqual({ kind: n.kind, id: n.id, sourceId: n.sourceId, url: n.url, author: n.author }, { kind: 'book', id: 'royalroad:/fiction/1', sourceId: 'royalroad', url: '/fiction/1', author: 'nobody103' })
  const c = L.itemFromCatalog('movie', { id: 'tt4154796', title: 'Avengers: Endgame', year: 2019, cover: 'https://images.metahub.space/poster/medium/tt4154796/img', genres: ['Action'] })
  assert.deepEqual({ kind: c.kind, id: c.id, name: c.name, year: c.year, sourceId: c.sourceId }, { kind: 'movie', id: 'cat:tt4154796', name: 'Avengers: Endgame', year: 2019, sourceId: undefined })
})

test('the link: the list goes there and comes back, deflated (z.) or as it is (j.)', async () => {
  const l = L.cleanList(list('marvel01', 'Marvel ★', Array.from({ length: 40 }, (_, i) => film('movie:42:/m/' + i, 'Film ' + i, { cover: 'https://images.metahub.space/poster/medium/tt' + i + '/img', year: 2000 + i % 20, sourceId: '42', sourceName: 'Mapple', url: '/m/' + i, at: i + 1, pos: i + 1 }))))
  const link = await L.listShareLink(l)
  assert.ok(link.startsWith(L.LIST_PAGE + 'z.'), link.slice(0, 80))
  assert.ok(link.length < 4000, 'compressed: ' + link.length)
  const data = link.slice(L.LIST_PAGE.length)
  const back = await L.decodeList(data)
  assert.equal(back.id, 'marvel01')
  assert.equal(back.name, 'Marvel ★')
  assert.equal(back.items.length, 40)
  assert.deepEqual({ ...back.items[3], at: 0, pos: 0 }, { kind: 'movie', id: 'movie:42:/m/3', name: 'Film 3', cover: 'https://images.metahub.space/poster/medium/tt3/img', year: 2003, sourceId: '42', sourceName: 'Mapple', url: '/m/3', at: 0, pos: 0 })
  // The app link of the web page, and the web page's own address pasted.
  assert.equal(L.listLinkData('novelreader://list?d=' + data), data)
  assert.equal(L.listLinkData(link), data)
  assert.equal(L.listLinkData('https://evil.test/list/#' + data), '')
  assert.equal(L.listLinkData('novelreader://party/ABC123'), '')
  // Without compression (an old browser): the same list.
  const plain = 'j.' + Buffer.from(JSON.stringify({ v: 1, i: 'abcd', n: 'Two', x: [['s', 'series:1:/s', 'The Bear'], ['b', 'rr:/f', 'A novel', '', 0, 'rr', 'Royal Road', '/f', 'Someone']] })).toString('base64url')
  const two = await L.decodeList(plain)
  assert.deepEqual(two.items.map(i => [i.kind, i.name, i.author || '']), [['series', 'The Bear', ''], ['book', 'A novel', 'Someone']])
})

test('a damaged or unexpected link is refused', async () => {
  for (const bad of ['', 'x', 'z.', 'z.!!!!', 'j.' + Buffer.from('not json').toString('base64url'), 'j.' + Buffer.from(JSON.stringify({ v: 2, i: 'abcd', x: [] })).toString('base64url'), 'j.' + Buffer.from(JSON.stringify({ v: 1, i: 'a b', x: [] })).toString('base64url'), 'z.' + Buffer.from('random bytes that are not deflate').toString('base64url')])
    assert.equal(await L.decodeList(bad), null, bad)
  // A link that would unpack into something huge is not read to the end.
  const zlib = require('zlib')
  const bomb = 'z.' + zlib.deflateSync(Buffer.alloc(8 << 20, 32)).toString('base64url')
  assert.equal(await L.decodeList(bomb), null)
  // Rows that are not titles are skipped, the rest is kept.
  const mixed = 'j.' + Buffer.from(JSON.stringify({ v: 1, i: 'abcd', n: '<b>Hi</b>', x: [['m', 'movie:1', 'Ok'], ['x', 'y', 'z'], 'row', ['m', '', 'No id'], ['m', 'movie:1', 'Same again']] })).toString('base64url')
  const r = await L.decodeList(mixed)
  assert.equal(r.name, '<b>Hi</b>') // (shown as text by the app and the page)
  assert.deepEqual(r.items.map(i => i.name), ['Ok'])
})

test('a friend’s list joins yours: a new list, or the titles you do not have yet', async () => {
  store.clear()
  const shared = { id: 'friend01', name: 'À voir avec mon cousin', items: [film('m1', 'Dune', { pos: 0 }), film('m2', 'Arrival', { pos: 1 })] }
  const first = L.importList(shared)
  assert.equal(first.isNew, true)
  assert.equal(first.added, 2)
  assert.deepEqual(names(L.listById('friend01')), ['Dune', 'Arrival'])
  // Taken out here, then the friend shares the list again with one more title.
  L.removeFromList('friend01', 'movie:m2')
  const again = L.importList({ ...shared, items: [...shared.items, film('m3', 'Sicario', { pos: 2 })] })
  assert.equal(again.isNew, false)
  assert.equal(again.added, 1)
  assert.deepEqual(names(L.listById('friend01')), ['Dune', 'Sicario'])
  assert.equal(L.importList(shared).added, 0)
})
