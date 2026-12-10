// A title's details (src/lib/title-details.ts): read from Cinemeta, kept, and each source
// episode matched with the catalogue's (by season and number, or by place when the counts agree).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size } }
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/title-details.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const D = m.exports

const META = { meta: { name: 'Lanterns', imdbRating: '8.4', year: '2024–', runtime: '52 min', cast: ['A', 'B', 'C', 'D', 'E'], director: ['F'], trailers: [{ source: 'abcdefghijk', type: 'Trailer' }],
  videos: [{ season: 1, episode: 1, name: 'Pilot', overview: '<b>Two</b>  detectives.', thumbnail: 'https://img/1.jpg', released: '2024-03-01T00:00:00Z' }, { season: 1, episode: 2, name: 'Fog', thumbnail: 'http://not-https/2.jpg' }, { season: 2, episode: 1, name: 'Back' }, { season: 0, episode: 1, name: 'Special' }] } }

test('read from Cinemeta by the IMDb id the library knows, then kept: no second request', async () => {
  store.clear(); let asked = 0
  globalThis.fetch = async (u) => { asked++; assert.match(String(u), /\/meta\/series\/tt0000001\.json$/); return { ok: true, status: 200, json: async () => META } }
  const d = await D.titleDetails('Series', { name: 'Lanterns', catalogId: 'tt0000001' })
  assert.deepEqual({ from: d.from, rating: d.rating, year: d.year, minutes: d.minutes, cast: d.cast, makers: d.makers, trailer: d.trailer }, { from: 'IMDb', rating: 8.4, year: 2024, minutes: 52, cast: ['A', 'B', 'C', 'D'], makers: ['F'], trailer: 'abcdefghijk' })
  assert.deepEqual(d.episodes['1:1'], { title: 'Pilot', overview: 'Two detectives.', thumb: 'https://img/1.jpg', aired: '2024-03-01' })
  assert.equal(d.episodes['1:2'].thumb, undefined)
  const again = await D.titleDetails('Series', { name: 'Lanterns', catalogId: 'tt0000001' })
  assert.equal(again.rating, 8.4)
  assert.equal(asked, 1)
  assert.equal(D.keptDetails('Series', { name: 'Lanterns', catalogId: 'tt0000001' }).id, 'tt0000001')
})

test('episodes matched by season and number, or by place when the source counts from the first', () => {
  const d = { episodes: { '1:1': { title: 'a' }, '1:2': { title: 'b' }, '2:1': { title: 'c' }, '0:1': { title: 'special' } } }
  assert.equal(D.episodeInfoOf(d, 1, 2, 1, 3).title, 'b')
  assert.equal(D.episodeInfoOf(d, 0, 1, 0, 3).title, 'a') // no season: the first
  assert.equal(D.episodeInfoOf(d, 1, 3, 2, 3).title, 'c') // "episode 3" of a source that counts on: the third
  assert.equal(D.episodeInfoOf(d, 1, 3, 2, 5), null) // the counts disagree: nothing
  assert.equal(D.episodeInfoOf(null, 1, 1, 0, 1), null)
})

test('a length written as people say it', () => {
  assert.equal(D.lengthText(52), '52 min')
  assert.equal(D.lengthText(121), '2 h 01')
  assert.equal(D.lengthText(undefined), '')
})
