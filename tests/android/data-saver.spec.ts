import fs from 'fs'
import path from 'path'
import { test, expect, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'
import { openSettings } from '../layout-audit'

// Videos on mobile data (src/lib/data-saver.ts, 0.60): the quality chosen for mobile data
// (480p at most by default), less kept in advance, the next episode not prepared ahead; Wi-Fi
// brings the usual quality back while it plays.
const NOTES = (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || ''
const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
// An HLS stream with three pictures (lowest first, as hls.js sorts them).
const MASTER = ['#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480', 'http://127.0.0.1:4567/media/480.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720', 'http://127.0.0.1:4567/media/720.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080', 'http://127.0.0.1:4567/media/1080.m3u8'].join('\n')
const MEDIA = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:4.0,\nhttp://127.0.0.1:4567/media/seg.ts\n#EXT-X-ENDLIST\n'

async function phone(page: Page, videos: any[], net: { connected: boolean, unmetered: boolean, wifi: boolean }, storage: Record<string, string> = {}) {
  const calls: string[] = []
  await quietCatalogues(page)
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    calls.push(p + (p.endsWith('/videos') ? '?' + (u.searchParams.get('url') || '') : ''))
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/hls') return r.fulfill({ status: 200, body: MASTER, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    if (p.startsWith('/media/') && p.endsWith('.m3u8')) return r.fulfill({ status: 200, body: MEDIA, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    if (p.startsWith('/media/')) return r.fulfill({ status: 404, headers: cors })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/' + n, episode_number: n })))
    if (p.endsWith('/videos')) return json(videos)
    return json([])
  })
  await page.addInitScript(({ notes, net, storage }) => {
    const w = window as any
    w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en')
      localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series'); localStorage.setItem('autoSkip', '0')
      localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }]))
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v)
      sessionStorage.setItem('__seeded', '1')
    }
    const listeners: any[] = []
    w.__net = { state: net, set: (s: any) => { w.__net.state = s; listeners.forEach(f => f(s)) } }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Net: { status: async () => w.__net.state, addListener: (n: string, f: any) => { listeners.push(f); return Promise.resolve({ remove() {} }) } } }
    w.__hlsForTest = (h: any) => { w.__hls = h }
  }, { notes: NOTES, net, storage })
  await page.goto('/')
  return calls
}
const MOBILE = { connected: true, unmetered: false, wifi: false }, WIFI = { connected: true, unmetered: true, wifi: true }
const play = async (page: Page) => {
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
}
const quality = (page: Page) => page.locator('.player-trackbar label', { hasText: 'Quality' }).locator('select option:checked')
const cap = (page: Page) => page.evaluate(() => { const h = (window as any).__hls; return h ? [h.autoLevelCapping, h.config.maxBufferLength, h.levels.length] : null })

test('Android, mobile data: 480p first, the next episode not prepared', async ({ page }) => {
  const calls = await phone(page, [
    { videoUrl: 'https://cdn.test/z.mp4', videoTitle: 'Zeus - 1080p', headers: {} },
    { videoUrl: 'https://cdn.test/h.mp4', videoTitle: 'Hermes - 720p', headers: {} },
    { videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Apollo - 480p', headers: {} }], MOBILE)
  await play(page)
  await expect(quality(page)).toHaveText('Apollo - 480p')
  await page.waitForTimeout(5000)
  expect(calls.filter(c => c.includes('/videos?/ep/2'))).toEqual([])
})

test('Android, on Wi-Fi: the preferred quality (720p), and the next episode is prepared', async ({ page }) => {
  const calls = await phone(page, [
    { videoUrl: 'https://cdn.test/z.mp4', videoTitle: 'Zeus - 1080p', headers: {} },
    { videoUrl: 'https://cdn.test/h.mp4', videoTitle: 'Hermes - 720p', headers: {} },
    { videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Apollo - 480p', headers: {} }], WIFI)
  await play(page)
  await expect(quality(page)).toHaveText('Hermes - 720p')
  await expect.poll(() => calls.filter(c => c.includes('/videos?/ep/2')).length, { timeout: 10000 }).toBe(1)
})

test('Android, HLS: 480p at most on mobile data, less in advance; Wi-Fi brings 720p back while it plays', async ({ page }) => {
  await phone(page, [{ videoUrl: 'https://cdn.test/master.m3u8', videoTitle: 'Zeus - auto', headers: {} }], MOBILE)
  await play(page)
  await expect.poll(() => cap(page)).toEqual([0, 30, 3])
  await page.evaluate(() => (window as any).__net.set({ connected: true, unmetered: true, wifi: true }))
  await expect.poll(() => cap(page)).toEqual([1, 60, 3])
})

test('Android, Settings › Video: the quality on mobile data, and the connection now', async ({ page }) => {
  await phone(page, [], MOBILE, { settingsTab: 'video' })
  await openSettings(page)
  const row = page.locator('.mobile-quality select')
  await expect(row).toHaveValue('480')
  await expect(page.locator('.mobile-data-now')).toContainText('Now: mobile data.')
  await row.selectOption('same')
  expect(await page.evaluate(() => localStorage.getItem('mobileDataQuality'))).toBe('same')
  await page.evaluate(() => (window as any).__net.set({ connected: true, unmetered: true, wifi: true }))
  await expect(page.locator('.mobile-data-now')).toContainText('Now: Wi-Fi.')
})
