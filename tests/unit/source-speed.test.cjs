// How fast each video source is on this device (src/lib/source-speed.ts), and the fastest source
// put first for a title when it is clearly faster and works.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const load = file => { const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/' + file)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const S = load('source-speed.ts')
const L = load('start-log.ts')

test('the usual time of a source: the middle of its last starts, the last 8, a month at most', () => {
  store.clear()
  const now = 1e12
  for (const ms of [1200, 900, 30000, 1100]) S.noteSpeed('Mapple', ms, now)
  assert.equal(S.speedOf('mapple', now), 1150)
  assert.equal(S.speedOf('Nobody', now), null)
  for (let i = 0; i < 10; i++) S.noteSpeed('Mapple', 500, now)
  assert.equal(S.speedOf('Mapple', now), 500)
  assert.equal(S.speedOf('Mapple', now + 31 * 86400e3), null)
  S.noteSpeed('Kai', 300, now)
  assert.deepEqual(S.fastestSources(now).map(x => [x[0], x[1], x[2]]), [['Kai', 300, 1], ['Mapple', 500, 8]])
})

test('the fastest source first: only when clearly faster, and never one that fails', () => {
  const list = ['own', 'quick', 'slowalt', 'broken']
  const speeds = { own: 9000, quick: 1500, slowalt: 20000, broken: 200 }
  const health = { own: 0, quick: 1, slowalt: 0, broken: 5 }
  const go = (sp, h = health) => S.fastestFirst(list, c => h[c], c => sp[c] ?? null)
  assert.deepEqual(go(speeds), ['quick', 'own', 'slowalt', 'broken'])
  // Not clearly faster (less than half a second, or not a third quicker): the order stays.
  assert.deepEqual(go({ ...speeds, quick: 8800 }), list)
  assert.deepEqual(go({ ...speeds, own: 1800, quick: 1500 }), list)
  // The title's own source never timed: a timed source that works goes first.
  assert.deepEqual(go({ quick: 1500 }), ['quick', 'own', 'slowalt', 'broken'])
  // Nothing timed, or only a source that fails: the order stays.
  assert.deepEqual(go({}), list)
  assert.deepEqual(go({ broken: 100 }), list)
  // Already first.
  assert.deepEqual(go({ own: 700, quick: 1500 }), list)
})

test('a start notes the speed of the source that played, and of the slow one as a lower bound', () => {
  store.clear()
  let now = 5_000_000; const real = Date.now; Date.now = () => now
  try {
    L.startBegin('Lanterns')
    L.startTrying('Slowpoke'); now += 6000
    L.startTrying('Quick'); now += 1500
    L.startServers('Quick'); L.startChosen('Quick', false); now += 400
    L.startPicture('x')
    assert.equal(S.speedOf('Quick', now), 1500)
    assert.equal(S.speedOf('Slowpoke', now), 7500)
  } finally { Date.now = real }
})
