// The literature voices' text side (src/lib/voices/): English text → Kokoro's phonemes (a port of
// misaki 0.7.4), numbers in words, the guess for unknown words, the pieces the model reads.
// fixtures/g2p.json: lines of prose with misaki's own phonemes for them (American and British) and
// only the dictionary entries they need (from misaki's dictionaries, hexgrad, Apache-2.0). The port
// gives misaki's phonemes on all of them but three, where it differs on purpose or harmlessly:
// "Baker St." (spaCy keeps "St." whole, an unknown word either way), "the doves dove" (spaCy's
// grammar sees a past verb), "[System Notice…]" (brackets read as brackets here).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const load = f => { const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/voices', f)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const { G2P } = load('g2p.ts')
const { cardinal, ordinal, year, decimal } = load('numbers.ts')
const { toMisaki, weightsOf, G2P_WEIGHTS } = load('fallback.ts')
const { pieces, styleFor, trim, VOICES, voiceOf, VOICE_PREFIX, SAMPLE_RATE } = load('kokoro.ts')
const fx = require('./fixtures/g2p.json')
const MISAKI_DIFFERS = new Set([14, 38, 43])

for (const accent of ['us', 'gb']) {
  test(`English text → Kokoro's phonemes, ${accent === 'us' ? 'American' : 'British'} (as misaki says them)`, () => {
    const g = new G2P(fx[accent], accent === 'gb', () => '❓')
    fx.lines.forEach((line, i) => assert.equal(g.phonemize(line, '❓').phonemes, fx.expect[accent][i], `line ${i}: ${line}`))
    assert.ok(fx.lines.length - MISAKI_DIFFERS.size >= 67)
  })
}

test('a word read differently as a verb, a noun, an adjective, a past', () => {
  const g = new G2P(fx.us, false, () => '❓'), ps = s => g.phonemize(s).phonemes
  assert.match(ps('They live in a small house near the river.'), /lˈɪv/)
  assert.match(ps('The concert was broadcast live from London.'), /lˈIv/)
  assert.match(ps('He read the letter twice before he put it down.'), /ɹˈɛd/)
  assert.match(ps('I want to read that book tomorrow.'), /ɹˈid/)
  assert.match(ps('Close the door, please.'), /klˈOz/)
  assert.match(ps('The shop is close to the station.'), /klˈOs/)
})

test('where each word is, in the text and in the phonemes (to follow the reading)', () => {
  const g = new G2P(fx.us, false, () => '❓'), text = '"I don\'t know," she said.'
  const { phonemes, words } = g.phonemize(text)
  assert.deepEqual(words.map(w => text.slice(w.start, w.end)), ['I', "don't", 'know', 'she', 'said'])
  assert.deepEqual(words.map(w => phonemes.slice(w.ps[0], w.ps[1])), ['ˌI', 'dˈOnt', 'nˈO', 'ʃi', 'sˈɛd'])
})

test('numbers in words, as num2words without its "and"s', () => {
  assert.deepEqual(cardinal(0), ['zero'])
  assert.deepEqual(cardinal(115), ['one', 'hundred', 'fifteen'])
  assert.deepEqual(cardinal(1234567890).join(' '), 'one billion two hundred thirty-four million five hundred sixty-seven thousand eight hundred ninety')
  assert.deepEqual(cardinal(2500000).join(' '), 'two million five hundred thousand')
  assert.deepEqual(ordinal(1), ['first']); assert.deepEqual(ordinal(12), ['twelfth']); assert.deepEqual(ordinal(20), ['twentieth'])
  assert.deepEqual(ordinal(23), ['twenty-third']); assert.deepEqual(ordinal(101).join(' '), 'one hundred first'); assert.deepEqual(ordinal(1000).join(' '), 'one thousandth')
  const y = n => year(n).join(' ')
  assert.equal(y(1066), 'ten sixty-six'); assert.equal(y(1905), 'nineteen oh-five'); assert.equal(y(1984), 'nineteen eighty-four')
  assert.equal(y(2000), 'two thousand'); assert.equal(y(2005), 'two thousand five'); assert.equal(y(2010), 'twenty ten'); assert.equal(y(2100), 'twenty-one hundred')
  assert.equal(decimal('3.14').join(' '), 'three point one four'); assert.equal(decimal('2.05').join(' '), 'two point zero five'); assert.equal(decimal('3.10').join(' '), 'three point one')
})

