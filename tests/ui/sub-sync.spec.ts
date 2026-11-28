import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

// Subtitles found online put back in time by themselves: the PC reads the film's sound
// (ffmpeg, mocked here with a sound where people speak 2.5 s after the lines), the lines
// are moved, and the change can be undone. "Auto" does the same on demand.
const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
async function open(page: any) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', wyzieKey: 'KEY', subAutoOnline: '0', seriesLibrary: JSON.stringify([{ id: 'series1', name: 'Rick and Morty', sourceId: '42', sourceName: 'Mapple', url: '/series/1', episodes: 2, addedAt: Date.now() }]) } })
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', (r: any) => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    // Lines of 1 to 4 s with pauses of 0.5 to 6 s over five minutes (always the same).
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    const lines: { start: number, end: number }[] = []; let t = 3
    while (t < 290) { const d = 1 + rnd() * 3; lines.push({ start: t, end: t + d }); t += d + 0.5 + rnd() * 5.5 }
    const ts = (x: number) => new Date(x * 1000).toISOString().slice(11, 23)
    w.__lines = lines; w.__shift = 2.5; w.__sounds = []
    const vtt = 'WEBVTT\n\n' + lines.map((l, i) => `${i + 1}\n${ts(l.start)} --> ${ts(l.end)}\nLine ${i + 1}\n`).join('\n')
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Rick and Morty' }
        if (p.includes('/episodes')) return [{ name: 'S2 E3 - Auto Erotic', url: '/ep/1', episode_number: 3, season: 2 }]
        if (p.includes('/videos')) return [{ videoUrl: 'https://cdn.test/a.webm', videoTitle: 'Zeus - 720p', headers: {}, subtitleTracks: [], audioTracks: [] }]
        return []
      },
      subsSearch: async () => ({ imdb: { id: 'tt2861424', title: 'Rick and Morty', year: 2013 }, results: [{ id: 'a', url: 'https://sub.test/fr', language: 'fr', display: 'French', release: 'Rick.and.Morty.S02E03.VFF', source: 'opensubtitles', format: 'srt', encoding: 'utf-8', hi: false, downloads: 10 }] }),
      subsFetch: async () => vtt,
      subsAiReady: async () => false,
      // The film's sound: someone speaks (a tone) where the lines are, __shift seconds later;
      // with __other, the speech of another film.
      subsSound: async (o: any) => {
        w.__sounds.push({ start: o.start, dur: o.dur, src: o.src })
        const rate = 8000, n = Math.round(o.dur * rate), pcm = new Int16Array(n)
        let q = 99; const noise = () => (q = (q * 48271) % 2147483647) / 2147483647
        const said = w.__other ? lines.map((l: any, i: number) => ({ start: (l.start * 1.7 + i * 3.1) % 280, end: (l.start * 1.7 + i * 3.1) % 280 + 2 })) : lines.map((l: any) => ({ start: l.start + w.__shift, end: l.end + w.__shift }))
        for (let i = 0; i < n; i++) pcm[i] = Math.round((noise() - 0.5) * 300)
        for (const l of said) { const a = Math.max(0, Math.round((l.start - o.start) * rate)), b = Math.min(n, Math.round((l.end - o.start) * rate)); for (let i = a; i < b; i++) pcm[i] += Math.round(8000 * Math.sin(2 * Math.PI * 600 * i / rate)) }
        return new Uint8Array(pcm.buffer)
      } }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Rick and Morty' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.episodecell').first().locator('.episodecard').click()
  await expect.poll(() => page.locator('.media-player-top video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(1)
}
const starts = (page: any) => page.evaluate(() => { const v = document.querySelector('.media-player-top video') as HTMLVideoElement; const tr = [...v.textTracks].find(t => t.mode === 'showing'); return tr && tr.cues ? [...tr.cues].slice(0, 3).map((c: any) => Math.round(c.startTime * 10) / 10) : null })
const pick = async (page: any) => {
  await page.getByRole('button', { name: /^Subtitles$/ }).click()
  await page.locator('.sub-finder').getByRole('button', { name: /Rick\.and\.Morty\.S02E03\.VFF/ }).click()
}

test('subtitles found online are put in time by themselves (+2,5 s), said over the film; undo puts them back', async ({ page }) => {
  await open(page)
  const first = await page.evaluate(() => (window as any).__lines.slice(0, 3).map((l: any) => Math.round(l.start * 10) / 10))
  await pick(page)
  const note = page.locator('.sub-sync-note')
  await expect(note).toContainText('Subtitles moved by +2,5 s.', { timeout: 15_000 })
  // The PC was asked for five minutes of the local stream's sound
  expect(await page.evaluate(() => (window as any).__sounds[0])).toMatchObject({ start: 0, dur: 300, src: expect.stringMatching(/^http:\/\/127\.0\.0\.1:4567\//) })
  await expect.poll(() => starts(page)).toEqual(first.map((x: number) => Math.round((x + 2.5) * 10) / 10))
  await note.getByRole('button', { name: 'Undo' }).click()
  await expect(note).toHaveCount(0)
  await expect.poll(() => starts(page)).toEqual(first)
})

test('"Auto" on demand; no answer when unsure; the automatic option can be turned off', async ({ page }) => {
  await open(page)
  await page.evaluate(() => { (window as any).__other = true })
  await pick(page)
  // Found by itself but not sure: nothing is moved, nothing is shown over the film
  await expect.poll(() => page.evaluate(() => (window as any).__sounds.length), { timeout: 15_000 }).toBe(1)
  await page.waitForTimeout(500)
  await expect(page.locator('.sub-sync-note')).toHaveCount(0)
  await page.locator('.player-more .more-btn').click()
  await page.getByTitle('Subtitle style').click()
  const panel = page.locator('.sub-panel')
  await expect(panel.locator('.sub-sync.fail')).toHaveText('The right timing could not be found for sure: set it by hand.')
  // The real film's sound now: "Auto" finds it
  await page.evaluate(() => { (window as any).__other = false; (window as any).__shift = -1.8 })
  await panel.getByRole('button', { name: 'Auto: put the subtitles in time by themselves' }).click()
  await expect(panel.locator('.sub-sync.done')).toContainText('Subtitles moved by -1,8 s.', { timeout: 15_000 })
  await expect(panel.locator('.sub-offset b')).toHaveText('-1,8 s')
  // Turning the subtitles off and on again keeps their timing
  const first = await page.evaluate(() => (window as any).__lines.slice(0, 3).map((l: any) => Math.round(l.start * 10) / 10))
  const shifted = first.map((x: number) => Math.round((x - 1.8) * 10) / 10)
  await expect.poll(() => starts(page)).toEqual(shifted)
  const choice = page.getByRole('combobox', { name: 'Subtitles' })
  await choice.selectOption({ label: 'Off' })
  await choice.selectOption({ label: 'Français · online' })
  await expect.poll(() => starts(page)).toEqual(shifted)
  await expect(panel.locator('.sub-offset b')).toHaveText('-1,8 s')
  await panel.getByRole('button', { name: 'Undo' }).click()
  await expect(panel.locator('.sub-offset b')).toHaveText('0,0 s')
  await panel.getByLabel('Put subtitles found online in time by themselves').uncheck()
  expect(await page.evaluate(() => localStorage.getItem('subAutoSync'))).toBe('0')
})
