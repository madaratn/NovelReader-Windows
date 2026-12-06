// Music on the phone (src/lib/music.ts): a station composed in the app, its controls in the
// notification and on the lock screen (MediaPlugin.java), how it asks to go on with the screen off
// (background: MediaPlugin.PlaybackService), and how it shares the controls with a video.
import fs from 'fs'
import path from 'path'
import { test, expect, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'
import { mockMusicSources } from '../music-online-mock'

const NOTES = (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || ''
const last = (page: Page) => page.evaluate(() => { const l = (window as any).__native.media; return l[l.length - 1] || null })
const session = (page: Page) => page.evaluate(() => (navigator as any).mediaSession?.metadata?.title || '')
const fire = (page: Page, action: string) => page.evaluate(a => (window as any).__native.fire('media:action', { action: a }), action)

test('Android: a station plays with its controls on the lock screen, and hands them to a video and back', async ({ page }) => {
  test.setTimeout(90_000)
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const p = new URL(r.request().url()).pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/' + n, episode_number: n })))
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [] }])
    return json([])
  })
  await quietCatalogues(page)
  await page.route('https://graphql.anilist.co/**', r => r.fulfill({ contentType: 'application/json', body: '{"data":{}}' }))
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, body: '{}' }))
  await page.addInitScript((notes) => {
    const w = window as any
    w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en')
      localStorage.setItem('mode', 'music'); localStorage.setItem('lastPage:music', 'music')
      localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: 'https://img.test/l.jpg', episodes: 3, addedAt: Date.now() }]))
      sessionStorage.setItem('__seeded', '1')
    }
    const listeners: Record<string, any[]> = {}
    const on = (name: string, f: any) => { (listeners[name] = listeners[name] || []).push(f); return Promise.resolve({ remove: () => { listeners[name] = (listeners[name] || []).filter(x => x !== f) } }) }
    w.__native = { media: [] as any[], cleared: 0, fire: (name: string, e: any) => (listeners[name] || []).slice().forEach(f => f(e)) }
    w.Capacitor.Plugins = { Media: { update: async (o: any) => { w.__native.media.push(o) }, clear: async () => { w.__native.cleared++ }, addListener: (n: string, f: any) => on('media:' + n, f) } }
  }, NOTES)
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/')
  const bar = page.locator('.mu-bar-phone'), title = bar.locator('.mu-mini-text b')
  // A station, composed in the app (its worker, under the Android page's rules).
  await expect(page.locator('.mu-note')).toHaveText('The music keeps playing with the screen off. Its controls are in the notifications; a video that starts pauses it.')
  const station = (await page.locator('.mu-st').first().locator('b').innerText()).trim()
  await page.locator('.mu-st').first().click()
  await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 30_000 })
  const piece = (await title.innerText()).trim()
  await expect.poll(() => last(page)).toMatchObject({ title: piece, artist: station, playing: true, hasNext: true, background: true })
  // Its cover goes once, as a picture made on the phone (the next updates leave it out).
  expect(await page.evaluate(() => (window as any).__native.media.filter((x: any) => 'art' in x).map((x: any) => String(x.art).slice(0, 11)))).toEqual(['data:image/'])
  // The lock screen pauses it and plays it again; Pause twice stays paused, Play twice keeps playing
  // (a call, another app, or headphones unplugged send Pause too).
  const play = bar.getByRole('button', { name: 'Play', exact: true }), pause = bar.getByRole('button', { name: 'Pause', exact: true })
  await fire(page, 'pause')
  await expect(play).toBeVisible()
  await expect.poll(() => last(page)).toMatchObject({ title: piece, playing: false, background: true })
  await fire(page, 'pause'); await page.waitForTimeout(400)
  await expect(play).toBeVisible()
  await fire(page, 'play')
  await expect(pause).toBeVisible()
  await fire(page, 'play'); await page.waitForTimeout(400)
  await expect(pause).toBeVisible()
  await expect.poll(() => last(page)).toMatchObject({ title: piece, playing: true, background: true })
  // A series starts with its sound: the music pauses, the lock screen shows the episode and drives it.
  await page.locator('.m-top').getByRole('tab', { name: 'Series' }).click()
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  const video = page.locator('.remote-player video')
  await video.evaluate((v: HTMLVideoElement) => { v.muted = false; return v.play().catch(() => {}) })
  await expect(page.locator('.mu-toast')).toHaveText('Music paused: a video started.')
  await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect.poll(() => last(page)).toMatchObject({ title: 'Lanterns', artist: 'Season 1 · Episode 1' })
  expect((await last(page)).background).toBeUndefined() // a video does not keep the app awake
  expect(await page.evaluate(() => (window as any).__native.cleared)).toBeGreaterThan(0) // the music let go first
  await expect.poll(() => session(page)).toBe('Lanterns') // the browser's media keys too
  await fire(page, 'next')
  await expect.poll(() => last(page).then(x => x?.artist)).toBe('Season 1 · Episode 2')
  await expect(title).toHaveText(piece) // the music did not move
  await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  // The music again, from its bar: the lock screen is the music's; the video is left alone.
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play().catch(() => {}) })
  await bar.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  await expect.poll(() => last(page)).toMatchObject({ title: piece, artist: station, playing: true })
  await expect.poll(() => session(page)).toBe(piece)
  await fire(page, 'pause')
  await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
  expect(errors).toEqual([])
})

