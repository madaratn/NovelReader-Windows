// Which video sources work (src/lib/source-health.ts): what the player saw on this device, the test
// from home and the weekly check, in that order of trust; the working ones first.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/source-health.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const H = m.exports

const DAY = 86400e3, now = Date.now()
// The weekly check, the same for every test (the app reads it once, then keeps it).
const SCAN = JSON.stringify({ at: new Date(now).toISOString(), results: [['Mapple', 'ok'], ['LaMovie', 'dead'], ['Partial', 'partial'], ['Walled', 'blocked'], ['Anime-Sama', 'dead'], ['FaselHD', 'dead']].map(([name, state]) => ({ name, pkg: name.toLowerCase(), lang: 'en', repo: 'r', state, detail: '' })) })
function reset() { store.clear(); store.set('sourceScan', SCAN); H.forgetHealth() }

test('without anything from this device: the weekly check says it (blocked says nothing)', () => {
  reset()
  assert.deepEqual(['Mapple', 'LaMovie', 'Partial', 'Walled', 'Unknown'].map(n => H.sourceHealth(n).state), ['ok', 'dead', 'partial', 'unknown', 'unknown'])
  assert.deepEqual(H.byHealth(['LaMovie', 'Unknown', 'Partial', 'Mapple', 'Walled'], x => x), ['Mapple', 'Unknown', 'Walled', 'Partial', 'LaMovie'])
})

test('a video that played here lately beats the weekly check; two failures in a row put it last', () => {
  reset()
  H.noteSourceRun('LaMovie', true, now - DAY)
  assert.equal(H.sourceHealth('LaMovie', '', now).state, 'ok')
  assert.equal(H.sourceHealth('LaMovie', '', now).here, true)
  // One failure: a little after the others of its kind; two, five minutes apart at least: broken.
  H.noteSourceRun('Mapple', false, now - 3600e3)
  assert.equal(H.sourceHealth('Mapple', '', now).score, 1.5)
  H.noteSourceRun('Mapple', false, now - 3600e3 + 60e3) // (the same moment: counted once)
  assert.equal(H.sourceRun('Mapple').n, 1)
  H.noteSourceRun('Mapple', false, now - 600e3)
  const h = H.sourceHealth('Mapple', '', now)
  assert.deepEqual([h.state, h.score, h.here], ['dead', 5, true])
  assert.ok(H.sourceBroken('Mapple', '', now))
  assert.deepEqual(H.byHealth(['Mapple', 'LaMovie'], x => x), ['LaMovie', 'Mapple'])
  // It plays again: forgotten.
  H.noteSourceRun('Mapple', true, now - 60e3)
  assert.equal(H.sourceHealth('Mapple', '', now).state, 'ok')
  assert.equal(H.sourceBroken('Mapple', '', now), null)
  // A week later, what was seen here is too old: the weekly check again.
  H.forgetHealth()
  assert.equal(H.sourceHealth('Mapple', '', now + 8 * DAY).score, 1)
})

test('the test from home, by source id or name, for 21 days; the most recent of it and the player wins', () => {
  reset()
  store.set('videoSourceHealth', JSON.stringify({ animesama: { name: 'Anime Sama FR', state: 'ok', at: now - 2 * DAY, sourceIds: ['9001'] }, gogo: { name: 'Gogoanime', state: 'dead', at: now - DAY, sourceIds: ['45'] } }))
  assert.equal(H.sourceHealth('Anime-Sama', '9001', now).state, 'ok')
  assert.equal(H.sourceHealth('Gogoanime', '', now).state, 'dead')
  // Played here after the test from home said "dead": the player is newer.
  H.noteSourceRun('Gogoanime', true, now - 3600e3)
  assert.equal(H.sourceHealth('Gogoanime', '45', now).state, 'ok')
  H.forgetHealth()
  // Older than 21 days: the weekly check.
  assert.equal(H.sourceHealth('Anime-Sama', '9001', now + 25 * DAY).state, 'dead')
})

test('set aside by the weekly check (down for days): broken, unless it played here', () => {
  reset()
  store.set('deadSources', JSON.stringify({ faselhd: now - 10 * DAY }))
  assert.equal(H.sourceHealth('FaselHD', '', now).state, 'dead')
  assert.ok(H.sourceBroken('FaselHD', '', now))
  H.noteSourceRun('FaselHD', true, now - 3600e3)
  assert.equal(H.sourceBroken('FaselHD', '', now), null)
})
