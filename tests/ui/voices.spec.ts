import { test, expect, Page } from '@playwright/test'
import * as zlib from 'zlib'
import * as crypto from 'crypto'
import { open, novel, fakeSpeech } from './helpers'

// The literature voices in the read-aloud panel (src/lib/voices/), with a stand-in for the native
// engine (window.__nrVoiceEngine: it "downloads" the model and makes a short tone per piece) and
// small stand-ins for the page's files (served here, checked by SHA-256 as the real ones are; the
// sizes shown are then the model's alone, 92 MB, instead of 100).
const fx = require('../unit/fixtures/g2p.json')
const zst = (b: Buffer) => zlib.zstdCompressSync(b)
const standIns: Record<string, Buffer> = {
  styles: zst(Buffer.alloc(10 * 510 * 256 * 2)),
  us: zst(Buffer.from(JSON.stringify(fx.us))),
  gb: zst(Buffer.from(JSON.stringify(fx.gb))),
  fallback: zst(Buffer.alloc(834890 * 4)),
}
const MODEL = 92361271
const files = Object.fromEntries(Object.entries(standIns).map(([k, b]) => [k, { name: k + '.zst', size: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex') }]))
files.model = { name: 'kokoro.onnx', size: MODEL, sha256: '0'.repeat(64) }

async function withVoices(page: Page, opts: { failInstall?: boolean, noEngine?: boolean, slowFirst?: number } = {}) {
  await page.route('https://voices.test/**', r => { const name = r.request().url().split('/').pop()!.replace(/\.zst$/, ''); const b = standIns[name]; return b ? r.fulfill({ status: 200, body: b }) : r.fulfill({ status: 404 }) })
  await page.addInitScript(({ files, failInstall, noEngine, slowFirst }) => {
    const w = window as any
    w.__nrVoiceFiles = files; w.__nrVoiceBase = 'https://voices.test/'
    w.__synth = []; let ready = false
    w.__nrVoiceEngine = {
      model: async () => (noEngine ? { ready: false, engine: false } : { ready }),
      install: async (file: any, onBytes: (n: number) => void) => { for (let i = 1; i <= 4; i++) { await new Promise(r => setTimeout(r, 120)); onBytes(file.size * i / 4) } if (failInstall) throw new Error('HTTP 404'); ready = true },
      // About 0.25 s of a quiet tone per piece: the reading moves on quickly.
      synth: async (ids: number[], style: Float32Array, speed: number) => { w.__synth.push({ n: ids.length, speed, style: style.length }); await new Promise(r => setTimeout(r, w.__synth.length === 1 && slowFirst || 20)); const a = new Float32Array(Math.round(0.25 * 24000)); for (let i = 0; i < a.length; i++) a[i] = Math.sin(i / 9) * 0.3; return a },
      remove: async () => { ready = false },
      release: () => {},
    }
  }, { files, failInstall: !!opts.failInstall, noEngine: !!opts.noEngine, slowFirst: opts.slowFirst || 0 })
}
const reader = async (page: Page, storage: Record<string, string> = {}) => {
  await fakeSpeech(page)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage })
  await page.locator('.libcard .primary').click()
  await page.locator('.tts-toggle').click()
}
const voice = (page: Page) => page.locator('.tts-opts select').nth(1)

test('the literature voices: listed first, downloaded once, then they read the chapter (the next paragraph made ahead)', async ({ page }) => {
  await withVoices(page)
  await reader(page)
  const group = voice(page).locator('optgroup').first()
  await expect(group).toHaveAttribute('label', 'Literature voices (English)')
  await expect(group.locator('option')).toHaveCount(10)
  await expect(group.locator('option').first()).toHaveText('Heart · American woman')
  await expect(group.locator('option').nth(7)).toHaveText('George · British man')
  // The device's own voices stay there, after them.
  await expect(voice(page).locator('optgroup').nth(1)).toHaveAttribute('label', 'Voices of this device')
  await voice(page).selectOption('kokoro:af_heart')
  // Not downloaded yet: what they are, their size, one button.
  await expect(page.locator('.tts-lit')).toContainText('These voices read English like an audiobook, made on this device. They are downloaded once: about 92 MB.')
  await page.locator('.tts-play').click()
  await expect(page.locator('.tts-err')).toHaveText('Download the literature voices first, or choose another voice.')
  await page.getByRole('button', { name: 'Download the voices' }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await expect(page.locator('.tts-lit')).toContainText('English voices made on this device, for books in English (92 MB).', { timeout: 10_000 })
  expect(await page.evaluate(() => localStorage.getItem('voicesReady'))).toBe('1')
  // They read: the paragraphs go by, each made by the engine with Heart's style, the next one ahead.
  await page.locator('.tts-play').click()
  await expect(page.locator('.tts-play')).toHaveAttribute('aria-label', 'Pause')
  await expect(page.locator('.readercontent .tts-current')).toHaveCount(1)
  await expect(page.locator('.tts-pos')).toHaveText(/Paragraph [3-9] of/, { timeout: 15_000 })
  const made = await page.evaluate(() => (window as any).__synth)
  expect(made.length).toBeGreaterThanOrEqual(3)
  expect(made.every((m: any) => m.style === 256 && m.speed === 1 && m.n > 0 && m.n <= 300)).toBe(true)
  // Faster: the voice is made at that speed.
  await page.locator('.tts-opts select').first().selectOption('1.5')
  await expect.poll(() => page.evaluate(() => (window as any).__synth.at(-1).speed)).toBe(1.5)
  // Paused: nothing more is made or read.
  await page.locator('.tts-play').click()
  await expect(page.locator('.tts-play')).toHaveAttribute('aria-label', 'Read aloud')
  const at = await page.locator('.tts-pos').innerText()
  await page.waitForTimeout(800)
  await expect(page.locator('.tts-pos')).toHaveText(at)
  // Heard before choosing; and removed (the download comes back).
  await page.getByRole('button', { name: 'Listen', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__synth.length)).toBeGreaterThan(made.length)
  await page.locator('.tts-lit').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('button', { name: 'Download the voices' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('voicesReady'))).toBe(null)
})

test('a literature voice that cannot be downloaded says so, and can be tried again; without the engine they are not offered', async ({ page }) => {
  await withVoices(page, { failInstall: true })
  await reader(page)
  await voice(page).selectOption('kokoro:bm_fable')
  await page.getByRole('button', { name: 'Download the voices' }).click()
  await expect(page.locator('.tts-lit')).toContainText('The voices could not be downloaded: HTTP 404', { timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  // The device's voices still read.
  await voice(page).selectOption('zira')
  await page.locator('.tts-play').click()
  await expect.poll(() => page.evaluate(() => (window as any).__spoken.length)).toBeGreaterThan(0)
})

test('without the voice engine (a system without it), the literature voices are not in the list', async ({ page }) => {
  await reader(page)
  await expect(voice(page).locator('optgroup')).toHaveCount(1)
  await expect(voice(page).locator('optgroup')).toHaveAttribute('label', 'Voices of this device')
})

test('a phone whose processor the engine does not run on (32-bit) is not offered the voices, even one chosen before', async ({ page }) => {
  await withVoices(page, { noEngine: true })
  await reader(page, { ttsPrefs: JSON.stringify({ voice: 'kokoro:bm_george' }) })
  await expect(voice(page).locator('optgroup')).toHaveCount(1)
  await expect(page.locator('.tts-lit')).toHaveCount(0)
  await expect(page.locator('.tts-get')).toHaveCount(0)
  // The device's voice reads instead.
  await page.locator('.tts-play').click()
  await expect.poll(() => page.evaluate(() => (window as any).__spoken.length)).toBeGreaterThan(0)
  expect(await page.evaluate(() => (window as any).__synth.length)).toBe(0)
})

test('the first time a literature voice reads, it says it is being prepared, until it speaks', async ({ page }) => {
  await withVoices(page, { slowFirst: 2500 })
  await reader(page, { ttsPrefs: JSON.stringify({ voice: 'kokoro:bm_george' }) })
  await page.locator('.tts-get').click()
  await expect(page.locator('.tts-lit .linkbtn')).toBeVisible()
  await page.locator('.tts-play').click()
  await expect(page.locator('.tts-prep')).toHaveText('Preparing the voice…')
  await expect(page.locator('.tts-play')).toHaveClass(/busy/) // (a ring turns around it: also on the folded bar)
  await expect(page.locator('.tts-prep')).toHaveCount(0, { timeout: 8000 })
  await expect(page.locator('.tts-play')).not.toHaveClass(/busy/)
  // Then the next paragraphs, made ahead, start without it.
  await expect.poll(() => page.evaluate(() => (window as any).__synth.length), { timeout: 8000 }).toBeGreaterThan(3)
  await expect(page.locator('.tts-prep')).toHaveCount(0)
  await page.locator('.tts-play').click()
})
