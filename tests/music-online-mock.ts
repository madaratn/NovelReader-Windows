// The online music services of the Discover page (src/lib/music-online.ts) answered with small fixed
// copies of their answers: no test reaches Radio Browser, Audius or the Internet Archive, and the
// page always shows the same thing. The audio is a file of tests/ui/fixtures/music, whether the page
// asks for it through the PC's relay (the fake bridge's mediaUrl, tests/ui/helpers.ts) or directly
// (Android).
import type { Page, Route } from '@playwright/test'
import fs from 'node:fs'

export const RADIOS = [
  { stationuuid: '00000000-0000-4000-8000-000000000001', name: 'Radio Alpha', url: 'https://radio.test/alpha.pls', url_resolved: 'https://radio.test/alpha.mp3', favicon: 'https://art.music.test/alpha.png', homepage: 'https://radio.test/', tags: 'pop,news', countrycode: 'TN', codec: 'MP3', bitrate: 128, hls: 0, lastcheckok: 1 },
  { stationuuid: '00000000-0000-4000-8000-000000000002', name: 'Radio Beta', url_resolved: 'https://radio.test/beta.m3u8', favicon: '', tags: 'rock', countrycode: 'FR', codec: 'AAC', bitrate: 96, hls: 1, lastcheckok: 1 },
  { stationuuid: '00000000-0000-4000-8000-000000000003', name: 'Radio Gamma with a name long enough to be cut on a phone', url_resolved: 'https://radio.test/gamma.mp3', favicon: 'https://art.music.test/missing.png', homepage: '', tags: 'jazz,chillout', countrycode: 'FR', codec: 'AAC+', bitrate: 64, hls: 0, lastcheckok: 1 }
]
export const TRACKS = [
  { id: 'D7KyD', title: 'Night Drive', duration: 214, genre: 'Electronic', permalink: '/someartist/night-drive', user: { name: 'Some Artist', handle: 'someartist' }, artwork: { '480x480': 'https://art.music.test/night.png' }, is_streamable: true, access: { stream: true } },
  { id: 'Gated1', title: 'Members Only', duration: 200, genre: 'Pop', permalink: '/x/members-only', user: { name: 'Gated Artist' }, artwork: {}, is_streamable: true, is_stream_gated: true, access: { stream: false } },
  { id: 'L0fi2', title: 'Paper Moon', duration: 181, genre: 'Lo-Fi', permalink: '/otherartist/paper-moon', user: { name: 'Other Artist' }, artwork: {}, is_streamable: true }
]
export const SHOWS = [
  { identifier: 'band1990-06-01.sbd', title: 'The Band Live at The Hall on 1990-06-01', creator: 'The Band', date: '1990-06-01T00:00:00Z', venue: 'The Hall', mediatype: 'etree' },
  // A band's own page in the archive: not a recording, never listed.
  { identifier: 'TheBand', title: 'The Band', mediatype: 'collection' },
  { identifier: 'other1985-01-02', title: 'Other Group Live in Paris', creator: 'Other Group', date: '1985-01-02', coverage: 'Paris, France', mediatype: 'etree' }
]
export const SHOW_META = {
  metadata: { title: 'The Band Live at The Hall on 1990-06-01', creator: 'The Band', date: '1990-06-01', venue: 'The Hall' },
  files: [
    { name: 'band1990d1t02.mp3', format: 'VBR MP3', track: '2', title: 'Second Song', length: '3:05' },
    { name: 'band1990d1t01.mp3', format: 'VBR MP3', track: '1', title: 'First Song', length: '252.4' },
    { name: 'band1990d1t01.ogg', format: 'Ogg Vorbis', track: '1', title: 'First Song' },
    { name: 'band1990d1t01.flac', format: 'Flac', track: '1' }
  ]
}
// A 64×64 picture, for logos and covers.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAABKklEQVR42tXCgSoDAABF0fc5SimllFJKKVpooXVpoYUWWmihhRZaaKGFFlpooYUWWmihhZRSSimllP/wHe90VMWLdVXzZF01VKyrlkfrquPeuuopW1cDd9bVyI11NVGyrmaurauFS+tqpWhdAS6sq4Mz6wpSsK5uTq0rxLF19ZK3rjBH1jXAgXVFyFnXMPvWFWXXusbIWleMHeuaZMu64mSsa4ZN60qwbl3zpK0ryZp1LbFiXSlS1rXKsnWlWbSuDZLWlWHBuraZs64sCevaY9a6ckxb1yFx68ozZV0nTFhXgZh1nTNuXUVGreuKqHWVGLGuW4asq0zEuh4YtK4K/db1TNi6XumzrjewrndC1vVBj3V90mVdXwSt65tO6/qh3bp+CVjXH23W/wG085lLzDGUrgAAAABJRU5ErkJggg==', 'base64')
// A radio does not end: two minutes of silence (8 kHz, 8 bits), long enough for any test.
const SILENCE = (() => {
  const n = 8000 * 120, b = Buffer.alloc(44 + n, 128)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40)
  return b
})()
const DIR = 'tests/ui/fixtures/music/'
const files: Record<string, Buffer> = {}
const file = (name: string) => (files[name] ||= fs.readFileSync(DIR + name))

