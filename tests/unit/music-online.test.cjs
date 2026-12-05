// src/lib/music-online.ts: the online sources of the Music section (radios, Audius, concerts).
// What the services answer is read here from small copies of their answers; fetch() is faked.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/music-online.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { isOnlineKey, radioItem, searchRadios, radioPlayed, audiusItem, audiusTrending, audiusSearch, showOf, searchShows, seconds, showTracksOf, countryName } = m.exports

// fetch(): answers by address; every address asked is kept.
const asked = []
let answer = () => ({ status: 404, body: null })
global.fetch = async url => {
  asked.push(String(url))
  const a = answer(String(url))
  if (a.throws) throw new Error('offline')
  return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body }
}

const STATION = {
  stationuuid: '9617A958-0601-11E8-AE97-52543BE04C81', name: '  Mosaïque  FM ', url: 'http://radio.example/stream.pls',
  url_resolved: 'https://radio.example/live.mp3', favicon: 'https://radio.example/logo.png', homepage: 'https://radio.example/',
  tags: 'pop,arabic,news,a tag that is far too long to be shown', countrycode: 'TN', codec: 'MP3', bitrate: 128, hls: 0, lastcheckok: 1
}

test('online keys', () => {
  for (const k of ['r:9617a958-0601-11e8-ae97-52543be04c81', 'a:D7KyD', 'ia:gd1977-05-08/gd77-05-08d1t01.mp3']) assert.ok(isOnlineKey(k), k)
  for (const k of ['t:abc', 'g:piano:12', 'x', '']) assert.ok(!isOnlineKey(k), k)
})

test('a radio: its key, words and address; one that cannot be played is left out', () => {
  const r = radioItem(STATION)
  assert.strictEqual(r.k, 'r:9617a958-0601-11e8-ae97-52543be04c81')
  assert.strictEqual(r.src, 'radio')
  assert.strictEqual(r.title, 'Mosaïque FM')
  assert.strictEqual(r.url, 'https://radio.example/live.mp3')
  assert.strictEqual(r.live, true)
  assert.strictEqual(r.dur, 0)
  assert.strictEqual(r.artist, countryName('TN'))
  assert.match(r.sub, /Pop · Arabic$/)
  assert.strictEqual(r.facts, 'MP3 · 128 kb/s')
  assert.strictEqual(r.page, 'https://radio.example/')
  // The address of the playlist when there is no resolved one.
  assert.strictEqual(radioItem({ ...STATION, url_resolved: '' }).url, 'http://radio.example/stream.pls')
  assert.strictEqual(radioItem({ ...STATION, hls: 1 }), null, 'HLS')
  assert.strictEqual(radioItem({ ...STATION, lastcheckok: 0 }), null, 'broken')
  assert.strictEqual(radioItem({ ...STATION, url: '', url_resolved: '' }), null, 'no address')
  assert.strictEqual(radioItem({ ...STATION, url: 'javascript:alert(1)', url_resolved: 'javascript:alert(1)' }), null, 'not a web address')
  assert.strictEqual(radioItem({ ...STATION, stationuuid: '../../x' }), null, 'odd id')
  assert.strictEqual(radioItem({ ...STATION, name: ' ' }), null, 'no name')
  assert.strictEqual(radioItem(null), null)
  // A picture that is not a web address is not kept.
  assert.strictEqual(radioItem({ ...STATION, favicon: 'data:image/png;base64,AAA' }).art, '')
})

test('radios: asked to a server of the directory, the next one tried when it fails', async () => {
  asked.length = 0
  let fails = 1
  answer = url => {
    if (url.startsWith('https://all.api.radio-browser.info/json/servers')) return { status: 200, body: [{ name: 'de1.api.radio-browser.info' }, { name: 'nl1.api.radio-browser.info' }, { name: 'evil.example.com' }] }
    if (url.includes('/json/stations/search')) { if (fails-- > 0) return { status: 503, body: null }; return { status: 200, body: [STATION, { ...STATION, stationuuid: 'x', name: 'Bad' }, { ...STATION, stationuuid: '00000000-0000-0000-0000-000000000001', hls: 1 }] } }
    if (url.includes('/json/url/')) return { status: 200, body: { ok: 'true', url: 'https://radio.example/now.mp3' } }
    return { status: 404, body: null }
  }
  const list = await searchRadios({ name: 'mosa', country: 'TN', tag: 'pop' })
  assert.deepStrictEqual(list.map(x => x.title), ['Mosaïque FM'])
  const searches = asked.filter(u => u.includes('/json/stations/search'))
  assert.strictEqual(searches.length, 2, 'tried again on another server')
  assert.notStrictEqual(new URL(searches[0]).host, new URL(searches[1]).host)
  for (const u of searches) {
    assert.match(new URL(u).host, /^(de1|nl1)\.api\.radio-browser\.info$/, 'only the directory\'s own servers')
    const q = new URL(u).searchParams
    assert.strictEqual(q.get('hidebroken'), 'true')
    assert.strictEqual(q.get('order'), 'clickcount')
    assert.strictEqual(q.get('name'), 'mosa')
    assert.strictEqual(q.get('countrycode'), 'TN')
    assert.strictEqual(q.get('tag'), 'pop')
  }
  // Played: the directory counts it and gives its address of the moment.
  assert.strictEqual(await radioPlayed('r:9617a958-0601-11e8-ae97-52543be04c81'), 'https://radio.example/now.mp3')
  assert.ok(asked.some(u => u.endsWith('/json/url/9617a958-0601-11e8-ae97-52543be04c81')))
  answer = () => ({ throws: true })
  assert.strictEqual(await radioPlayed('r:9617a958-0601-11e8-ae97-52543be04c81'), '', 'no answer: the address already known is used')
})