// Music › Discover on the phone: the online audio is played from its own address (no relay as on the
// PC), the lock screen says the radio is live (no length, no seeking), and the track of an artist has
// its length again.
test.describe('Discover', () => {
  test.use({ timezoneId: 'Africa/Tunis' })
  test('Android: a radio plays from its address, live on the lock screen; then an Audius track', async ({ page }) => {
    test.setTimeout(60_000)
    await mockMusicSources(page)
    await page.addInitScript((notes) => {
      const w = window as any
      w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
      if (!sessionStorage.getItem('__seeded')) {
        localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en')
        localStorage.setItem('mode', 'music'); localStorage.setItem('lastPage:music', 'musicDiscover')
        sessionStorage.setItem('__seeded', '1')
      }
      const listeners: Record<string, any[]> = {}
      const on = (name: string, f: any) => { (listeners[name] = listeners[name] || []).push(f); return Promise.resolve({ remove: () => { listeners[name] = (listeners[name] || []).filter(x => x !== f) } }) }
      w.__native = { media: [] as any[], cleared: 0, fire: (name: string, e: any) => (listeners[name] || []).slice().forEach(f => f(e)) }
      w.Capacitor.Plugins = { Media: { update: async (o: any) => { w.__native.media.push(o) }, clear: async () => { w.__native.cleared++ }, addListener: (n: string, f: any) => on('media:' + n, f) } }
    }, NOTES)
    const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
    const audio: string[] = []; page.on('request', r => { if (/^https:\/\/(radio\.test|api\.audius\.co\/v1\/tracks\/[^/]+\/stream|archive\.org\/download)\b|\/__media/.test(r.url())) audio.push(r.url()) })
    await page.goto('/')
    const bar = page.locator('.mu-bar-phone')
    const row = (t: string) => page.locator('.mu-page .mu-row').filter({ has: page.locator('.mu-t', { hasText: t }) })
    await row('Radio Alpha').locator('.mu-row-main').click()
    await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(bar.locator('.mu-mini-text small')).toHaveText('Live · Tunisia')
    // Its address of the moment, straight from the phone.
    expect(audio).toContain('https://radio.test/now-00000000-0000-4000-8000-000000000001.mp3')
    expect(audio.filter(u => u.includes('/__media'))).toEqual([])
    await expect.poll(() => last(page)).toMatchObject({ title: 'Radio Alpha', artist: 'Tunisia', playing: true, duration: 0, position: 0, background: true })
    // Its logo goes to the lock screen as its address (the phone downloads it).
    expect(await page.evaluate(() => (window as any).__native.media.filter((x: any) => 'art' in x).map((x: any) => x.art))).toEqual(['https://art.music.test/alpha.png'])
    // The lock screen cannot move in a live radio.
    await page.waitForTimeout(1200)
    await fire(page, 'seek')
    await page.evaluate(() => (window as any).__native.fire('media:action', { action: 'seek', position: 90 }))
    await page.waitForTimeout(600)
    await bar.locator('.mu-mini-open').click()
    await expect(page.locator('.mu-times-live')).toHaveText(/^Listening for 0:0\d$/)
    await page.getByRole('button', { name: 'Close the player' }).click()
    // An Audius track: its length is known again.
    await page.getByRole('tab', { name: 'Audius' }).click()
    await row('Night Drive').locator('.mu-row-main').click()
    await expect(bar.locator('.mu-mini-text small')).toHaveText('Some Artist')
    await expect(bar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20_000 })
    expect(audio).toContain('https://api.audius.co/v1/tracks/D7KyD/stream?app_name=NovelReader')
    await expect.poll(async () => (await last(page))?.duration || 0).toBeGreaterThan(0)
    await expect.poll(() => last(page)).toMatchObject({ title: 'Night Drive', artist: 'Some Artist', playing: true })
    expect(errors).toEqual([])
  })
})
