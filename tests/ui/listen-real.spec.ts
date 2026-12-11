// The real audio language listener: Whisper tiny's encoder in onnxruntime-web (WebAssembly, in its
// worker), then its language step, with the files of this repo's "listen-model" release (about
// 26 MB), downloaded from Settings › Video. Speech in several languages: sherpa-onnx's language
// identification recordings (a few seconds each), decoded by the page as the app decodes streams.
// Runs where the network is open: in CI (NR_REAL_LISTENER=1, ui-tests.yml), or with folders
// (NR_LISTEN_FILES: the release's files; NR_LISTEN_WAVS: the recordings).
// A download that fails is reported as skipped (the network); anything else fails.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { open } from './helpers'

const FILES = 'https://github.com/madaratn/NovelReader-Windows/releases/download/listen-model/'
const WAVS = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/spoken-language-identification-test-wavs.tar.bz2'
const SPEECH: Record<string, string> = { hi: 'hi-hindi.wav', en: 'en-english.wav', ja: 'ja-japanese.wav', fr: 'fr-french.wav', ar: 'ar-arabic.wav', es: 'es-spanish.wav' }

// The release's files, from a folder or downloaded by the test runner and handed to the page with the
// CORS header GitHub does not send (the PC app downloads them in its main process, the phone app
// through its native requests).
async function realFiles(page: Page) {
  await page.unroute(FILES + '**')
  const dir = process.env.NR_LISTEN_FILES
  await page.route(FILES + '**', async r => {
    const name = path.basename(r.request().url().slice(FILES.length))
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' }
    if (dir) { const file = path.join(dir, name); return fs.existsSync(file) ? r.fulfill({ headers, body: fs.readFileSync(file) }) : r.fulfill({ status: 404, headers, body: '' }) }
    const res = await r.fetch({ maxRedirects: 5 })
    return r.fulfill({ status: res.status(), headers, body: await res.body() })
  })
}
async function recordings(): Promise<string> {
  if (process.env.NR_LISTEN_WAVS) return process.env.NR_LISTEN_WAVS
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-wavs-')), tar = path.join(dir, 'w.tar.bz2')
  const res = await fetch(WAVS)
  if (!res.ok) throw new Error('recordings: HTTP ' + res.status)
  fs.writeFileSync(tar, Buffer.from(await res.arrayBuffer()))
  execFileSync('tar', ['xjf', tar, '-C', dir])
  return path.join(dir, 'spoken-language-identification-test-wavs')
}

test.skip(!process.env.NR_REAL_LISTENER && !process.env.NR_LISTEN_FILES, 'needs the network (CI) or NR_LISTEN_FILES')

test('the real listener, downloaded from Settings, recognizes speech in six languages on the device', async ({ page }) => {
  test.setTimeout(300_000)
  let wavDir = ''
  try { wavDir = await recordings() } catch (e) { test.skip(true, 'the recordings could not be downloaded: ' + e) }
  await open(page, {})
  await realFiles(page)
  page.on('console', m => { if (/listen|onnx|wasm|worker/i.test(m.text())) console.log('[page]', m.text().slice(0, 300)) })
  page.on('pageerror', e => console.log('[page error]', String(e).slice(0, 300)))
  await page.locator('.sidebar .nav-item.subtle').last().click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Video' }).click()
  const block = page.locator('.listen-settings')
  await expect(block).toContainText('Recognize the language by listening')
  await block.getByRole('button', { name: /^Download \(\d+ MB\)$/ }).click()
  await expect(block.getByText(/^Ready: \d+ MB on this device\.$/).or(block.locator('.listen-error'))).toBeVisible({ timeout: 200_000 })
  if (await block.locator('.listen-error').count()) {
    const text = await block.locator('.listen-error').innerText()
    test.skip(/HTTP|fetch|network/i.test(text) && !/damaged/.test(text), 'the files could not be downloaded: ' + text)
    throw new Error('the listener failed to download: ' + text)
  }
  for (const [want, file] of Object.entries(SPEECH)) {
    const t0 = Date.now()
    const r = await page.evaluate(async (b64: string) => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
      const ab = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes.buffer)
      const pcm = new Float32Array(ab.length)
      for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i++) pcm[i] += d[i] / ab.numberOfChannels }
      return (window as any).__nrListenPcm(pcm)
    }, fs.readFileSync(path.join(wavDir, file)).toString('base64'))
    console.log(file, 'in', (Date.now() - t0) / 1000, 's:', r.heard.lang, Math.round(r.heard.p * 100) + '%', r.langs.slice(0, 3).map((x: any) => x.lang + ' ' + x.p.toFixed(2)).join(', '), 'no speech', r.noSpeech.toFixed(2))
    expect(r.heard.lang, file).toBe(want)
  }
})
