// Servers that fail: another one by itself, but each only once and 3 changes at most, never away
// from a server picked by hand; a slow connection is waited for in a lighter quality instead.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup, nav } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }

async function open(page: Page, servers: string[], storage: Record<string, string> = {}) {
  const asked: string[] = []
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([SERIES]), autoNext: '0', ...storage } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => {
    const url = decodeURIComponent(new URL(r.request().url()).searchParams.get('url') || '')
    asked.push(url)
    // A "bad" server answers with a web page instead of a video.
    if (/bad/.test(url)) return r.fulfill({ status: 200, body: '<html><body>Not a video</body></html>', headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' } })
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || '')
    if (!m) return r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
    const s = Number(m[1]), e = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return r.fulfill({ status: 206, body: clip.subarray(s, e + 1), headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${clip.length}`, 'Access-Control-Allow-Origin': '*' } })
  })
  await page.addInitScript((servers: string[]) => {
    const w = window as any, base = w.novelReader
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) return servers.map(x => ({ videoUrl: 'https://cdn.test/' + x + '.webm', videoTitle: x, headers: {}, subtitleTracks: [], audioTracks: [] }))
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      } }
  }, servers)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  return asked
}
const tried = (asked: string[]) => [...new Set(asked.map(u => /cdn\.test\/([^.]+)\./.exec(u)?.[1]).filter(Boolean))]

test('servers that fail: 3 changes by themselves at most, each server once, then a word on what to do', async ({ page }) => {
  const asked = await open(page, ['bad-1', 'bad-2', 'bad-3', 'bad-4', 'bad-5', 'bad-6'])
  await expect(page.locator('.player-error')).toContainText('This server does not play right now. Pick another one in the list of servers, or try again.', { timeout: 15000 })
  expect(tried(asked)).toEqual(['bad-1', 'bad-2', 'bad-3', 'bad-4'])
  await page.waitForTimeout(2500)
  expect(tried(asked)).toEqual(['bad-1', 'bad-2', 'bad-3', 'bad-4'])
})

test('a server picked by hand is not left by itself when it fails', async ({ page }) => {
  const asked = await open(page, ['good', 'bad-1', 'bad-2'])
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 2), { timeout: 15000 }).toBe(true)
  await page.locator('.remote-player').getByRole('combobox', { name: 'Quality' }).selectOption({ label: 'bad-1' })
  await expect(page.locator('.player-error')).toContainText('This server does not play right now.', { timeout: 15000 })
  await page.waitForTimeout(1500)
  expect(tried(asked)).toEqual(['good', 'bad-1'])
})

test('a slow connection (the video still arrives): a lighter quality and patience, not another server', async ({ page }) => {
  await page.clock.install()
  const asked = await open(page, ['slow', 'other'])
  const video = page.locator('.remote-player video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 2), { timeout: 15000 }).toBe(true)
  // Playing, but the time stands still while the buffer keeps growing (data arrives, slowly).
  await video.evaluate((v: HTMLVideoElement) => {
    const w = window as any; w.__grow = 30
    Object.defineProperty(v, 'paused', { get: () => false, configurable: true })
    Object.defineProperty(v, 'currentTime', { get: () => 12, set: () => {}, configurable: true })
    Object.defineProperty(v, 'readyState', { get: () => 2, configurable: true })
    Object.defineProperty(v, 'buffered', { get: () => ({ length: 1, start: () => 0, end: () => w.__grow }), configurable: true })
  })
  const tick = async (s: number) => { for (let i = 0; i < s; i += 2) { await page.evaluate(() => { (window as any).__grow += 0.5 }); await page.clock.runFor(2000) } }
  await tick(24)
  await expect(page.locator('.player-slow')).toContainText('Slow connection: the video is still loading')
  await tick(40)
  expect(tried(asked)).toEqual(['slow'])
  // Nothing arrives any more: now it is the server, and another one is tried.
  await page.clock.runFor(26000)
  await expect.poll(() => tried(asked)).toEqual(['slow', 'other'])
})

test('the preferred quality (Settings › Video) decides which server plays first', async ({ page }) => {
  const servers = ['zeus-480p', 'zeus-720p', 'zeus-1080p']
  const first = async (storage: Record<string, string>) => { const p = await page.context().newPage(); const asked = await open(p, servers, storage); await expect.poll(() => tried(asked).length).toBeGreaterThan(0); const f = tried(asked)[0]; await p.close(); return f }
  expect(await first({})).toBe('zeus-720p')
  expect(await first({ videoQuality: '1080' })).toBe('zeus-1080p')
  expect(await first({ videoQuality: '480' })).toBe('zeus-480p')
  await setup(page, { library: [] })
  await page.goto('/')
  await nav(page, 'Settings')
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const pick = page.getByRole('combobox', { name: 'Preferred quality' })
  await expect(pick).toHaveValue('auto')
  await pick.selectOption('1080')
  expect(await page.evaluate(() => localStorage.getItem('videoQuality'))).toBe('1080')
})
