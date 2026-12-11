// The audio language listener (0.79): an AI on the device that hears the language of the servers
// that say nothing. Here with a stand-in for the engine (the real one: listen-real.spec.ts) and small
// stand-ins for its files; the sound is the real thing: the stream's segments are read and decoded
// by the page, and the engine gets 16 kHz mono speech-length audio.
//  - On a title's page: "not stated (1 server)" offers to find out by listening; once downloaded,
//    the server is heard, and the line says its language.
//  - In the player: the "Audio" panel offers it too; once there, the server playing is heard after
//    it has played a little, and the chip says the language and how it is known.
//  - Settings › Video: download, ready, remove.
import { test, expect, type Page } from '@playwright/test'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { setup } from './helpers'

const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Castle', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }
const AUDIO = path.join(__dirname, '..', 'unit', 'fixtures', 'audio')
const FILES = 'https://github.com/madaratn/NovelReader-Windows/releases/download/listen-model/'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range' }

// The engine's stand-in answers [lang]; the files' stand-ins are checked like the real ones.
async function fakeListener(page: Page, lang = 'hi') {
  const files: Record<string, Buffer> = { wasm: Buffer.from('engine stand-in'), encoder: Buffer.from('encoder stand-in'), weights: Buffer.from('weights stand-in'), lid: Buffer.from('language step stand-in') }
  const list = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, { name: k + '.zst', size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }]))
  const asked: string[] = []
  await page.route(FILES + '**', r => {
    const k = path.basename(new URL(r.request().url()).pathname).replace(/\.zst$/, ''); asked.push(k)
    return files[k] ? r.fulfill({ headers: { ...cors, 'Content-Type': 'application/octet-stream' }, body: files[k] }) : r.fulfill({ status: 404, headers: cors, body: '' })
  })
  await page.addInitScript(({ list, lang }) => {
    const w = window as any
    w.__nrListenFiles = list
    w.__heard = []
    w.__nrListenEngine = () => {
      const port: any = { onmessage: null, terminate() {}, postMessage(m: any) {
        setTimeout(() => {
          if (m.type === 'init') return port.onmessage?.({ data: { id: m.id, ok: true } })
          const p: Float32Array = m.pcm; let s = 0
          for (let i = 0; i < p.length; i++) s += p[i] * p[i]
          w.__heard.push({ seconds: p.length / 16000, rms: Math.sqrt(s / p.length) })
          port.onmessage?.({ data: { id: m.id, ok: true, langs: [{ lang, p: 0.93 }, { lang: lang === 'en' ? 'fr' : 'en', p: 0.04 }], noSpeech: 0.02 } })
        }, 30)
      } }
      return port
    }
  }, { list, lang })
  return asked
}

// HexaWatch-like servers: bravo says Hindi in its first segment; charlie says nothing (six segments
// of one second, AAC in MPEG-TS, no language written). Or Castle-like files ([files]: MP4, 4 s of
// AAC, read by ranges).
// (The listener's stand-ins are set up before the page loads: [lang], the language its engine says.)
async function open(page: Page, hosters: string[], lang: string, files?: string[]) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', autoNext: '0', seriesLibrary: JSON.stringify([SERIES]) } })
  const asked = await fakeListener(page, lang)
  const read: string[] = []
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url()), src = u.searchParams.get('url') || ''
    read.push(u.pathname + (src ? ' ' + src : ''))
    const m3u8 = (body: string) => r.fulfill({ status: 200, body, headers: { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl' } })
    if (src.endsWith('/bravo/master.m3u8')) return m3u8('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:1,\nhttp://127.0.0.1:4567/media/bravo.ts\n#EXT-X-ENDLIST\n')
    if (src.endsWith('/charlie/master.m3u8')) return m3u8('#EXTM3U\n#EXT-X-TARGETDURATION:1\n' + Array.from({ length: 6 }, (_x, i) => `#EXTINF:1,\nhttp://127.0.0.1:4567/media/charlie-${i}.ts\n`).join('') + '#EXT-X-ENDLIST\n')
    if (u.pathname === '/media/bravo.ts') return r.fulfill({ status: 200, body: fs.readFileSync(path.join(AUDIO, 'hin.ts')), headers: { ...cors, 'Content-Type': 'video/mp2t' } })
    if (u.pathname.startsWith('/media/charlie-')) return r.fulfill({ status: 200, body: fs.readFileSync(path.join(AUDIO, 'nolang.ts')), headers: { ...cors, 'Content-Type': 'video/mp2t' } })
    if (u.pathname === '/api/v1/proxy' && /\.mp4$/.test(src)) {
      const buf = fs.readFileSync(path.join(AUDIO, 'tone4.mp4')), m = /bytes=(\d+)-(\d*)/.exec(r.request().headers()['range'] || ''), head = { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes' }
      if (!m) return r.fulfill({ status: 200, body: buf, headers: head })
      const from = +m[1], to = Math.min(m[2] ? +m[2] : buf.length - 1, buf.length - 1)
      return r.fulfill({ status: 206, body: buf.subarray(from, to + 1), headers: { ...head, 'Content-Range': `bytes ${from}-${to}/${buf.length}` } })
    }
    return r.fulfill({ status: 404, headers: cors })
  })
  await page.addInitScript(([hosters, files]: [string[], string[] | undefined]) => {
    const w = window as any, base = w.novelReader
    w.__hlsForTest = (h: any) => { w.__hls = h }
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string, _method?: string, body?: any) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        if (p.includes('/hosters')) return files ? { hosters: [], legacy: true } : { hosters: hosters.map(name => ({ hosterUrl: 'https://hexa.test/' + name, hosterName: name, lazy: false, videoList: null, internalData: name })), legacy: false }
        if (p.includes('/videos')) return (files || []).map(title => ({ videoUrl: 'https://cdn.test/' + title.replace(/\W+/g, '-') + '.mp4', videoTitle: title, headers: {}, subtitleTracks: [], audioTracks: [] }))
        if (p.includes('/hosterVideos')) return { videos: [{ videoUrl: 'https://cdn.test/' + body.name + '/master.m3u8', videoTitle: '1080p (1920x1080)', headers: {}, subtitleTracks: [], audioTracks: [] }] }
        if (p.includes('/sources')) return { anime: [{ id: '42', name: 'Castle', lang: 'all' }] }
        if (p.includes('/search')) return { animes: [] }
        return []
      } }
  }, [hosters, files] as [string[], string[] | undefined])
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  return { read, asked }
}
const line = (page: Page) => page.locator('.episode-audio')
const chip = (page: Page) => page.locator('.player-trackbar .audio-lang')

