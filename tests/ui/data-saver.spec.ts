// Internet use of the videos (0.60): the preferred quality also holds for HLS streams (their
// highest picture), and after three episodes started by the countdown with nobody touching the
// app, the next one waits ("Still watching?").
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
const MASTER = ['#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480', 'http://127.0.0.1:4567/media/480.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720', 'http://127.0.0.1:4567/media/720.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080', 'http://127.0.0.1:4567/media/1080.m3u8'].join('\n')
const MEDIA = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:4.0,\nhttp://127.0.0.1:4567/media/seg.ts\n#EXT-X-ENDLIST\n'

async function series(page: Page, videos: any[], storage: Record<string, string> = {}) {
  const cors = { 'Access-Control-Allow-Origin': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url())
    if (u.pathname === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (u.pathname === '/api/v1/hls') return r.fulfill({ status: 200, body: MASTER, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    if (u.pathname.startsWith('/media/') && u.pathname.endsWith('.m3u8')) return r.fulfill({ status: 200, body: MEDIA, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    return r.fulfill({ status: 404, headers: cors })
  })
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', autoSkip: '0', seriesLibrary: JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/s/1', episodes: 4, addedAt: Date.now() }]), ...storage } })
  await page.addInitScript((videos) => {
    const w = window as any, base = w.novelReader
    w.__hlsForTest = (h: any) => { w.__hls = h }
    w.novelReader = { ...base, miwayomiStatus: async () => ({ online: true }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [1, 2, 3, 4].map(n => ({ name: 'S1 E' + n + ' - Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) return videos
        return []
      } }
  }, videos)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await page.locator('.remote-player video').waitFor()
}
const capOf = (page: Page) => page.evaluate(() => { const h = (window as any).__hls; return h && h.levels?.length ? h.autoLevelCapping : null })
const HLS = [{ videoUrl: 'https://cdn.test/master.m3u8', videoTitle: 'Zeus - auto', headers: {} }]

for (const [pref, level] of [['480', 0], ['auto', 1], ['1080', -1]] as const) {
  test(`HLS: the preferred quality "${pref}" is the highest picture loaded`, async ({ page }) => {
    await series(page, HLS, { videoQuality: pref })
    await expect.poll(() => capOf(page)).toBe(level)
  })
}

test('Still watching? after three episodes started by the countdown, the next one waits', async ({ page }) => {
  await series(page, [{ videoUrl: 'https://cdn.test/a.webm', videoTitle: 'Hermes - 720p', headers: {} }])
  const title = page.locator('.media-player-title h2')
  await expect(title).toContainText('S1 E1')
  const ended = () => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.dispatchEvent(new Event('ended')))
  // Two in a row by the countdown: the third one still starts by itself.
  await page.evaluate(() => (window as any).__autoChainForTest(2))
  await ended()
  await expect(page.locator('.player-next')).toContainText('Next episode in')
  await expect(title).toContainText('S1 E2', { timeout: 10_000 })
  // That was the third: the next one asks.
  await ended()
  const ask = page.locator('.player-still')
  await expect(ask).toContainText('Still watching? The next episode waits for you.')
  await page.waitForTimeout(6000)
  await expect(title).toContainText('S1 E2')
  await ask.getByRole('button', { name: 'Next episode' }).click()
  await expect(title).toContainText('S1 E3')
  // Someone touched the app: the countdown again.
  await ended()
  await expect(page.locator('.player-next').first()).toContainText('Next episode in')
})