export type MusicMock = {
  radios?: any[] | ((url: URL) => any[] | 'fail'), // the directory's answer to a search ('fail': 503)
  tracks?: any[] | ((url: URL) => any[] | 'fail'), // Audius' answer (trending and search)
  shows?: any[] | ((url: URL) => any[] | 'fail'),
  meta?: any | 'fail',
  dead?: RegExp                                     // addresses whose audio does not answer
}
export async function mockMusicSources(page: Page, o: MusicMock = {}) {
  const cors = { 'Access-Control-Allow-Origin': '*' }
  const json = (r: Route, body: any) => body === 'fail' ? r.fulfill({ status: 503, headers: cors, body: '' }) : r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
  const pick = (x: any, u: URL, d: any) => x === undefined ? d : typeof x === 'function' ? x(u) : x
  // The audio of an online piece: a radio's goes on, Audius' are the second file, concerts' the first.
  const audio = (r: Route, target: string) => {
    if (o.dead?.test(target)) return r.fulfill({ status: 502, body: '' })
    if (/^https:\/\/radio\.test\//.test(target)) return r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'audio/wav' }, body: SILENCE })
    return r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'audio/mpeg' }, body: file(/audius/.test(target) ? '02 second.mp3' : '01 first.mp3') })
  }
  await page.route('https://all.api.radio-browser.info/**', r => json(r, [{ name: 'de1.api.radio-browser.info' }]))
  await page.route(/^https:\/\/[a-z0-9-]+\.api\.radio-browser\.info\/json\/(stations|url)\//, r => {
    const u = new URL(r.request().url())
    if (u.pathname.startsWith('/json/url/')) return json(r, { ok: 'true', url: 'https://radio.test/now-' + u.pathname.split('/').pop() + '.mp3' })
    return json(r, pick(o.radios, u, RADIOS))
  })
  await page.route('https://api.audius.co/**', r => {
    const u = new URL(r.request().url())
    if (u.pathname.endsWith('/stream')) return audio(r, u.href)
    return json(r, (b => b === 'fail' ? b : { data: b })(pick(o.tracks, u, TRACKS)))
  })
  await page.route('https://archive.org/advancedsearch.php**', r => json(r, (b => b === 'fail' ? b : { response: { docs: b } })(pick(o.shows, new URL(r.request().url()), SHOWS))))
  await page.route('https://archive.org/metadata/**', r => json(r, o.meta ?? SHOW_META))
  await page.route(/^https:\/\/(art\.music\.test|archive\.org\/services\/img)\//, r => /missing/.test(r.request().url()) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'image/png', headers: cors, body: PNG }))
  await page.route(/^https:\/\/(radio\.test|archive\.org\/download)\//, r => audio(r, r.request().url()))
  // The PC's relay (nrstream://, electron/media-stream.cjs), played by the fake bridge as /__media.
  await page.route(/\/__media\?u=/, r => audio(r, new URL(r.request().url()).searchParams.get('u') || ''))
}
