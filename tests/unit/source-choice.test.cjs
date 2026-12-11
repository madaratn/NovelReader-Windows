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
// (audio-lang with audio-probe from the same bundle: what was read from a stream counts.)
const A = (() => { const code = esbuild.buildSync({ stdin: { contents: "export * from './audio-lang'; export { probeAudio } from './audio-probe'", resolveDir: path.join(__dirname, '../../src/lib'), loader: 'ts' }, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports })()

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
  const G = x => x ? { lang: x, how: 'label' } : null
  assert.deepEqual(A.byAudio(['hi', '', 'en', 'fr', 'ja'], G), ['en', 'fr', '', 'hi', 'ja'])
  // A stream with several audios counts when one of them is wanted.
  assert.equal(A.audioFit({ lang: 'hi', how: 'track', langs: ['hi', 'en'] }), 0)
  assert.equal(A.audioFit({ lang: 'hi', how: 'track', langs: ['hi', 'ta'] }), 2)
  assert.equal(A.audioFit(null), 1)
  A.noteAudio('3', 't', 'hi')
  assert.equal(A.unwantedSource('3', 't'), true)
  assert.equal(A.unwantedSource('4', 't'), false)
})

test('before it plays: the audio tracks the source lists (the default first), and the track picked', () => {
  store.clear()
  const video = { sourceId: '5', videoTitle: '1080p (1920x1080)', audioTracks: [{ url: 'h', lang: 'Hindi' }, { url: 'e', lang: 'English' }] }
  assert.deepEqual(A.guessAudio(video, { title: 't' }), { lang: 'hi', how: 'track', langs: ['hi', 'en'], multi: true })
  A.setAudioWanted(['en'])
  assert.equal(A.audioFit(A.guessAudio(video, { title: 't' })), 0)
  // In the player: the English track, whatever the stream's default; else the one chosen before.
  assert.equal(A.pickTrack([{ name: 'Hindi', lang: 'hin' }, { name: 'English', lang: 'eng' }], 0), 1)
  A.setAudioWanted([])
  assert.equal(A.pickTrack([{ name: 'Hindi' }, { name: 'Tamil' }], 0, 'tamil'), 1)
  assert.equal(A.pickTrack([{ name: 'Hindi' }, { name: 'Tamil' }], 0, ''), 0)
})

test('what the stream itself says (read before it plays) counts, after the tracks and before the name', async () => {
  store.clear()
  global.fetch = async (url, o = {}) => String(url).endsWith('/api/v1/hls?u=m')
    ? new Response('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Hindi",LANGUAGE="hin",DEFAULT=YES\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="eng",URI="e.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n')
    : new Response('', { status: 404 })
  const video = { sourceId: '6', videoTitle: 'alpha', streamUrl: 'http://127.0.0.1:4567/api/v1/hls?u=m' }
  assert.equal(A.guessAudio(video, { title: 't' }), null)
  await A.probeAudio(video.streamUrl)
  assert.deepEqual(A.guessAudio(video, { title: 't' }), { lang: 'hi', how: 'stream', langs: ['hi', 'en'], multi: true })
  assert.equal(A.serverLabel({ hosterName: 'alpha', videoTitle: '1080p' }), 'alpha · 1080p')
})