test('a title’s page: a server that says nothing is heard once the listener is downloaded', async ({ page }) => {
  const { read, asked } = await open(page, ['bravo', 'charlie'], 'hi')
  await expect(line(page)).toContainText('Episode 1 · audio: Hindi (1 server), not stated (1 server)', { timeout: 10_000 })
  // Nothing downloaded and nothing heard until asked.
  expect(asked).toEqual([])
  await line(page).getByRole('button', { name: 'Find out by listening' }).click()
  const offer = line(page).locator('.listen-offer')
  await expect(offer).toContainText('An AI on this device listens to a few seconds of each server that says nothing of its audio')
  await offer.getByRole('button', { name: 'Download (1 MB)' }).click()
  // Downloaded, checked, kept; then charlie is heard: its segments read and decoded (about 3 s of
  // sound here: four one-second segments), and the line says Hindi for both servers.
  await expect(line(page)).toContainText('Episode 1 · audio: Hindi (2 servers)', { timeout: 15_000 })
  await expect(line(page)).not.toContainText('not stated')
  await expect(line(page).getByRole('button', { name: 'Find out by listening' })).toHaveCount(0)
  expect(asked.sort()).toEqual(['encoder', 'lid', 'wasm', 'weights'])
  const heard = await page.evaluate(() => (window as any).__heard)
  expect(heard).toHaveLength(1)
  expect(heard[0].seconds).toBeGreaterThan(2.5)
  expect(heard[0].rms).toBeGreaterThan(0.01)
  expect(read.filter(x => x.startsWith('/media/charlie-')).length).toBe(1 + 4) // (the first segment for the probe, then four)
  // Kept: the next visit knows it without listening again.
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('audioHeard') || '{}'))
  expect(kept['42']).toBeTruthy()
  expect(JSON.stringify(kept['42'])).toContain('"charlie":["hi",93,')
})

test('the player: the Audio panel offers the listener; then the server playing is heard and the chip says it', async ({ page }) => {
  await open(page, ['charlie'], 'en')
  await expect(line(page)).toContainText('Episode 1 · audio: not stated (1 server)', { timeout: 10_000 })
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => page.evaluate(() => String((window as any).__hls?.url || '')), { timeout: 10_000 }).toContain('charlie')
  await expect(chip(page)).toHaveText('Audio: Not stated')
  await chip(page).click()
  const panel = page.locator('.audio-panel')
  await panel.locator('.listen-offer').getByRole('button', { name: 'Download (1 MB)' }).click()
  await expect(panel.locator('.listen-offer')).toHaveCount(0)
  // After it has played a little (8 s), the server is heard.
  await expect(chip(page)).toHaveText('Audio: English', { timeout: 20_000 })
  await expect(panel.locator('.ap-how')).toHaveText('Recognized by listening (an AI on this device, 93 % sure).')
})

test('a file (MP4) is heard when it plays: its sound read by ranges at the start of the track', async ({ page }) => {
  await open(page, [], 'ja', ['Server 1'])
  await expect(line(page)).toContainText('Episode 1 · audio: not stated (1 server)', { timeout: 10_000 })
  // (Before Play, files are not read: nothing to offer here.)
  await expect(line(page).getByRole('button', { name: 'Find out by listening' })).toHaveCount(0)
  await page.locator('.media-hero .primary').click()
  await expect(chip(page)).toHaveText('Audio: Not stated', { timeout: 10_000 })
  await chip(page).click()
  await page.locator('.audio-panel .listen-offer').getByRole('button', { name: 'Download (1 MB)' }).click()
  await expect(chip(page)).toHaveText('Audio: Japanese', { timeout: 20_000 })
  const heard = await page.evaluate(() => (window as any).__heard)
  expect(heard).toHaveLength(1)
  expect(heard[0].seconds).toBeGreaterThan(3.5)
  expect(heard[0].rms).toBeGreaterThan(0.05)
})

test('Settings › Video: download the listener, then remove it', async ({ page }) => {
  await setup(page)
  await fakeListener(page)
  await page.goto('/')
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const block = page.locator('.listen-settings')
  await expect(block).toContainText('Recognize the language by listening')
  await expect(block).toContainText('Not downloaded.')
  await block.getByRole('button', { name: 'Download (1 MB)' }).click()
  await expect(block).toContainText('Ready: 1 MB on this device.')
  expect(await page.evaluate(() => localStorage.getItem('listenReady'))).toBe('1')
  await block.getByRole('button', { name: 'Remove' }).click()
  await expect(block).toContainText('Not downloaded.')
  expect(await page.evaluate(() => localStorage.getItem('listenReady'))).toBe(null)
})
