// src/lib/music-engine.ts: the stations' composer (Music section).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const crypto = require('crypto')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/music-engine.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { IDS, describe, renderSync, SR } = m.exports

test('eight stations', () => {
  assert.deepStrictEqual([...IDS].sort(), ['ambient', 'guitar', 'house', 'lofi', 'ocean', 'piano', 'rain', 'synth'])
})

// src/lib/music.ts names the stations without loading the composer: the same list, in its order.
test('the music player knows the same stations as the composer', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '../../src/lib/music.ts'), 'utf8')
  const list = JSON.parse(/export const STATION_IDS=(\[[^\]]*\])/.exec(src)[1].replace(/'/g, '"'))
  assert.deepStrictEqual(list, [...IDS])
})

test('every seed gives a title and a description, in English and in French', () => {
  for (const id of IDS) for (let i = 1; i <= 60; i++) {
    const seed = (i * 2654435761) % 1999999999 + 1
    for (const lang of ['en', 'fr']) {
      const d = describe(id, seed, lang)
      assert.ok(d.title && d.sub && !/undefined|NaN|null/.test(d.title + d.sub), id + ' ' + seed + ' ' + lang + ': ' + d.title + ' / ' + d.sub)
      assert.ok(d.dur > 60 && d.dur < 200, id + ' ' + seed + ' lasts ' + d.dur)
    }
  }
  // One draw, the same entry in both languages: the piano's number, the BPM, the station's words.
  const en = describe('piano', 12345, 'en'), fr = describe('piano', 12345, 'fr')
  assert.strictEqual(en.title.match(/\d+/)[0], fr.title.match(/\d+/)[0])
  assert.strictEqual(en.sub.match(/^\d+/)[0], fr.sub.match(/^\d+/)[0])
  assert.match(fr.sub, /majeur|mineur/)
  assert.match(en.sub, /major|minor/)
})

test('a seed always gives the same piece: a playable 16-bit stereo WAV with its loudness envelope', () => {
  const a = renderSync('rain', 4242), b = renderSync('rain', 4242), c = renderSync('rain', 4243)
  const h = r => crypto.createHash('sha1').update(Buffer.from(r.wav)).digest('hex')
  assert.strictEqual(h(a), h(b))
  assert.notStrictEqual(h(a), h(c))
  const v = new DataView(a.wav)
  assert.strictEqual(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)), 'RIFF')
  assert.strictEqual(v.getUint16(22, true), 2) // stereo
  assert.strictEqual(v.getUint32(24, true), SR)
  assert.strictEqual(v.getUint16(34, true), 16)
  assert.strictEqual(a.peaks.length, 240)
  assert.ok(Math.max(...a.peaks) === 255)
})

test('a station with notes: loud enough, never clipping, no long silence', () => {
  const r = renderSync('lofi', 7)
  const pcm = new Int16Array(r.wav, 44)
  let peak = 0, run = 0, longest = 0
  for (let i = 0; i < pcm.length; i += 2) {
    const x = Math.abs(pcm[i]); if (x > peak) peak = x
    if (x < 3 && Math.abs(pcm[i + 1]) < 3) { run++; if (run > longest) longest = run } else run = 0
  }
  assert.ok(peak > 8000 && peak <= 32000, 'peak ' + peak)
  assert.ok(longest / SR < 3, 'silence of ' + (longest / SR).toFixed(1) + ' s')
})
