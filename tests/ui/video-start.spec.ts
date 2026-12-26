// Video starts (0.72): a source that is slow to answer gets a head start of a few seconds, then the
// next source looks at the same time and the first with something to play plays; how long each
// start took is shown under the player and in Settings › Video; an HLS video resumed further on
// loads from there.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
// Lanterns on Slowpoke (42), also on Quick (43).
const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Slowpoke', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now(), alternates: [{ sourceId: '43', sourceName: 'Quick', url: '/q/series/1', name: 'Lanterns' }] }

async function open(page: Page, hostersMs: Record<string, number>, storage: Record<string, string> = {}, servers: Record<string, string[]> = {}) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', autoNext: '0', seriesLibrary: JSON.stringify([SERIES]), ...storage } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => {
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || '')
    if (!m) return r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } })
    const s = Number(m[1]), e = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return r.fulfill({ status: 206, body: clip.subarray(s, e + 1), headers: { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${s}-${e}/${clip.length}`, 'Access-Control-Allow-Origin': '*' } })
  })
  await page.addInitScript(([hostersMs, servers]: [Record<string, number>, Record<string, string[]>]) => {
    const w = window as any, base = w.novelReader
    w.__asked = []
    // Every message shown about the search, even for a moment.
    w.__notices = []
    setInterval(() => { for (const el of document.querySelectorAll('.anime-toast')) { const x = (el.textContent || '').replace('×', '').trim(); if (x && !w.__notices.includes(x)) w.__notices.push(x) } }, 40)
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string, method?: string, body?: any) => {
        const sid = /\/api\/v1\/anime\/(\d+)\//.exec(p)?.[1] || ''
        w.__asked.push(sid + ' ' + (method || 'GET') + ' ' + p.split('?')[0].replace(/^\/api\/v1\/anime\/\d+/, ''))
        const pre = sid === '43' ? '/q' : ''
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: pre + '/ep/' + n, episode_number: n }))
        if (p.includes('/hosters')) {
          await new Promise(r => setTimeout(r, hostersMs[sid] ?? 0))
          return { hosters: [{ hosterUrl: 'https://host.test/' + sid, hosterName: 'Main', lazy: false, videoList: null, internalData: 'd' }], legacy: false }
        }
        if (p.includes('/hosterVideos')) return { videos: (servers[sid] || [(sid === '43' ? 'Quick' : 'Slowpoke') + ' - 720p']).map((title: string, i: number) => ({ videoUrl: 'https://cdn.test/' + sid + (i ? '-' + i : '') + '-720p.webm', videoTitle: title, headers: {}, subtitleTracks: [], audioTracks: [] })) }
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Slowpoke', lang: 'en' }, { id: '43', name: 'Quick', lang: 'en' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      } }
  }, [hostersMs, servers] as [Record<string, number>, Record<string, string[]>])
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
}
const asked = (page: Page) => page.evaluate(() => (window as any).__asked as string[])
const playingFrom = (page: Page) => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.currentSrc)

test('a source slow to answer: after a few seconds the next one looks too, and the first with a stream plays', async ({ page }) => {
  await open(page, { '42': 30000, '43': 1500 })
  const t0 = Date.now()
  await page.locator('.media-hero .primary').click()
  // Slowpoke first (the title's source); a few seconds later Quick looks at the same time, and plays.
  await expect.poll(() => playingFrom(page), { timeout: 12000 }).toContain('43-720p')
  expect(Date.now() - t0).toBeLessThan(12000)
  await expect(page.getByText('Slowpoke was slow to answer: playing from Quick.')).toBeVisible()
  expect(await page.evaluate(() => (window as any).__notices)).toEqual(['Looking for a stream on Slowpoke…', 'Slowpoke is slow to answer. Also looking on Quick…', 'Slowpoke was slow to answer: playing from Quick.Play from Slowpoke'])
  const calls = await asked(page)
  expect(calls.findIndex(c => c.startsWith('42 GET /hosters'))).toBeLessThan(calls.findIndex(c => c.startsWith('43 ')))
  // How long it took, under the player, then in Settings › Video with the source that was slow.
  await expect(page.locator('.player-trackbar .start-time')).toContainText(/Started in \d+\.\d\s?s/)
  await page.locator('.player-more .more-btn').click()
  await expect(page.locator('.player-more .start-note')).toContainText(/Started in \d+\.\d\s?s\s*Source \d+\.\d\s?s · Servers \d+\.\d\s?s · Picture \d+\.\d\s?s/)
  await page.keyboard.press('Escape')
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const block = page.locator('.video-starts')
  await expect(block).toContainText(/Your last video took \d+\.\d\s?s to start\./)
  await expect(block.locator('.vs-list li').first()).toContainText('Lanterns · Episode 1')
  await expect(block.locator('.vs-list li').first()).toContainText(/Quick · also tried: Slowpoke slow \(\d+\.\d\s?s\)/)
  await expect(block.locator('.vs-legend')).toContainText('Finding the source')
  // The next time, Quick (which worked) is tried first.
  expect(await page.evaluate(() => Object.entries(localStorage).some(([k, v]) => k.includes('series1') && v === '43'))).toBe(true)
  // And in a problem report (Settings › About).
  await page.evaluate(() => { const w = window as any; w.novelReader.reportCollect = async () => ({ app: '0.72.0' }); w.novelReader.reportCopy = async (t: string) => { w.__copied = t; return true } })
  await page.locator('.settings-tabs').getByRole('tab', { name: 'About' }).click()
  await page.locator('.report-panel').getByRole('button', { name: 'Copy the report' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__copied || '')).toContain('--- Last video starts ---')
  expect(await page.evaluate(() => (window as any).__copied)).toMatch(/Lanterns · Episode 1 · video start: [\d.]+ s \(source [\d.]+ s, servers [\d.]+ s, picture [\d.]+ s\) · Quick — also tried: Slowpoke \(slow, [\d.]+ s\)/)
})

test('a source that answers within its head start plays alone: the other source is not asked', async ({ page }) => {
  await open(page, { '42': 800, '43': 0 })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  await page.waitForTimeout(7000)
  expect((await asked(page)).filter(c => c.startsWith('43 '))).toEqual([])
  await expect(page.locator('.player-trackbar .start-time')).toBeVisible()
  expect(await playingFrom(page)).toContain('42-720p')
})

test('the list of video starts is empty at first, then can be cleared', async ({ page }) => {
  await open(page, { '42': 0 })
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  await expect(page.locator('.video-starts')).toContainText('How long your videos take to start shows here after the first one')
  await page.locator('.sidebar .nav-item', { hasText: 'Library' }).first().click()
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect(page.locator('.player-trackbar .start-time')).toBeVisible({ timeout: 8000 })
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  await expect(page.locator('.video-starts .vs-list li')).toHaveCount(1)
  await page.locator('.video-starts').getByRole('button', { name: 'Clear this list' }).click()
  await expect(page.locator('.video-starts')).toContainText('How long your videos take to start shows here after the first one')
})

test('HLS: an episode resumed further on loads from where it stopped', async ({ page }) => {
  const cors = { 'Access-Control-Allow-Origin': '*' }
  const MEDIA = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:4.0,\nhttp://127.0.0.1:4567/media/seg.ts\n#EXT-X-ENDLIST\n'
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url())
    if (u.pathname === '/api/v1/hls' || u.pathname.endsWith('.m3u8')) return r.fulfill({ status: 200, body: MEDIA, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    return r.fulfill({ status: 404, headers: cors })
  })
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', autoNext: '0', seriesLibrary: JSON.stringify([{ ...SERIES, alternates: [] }]), 'mediapos:series:series1:/ep/1': JSON.stringify({ t: 120, d: 600, at: Date.now() }) } })
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    w.__hlsForTest = (h: any) => { w.__hls = h }
    w.novelReader = { ...base, miwayomiStatus: async () => ({ online: true }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [1, 2, 3].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/videos')) return [{ videoUrl: 'https://cdn.test/master.m3u8', videoTitle: 'Zeus - auto', headers: {} }]
        return []
      } }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => page.evaluate(() => (window as any).__hls?.config?.startPosition ?? null), { timeout: 8000 }).toBe(120)
})

test('the source clearly the fastest here is tried first, and the message says why', async ({ page }) => {
  const now = Date.now()
  const speed = { slowpoke: { n: 'Slowpoke', s: [[9000, now], [11000, now], [8000, now]] }, quick: { n: 'Quick', s: [[1400, now], [1600, now]] } }
  await open(page, { '42': 0, '43': 0 }, { videoSourceSpeed: JSON.stringify(speed) })
  await page.locator('.media-hero .primary').click()
  // Both sources work: what plays is the one that was tried first.
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('43-720p')
  // (Its servers were asked for. A moment after the page opens, the title's own source is asked for
  // its servers too, to say what audio the episode has (features/episode-audio.tsx): which of the
  // two questions leaves first depends on when Start is pressed, and says nothing of what plays.)
  expect((await asked(page)).some(c => /^43 \S+ \/hosters/.test(c))).toBe(true)
  await expect(page.getByText('Playing from Quick: the fastest source here for this title.')).toBeVisible()
  // Settings › Video lists the fastest sources.
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  await expect(page.locator('.video-starts .vs-fast li').first()).toContainText(/Quick\s*\d+\.\d\s?s\s*3 starts/)
  await expect(page.locator('.video-starts .vs-fast li').nth(1)).toContainText('Slowpoke')
})

test('sleep timer: the video pauses after the time chosen, or at its end without the next episode', async ({ page }) => {
  await page.clock.install()
  await open(page, { '42': 0 }, { autoNext: '1' })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  const video = page.locator('.remote-player video')
  await page.locator('.player-more .more-btn').click()
  await page.locator('.player-more').getByLabel('Sleep timer').selectOption('15')
  await expect(page.locator('.player-more .sleep-left')).toHaveText('Pauses in 15 min')
  await expect(page.locator('.player-more')).toHaveClass(/sleeping/)
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await page.clock.fastForward('15:02')
  await expect(page.getByText('Sleep timer: the video is paused. Good night!')).toBeVisible()
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await expect(page.locator('.player-more')).not.toHaveClass(/sleeping/)
  await page.locator('.player-slept').getByRole('button', { name: 'Resume' }).click()
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
  // At the end of this video: no countdown to the next episode.
  await page.locator('.player-more .more-btn').click()
  await page.locator('.player-more').getByLabel('Sleep timer').selectOption('end')
  await expect(page.locator('.player-more .sleep-left')).toHaveText('Pauses at the end of this video, without the next episode.')
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = Math.max(0, v.duration - 0.2); return v.play() })
  await expect(page.getByText('Sleep timer: the video is paused. Good night!')).toBeVisible({ timeout: 5000 })
  await page.clock.fastForward('00:08')
  await expect(page.locator('.player-next').filter({ hasText: /Next episode in|Épisode suivant dans/ })).toHaveCount(0)
  expect(await playingFrom(page)).toContain('42-720p')
})

// The source of a title (0.77, lib/source-choice.ts): picked by hand, it plays first; Automatic takes
// the fastest only the first time, in the same language, then keeps the source that played.
const SPEED = () => { const now = Date.now(); return JSON.stringify({ slowpoke: { n: 'Slowpoke', s: [[9000, now], [11000, now]] }, quick: { n: 'Quick', s: [[1400, now], [1600, now]] } }) }
test('Source: Automatic shows the source in use; one tap plays the title\'s source again, kept as picked', async ({ page }) => {
  await open(page, { '42': 0, '43': 0 }, { videoSourceSpeed: SPEED() })
  const pick = page.locator('.source-picker select')
  await expect(pick.locator('option')).toHaveText(['Automatic (the fastest that works)', 'Slowpoke · site in English', 'Quick · site in English'])
  await expect(pick).toHaveValue('')
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('43-720p')
  await expect(pick.locator('option').first()).toHaveText('Automatic (now Quick)')
  const toast = page.locator('.anime-toast.ok', { hasText: 'Playing from Quick: the fastest source here for this title.' })
  await toast.getByRole('button', { name: 'Play from Slowpoke' }).click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  await expect(pick).toHaveValue('42')
  await expect(page.locator('.anime-toast.ok')).toHaveCount(0)
  // Back to Automatic: the fastest again (the first time), then the same one.
  await pick.selectOption('')
  await expect(page.locator('.source-picker small')).toHaveText('Automatic: the fastest source that works here, then the same one for the next episodes.')
  await page.locator('.media-episodes .episodecard').nth(1).click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('43-720p')
})

test('Source: a source picked by hand plays first even when slower, and is given time', async ({ page }) => {
  await open(page, { '42': 9000, '43': 0 }, { videoSourceSpeed: SPEED(), 'pickedSource:series1': '42' })
  await expect(page.locator('.source-picker select')).toHaveValue('42')
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 15000 }).toContain('42-720p')
  expect((await asked(page)).filter(c => c.startsWith('43 '))).toEqual([])
  await expect(page.locator('.anime-toast.ok')).toHaveCount(0)
})

test('Source: a title already played from its own source keeps it, even when another is faster', async ({ page }) => {
  await open(page, { '42': 0, '43': 0 }, { videoSourceSpeed: SPEED(), 'prefSource:series1': '' })
  await expect(page.locator('.source-picker select option').first()).toHaveText('Automatic (now Slowpoke)')
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  expect((await asked(page)).filter(c => c.startsWith('43 '))).toEqual([])
})

// The language of the audio (0.77, lib/audio-lang.ts, features/audio-lang.tsx).
test('Audio: not stated, then the language heard and the ones wanted; found in another source', async ({ page }) => {
  await open(page, { '42': 0, '43': 0 }, { 'prefSource:series1': '' })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  const chip = page.locator('.player-trackbar .audio-lang')
  await expect(chip).toHaveText('Audio: Not stated')
  await chip.click()
  const panel = page.locator('.audio-panel')
  await expect(panel.locator('.ap-how')).toHaveText('This source does not say the language of its audio. Its site is in English: the audio may be in another one.')
  await panel.locator('.ap-langs').first().getByRole('button', { name: 'Hindi' }).click()
  await expect(chip).toHaveText('Audio: Hindi')
  await expect(panel.locator('.ap-how')).toHaveText('Noted by you for this title.')
  await expect(panel).toContainText('Choose the languages you want')
  await panel.locator('.ap-langs').nth(1).getByRole('button', { name: 'English' }).click()
  await expect(chip).toHaveClass(/warn/)
  await panel.getByRole('button', { name: 'Find it in English' }).click()
  // Quick plays; Slowpoke is said to be in Hindi, here and in Source.
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('43-720p')
  await expect(page.locator('.anime-toast.ok')).toHaveText(/Slowpoke is in Hindi here: playing from Quick\./)
  await expect(page.locator('.anime-toast.ok').getByRole('button', { name: 'Play from Slowpoke' })).toHaveCount(0)
  await expect(page.locator('.source-picker select option').nth(1)).toHaveText('Slowpoke · site in English · audio in Hindi')
  await expect(chip).toHaveText('Audio: Not stated')
  // The next time, Quick first (Slowpoke last).
  await page.locator('.media-episodes .episodecard').nth(1).click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('43-720p')
  // Settings › Video › Audio language.
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const block = page.locator('.audio-langs')
  await expect(block.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
  await expect(block).toContainText('the player offers to find the video in English')
  await expect(block).toContainText('1 title noted with the language you heard.')
  await block.getByRole('button', { name: 'Forget them' }).click()
  await expect(block.locator('.audio-noted')).toHaveCount(0)
})

test('Audio: servers named in a language wanted come first; another server of the source when asked', async ({ page }) => {
  await open(page, { '42': 0 }, { 'prefSource:series1': '', audioWanted: JSON.stringify(['en']), seriesLibrary: JSON.stringify([{ ...SERIES, alternates: [] }]) }, { '42': ['Desi - Hindi - 720p', 'Desi - English - 720p'] })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-1-720p')
  await expect(page.locator('.player-trackbar .audio-lang')).toHaveText('Audio: English')
  // The Hindi server, picked by hand: said, with a way back.
  await page.locator('.player-trackbar').getByLabel('Quality').selectOption({ label: 'Desi - Hindi - 720p' })
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-720p')
  await expect(page.locator('.audio-mismatch')).toContainText('Audio in Hindi here.')
  await page.locator('.audio-mismatch').getByRole('button', { name: 'Find it in English' }).click()
  await expect.poll(() => playingFrom(page), { timeout: 8000 }).toContain('42-1-720p')
  await expect(page.getByText('Another server of this source is in English: playing it.')).toBeVisible()
})
