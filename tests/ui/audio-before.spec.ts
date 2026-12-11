// The audio of an episode, known before it plays (0.78): a title's page says which languages its
// servers have; with languages wanted, the first server played has one of them.
//  - Like Castle TV: the servers are named by their language ("Hindi - 1080p").
//  - Like HexaWatch: servers alpha, bravo, charlie; the language is in the stream itself: the audio
//    renditions of alpha's master playlist (Hindi, English), the first segment of bravo (MPEG-TS
//    written "hin"), nothing for charlie.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Castle', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }
const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
const HLS = path.join(__dirname, 'fixtures', 'hls'), AUDIO = path.join(__dirname, '..', 'unit', 'fixtures', 'audio')
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range' }

type Mode = { legacy?: string[], hosters?: string[] }
async function open(page: Page, mode: Mode, storage: Record<string, string> = {}) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', autoNext: '0', seriesLibrary: JSON.stringify([SERIES]), ...storage } })
  const read: string[] = []
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url()), src = u.searchParams.get('url') || ''
    read.push(u.pathname + (src ? ' ' + src : ''))
    const m3u8 = (body: string) => r.fulfill({ status: 200, body, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    const bytes = (body: Buffer, type = 'video/mp2t') => r.fulfill({ status: 200, body, headers: { ...cors, 'Content-Type': type } })
    // Files (Castle): the small webm clip.
    if (u.pathname === '/api/v1/proxy' && /\.webm$/.test(src)) return bytes(clip, 'video/webm')
    // HexaWatch: alpha's master names its audios; bravo and charlie say it in their first segment.
    if (src.endsWith('/alpha/master.m3u8')) return m3u8('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Hindi",LANGUAGE="hin",DEFAULT=YES\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="eng"\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=320x240,AUDIO="a"\nhttp://127.0.0.1:4567/fixture/index.m3u8\n')
    if (src.endsWith('/bravo/master.m3u8')) return m3u8('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:1,\nhttp://127.0.0.1:4567/media/bravo.ts\n#EXT-X-ENDLIST\n')
    if (src.endsWith('/charlie/master.m3u8')) return m3u8('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:1,\nhttp://127.0.0.1:4567/media/charlie.ts\n#EXT-X-ENDLIST\n')
    if (u.pathname === '/media/bravo.ts') return bytes(fs.readFileSync(path.join(AUDIO, 'hin.ts')))
    if (u.pathname === '/media/charlie.ts') return bytes(fs.readFileSync(path.join(AUDIO, 'nolang.ts')))
    if (u.pathname === '/fixture/index.m3u8') return m3u8(fs.readFileSync(path.join(HLS, 'index.m3u8'), 'utf8').replace(/^(init\.mp4|index0\.m4s)/gm, 'http://127.0.0.1:4567/fixture/$1').replace('URI="init.mp4"', 'URI="http://127.0.0.1:4567/fixture/init.mp4"'))
    if (u.pathname.startsWith('/fixture/')) return bytes(fs.readFileSync(path.join(HLS, u.pathname.slice(9))), 'video/mp4')
    return r.fulfill({ status: 404, headers: cors })
  })
  await page.addInitScript((mode: Mode) => {
    const w = window as any, base = w.novelReader
    w.__hlsForTest = (h: any) => { w.__hls = h }
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string, method?: string, body?: any) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/hosters')) return mode.hosters ? { hosters: mode.hosters.map(name => ({ hosterUrl: 'https://hexa.test/' + name, hosterName: name, lazy: false, videoList: null, internalData: name })), legacy: false } : { hosters: [], legacy: true }
        if (p.includes('/hosterVideos')) return { videos: [{ videoUrl: 'https://cdn.test/' + body.name + '/master.m3u8', videoTitle: '1080p (1920x1080)', headers: {}, subtitleTracks: [], audioTracks: [] }] }
        if (p.includes('/videos')) return (mode.legacy || []).map(title => ({ videoUrl: 'https://cdn.test/' + title.replace(/\W+/g, '-') + '.webm', videoTitle: title, headers: {}, subtitleTracks: [], audioTracks: [] }))
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Castle', lang: 'all' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      } }
  }, mode)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  return read
}
const line = (page: Page) => page.locator('.episode-audio')
const playingFrom = (page: Page) => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.currentSrc)

test('like Castle TV: servers named by language; the page says which, and the one wanted plays', async ({ page }) => {
  await open(page, { legacy: ['Hindi - 1080p', 'Hindi - 720p', 'English - 1080p', 'English - 720p'] })
  await expect(line(page)).toContainText('Episode 1 · audio: Hindi (1 server), English (1 server)')
  // Several languages, none chosen yet: chosen here.
  await line(page).getByRole('button', { name: 'Choose my languages' }).click()
  await line(page).getByRole('button', { name: 'English' }).click()
  await expect(line(page)).toContainText('audio: English (1 server), Hindi (1 server)')
  await expect(line(page).getByRole('button', { name: 'Choose my languages' })).toHaveCount(0)
  await page.locator('.media-hero .primary').click()
  // (720p: the app's usual quality.)
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('English-720p')
  await expect(page.locator('.player-trackbar .audio-lang')).toHaveText('Audio: English')
})

test('like HexaWatch: the language read in each stream before it plays; the server with English plays', async ({ page }) => {
  const read = await open(page, { hosters: ['alpha', 'bravo', 'charlie'] })
  await expect(line(page)).toContainText('Episode 1 · audio: Hindi (2 servers), English (1 server), not stated (1 server)', { timeout: 10_000 })
  // Only the start of a segment was read.
  expect(read.filter(x => x.startsWith('/media/')).sort()).toEqual(['/media/bravo.ts', '/media/charlie.ts'])
  await line(page).getByRole('button', { name: 'Choose my languages' }).click()
  await line(page).getByRole('button', { name: 'English' }).click()
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => page.evaluate(() => String((window as any).__hls?.url || '')), { timeout: 10_000 }).toContain('alpha')
  // The list of servers: each with its name and, once read, its audio.
  const options = page.locator('.player-trackbar label', { hasText: 'Quality' }).locator('option')
  await expect(options).toHaveText(['alpha · 1080p (1920x1080) · Hindi, English', 'charlie · 1080p (1920x1080)', 'bravo · 1080p (1920x1080) · Hindi'])
  // In the stream, the English rendition is the one chosen (Hindi is its default).
  await expect.poll(() => page.evaluate(() => (window as any).__hls?.audioTrack), { timeout: 8000 }).toBe(1)
  await expect(page.locator('.player-trackbar .audio-lang')).toHaveText('Audio: English')
})

test('nothing to say: no line, and no request for a source that gives no servers', async ({ page }) => {
  await open(page, { legacy: [] })
  await page.waitForTimeout(2500)
  await expect(line(page)).toHaveCount(0)
})
