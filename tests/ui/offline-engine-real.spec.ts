// The real offline translator: Firefox's engine (WebAssembly, in its worker) with the
// English → French files (about 26 MB, from this repo's "offline-translator" release, a copy of
// Mozilla's). Runs where the network is open: in CI (NR_REAL_TRANSLATOR=1, ui-tests.yml).
// A download that fails is reported as skipped (the network); anything else fails.
import { test, expect } from '@playwright/test'
import { open, novel } from './helpers'

test.skip(!process.env.NR_REAL_TRANSLATOR, 'needs the network (CI)')

test('the real offline translator translates a chapter on the device, italics kept', async ({ page }) => {
  test.setTimeout(300_000)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr', translateEngine: 'offline' } })
  // The helpers answer the release's addresses with 503: here, the real ones.
  await page.unroute('https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/**')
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
