// The real offline translator: Firefox's engine (WebAssembly, in its worker) with the
// English → French files (about 26 MB, from this repo's "offline-translator" release, a copy of
// Mozilla's). Runs where the network is open: in CI (NR_REAL_TRANSLATOR=1, ui-tests.yml).
// A download that fails is reported as skipped (the network); anything else fails.
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { open, novel } from './helpers'

const MIRROR = 'https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/'
// The release's files: from a folder (NR_TRANSLATOR_FILES, to try it without the network), or
// downloaded by the test runner and handed to the page with the CORS header GitHub does not send
// (in the PC app the main process downloads them; on the phone, the app's native requests).
async function realFiles(page: Page) {
  await page.unroute(MIRROR + '**')
  const dir = process.env.NR_TRANSLATOR_FILES
  await page.route(MIRROR + '**', async r => {
    const name = r.request().url().slice(MIRROR.length)
    if (dir) {
      const file = path.join(dir, path.basename(name))
      return fs.existsSync(file) ? r.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(file) }) : r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' })
    }
    const res = await r.fetch({ maxRedirects: 5 })
    return r.fulfill({ status: res.status(), headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream' }, body: await res.body() })
  })
}

test.skip(!process.env.NR_REAL_TRANSLATOR && !process.env.NR_TRANSLATOR_FILES, 'needs the network (CI) or NR_TRANSLATOR_FILES')

test('the real offline translator translates a chapter on the device, italics kept', async ({ page }) => {
  test.setTimeout(300_000)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr', translateEngine: 'offline' } })
  // The helpers answer the release's addresses with 503: here, the real files.
  await realFiles(page)
  page.on('console', m => { if (/offline|engine|wasm|worker/i.test(m.text())) console.log('[page]', m.text().slice(0, 300)) })
  page.on('pageerror', e => console.log('[page error]', String(e).slice(0, 300)))
  await page.locator('.libcard .primary').click()
  const first = (await page.locator('.readercontent p').first().innerText()).trim()
  const t0 = Date.now()
  await page.locator('.translate-toggle').click()
  const done = page.locator('.readercontent.translated'), failed = page.locator('.search-toast.error')
  await expect(done.or(failed)).toBeVisible({ timeout: 240_000 })
  if (await failed.count()) {
    const text = await failed.innerText()
    test.skip(/could not be downloaded/.test(text), 'the files could not be downloaded: ' + text)
    throw new Error('offline translation failed: ' + text)
  }
  const out = (await page.locator('.readercontent p').first().innerText()).trim()
  console.log('chapter translated on the device in', (Date.now() - t0) / 1000, 's:', out.slice(0, 160))
  expect(out).not.toBe(first)
  expect(out).toMatch(/lanterne|lumière|couloir|pierre/i)
  // A sentence with italics: the tags come back around the translated word.
  const r = await page.evaluate(() => (window as any).__nrOfflineTranslate(['Sunny looked at the <i>dark</i> sky and sighed.'], 'fr', { from: 'en' }))
  console.log('sentence:', r[0])
  expect(r[0]).toMatch(/<i>[^<]+<\/i>/)
  expect(r[0]).toMatch(/ciel/)
})