const TRACK = {
  id: 'D7KyD', title: 'Night  Drive', duration: 214, genre: 'Electronic', permalink: '/artist/night-drive',
  user: { name: 'Some Artist', handle: 'someartist' }, artwork: { '150x150': 'https://img.example/150.jpg', '480x480': 'https://img.example/480.jpg' },
  is_streamable: true, access: { stream: true }
}

test('an Audius track: its key, artist and stream; one that is not free to stream is left out', () => {
  const a = audiusItem(TRACK)
  assert.strictEqual(a.k, 'a:D7KyD')
  assert.strictEqual(a.title, 'Night Drive')
  assert.strictEqual(a.artist, 'Some Artist')
  assert.strictEqual(a.dur, 214)
  assert.strictEqual(a.art, 'https://img.example/480.jpg')
  assert.strictEqual(a.page, 'https://audius.co/artist/night-drive')
  const u = new URL(a.url)
  assert.strictEqual(u.origin + u.pathname, 'https://api.audius.co/v1/tracks/D7KyD/stream')
  assert.strictEqual(u.searchParams.get('app_name'), 'NovelReader')
  assert.strictEqual(audiusItem({ ...TRACK, user: { handle: 'someartist' } }).artist, 'someartist')
  for (const [why, t] of [
    ['gated', { ...TRACK, is_stream_gated: true }],
    ['no stream access', { ...TRACK, access: { stream: false } }],
    ['not streamable', { ...TRACK, is_streamable: false }],
    ['unavailable', { ...TRACK, is_available: false }],
    ['deleted', { ...TRACK, is_delete: true }],
    ['kept for some apps', { ...TRACK, allowed_api_keys: ['0xabc'] }],
    ['odd id', { ...TRACK, id: '../x' }],
    ['no title', { ...TRACK, title: '' }]
  ]) assert.strictEqual(audiusItem(t), null, why)
  // A permalink that is not a path does not make a link.
  assert.strictEqual(audiusItem({ ...TRACK, permalink: 'https://evil.example/' }).page, '')
})

test('Audius: trending by genre, and search, always with the app name', async () => {
  asked.length = 0
  answer = () => ({ status: 200, body: { data: [TRACK, { ...TRACK, id: 'Gated', is_stream_gated: true }] } })
  const top = await audiusTrending('Hip-Hop/Rap')
  assert.deepStrictEqual(top.map(x => x.k), ['a:D7KyD'])
  let u = new URL(asked[0])
  assert.strictEqual(u.origin + u.pathname, 'https://api.audius.co/v1/tracks/trending')
  assert.strictEqual(u.searchParams.get('genre'), 'Hip-Hop/Rap')
  assert.strictEqual(u.searchParams.get('time'), 'week')
  assert.strictEqual(u.searchParams.get('app_name'), 'NovelReader')
  await audiusTrending()
  assert.strictEqual(new URL(asked[1]).searchParams.has('genre'), false)
  await audiusSearch('night drive')
  u = new URL(asked[2])
  assert.strictEqual(u.pathname, '/v1/tracks/search')
  assert.strictEqual(u.searchParams.get('query'), 'night drive')
  assert.strictEqual(u.searchParams.get('app_name'), 'NovelReader')
  answer = () => ({ status: 500, body: null })
  await assert.rejects(audiusSearch('x'), 'an error is told, not an empty list')
})

