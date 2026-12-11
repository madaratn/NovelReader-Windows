// The source of a title (src/lib/source-choice.ts) and the language of its audio
// (src/lib/audio-lang.ts): a source picked by hand plays first; Automatic keeps the source that
// played last, and only the first time takes the fastest, in the same language; the audio language
// read from a stream's tracks, its server's name, or what the person noted.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')

const store = new Map()
globalThis.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const load = file => { const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/' + file)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', loader: { '.tsx': 'tsx' } }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const C = load('source-choice.ts')
const A = load('audio-lang.ts')

const S = (id, name) => ({ sourceId: id, sourceName: name })
const own = S('1', 'Own'), fast = S('2', 'Fast'), hindi = S('3', 'Desi'), other = S('4', 'Other')
const LANG = { 1: 'en', 2: 'en', 3: 'hi', 4: 'en' }, SPEED = { Own: 9000, Fast: 1200, Desi: 500, Other: 3000 }
const base = (o = {}) => ({ picked: '', last: null, broken: () => false, health: () => 0, speed: c => SPEED[c.sourceName] ?? null, lang: c => LANG[c.sourceId] || '', unwanted: () => false, ...o })
const names = r => r.list.map(c => c.sourceName)

test('first play: the fastest source in the same language goes first (never one of another language)', () => {
  const r = C.orderSources([own, hindi, fast, other], base())
  assert.deepEqual(names(r), ['Fast', 'Own', 'Other', 'Desi'])
  assert.equal(r.fast, 'Fast')
  // Unknown language of the title's source: nothing moves for speed.
  assert.equal(C.orderSources([own, fast], base({ lang: c => c.sourceId === '1' ? '' : 'en' })).fast, '')
})

test('a source picked by hand plays first; no fastest, the same language next', () => {
  const r = C.orderSources([own, hindi, fast, other], base({ picked: '1', last: '2' }))
  assert.deepEqual(names(r), ['Own', 'Fast', 'Other', 'Desi'])
  assert.equal(r.fast, '')
  assert.deepEqual(names(C.orderSources([own, hindi, fast], base({ picked: '3' }))), ['Desi', 'Own', 'Fast'])
})

test('Automatic after a first play: the source that played last, not the fastest', () => {
  assert.deepEqual(names(C.orderSources([own, fast, other], base({ last: '' }))), ['Own', 'Fast', 'Other'])
  assert.deepEqual(names(C.orderSources([own, fast, other], base({ last: '4' }))), ['Other', 'Own', 'Fast'])
})

test('sources known to give an audio language not wanted go last, even the one that played last', () => {
  const r = C.orderSources([own, fast, other], base({ last: '2', unwanted: c => c.sourceId === '2' }))
  assert.deepEqual(names(r), ['Own', 'Other', 'Fast'])
  // The title's source not working now: the working ones first (as before).
  const b = C.orderSources([own, fast, other], base({ last: '', broken: c => c.sourceId === '1', health: c => c.sourceId === '1' ? 5 : 0 }))
  assert.deepEqual(names(b), ['Fast', 'Other', 'Own'])
  assert.equal(b.ownSkipped, 'Own')
})

test('the choice is kept per title', () => {
  store.clear()
  const m = { id: 'series1' }
  assert.equal(C.pickedSource(m), '')
  C.setPickedSource(m, '42')
  assert.equal(C.pickedSource({ id: 'series1', name: 'x' }), '42')
  C.setPickedSource(m, '')
  assert.equal(C.pickedSource(m), '')
})

test("a server's name: dubs, original versions with subtitles, several audios", () => {
  const L = (s, o) => { const g = A.audioFromLabel(s, o); return g && [g.lang, g.original ? 'original' : '', g.multi ? 'multi' : ''].filter(Boolean).join(' ') }
  assert.equal(L('Hindi - 720p'), 'hi')
  assert.equal(L('HD-1 - Sub - 1080p', { kind: 'anime' }), 'ja original')
  assert.equal(L('English Sub 1080p', { kind: 'anime' }), 'ja original') // English is the subtitles'
  assert.equal(L('VOSTFR 720p', { kind: 'series' }), ' original'.trim())
  assert.equal(L('HD-1 - Dub - 1080p', { kind: 'anime', siteLang: 'en' }), 'en')
  assert.equal(L('Hindi Dub', { siteLang: 'en' }), 'hi')
  assert.equal(L('VF 1080p'), 'fr')
  assert.equal(L('Dual Audio [Hindi-English] 720p'), 'hi multi')
  assert.equal(L('Mixdrop 720p'), null)
  assert.equal(L('Dub', { siteLang: 'all' }), null)
})

test('audio tracks: the one playing, with their codes', () => {
  assert.deepEqual(A.audioFromTracks([{ lang: 'jpn', name: 'Japanese' }, { lang: 'eng' }], 1), { lang: 'en', how: 'track', langs: ['ja', 'en'], multi: true })
  assert.equal(A.audioFromTracks([{ name: 'Hindi' }], 0).lang, 'hi')
  assert.equal(A.audioFromTracks([{ lang: 'und' }], 0), null)
})

test('what the person noted: for the same server or unnamed ones, then for the whole source', () => {
  store.clear()
  A.noteAudio('9', 'title1', 'hi', 'Server A')
  assert.equal(A.notedAudio('9', 'title1', 'Server B').lang, 'hi') // a server that says nothing
  assert.equal(A.notedAudio('9', 'title1', 'English 720p', true), null) // its name says something else
  assert.equal(A.notedAudio('9', 'title1', 'Server A', true).lang, 'hi') // the same server
  assert.equal(A.notedAudio('9', 'title2'), null) // one title is not the source
  A.noteAudio('9', 'title3', 'hi')
  assert.deepEqual(A.notedAudio('9', 'title2'), { lang: 'hi', how: 'noted', often: true })
  // guessAudio: the note beats a name that says nothing; a name that says something beats the note.
  assert.equal(A.guessAudio({ sourceId: '9', videoTitle: 'Server C' }, { title: 'title1' }).lang, 'hi')
  assert.equal(A.guessAudio({ sourceId: '9', videoTitle: 'English 720p' }, { title: 'title1' }).lang, 'en')
  assert.equal(A.notedCount(), 2)
  A.forgetNoted()
  assert.equal(A.notedCount(), 0)
})

test('the languages wanted: the known others last, the unknown in the middle', () => {
  store.clear()
  assert.equal(A.audioOk('hi'), true) // no preference
  A.setAudioWanted(['en', 'fr'])
  assert.equal(A.audioOk('hi'), false)
  assert.equal(A.audioOk(''), true)
  assert.deepEqual(A.byAudio(['hi', '', 'en', 'fr', 'ja'], x => x), ['en', 'fr', '', 'hi', 'ja'])
  A.noteAudio('3', 't', 'hi')
  assert.equal(A.unwantedSource('3', 't'), true)
  assert.equal(A.unwantedSource('4', 't'), false)
})
