import { test, expect } from '@playwright/test'
import { open, novel } from './helpers'

// A chapter refused because its site checks for robots ("Captcha error, please open in webview",
// as LNReader's sources say): the error offers to pass the check (a window on the site's page,
// electron/book-web.cjs), and the chapter opens once it has passed.
const SOURCE = { id: 'src1', name: 'FreeWebNovel', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/src1.js', lang: 'English', site: 'https://freewebnovel.test/' }

test('a chapter refused by its site\'s check: "Pass the site check" opens the check, then the chapter', async ({ page }) => {
  await open(page, { library: [novel('n1', 'The Lantern Road', 5, { source: SOURCE } as any)] })
  await page.evaluate(() => {
    const w = window as any, real = w.novelReader.parseChapter
    w.__checks = []; w.__passed = false
    w.novelReader.parseChapter = async (...a: any[]) => { if (!w.__passed) throw new Error("Error invoking remote method 'plugin:parseChapter': Error: Captcha error, please open in webview"); return real(...a) }
    w.novelReader.siteCheck = async (url: string) => { w.__checks.push(url); await new Promise(r => setTimeout(r, 300)); w.__passed = w.__checks.length > 1; return w.__passed }
  })
  await page.locator('.libcard .primary').click()
  const alert = page.locator('[role=alert]')
  await expect(alert).toContainText('Could not load chapter: This site is checking that you are not a robot.')
  // The check does not pass the first time: said so, the chapter can be asked again.
  await alert.getByRole('button', { name: 'Pass the site check' }).click()
  await expect(alert).toContainText('The site check did not pass. Try again in a moment, or read this novel from another source.')
  await expect(alert.getByRole('button', { name: 'Pass the site check' })).toHaveCount(0)
  await page.locator('.libcard .primary').click()
  await alert.getByRole('button', { name: 'Pass the site check' }).click()
  await expect(page.locator('.readerbar-title small')).toHaveText('Chapter 1: The Road')
  expect(await page.evaluate(() => (window as any).__checks)).toEqual(['https://freewebnovel.test/ch-1', 'https://freewebnovel.test/ch-1'])
})

test('other chapter errors do not offer a site check', async ({ page }) => {
  await open(page, { library: [novel('n1', 'The Lantern Road', 5, { source: SOURCE } as any)] })
  await page.evaluate(() => {
    const w = window as any
    w.novelReader.parseChapter = async () => { throw new Error('Content not found (404), it may have been removed from this source.') }
    w.novelReader.siteCheck = async () => true
  })
  await page.locator('.libcard .primary').click()
  await expect(page.locator('[role=alert]')).toContainText('Could not load chapter:')
  await expect(page.getByRole('button', { name: 'Pass the site check' })).toHaveCount(0)
})

test('the error of a chapter far down the list is seen where the reader is (not at the top of the page)', async ({ page }) => {
  await open(page, { library: [novel('n1', 'The Lantern Road', 80, { source: SOURCE } as any)] })
  await page.evaluate(() => { (window as any).novelReader.parseChapter = async () => { throw new Error('Content not found (404), it may have been removed from this source.') } })
  await page.locator('.libcard', { hasText: 'The Lantern Road' }).locator('.libtitle').click()
  const far = page.locator('.chapterrow', { hasText: 'Chapter 70:' })
  await far.scrollIntoViewIfNeeded()
  await far.click()
  const alert = page.locator('[role=alert]')
  await expect(alert).toContainText('Could not load chapter:')
  await expect(alert).toBeInViewport()
  await expect(alert.getByRole('button', { name: 'Change source' })).toBeVisible()
})
