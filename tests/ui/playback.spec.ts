// Next episode, intro skip, "Continue" that moves on, and the next season.
import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm')) // 20 s
const serve = (r: any) => {
  const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || '')
  if (!m) return r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
  const s = Number(m[1]), e = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
  return r.fulfill({ status: 206, body: clip.subarray(s, e + 1), headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${clip.length}`, 'Access-Control-Allow-Origin': '*' } })
}
const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }

async function open(page: any, storage: Record<string, string>, stamps: any[] = []) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([SERIES]), ...storage } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', serve)
  await page.addInitScript((stamps: any[]) => {
    const w = window as any, base = w.novelReader
    w.__played = []
    w.novelReader = {
      ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) { w.__played.push(new URLSearchParams(p.split('?')[1] || '').get('url') || ''); return [{ videoUrl: 'https://cdn.test/e.webm', videoTitle: 'Server - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: stamps }] }
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      }
    }
  }, stamps)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
}
const video = (page: any) => page.locator('.remote-player video')
const playing = (page: any) => expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.readyState >= 2 && v.currentTime > 0), { timeout: 15_000 }).toBe(true)

test('credits start: countdown to the next episode, which then plays', async ({ page }) => {
  await open(page, {}, [{ start: 6, end: 19, name: 'Ending', type: 'Ending' }])
  await page.locator('.media-hero .primary').click()
  await playing(page)
  await video(page).evaluate((v: HTMLVideoElement) => { v.muted = true; v.currentTime = 6.5; v.play() })
  const next = page.locator('.player-next')
  await expect(next).toContainText('Next episode in', { timeout: 10_000 })
  await next.getByRole('button', { name: 'Play now' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__played)).toEqual(['/ep/1', '/ep/2'])
})

test('automatic intro skip, and "Watch it" brings it back; no countdown when turned off', async ({ page }) => {
  await open(page, { autoSkip: '1', autoNext: '0' }, [{ start: 0, end: 4, name: 'Opening', type: 'Opening' }, { start: 6, end: 19, name: 'Ending', type: 'Ending' }])
  await page.locator('.media-hero .primary').click()
  await playing(page)
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(4)
  const note = page.locator('.player-skipped')
  await expect(note).toContainText('Intro skipped')
  await note.getByRole('button', { name: 'Watch it' }).click()
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(4)
  await video(page).evaluate((v: HTMLVideoElement) => { v.muted = true; v.currentTime = 7; v.play() })
  await page.waitForTimeout(1500)
  await expect(page.locator('.player-next')).toHaveCount(0)
})

const finished = (n: number) => ({ ['mediapos:series:series1:/ep/' + n]: JSON.stringify({ t: 20, d: 20, done: true, at: Date.now() }) })
test('Continue: the next episode once the last one watched is finished', async ({ page }) => {
  await open(page, { 'lastEp:series1': '/ep/1', ...finished(1) })
  await expect(page.locator('.media-hero .primary')).toHaveText('Next · Ep. 2')
})
test('Continue: the same episode while it is not finished', async ({ page }) => {
  await open(page, { 'lastEp:series1': '/ep/2', 'mediapos:series:series1:/ep/2': JSON.stringify({ t: 5, d: 20, at: Date.now() }) })
  await expect(page.locator('.media-hero .primary')).toHaveText('Continue · Ep. 2')
})
test('all watched: look for the next season', async ({ page }) => {
  await open(page, { 'lastEp:series1': '/ep/3', ...finished(3) })
  await expect(page.locator('.media-hero')).toContainText('All watched')
  await page.getByRole('button', { name: 'Look for the next season' }).click()
  await expect(page.locator('main input').first()).toHaveValue('Lanterns season 2')
})

test('next episode: same server and same quality as chosen, even when the stream names change', async ({ page }) => {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([SERIES]) } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', serve)
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    // Each episode lists its streams in another order, with other sizes in their names.
    const streams = (n: number) => {
      const list = [
        { videoUrl: 'https://cdn.test/a' + n + '.webm', videoTitle: `Pixeldrain [1080p] [${2 + n}.1 GB]` },
        { videoUrl: 'https://cdn.test/b' + n + '.webm', videoTitle: `HubCloud (FSL) [2160] [${20 + n}.96 GB] [4K - H.264]` },
        { videoUrl: 'https://cdn.test/c' + n + '.webm', videoTitle: `HubCloud (FSL) [1080] [${4 + n}.20 GB]` },
        { videoUrl: 'https://cdn.test/d' + n + '.webm', videoTitle: `GDFlix [720p] [${1 + n}.0 GB]` }]
      return n % 2 ? list : list.reverse()
    }
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) { const n = Number(decodeURIComponent(p).match(/\/ep\/(\d)/)?.[1] || 1); return streams(n).map(v => ({ ...v, headers: {}, subtitleTracks: [], audioTracks: [] })) }
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en' }] }
        return []
      } }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  const quality = page.locator('.player-trackbar select').first()
  await expect(quality).toBeVisible()
  // Choose HubCloud 1080.
  await quality.selectOption({ label: 'HubCloud (FSL) [1080] [5.20 GB]' })
  await expect(quality.locator('option:checked')).toHaveText('HubCloud (FSL) [1080] [5.20 GB]')
  // Next episode: HubCloud 1080 again (its name has another size, the list another order).
  await page.locator('.player-row').getByRole('button', { name: 'Next →' }).click()
  await expect(quality.locator('option:checked')).toHaveText('HubCloud (FSL) [1080] [6.20 GB]')
  await page.locator('.player-row').getByRole('button', { name: 'Next →' }).click()
  await expect(quality.locator('option:checked')).toHaveText('HubCloud (FSL) [1080] [7.20 GB]')
})

// A button keeps the focus after a click (the episode card, "Next →"), and Space presses the
// focused button: Space to pause used to load the episode again, or go on to the next one.
test('Space pauses even when the clicked episode card or "Next →" keeps the focus; reached with Tab, a button is pressed', async ({ page }) => {
  await open(page, {})
  await page.locator('.episodecell').nth(0).locator('.episodecard').click()
  await playing(page)
  await expect(page.locator('.episodecard.active')).toBeFocused()
  const mark = () => video(page).evaluate((v: any) => { v.__same = 1 })
  const same = () => video(page).evaluate((v: any) => v.__same === 1)
  const paused = () => video(page).evaluate((v: HTMLVideoElement) => v.paused)
  await mark()
  await page.keyboard.press(' ')
  await expect.poll(paused).toBe(true)
  await page.waitForTimeout(500)
  expect(await same()).toBe(true) // the same video: not loaded again
  await expect(page.locator('.player-loading')).toHaveCount(0)
  await page.keyboard.press(' ')
  await expect.poll(paused).toBe(false)
  // The card of the episode already playing, clicked again: back to the player, not loaded again
  await page.locator('.episodecard.active').click()
  await page.waitForTimeout(500)
  expect(await same()).toBe(true)
  expect(await paused()).toBe(false)
  // "Next →" clicked: Space then pauses episode 2, it does not go on to episode 3
  await page.locator('.player-row').getByRole('button', { name: 'Next →' }).click()
  await expect(page.locator('.media-player-top h2')).toContainText('Episode 2')
  await playing(page)
  await page.keyboard.press(' ')
  await expect.poll(paused).toBe(true)
  await page.waitForTimeout(500)
  await expect(page.locator('.media-player-top h2')).toContainText('Episode 2')
  // Reached with the keyboard (Tab), a button is pressed by Space, as it should be
  await page.keyboard.press('Tab')
  await page.locator('.episodecell').nth(0).locator('.episodecard').focus()
  await page.keyboard.press(' ')
  await expect(page.locator('.media-player-top h2')).toContainText('Episode 1')
})

test('the card of an episode whose stream failed loads it again', async ({ page }) => {
  await open(page, {})
  let fail = true
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => fail ? r.fulfill({ status: 404, body: 'gone' }) : r.fallback())
  await page.locator('.episodecell').nth(0).locator('.episodecard').click()
  await expect.poll(() => video(page).evaluate((v: HTMLVideoElement) => !!v.error), { timeout: 15_000 }).toBe(true)
  fail = false
  await page.locator('.episodecard.active').click()
  await playing(page)
})
