import { test, expect, type Page } from '@playwright/test'
import { setup, novel } from './helpers'

// A word or a sentence selected in a chapter, translated in place from the selection bar.
async function select(page: Page, n: number, from: number, to: number) {
  await page.evaluate(([n, from, to]) => {
    const p = document.querySelectorAll('.readercontent p')[n]
    const tn = p.firstChild!
    const r = document.createRange(); r.setStart(tn, from); r.setEnd(tn, to)
    const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(r)
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  }, [n, from, to])
}
async function chapter(page: Page) {
  await page.addInitScript(() => { (window as any).__chapterOverride = '<p>The lantern glowed &amp; flickered in the dark.</p><p>Élodie smiled.</p>' })
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr' } })
  await page.goto('/')
  await page.locator('.libtitle').first().click()
  await page.locator('.chapterrow').first().click()
  await expect(page.locator('.readercontent p').first()).toHaveText('The lantern glowed & flickered in the dark.')
}

test('translate a selected word (with its dictionary page) or a sentence, in the language chosen', async ({ page }) => {
  await chapter(page)
  await select(page, 0, 4, 11) // "lantern"
  const bar = page.locator('.selbar')
  await bar.getByRole('button', { name: 'Translate' }).click()
  await expect(bar.locator('.seltr-out')).toHaveText('[fr] LANTERN')
  await expect(bar.getByRole('link', { name: 'In the dictionary' })).toHaveAttribute('href', 'https://en.wiktionary.org/wiki/lantern')
  // Another language: kept for next time.
  await bar.getByRole('combobox').selectOption('es')
  await expect(bar.locator('.seltr-out')).toHaveText('[es] LANTERN')
  expect(await page.evaluate(() => localStorage.getItem('translateTo'))).toBe('es')
  // A sentence, with a "&" in it: no dictionary, and the text comes back as written.
  await select(page, 0, 0, 30)
  await expect(bar.locator('.seltr')).toHaveCount(0)
  await bar.getByRole('button', { name: 'Translate' }).click()
  await expect(bar.locator('.seltr-out')).toHaveText('[es] THE LANTERN GLOWED & FLICKERED')
  await expect(bar.getByRole('link', { name: 'In the dictionary' })).toHaveCount(0)
  // Translate again folds it; highlighting is still there.
  await bar.getByRole('button', { name: 'Translate' }).click()
  await expect(bar.locator('.seltr')).toHaveCount(0)
  await bar.locator('.selcolor.c-yellow').click()
  await expect(page.locator('.selsaved')).toHaveText('Highlighted')
  // Inside the screen, even at its edge.
  await select(page, 1, 0, 6) // "Élodie"
  await bar.getByRole('button', { name: 'Translate' }).click()
  await expect(bar.locator('.seltr-out')).toHaveText('[es] ÉLODIE')
  const b = (await bar.boundingBox())!, vw = page.viewportSize()!.width
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(vw)
})

test('a translation that fails says why', async ({ page }) => {
  await chapter(page)
  await page.evaluate(() => { (window as any).novelReader.translate = async () => { throw new Error("Error invoking remote method 'translate': Error: Too many requests: wait a minute and try again") } })
  await select(page, 0, 4, 11)
  await page.locator('.selbar').getByRole('button', { name: 'Translate' }).click()
  await expect(page.locator('.seltr-err')).toHaveText('Translation failed: Too many requests: wait a minute and try again')
})
