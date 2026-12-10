// How long each video took to start (src/lib/start-log.ts): the steps, the sources tried on the
// way, the last 20 kept, and the line written in problem reports.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/start-log.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const S = m.exports

// A clock the test moves by hand.
let now = 1_000_000
Date.now = () => now
const wait = ms => { now += ms }

test('the steps of a start: the source found, its servers, then the first picture', () => {
  store.clear()
  S.startBegin('Lanterns · Episode 3')
  S.startTrying('Movies Mod'); wait(400)
  S.startServers('Movies Mod'); wait(1200)
  S.startChosen('Movies Mod', false); wait(800)
  const v = S.startPicture('Quick - 720p')
  assert.deepEqual({ total: v.total, find: v.find, servers: v.servers, picture: v.picture, source: v.source, before: v.before, title: v.title }, { total: 2400, find: 400, servers: 1200, picture: 800, source: 'Movies Mod', before: false, title: 'Lanterns · Episode 3' })
  assert.equal(S.startLine(v, 'Quick - 720p'), 'video start: 2.4 s (source 0.4 s, servers 1.2 s, picture 0.8 s) · Movies Mod · Quick - 720p')
  // Kept on this device; a second picture of the same video is not another start.
  assert.equal(S.readStarts().length, 1)
  assert.equal(S.startPicture('Quick - 720p'), null)
  assert.equal(S.readStarts().length, 1)
})

test('the sources tried on the way: the one that failed and the one still looking when another played', () => {
  store.clear()
  S.startBegin('Endgame')
  S.startTrying('Slowpoke'); wait(5000)
  S.startTrying('Quick'); wait(300)
  S.startServers('Quick'); wait(700)
  S.startChosen('Quick', false)
  S.startTrying('Dead'); S.startFailed('Dead', 'the site did not answer'); wait(500)
  const v = S.startPicture('')
  assert.equal(v.total, 6500)
  assert.equal(v.find, 5300)
  assert.equal(v.servers, 700)
  assert.deepEqual(v.tries.map(x => [x.source, x.why]), [['Dead', 'the site did not answer'], ['Slowpoke', 'slow']])
  assert.equal(v.tries[1].ms, 6000)
  assert.match(S.startLine(v), /also tried: Dead \(failed after 0\.0 s: the site did not answer\), Slowpoke \(slow, 6\.0 s\)$/)
})

test('found before the click; a downloaded episode is not timed; only the last 20 are kept', () => {
  store.clear()
  S.startBegin('A'); S.startTrying('Kai'); S.startServers('Kai'); S.startChosen('Kai', true); wait(900)
  const v = S.startPicture('x')
  assert.equal(v.before, true)
  assert.match(S.startLine(v), /servers 0\.0 s, found before the click, picture 0\.9 s/)
  S.startBegin('Offline'); S.startCancel()
  assert.equal(S.startPicture('x'), null)
  for (let i = 0; i < 25; i++) { S.startBegin('T' + i); wait(100); S.startPicture('') }
  const list = S.readStarts()
  assert.equal(list.length, 20)
  assert.equal(list[0].title, 'T24')
  S.clearStarts()
  assert.deepEqual(S.readStarts(), [])
})

test('the typical value, and seconds written with their unit', () => {
  assert.equal(S.median([5, 1, 3]), 3)
  assert.equal(S.median([4, 1, 3, 2]), 2.5)
  assert.equal(S.median([]), 0)
  assert.equal(S.secs(2400), '2.4 s')
})