test('an unknown word guessed in ARPAbet becomes misaki\'s phonemes, American and British', () => {
  const fenrir = ['F', 'EH0', 'N', 'R', 'IH1', 'R']
  assert.equal(toMisaki(fenrir, false), 'fɛnɹˈɪɹ')
  assert.equal(toMisaki(fenrir, true), 'fɛnɹˈɪə')
  assert.equal(toMisaki(['M', 'AO1', 'R', 'D', 'R', 'EH2', 'T'], true), 'mˈɔːdɹˌɛt')
  assert.equal(toMisaki(['AE1', 'Z', 'ER0', 'AE0', 'K', 'S'], true), 'ˈazəɹaks')
  assert.equal(toMisaki(['K', 'AE1', 'S', 'IY0'], false), 'kˈæsi')
  // The network's weights: their count is checked when they load.
  const n = G2P_WEIGHTS.reduce((a, [, s]) => a + s.reduce((x, y) => x * y, 1), 0)
  assert.equal(n, 834890)
  assert.throws(() => weightsOf(new Float32Array(10)))
  assert.equal(Object.keys(weightsOf(new Float32Array(n))).length, 12)
  // And an unknown word goes to it (here a stand-in).
  const g = new G2P(fx.us, false, w => w.toLowerCase() === 'nephis' ? 'nˈɛfɪs' : null)
  assert.match(g.phonemize('Nephis raised her sword.').phonemes, /^nˈɛfɪs ɹˈAzd/)
})

test('a paragraph is cut into pieces the model reads in one go: the first sentence alone, then up to the limit', () => {
  const g = new G2P(fx.us, false, () => 'ɐ')
  const text = fx.lines.slice(0, 12).join(' ')
  const ph = g.phonemize(text), ps = pieces(ph, 120)
  assert.ok(ps.length >= 3)
  for (const p of ps) {
    assert.ok(p.ids.length > 0 && p.ids.length <= 120, 'within the limit: ' + p.ids.length)
    assert.ok(p.ids.every(n => Number.isInteger(n) && n > 0 && n < 178))
    assert.ok([0, 0.1, 0.25].includes(p.pause))
    let last = -1; for (const w of p.words) { assert.ok(w.at >= 0 && w.at < 1 && w.at > last); last = w.at }
  }
  // The first piece is the first sentence (quick to start).
  assert.equal(text.slice(ps[0].text[0], ps[0].text[1]), 'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife')
  assert.equal(ps[0].pause, 0.25)
  // Every word of the text is in one piece, in order.
  const all = ps.flatMap(p => p.words.map(w => w.start))
  assert.deepEqual(all, [...all].sort((a, b) => a - b))
  assert.equal(all.length, ph.words.length)
})

test('the voices: their styles (float16), the silence cut at the ends', () => {
  assert.equal(VOICES.length, 10)
  assert.equal(voiceOf(VOICE_PREFIX + 'bf_emma').name, 'Emma'); assert.equal(voiceOf('Microsoft David'), null)
  const table = new Uint16Array(10 * 510 * 256)
  const at = (voice, row) => (voice * 510 + row) * 256
  table[at(2, 99)] = 0x3c00; table[at(2, 99) + 1] = 0xc000; table[at(2, 509) + 2] = 0x0001; table[at(0, 0)] = 0x3800
  assert.equal(styleFor(table, 2, 100)[0], 1); assert.equal(styleFor(table, 2, 100)[1], -2)
  assert.equal(styleFor(table, 2, 900)[2], 2 ** -24) // (longer than 510 tokens: the last row)
  assert.equal(styleFor(table, 0, 1)[0], 0.5)
  const a = new Float32Array(SAMPLE_RATE); for (let i = 6000; i < 18000; i++) a[i] = Math.sin(i / 5) * 0.5
  const t = trim(a)
  assert.ok(t.length < a.length && t.length >= 12000)
  assert.ok(Math.abs(t[Math.round(0.03 * SAMPLE_RATE) + 512]) > 0)
})
