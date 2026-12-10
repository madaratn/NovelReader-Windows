// The servers of an episode as they answer: the player starts with the first good one (or the
// remembered one) instead of waiting for the slowest; later servers join the list without
// changing what plays. An older engine, or a source without a list of servers, answers at once.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
const ANIME = { id: 'a1', name: 'Lantern Road', sourceId: '42', sourceName: 'Kai', url: '/a/1', episodes: 3, addedAt: Date.now() }
const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }
const MOVIE = { id: 'movie1', name: 'Endgame', sourceId: '42', sourceName: 'Vegamovies', url: '/movie/1', thumbnail: '', addedAt: Date.now() }

type Server = { name: string, ms: number }
type Engine = { servers?: Server[], legacy?: boolean | 'missing', videos?: string[] }

async function open(page: Page, kind: 'anime' | 'series' | 'movie', engine: Engine, storage: Record<string, string> = {}, show = true) {
  const base = kind === 'anime'
    ? { mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([ANIME]) }
    : kind === 'movie' ? { mode: 'movies', 'lastPage:movies': 'movies', movieLibrary: JSON.stringify([MOVIE]) }
    : { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([SERIES]) }
  await setup(page, { storage: { ...base, autoNext: '0', ...storage } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => {
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || '')
    if (!m) return r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
    const s = Number(m[1]), e = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return r.fulfill({ status: 206, body: clip.subarray(s, e + 1), headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${clip.length}`, 'Access-Control-Allow-Origin': '*' } })
  })
  await page.addInitScript(({ engine, title }: { engine: Engine, title: string }) => {
    const w = window as any, base = w.novelReader
    // (Each episode has its own servers: "Quick - 480p #2" is episode 2's.)
    const video = (name: string) => ({ videoUrl: 'https://cdn.test/' + name.replace(/\W+/g, '-') + '.webm', videoTitle: name, headers: {}, subtitleTracks: [], audioTracks: [] })
    const epOf = (p: string) => /\/ep\/(\d+)/.exec(decodeURIComponent(p))?.[1] || '?'
    w.__asked = []
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string, method?: string, body?: any) => {
        w.__asked.push((method || 'GET') + ' ' + p.split('?')[0].replace(/^\/api\/v1\/anime\/42/, '') + (body?.name ? ' ' + body.name : ''))
        if (p.includes('/details')) return { title }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/hosters')) {
          const n = epOf(p), hosters = (engine.servers || []).map(s => ({ hosterUrl: 'https://host.test/' + n + '/' + s.name, hosterName: s.name, lazy: false, videoList: null, internalData: 'd:' + s.name }))
          return engine.legacy === 'missing' ? { hosters } : { hosters: engine.legacy ? [] : hosters, legacy: !!engine.legacy }
        }
        if (p.includes('/hosterVideos')) {
          const s = (engine.servers || []).find(x => x.name === body?.name)
          if (!s || body?.data !== 'd:' + s.name) return { videos: [] }
          await new Promise(r => setTimeout(r, s.ms))
          return { videos: [video(s.name + ' #' + (/host\.test\/(\d+)\//.exec(body.url)?.[1] || '?'))] }
        }
        if (p.includes('/videos')) return (engine.videos || []).map(x => video(x + ' #' + epOf(p)))
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Kai', lang: 'en' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      } }
  }, { engine, title: kind === 'anime' ? ANIME.name : SERIES.name })
  await page.goto('/')
  if (show && kind === 'movie') await page.locator('.libcard', { hasText: MOVIE.name }).click()
  else if (show) await page.locator('.libcard', { hasText: kind === 'anime' ? ANIME.name : SERIES.name }).getByRole('button', { name: 'Show episodes' }).click()
}
const playing = (page: Page) => page.locator('.remote-player').getByRole('combobox', { name: 'Quality' })
const options = async (page: Page) => (await playing(page).locator('option').allTextContents()).map(x => x.replace(/ #\d+$/, ''))
const episodesOf = async (page: Page) => [...new Set((await playing(page).locator('option').allTextContents()).map(x => / #(\d+)$/.exec(x)?.[1]))]
const asked = (page: Page) => page.evaluate(() => (window as any).__asked as string[])

test('anime: the player starts with the first servers, the slow one joins the list later', async ({ page }) => {
  await open(page, 'anime', { servers: [{ name: 'Slow - 720p', ms: 7000 }, { name: 'Quick - 480p', ms: 150 }, { name: 'Late - 1080p', ms: 9000 }] })
  const t0 = Date.now()
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await expect(video).toBeVisible({ timeout: 5000 })
  expect(Date.now() - t0).toBeLessThan(5000)
  await expect(playing(page)).toHaveCount(0) // a single server so far: no list yet
  await expect(page.locator('.servers-coming')).toContainText('2 more servers on their way…')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 5000 }).toContain('Quick-480p-')
  // The slow servers come: they join the list, what plays does not change.
  await expect.poll(() => options(page), { timeout: 12000 }).toEqual(['Quick - 480p', 'Slow - 720p', 'Late - 1080p'])
  await expect(page.locator('.servers-coming')).toHaveCount(0)
  await expect(playing(page)).toHaveValue('0')
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toContain('Quick-480p-')
  // Each server was asked alone, with its name and data; the whole list was never asked.
  const calls = await asked(page)
  expect(calls.filter(c => c.startsWith('POST /hosterVideos')).sort()).toEqual(['POST /hosterVideos Late - 1080p', 'POST /hosterVideos Quick - 480p', 'POST /hosterVideos Slow - 720p'])
  expect(calls.some(c => c.includes('/videos'))).toBe(false)
})

test('anime: the server remembered for the title starts as soon as it is there', async ({ page }) => {
  await open(page, 'anime', { servers: [{ name: 'Hermes - 480p', ms: 100 }, { name: 'Zeus - 720p', ms: 600 }, { name: 'Slow - 1080p', ms: 9000 }] }, { 'prefServer:a1': 'Zeus - 720p' })
  await page.locator('.media-hero .primary').click()
  await expect(playing(page)).toHaveValue('0', { timeout: 4000 })
  expect(await options(page)).toEqual(['Zeus - 720p', 'Hermes - 480p'])
  await expect(page.locator('.servers-coming')).toContainText('1 more server on its way…')
})

test('series: the same, from the list of sources; a second episode drops what the first finds later', async ({ page }) => {
  await open(page, 'series', { servers: [{ name: 'Quick - 720p', ms: 150 }, { name: 'Slow - 1080p', ms: 6000 }] })
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await expect(video).toBeVisible({ timeout: 5000 })
  await expect(page.locator('.servers-coming')).toContainText('1 more server on its way…')
  const first = await video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  // Another episode before the slow server answers: its late answer stays out of this one.
  await page.locator('.episodecard', { hasText: 'Episode 2' }).first().click()
  await expect(page.locator('.media-player-top h2')).toContainText('Episode 2')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 8000 }).toContain('Quick-720p-2')
  expect(first).not.toContain('-2.webm')
  await expect.poll(() => options(page), { timeout: 12000 }).toEqual(['Quick - 720p', 'Slow - 1080p'])
  expect(await episodesOf(page)).toEqual(['2'])
  await page.waitForTimeout(6500)
  expect(await episodesOf(page)).toEqual(['2'])
  expect(await options(page)).toEqual(['Quick - 720p', 'Slow - 1080p'])
})

test('an older engine answers all at once, as before', async ({ page }) => {
  await open(page, 'anime', { servers: [{ name: 'Quick - 480p', ms: 100 }], legacy: 'missing', videos: ['Old - 720p', 'Old - 480p'] })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => options(page), { timeout: 8000 }).toEqual(['Old - 720p', 'Old - 480p'])
  expect((await asked(page)).some(c => c.startsWith('POST /hosterVideos'))).toBe(false)
})

test('a source without a list of servers answers all at once, as before', async ({ page }) => {
  await open(page, 'anime', { legacy: true, videos: ['Legacy - 720p', 'Legacy - 360p'] })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => options(page), { timeout: 8000 }).toEqual(['Legacy - 720p', 'Legacy - 360p'])
  expect((await asked(page)).filter(c => c.includes('/videos'))).toEqual(['GET /videos'])
})

// ---- Before the click (features/media-player.tsx prefetchEpisodeLinks) ----
test('the episode the page plays has its servers found while the page is open: the click starts at once', async ({ page }) => {
  const lines: string[] = []
  page.on('console', m => { if (m.text().includes('video start:')) lines.push(m.text()) })
  await open(page, 'series', { servers: [{ name: 'Quick - 720p', ms: 150 }, { name: 'Slow - 1080p', ms: 1200 }] })
  // Looked for a moment after the page opened, before any click.
  await expect.poll(() => asked(page), { timeout: 5000 }).toEqual(expect.arrayContaining(['GET /hosters', 'POST /hosterVideos Quick - 720p', 'POST /hosterVideos Slow - 1080p']))
  await page.waitForTimeout(1500)
  const t0 = Date.now()
  await page.locator('.media-hero .primary').click()
  // Both servers are there at once, and nothing is asked again.
  await expect.poll(() => options(page), { timeout: 3000 }).toEqual(['Quick - 720p', 'Slow - 1080p'])
  expect(Date.now() - t0).toBeLessThan(1500)
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc)).toContain('Quick-720p-1')
  expect((await asked(page)).filter(c => c === 'GET /hosters')).toHaveLength(1)
  // How long it took, step by step, in the console (and the problem report).
  await expect.poll(() => lines.join('\n'), { timeout: 8000 }).toMatch(/video start: [\d.]+ s \(source [\d.]+ s, servers [\d.]+ s, found before the click, picture [\d.]+ s\) · Mapple · Quick - 720p #1/)
})

test('a click while the servers are still being looked for joins that search', async ({ page }) => {
  await open(page, 'series', { servers: [{ name: 'Quick - 720p', ms: 1500 }, { name: 'Slow - 1080p', ms: 4000 }] })
  await expect.poll(() => asked(page), { timeout: 5000 }).toContain('GET /hosters')
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 5000 }).toContain('Quick-720p-1')
  await expect.poll(() => options(page), { timeout: 8000 }).toEqual(['Quick - 720p', 'Slow - 1080p'])
  const calls = await asked(page)
  expect(calls.filter(c => c === 'GET /hosters')).toHaveLength(1)
  expect(calls.filter(c => c.startsWith('POST /hosterVideos')).sort()).toEqual(['POST /hosterVideos Quick - 720p', 'POST /hosterVideos Slow - 1080p'])
})

test('a server at the preferred quality starts without waiting two seconds for the others', async ({ page }) => {
  await open(page, 'anime', { servers: [{ name: 'Fine - 720p', ms: 200 }, { name: 'Late - 1080p', ms: 8000 }] })
  const t0 = Date.now()
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 5000 }).toContain('Fine-720p-1')
  expect(Date.now() - t0).toBeLessThan(1800)
  // A lower quality first still waits a moment for a better one (the test above: "Quick - 480p").
})

test('the mouse resting on an episode looks for its servers before the click', async ({ page }) => {
  await open(page, 'series', { servers: [{ name: 'Quick - 720p', ms: 100 }] })
  await page.waitForTimeout(1200)
  const before = (await asked(page)).filter(c => c === 'GET /hosters').length
  await page.locator('.episodecard', { hasText: 'Episode 3' }).first().hover()
  await expect.poll(async () => (await asked(page)).filter(c => c === 'GET /hosters').length, { timeout: 3000 }).toBe(before + 1)
  await page.locator('.episodecard', { hasText: 'Episode 3' }).first().click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 3000 }).toContain('Quick-720p-3')
  expect((await asked(page)).filter(c => c === 'GET /hosters').length).toBe(before + 1)
})

test('once found before the click, the likely stream is opened just enough to connect: two bytes, not the video', async ({ page }) => {
  const proxied: string[] = []
  page.on('request', r => { if (r.url().includes('/api/v1/proxy')) proxied.push((r.headers()['range'] || 'all') + ' ' + decodeURIComponent(r.url()).replace(/.*cdn\.test\//, '').replace(/\.webm.*/, '')) })
  await open(page, 'series', { servers: [{ name: 'Other - 480p', ms: 100 }, { name: 'Quick - 720p', ms: 300 }] })
  // The preferred quality (720p), two bytes, and nothing else before the click.
  await expect.poll(() => proxied, { timeout: 6000 }).toEqual(['bytes=0-1 Quick-720p-1'])
  await page.waitForTimeout(800)
  expect(proxied).toEqual(['bytes=0-1 Quick-720p-1'])
})

test('the library\'s "Continue" card: its episode\'s servers are looked for while the library is shown', async ({ page }) => {
  const info = JSON.stringify({ url: '/ep/2', name: 'Episode 2', n: 2, at: Date.now() - 60000 })
  await open(page, 'series', { servers: [{ name: 'Quick - 720p', ms: 100 }, { name: 'Slow - 1080p', ms: 600 }] }, { 'lastEpInfo:series1': info, 'mediapos:series:series1:/ep/2': JSON.stringify({ t: 120, d: 1500, done: false, at: Date.now() - 60000 }) }, false)
  await expect(page.locator('.lib-resume')).toBeVisible()
  await expect.poll(() => asked(page), { timeout: 5000 }).toEqual(expect.arrayContaining(['GET /hosters', 'POST /hosterVideos Quick - 720p', 'POST /hosterVideos Slow - 1080p']))
  await page.waitForTimeout(1000)
  await page.locator('.lib-resume').click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 5000 }).toContain('Quick-720p-2')
  expect((await asked(page)).filter(c => c === 'GET /hosters')).toHaveLength(1)
})

test('a movie\'s page: its servers are looked for while the page is open, "Play movie" starts at once', async ({ page }) => {
  await open(page, 'movie', { servers: [{ name: 'Hindi, English - 720p', ms: 150 }, { name: 'Hindi, English - 1080p', ms: 900 }] })
  await expect(page.getByRole('button', { name: 'Play movie' })).toBeVisible()
  await expect.poll(() => asked(page), { timeout: 5000 }).toEqual(expect.arrayContaining(['GET /hosters', 'POST /hosterVideos Hindi, English - 720p', 'POST /hosterVideos Hindi, English - 1080p']))
  await page.waitForTimeout(1200)
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Play movie' }).click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentSrc), { timeout: 3000 }).toContain('Hindi-English-720p')
  expect(Date.now() - t0).toBeLessThan(1500)
  expect((await asked(page)).filter(c => c === 'GET /hosters')).toHaveLength(1)
})