test('concerts: the search asks the Live Music Archive only', async () => {
  asked.length = 0
  answer = () => ({ status: 200, body: { response: { docs: [
    { identifier: 'gd1977-05-08.sbd.hicks.4982.sbeok.shnf', title: 'Grateful Dead Live at Barton Hall on 1977-05-08', creator: 'Grateful Dead', date: '1977-05-08T00:00:00Z', venue: 'Barton Hall, Cornell University', mediatype: 'etree' },
    { identifier: 'GratefulDead', title: 'Grateful Dead', mediatype: 'collection' },
    { identifier: '../etc', title: 'x' }
  ] } } })
  const shows = await searchShows('Grateful Dead 1977 <script>')
  assert.strictEqual(shows.length, 1)
  assert.deepStrictEqual(shows[0], { id: 'gd1977-05-08.sbd.hicks.4982.sbeok.shnf', title: 'Grateful Dead Live at Barton Hall on 1977-05-08', artist: 'Grateful Dead', date: '1977-05-08', place: 'Barton Hall, Cornell University', art: 'https://archive.org/services/img/gd1977-05-08.sbd.hicks.4982.sbeok.shnf' })
  const q = new URL(asked[0]).searchParams
  // Recordings only, not the bands' pages of the archive.
  assert.strictEqual(q.get('q'), 'collection:etree AND mediatype:etree AND (Grateful Dead 1977  script)')
  assert.deepStrictEqual(q.getAll('fl[]'), ['identifier,title,creator,date,venue,coverage,mediatype'])
  assert.strictEqual(q.get('output'), 'json')
  await searchShows('')
  assert.strictEqual(new URL(asked[1]).searchParams.get('q'), 'collection:etree AND mediatype:etree')
  assert.strictEqual(showOf({ identifier: 'a b' }), null)
  assert.strictEqual(showOf({ identifier: 'GratefulDead', mediatype: 'collection' }), null)
  assert.ok(showOf({ identifier: 'gd77-05-08.sbd' }), 'no mediatype given: kept')
})

test('lengths: seconds, or minutes and seconds', () => {
  assert.strictEqual(seconds('312.45'), 312.45)
  assert.strictEqual(seconds('5:12'), 312)
  assert.strictEqual(seconds('06:21'), 381)
  assert.strictEqual(seconds('1:02:03'), 3723)
  assert.strictEqual(seconds(98), 98)
  for (const x of ['', 'abc', null, undefined, '5:7', '-3']) assert.strictEqual(seconds(x), 0, String(x))
})

test('a concert\'s pieces: the best copy (VBR MP3), in order, with safe addresses', () => {
  const meta = {
    metadata: { title: 'Live at the Hall', creator: 'The Band', date: '1990-06-01', venue: 'The Hall' },
    files: [
      { name: 'band1990d1t02.mp3', format: 'VBR MP3', track: '2', title: 'Second Song', length: '5:12' },
      { name: 'band1990d1t01.mp3', format: 'VBR MP3', track: '1', title: 'First Song', length: '301.5' },
      { name: 'band1990d1t01.ogg', format: 'Ogg Vorbis', track: '1', title: 'First Song' },
      { name: 'band1990d1t01.flac', format: 'Flac', track: '1' },
      { name: 'cd 2/band1990 d2t03 encore.mp3', format: 'VBR MP3' },
      { name: '../escape.mp3', format: 'VBR MP3' },
      { name: '.hidden.mp3', format: 'VBR MP3' },
      { name: 'band1990.txt', format: 'Text' }
    ]
  }
  const { show, tracks } = showTracksOf('band1990-06-01', meta)
  assert.strictEqual(show.artist, 'The Band')
  assert.strictEqual(show.place, 'The Hall')
  assert.deepStrictEqual(tracks.map(x => x.title), ['First Song', 'Second Song', 'band1990 d2t03 encore'])
  assert.deepStrictEqual(tracks.map(x => x.dur), [301.5, 312, 0])
  assert.strictEqual(tracks[0].k, 'ia:band1990-06-01/band1990d1t01.mp3')
  assert.strictEqual(tracks[2].url, 'https://archive.org/download/band1990-06-01/cd%202/band1990%20d2t03%20encore.mp3')
  assert.strictEqual(tracks[0].page, 'https://archive.org/details/band1990-06-01')
  assert.strictEqual(tracks[0].artist, 'The Band')
  assert.ok(tracks.every(x => x.src === 'ia' && !x.live))
  // Only Ogg copies: they are used. No copy this app can play: no pieces.
  const ogg = showTracksOf('band1990-06-01', { metadata: {}, files: [{ name: 'a.ogg', format: 'Ogg Vorbis', track: '1' }, { name: 'a.flac', format: 'Flac' }] })
  assert.deepStrictEqual(ogg.tracks.map(x => x.k), ['ia:band1990-06-01/a.ogg'])
  assert.deepStrictEqual(showTracksOf('band1990-06-01', { metadata: {}, files: [{ name: 'a.flac', format: 'Flac' }] }).tracks, [])
  assert.strictEqual(showTracksOf('../x', meta), null)
  assert.strictEqual(showTracksOf('band', null), null)
})
