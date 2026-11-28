// src/lib/sub-sync.ts: subtitles put back in time from where people speak in the film.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/sub-sync.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { align, cueFrames, speechFromLevels, levelsFromSamples, STEP } = m.exports

// A film of 25 minutes with lines of 1 to 4 s and pauses of 0.5 to 6 s (repeatable).
function lines(seed = 7, until = 1500) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  const out = []; let t = 3
  while (t < until) { const d = 1 + rnd() * 3; out.push({ start: t, end: t + d }); t += d + 0.5 + rnd() * 5.5 }
  return out
}
// The speech heard in a stretch [t0, t0+span): the lines as they really are in the film, with
// mistakes (frames flipped, music taken for speech, lines not heard).
function heard(cues, t0, span, { scale = 1, offset = 0, flip = 0.08, music = true, seed = 3 } = {}) {
  const n = Math.round(span / STEP), sp = cueFrames(cues, t0, n, scale, offset)
  let s = seed; const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) if (rnd() < flip) sp[i] = sp[i] ? 0 : 1
  if (music) for (let k = 0; k < 6; k++) { const a = Math.floor(rnd() * (n - 40)); for (let i = a; i < a + 40; i++) sp[i] = 1 }
  return sp
}

test('a shift of the lines is found to the tenth of a second, either way', () => {
  const cues = lines()
  for (const offset of [2.3, -4.7, 0.6, 37.2, -61.5]) {
    const r = align(heard(cues, 600, 300, { offset }), 600, cues)
    assert.equal(r.ok, true, 'offset ' + offset + ': ' + r.why)
    assert.equal(r.scale, 1)
    assert.ok(Math.abs(r.offset - offset) <= 0.11, `found ${r.offset} for ${offset}`)
  }
})

test('lines already in time stay in time', () => {
  const cues = lines(11)
  const r = align(heard(cues, 300, 240), 300, cues)
  assert.equal(r.ok, true)
  assert.ok(Math.abs(r.offset) <= 0.11, String(r.offset))
  assert.equal(r.scale, 1)
})

test('lines made for a film at another speed (25 / 23.976 pictures a second) are stretched', () => {
  const cues = lines(5)
  const scale = 25 / 23.976
  const r = align(heard(cues, 900, 300, { scale, offset: 0.8 }), 900, cues)
  assert.equal(r.ok, true, r.why)
  assert.ok(Math.abs(r.scale - scale) < 1e-9, 'scale ' + r.scale)
  assert.ok(Math.abs(r.offset - 0.8) <= 0.21, 'offset ' + r.offset)
})

test('no answer when it is not sure: other lines, too few lines, no speech', () => {
  const cues = lines(9)
  // The speech of another film
  const other = heard(lines(1234), 600, 300, { flip: 0.02, music: false })
  assert.equal(align(other, 600, cues).ok, false)
  assert.equal(align(other, 600, cues).why, 'unsure')
  // A few lines only
  assert.equal(align(heard(cues, 600, 300), 600, cues.filter(c => c.start > 640 && c.start < 660)).why, 'few-lines')
  // Silence
  assert.equal(align(new Uint8Array(3000), 600, cues).why, 'no-speech')
})

test('speech from loudness: louder than the quiet of the film by a clear margin', () => {
  const db = Float32Array.from({ length: 200 }, (_, i) => (i % 50) < 20 ? -20 : -55 + (i % 3))
  const sp = speechFromLevels(db)
  assert.equal(sp[5], 1); assert.equal(sp[30], 0); assert.equal(sp[55], 1)
  // A lone blip is not speech; a short hole inside a sentence is
  const blip = Float32Array.from({ length: 50 }, (_, i) => i === 25 ? -10 : (i >= 5 && i <= 15 && i !== 10 ? -15 : -60))
  const b = speechFromLevels(blip)
  assert.equal(b[25], 0); assert.equal(b[10], 1)
})

test('loudness in the voice band: a voice-like tone is loud, a deep rumble much less', () => {
  const rate = 8000, n = rate * 2
  const voice = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 800 * i / rate))
  const rumble = Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 40 * i / rate))
  const lv = levelsFromSamples(voice, rate), lr = levelsFromSamples(rumble, rate)
  assert.equal(lv.length, 20)
  assert.ok(lv[10] - lr[10] > 15, `${lv[10]} vs ${lr[10]}`)
})
