// The real offline translator: Firefox's engine (WebAssembly, in its worker) with the
// English → French files from Mozilla (about 26 MB, downloaded by the test). Runs where the
// network reaches Mozilla: in CI (NR_REAL_TRANSLATOR=1, .github/workflows/ui-tests.yml).
// A download that fails is reported as skipped (Mozilla's network); anything else fails.
import { test, expect } from '@playwright/test'
import { open, novel } from './helpers'

test.skip(!process.env.NR_REAL_TRANSLATOR, 'needs the network to Mozilla (CI)')

test('the real offline translator translates a chapter on the device, italics kept', async ({ page }) => {
  test.setTimeout(300_000)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr', translateEngine: 'offline' } })
  // The helpers answer Mozilla's addresses with 503: here, the real ones.
  await page.unroute('https://firefox.settings.services.mozilla.com/**')
  await page.unroute('https://firefox-settings-attachments.cdn.mozilla.net/**')
  await page.locator('.libcard .primary').click()
  const first = (await page.locator('.readercontent p').first().innerText()).trim()
  const t0 = Date.now()
  await page.locator('.translate-toggle').click()
  const done = page.locator('.readercontent.translated'), failed = page.locator('.search-toast.error')
  await expect(done.or(failed)).toBeVisible({ timeout: 240_000 })
  if (await failed.count()) {
    const text = await failed.innerText()
    test.skip(/could not be downloaded/.test(text), 'Mozilla could not be reached: ' + text)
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
