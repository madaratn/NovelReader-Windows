// Intro and credits of an anime whose source marks none: the times come from AniSkip (the anime
// found on AniList by its title, only when it is surely this one); the source's own markers win,
// and the setting turns it off.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup, nav } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
const ANIME = { id: 'a1', name: 'Lantern Road', sourceId: '42', sourceName: 'Kai', url: '/a/1', episodes: 3, addedAt: Date.now() }

async function open(page: Page, o: { stamps?: any[], anilist?: string, storage?: Record<string, string> } = {}) {
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([ANIME]), autoNext: '0', ...(o.storage || {}) } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => {
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || '')
    if (!m) return r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
    const s = Number(m[1]), e = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return r.fulfill({ status: 206, body: clip.subarray(s, e + 1), headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${clip.length}`, 'Access-Control-Allow-Origin': '*' } })
  })
  const asked = { anilist: [] as string[], aniskip: [] as string[] }
  await page.route('https://graphql.anilist.co/**', async r => {
    const body = JSON.parse(r.request().postData() || '{}')
    // (Other parts of the app ask AniList too: other names, airing days… Only this lookup is answered.)
    if (!/idMal episodes seasonYear/.test(String(body?.query || ''))) return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ data: {} }) })
    asked.anilist.push(String(body?.variables?.s || ''))
    const title = o.anilist ?? 'Lantern Road'
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ data: { Media: { idMal: 52991, episodes: 12, seasonYear: 2024, title: { romaji: title, english: title, native: null }, synonyms: [] } } }) })
  })
  await page.route('https://api.aniskip.com/**', r => {
    asked.aniskip.push(r.request().url())
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ found: true, statusCode: 200, message: 'Successfully found skip times', results: [
      { interval: { startTime: 1, endTime: 8 }, skipType: 'op', skipId: 'x1', episodeLength: 1420 },
      { interval: { startTime: 1.2, endTime: 8.4 }, skipType: 'mixed-op', skipId: 'x2', episodeLength: 1420 },
      { interval: { startTime: 14, endTime: 19.5 }, skipType: 'ed', skipId: 'x3', episodeLength: 1420 }] }) })
  })
  await page.addInitScript((stamps: any[]) => {
    const w = window as any, base = w.novelReader
    // An episode of 23 min 40 s (the clip itself is 20 s long).
    Object.defineProperty(HTMLMediaElement.prototype, 'duration', { configurable: true, get() { return 1420 } })
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lantern Road' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) return [{ videoUrl: 'https://cdn.test/e.webm', videoTitle: 'Server - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: stamps }]
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Kai', lang: 'en' }] }
        return []
      } }
  }, o.stamps || [])
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lantern Road' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 2), { timeout: 15000 }).toBe(true)
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; v.play() })
  return { asked, video }
}

test('an anime whose source marks nothing: intro and credits from AniSkip, for this episode and its length', async ({ page }) => {
  const { asked, video } = await open(page)
  await expect.poll(() => asked.aniskip.length, { timeout: 8000 }).toBe(1)
  expect(asked.anilist).toEqual(['Lantern Road'])
  expect(asked.aniskip[0]).toContain('/v2/skip-times/52991/1?')
  expect(asked.aniskip[0]).toContain('types[]=op&types[]=ed')
  expect(asked.aniskip[0]).toContain('episodeLength=1420')
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 2 })
  const skip = page.locator('.player-skip')
  await expect(skip).toHaveText('Skip intro ⏭')
  await expect(skip).toHaveAttribute('title', 'Times from AniSkip')
  await skip.click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(8)
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 15 })
  await expect(skip).toHaveText('Skip credits ⏭')
  // The MyAnimeList number is kept: the next time, AniList is not asked again.
  expect(Object.values(await page.evaluate(() => JSON.parse(localStorage.getItem('malIds') || '{}'))).map((x: any) => x.mal)).toEqual([52991])
})

test('the source\'s own markers win: AniSkip is not asked', async ({ page }) => {
  const { asked, video } = await open(page, { stamps: [{ start: 3, end: 6, name: 'Opening', type: 'Opening' }] })
  await page.waitForTimeout(1500)
  expect(asked.anilist).toEqual([])
  expect(asked.aniskip).toEqual([])
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 3.5 })
  await expect(page.locator('.player-skip')).not.toHaveAttribute('title', 'Times from AniSkip')
})

test('another anime found on AniList, or the setting off: no times from AniSkip', async ({ page }) => {
  const { asked } = await open(page, { anilist: 'Lantern Road 2' })
  await expect.poll(() => asked.anilist.length, { timeout: 8000 }).toBe(1)
  await page.waitForTimeout(1000)
  expect(asked.aniskip).toEqual([])
  await expect(page.locator('.player-skip')).toHaveCount(0)
})

test('Settings › Video: AniSkip can be turned off', async ({ page }) => {
  const { asked } = await open(page, { storage: { aniSkip: '0' } })
  await page.waitForTimeout(1500)
  expect(asked.anilist).toEqual([])
  expect(asked.aniskip).toEqual([])
  await nav(page, 'Settings')
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const box = page.getByRole('checkbox', { name: 'Anime: intro, credits and recap times from AniSkip when the source has none' })
  await expect(box).not.toBeChecked()
  await box.check()
  expect(await page.evaluate(() => localStorage.getItem('aniSkip'))).toBe('1')
})
