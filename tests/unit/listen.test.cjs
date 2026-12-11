// The audio language listener's own parts (src/lib/listen-*.ts, src/lib/listen.ts): Whisper's log-mel
// spectrogram (checked against the reference computation in Python: numpy and librosa's filters,
// scripts/listen-model/build.py's sources), the language step's file format, reading the sound of
// streams (MPEG-TS, MP4, HLS playlists) on the small videos made with ffmpeg, and what is heard.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path'), esbuild = require('esbuild')

const load = file => { const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/' + file)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: ['../workers/*'] }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const M = load('listen-mel.ts'), L = load('listen-lid.ts'), S = load('listen-sample.ts')
const F = name => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/audio', name)))

test('FFT of 400 points: the same as the DFT', () => {
  const re = new Float64Array(400), im = new Float64Array(400)
  for (let i = 0; i < 400; i++) { re[i] = Math.sin(i * 0.37) + Math.cos(i * i * 0.01); im[i] = Math.cos(i * 0.11) }
  const y = M.fft400(re, im)
  for (const k of [0, 1, 7, 99, 200, 201, 333, 399]) {
    let sr = 0, si = 0
    for (let n = 0; n < 400; n++) { const a = -2 * Math.PI * k * n / 400; sr += re[n] * Math.cos(a) - im[n] * Math.sin(a); si += re[n] * Math.sin(a) + im[n] * Math.cos(a) }
    assert.ok(Math.abs(sr - y.re[k]) < 1e-9 && Math.abs(si - y.im[k]) < 1e-9, 'bin ' + k)
  }
})

test('mel filters: librosa\'s (Slaney), 80 × 201', () => {
  const w = M.melFilters()
  assert.equal(w.length, 80 * 201)
  for (const [m, b, v] of [[0, 1, 0.02486259], [0, 2, 0], [79, 190, 0.00223205], [79, 200, 0]]) assert.ok(Math.abs(w[m * 201 + b] - v) < 1e-7, m + ',' + b)
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1.9990241527557373) < 1e-4)
})

test('log-mel: Whisper\'s numbers for a chirp (2 s, padded to 30 s)', () => {
  const pcm = new Float32Array(32000)
  for (let n = 0; n < pcm.length; n++) { const t = n / 16000; pcm[n] = 0.3 * Math.sin(2 * Math.PI * (100 * t + 1750 * t * t)) + 0.05 * Math.sin(2 * Math.PI * 440 * t) }
  const mel = M.logMel(pcm)
  assert.equal(mel.length, 80 * 3000)
  const want = [[11, 10, 1.274978], [9, 10, 0.944377], [14, 10, 0.591607], [36, 40, 1.280942], [34, 40, 0.576999], [39, 40, 0.436047], [54, 80, 1.206729], [52, 80, 0.489346], [57, 80, -0.361327], [64, 120, 1.205172], [62, 120, 0.01122], [67, 120, -0.570082], [71, 160, 1.176714], [69, 160, -0.379962], [74, 160, -0.665765], [76, 190, 1.116578], [74, 190, -0.191763], [79, 190, -0.665765], [10, 2999, -0.665765], [0, 0, 1.256926]]
  for (const [m, t, v] of want) assert.ok(Math.abs(mel[m * 3000 + t] - v) < 2e-4, `mel[${m}][${t}] ${mel[m * 3000 + t]} ≠ ${v}`)
})

// A language step file with random weights (the format scripts/listen-model/build.py writes), and the
// same computation done plainly here.
function tinyLid(D = 8, H = 2, layers = 2, langs = ['en', 'hi', 'ur', 'ja']) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31 - 0.5
  const tensors = [], parts = []; let at = 0
  const put = (name, type, shape, fill) => { const n = shape.reduce((a, b) => a * b, 1), a = type === 'i8' ? Int8Array.from({ length: n }, () => Math.round(rnd() * 200)) : Float32Array.from({ length: n }, fill || (() => rnd())); while (at % 4) { parts.push(new Uint8Array(1)); at++ } tensors.push({ name, type, shape, offset: at }); const b = new Uint8Array(a.buffer); parts.push(b); at += b.length; return a }
  const T = {}
  const lin = (n, o, i) => { T[n + '.w'] = put(n + '.w', 'i8', [o, i]); T[n + '.s'] = put(n + '.s', 'f32', [o], () => 0.01 + Math.abs(rnd()) * 0.02); T[n + '.b'] = put(n + '.b', 'f32', [o]) }
  const ln = n => { T[n + '.w'] = put(n + '.w', 'f32', [D], () => 1 + rnd() * 0.1); T[n + '.b'] = put(n + '.b', 'f32', [D]) }
  T.start = put('start', 'f32', [D])
  for (let b = 0; b < layers; b++) { if (b) { ln(`b${b}.attn_ln`); lin(`b${b}.v`, D, D); lin(`b${b}.o`, D, D) } ln(`b${b}.cross_ln`); lin(`b${b}.cq`, D, D); lin(`b${b}.co`, D, D); ln(`b${b}.mlp_ln`); lin(`b${b}.m1`, 4 * D, D); lin(`b${b}.m2`, D, 4 * D) }
  ln('ln'); T.out = put('out', 'f32', [langs.length + 1, D])
  const head = Buffer.from(JSON.stringify({ layers, state: D, heads: H, langs, tensors }))
  const pre = Buffer.alloc(12); pre.write('NRLD', 0); pre.writeUInt32LE(1, 4); pre.writeUInt32LE(head.length, 8)
  const pad = Buffer.alloc((4 - (12 + head.length) % 4) % 4)
  return { bytes: new Uint8Array(Buffer.concat([pre, head, pad, ...parts.map(p => Buffer.from(p))])), T, D, H, layers, langs }
}
function plainStep({ T, D, H, layers, langs }, ck, cv, frames) {
  const LN = (x, n) => { const mu = x.reduce((a, b) => a + b, 0) / D, v = x.reduce((a, b) => a + (b - mu) ** 2, 0) / D; return x.map((y, i) => (y - mu) / Math.sqrt(v + 1e-5) * T[n + '.w'][i] + T[n + '.b'][i]) }
  const LIN = (n, x) => Array.from(T[n + '.s'], (s, j) => s * x.reduce((a, y, i) => a + T[n + '.w'][j * x.length + i] * y, 0) + T[n + '.b'][j])
  const erf = x => { const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a)) }
  let x = Array.from(T.start); const hd = D / H
  for (let b = 0; b < layers; b++) {
    if (b) { const v = LIN(`b${b}.v`, LN(x, `b${b}.attn_ln`)), o = LIN(`b${b}.o`, v); x = x.map((y, i) => y + o[i]) }
    const q = LIN(`b${b}.cq`, LN(x, `b${b}.cross_ln`)), att = new Array(D).fill(0)
    for (let h = 0; h < H; h++) {
      const sc = []; for (let s = 0; s < frames; s++) { let a = 0; for (let i = 0; i < hd; i++) a += q[h * hd + i] * ck[(b * frames + s) * D + h * hd + i]; sc.push(a / Math.sqrt(hd)) }
      const mx = Math.max(...sc), e = sc.map(a => Math.exp(a - mx)), z = e.reduce((a, c) => a + c, 0)
      for (let s = 0; s < frames; s++) for (let i = 0; i < hd; i++) att[h * hd + i] += e[s] / z * cv[(b * frames + s) * D + h * hd + i]
    }
    const o = LIN(`b${b}.co`, att); x = x.map((y, i) => y + o[i])
    const u = LIN(`b${b}.m1`, LN(x, `b${b}.mlp_ln`)).map(a => 0.5 * a * (1 + erf(a / Math.SQRT2))), d = LIN(`b${b}.m2`, u); x = x.map((y, i) => y + d[i])
  }
  const y = LN(x, 'ln'), logits = langs.concat(['_']).map((_l, r) => y.reduce((a, v, i) => a + T.out[r * D + i] * v, 0))
  const mx = Math.max(...logits), e = logits.map(a => Math.exp(a - mx)), z = e.reduce((a, c) => a + c, 0)
  return { noSpeech: e[e.length - 1] / z, p: Object.fromEntries(langs.map((l, i) => [l, e[i] / (z - e[e.length - 1])])) }
}

test('the language step: its file read back, the same scores as the plain computation', () => {
  const tiny = tinyLid(), frames = 5
  const ck = Float32Array.from({ length: tiny.layers * frames * tiny.D }, (_x, i) => Math.sin(i * 1.7)), cv = Float32Array.from({ length: tiny.layers * frames * tiny.D }, (_x, i) => Math.cos(i * 0.3))
  const m = L.parseLid(tiny.bytes)
  assert.deepEqual(m.langs, tiny.langs)
  const r = L.lidStep(m, ck, cv, frames), want = plainStep(tiny, ck, cv, frames)
  assert.ok(Math.abs(r.noSpeech - want.noSpeech) < 1e-5)
  for (const x of r.langs) assert.ok(Math.abs(x.p - want.p[x.lang]) < 1e-5, x.lang)
  assert.ok(r.langs[0].p >= r.langs[1].p) // the likeliest first
  assert.throws(() => L.parseLid(new Uint8Array(16)), /not a language model file/)
})

test('MPEG-TS: the frames of the audio stream (AAC in ADTS), across packets', () => {
  for (const name of ['hin.ts', 'nolang.ts', 'eng-hin.ts']) {
    const a = S.tsAudio(F(name))
    assert.equal(a.type, 0x0f, name)
    // ADTS frames one after the other: each begins with the sync word and says its length.
    let at = 0, frames = 0
    while (at + 7 <= a.es.length) { assert.equal(a.es[at], 0xff, name + ' @' + at); assert.equal(a.es[at + 1] & 0xf0, 0xf0); at += ((a.es[at + 3] & 3) << 11) | (a.es[at + 4] << 3) | (a.es[at + 5] >> 5); frames++ }
    assert.equal(at, a.es.length, name)
    assert.ok(frames >= 20, name + ': ' + frames + ' frames')
  }
  assert.equal(S.tsAudio(F('tone4.mp4')), null)
})

test('MP4: the sound track\'s table, the windows to read, its frames given ADTS headers', async () => {
  const b = F('tone4.mp4'), t = S.mp4Sound(b)
  assert.equal(t.codec.kind, 'aac')
  assert.deepEqual({ profile: t.codec.profile, rate: t.codec.rate, channels: t.codec.channels }, { profile: 1, rate: 4, channels: 1 }) // AAC-LC, 44.1 kHz, mono
  assert.ok(Math.abs(t.times[t.sizes.length] / t.timescale - 4) < 0.1)
  // A short file: one window from the start (up to 25 s); the frames, each behind its header.
  const w = S.mp4Windows(t)
  assert.deepEqual(w, [[0, t.sizes.length]])
  const es = S.mp4Frames(t, 0, t.sizes.length, b, 0)
  let at = 0, n = 0
  while (at < es.length) { assert.equal(es[at], 0xff); const len = ((es[at + 3] & 3) << 11) | (es[at + 4] << 3) | (es[at + 5] >> 5); assert.equal(len, t.sizes[n] + 7); at += len; n++ }
  assert.equal(n, t.sizes.length)
  // A long one: 12.5 s at 30 % and at 60 %.
  const long = { ...t, times: Float64Array.from({ length: 30001 }, (_x, i) => i * 1024), sizes: new Uint32Array(30000).fill(300), offsets: Float64Array.from({ length: 30000 }, (_x, i) => 1000 + i * 300), timescale: 44100 }
  const [a, c] = S.mp4Windows(long)
  assert.ok(Math.abs(long.times[a[0]] / 44100 - 0.3 * 30000 * 1024 / 44100) < 0.1)
  assert.ok(Math.abs((long.times[a[1]] - long.times[a[0]]) / 44100 - 12.5) < 0.1)
  assert.ok(Math.abs(long.times[c[0]] / 44100 - 0.6 * 30000 * 1024 / 44100) < 0.1)
  // Not a sound track this reads: none.
  assert.equal(S.mp4Sound(F('hin.ts')), null)
})

test('MP4: moov found at the start, or after the media data, by reading box headers', async () => {
  const b = Buffer.from(F('tone4.mp4')), boxes = []
  for (let i = 0; i < b.length;) { const size = b.readUInt32BE(i); boxes.push(b.subarray(i, i + size)); i += size }
  const types = boxes.map(x => x.subarray(4, 8).toString())
  const atEnd = Buffer.concat([boxes[types.indexOf('ftyp')], boxes[types.indexOf('mdat')], boxes[types.indexOf('moov')]])
  const real = global.fetch
  try {
    for (const [file, label] of [[b, 'start'], [atEnd, 'end']]) {
      const asked = []
      global.fetch = async (_url, init) => { const [, s, e] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range); asked.push(s + '-' + e); const from = +s, to = Math.min(+e, file.length - 1); return new Response(file.subarray(from, to + 1), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/${file.length}` } }) }
      const moov = await S.findMoov('http://x/v.mp4', new AbortController().signal)
      assert.equal(Buffer.from(moov.subarray(4, 8)).toString(), 'moov', label)
      assert.equal(moov.length, boxes[types.indexOf('moov')].length, label)
      assert.ok(asked.length <= 3, label + ': ' + asked)
    }
  } finally { global.fetch = real }
})

test('HLS: the playlist to read, its segments (keys, init, byte ranges), the windows', () => {
  const master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="x",URI="a1.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="y",DEFAULT=YES,URI="a2.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=900\nhi.m3u8\n'
  assert.equal(S.hlsMediaUrl(master, 'http://h/m.m3u8'), 'http://h/a2.m3u8')
  assert.equal(S.hlsMediaUrl('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nhd.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=400000\nsd.m3u8\n', 'http://h/m.m3u8'), 'http://h/sd.m3u8')
  assert.equal(S.hlsMediaUrl('#EXTM3U\n#EXTINF:4,\ns.ts\n', 'http://h/m.m3u8'), 'http://h/m.m3u8')
  const media = '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin"\n#EXT-X-MAP:URI="init.mp4",BYTERANGE="100@0"\n#EXTINF:4.0,\n#EXT-X-BYTERANGE:500@100\nall.m4s\n#EXTINF:4.0,\n#EXT-X-BYTERANGE:600\nall.m4s\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:2.5,\nlast.m4s\n'
  const segs = S.hlsSegments(media, 'http://h/p/media.m3u8')
  assert.deepEqual(segs.map(s => [s.uri, s.dur, s.seq, s.range, s.key?.method, s.map?.range]), [
    ['http://h/p/all.m4s', 4, 7, [100, 599], 'AES-128', [0, 99]], ['http://h/p/all.m4s', 4, 8, [600, 1199], 'AES-128', [0, 99]], ['http://h/p/last.m4s', 2.5, 9, undefined, undefined, [0, 99]]])
  // Short: from the start (four segments at most); long: from 30 % and 60 %.
  assert.deepEqual(S.pickWindows([6, 6, 6, 6, 6]), [[0, 1, 2, 3]])
  assert.deepEqual(S.pickWindows(new Array(240).fill(6)), [[72, 73], [144, 145]])
  assert.deepEqual(S.pickWindows(new Array(300).fill(4)), [[90, 91, 92], [180, 181, 182]])
  assert.deepEqual(S.pickWindows([]), [])
})

test('what is heard: Hindi or Urdu is Hindi; no speech, or no language clear enough, is nothing', () => {
  const { heardFrom } = load('listen.ts')
  assert.deepEqual(heardFrom({ langs: [{ lang: 'ur', p: 0.6 }, { lang: 'hi', p: 0.38 }], noSpeech: 0.01 }), { lang: 'hi', p: 0.98 })
  assert.deepEqual(heardFrom({ langs: [{ lang: 'ja', p: 0.92 }], noSpeech: 0.05 }), { lang: 'ja', p: 0.92 })
  assert.equal(heardFrom({ langs: [{ lang: 'en', p: 0.9 }], noSpeech: 0.8 }).lang, '')
  assert.equal(heardFrom({ langs: [{ lang: 'km', p: 0.22 }, { lang: 'en', p: 0.2 }], noSpeech: 0.4 }).lang, '')
})
