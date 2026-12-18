import { test, expect, Page } from '@playwright/test'
import { open, novel, fakeSpeech } from './helpers'

// The read-aloud panel folds into a small bar that keeps reading (Ali: "the bar is very big and
// cannot be made smaller without closing the audio").
const reader = async (page: Page) => {
  await fakeSpeech(page)
  await page.addInitScript(() => { (window as any).__ttsHold = true }) // a paragraph ends when the test says so
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)] })
  await page.locator('.libcard .primary').click()
  await page.locator('.tts-toggle').click()
}
const ended = (page: Page) => page.evaluate(() => (window as any).__cur.onend())

test('read aloud folds into a small bar that keeps reading, and opens again as it was left', async ({ page }) => {
  await reader(page)
  const panel = page.locator('.tts-panel'), fold = page.locator('.tts-fold'), pos = page.locator('.tts-pos')
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await expect(fold).toHaveAttribute('aria-label', 'Reduce the reading bar')
  await page.locator('.tts-play').click()
  await expect(pos).toHaveText('Paragraph 1 of 41')
  const tall = (await panel.boundingBox())!.height
  await fold.click()
  await expect(panel).toHaveClass(/tts-mini/)
  await expect(page.locator('.tts-opts')).toHaveCount(0)
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(fold).toHaveAttribute('aria-label', 'Show the reading options')
  await expect(fold).toBeFocused() // the same button: the keyboard stays on it
  const small = (await panel.boundingBox())!
  expect(small.height).toBeLessThan(64)
  expect(small.height).toBeLessThan(tall / 2)
  // Still reading, and driven from the bar.
  await expect(page.locator('.tts-play')).toHaveAttribute('aria-label', 'Pause')
  await ended(page)
  await expect(pos).toHaveText('Paragraph 2 of 41')
  await page.getByRole('button', { name: 'Next paragraph' }).click()
  await expect(pos).toHaveText('Paragraph 3 of 41')
  await expect(page.locator('.readercontent p').nth(1)).toHaveClass(/tts-current/)
  expect(await page.locator('.tts-line span').evaluate(e => parseFloat((e as HTMLElement).style.width))).toBeCloseTo(3 / 41 * 100, 0)
  await page.locator('.tts-play').click()
  await expect(page.locator('.tts-play')).toHaveAttribute('aria-label', 'Read aloud')
  // Closed (reading stops) and opened again: folded, as it was left.
  await page.locator('.tts-close').click()
  await expect(panel).toHaveCount(0)
  await expect(page.locator('.tts-current')).toHaveCount(0)
  await page.locator('.tts-toggle').click()
  await expect(panel).toHaveClass(/tts-mini/)
  // Unfolded: the options are back, and the panel opens unfolded from then on.
  await page.locator('.tts-fold').click()
  await expect(page.locator('.tts-opts')).toBeVisible()
  await page.locator('.tts-close').click()
  await page.locator('.tts-toggle').click()
  await expect(page.locator('.tts-opts')).toBeVisible()
  await expect(panel).not.toHaveClass(/tts-mini/)
})

test('a reading error shows in full on the folded bar, and the sleep timer is there too', async ({ page }) => {
  await reader(page)
  await page.locator('.tts-opts select').nth(2).selectOption('15')
  await page.locator('.tts-fold').click()
  await expect(page.locator('.tts-mini .tts-sleep')).toHaveText('15 min')
  await page.locator('.tts-play').click()
  await page.evaluate(() => (window as any).__cur.onerror({ error: 'synthesis-failed' }))
  const err = page.locator('.tts-mini-err')
  await expect(err).toBeVisible()
  expect(await err.evaluate(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().width > 200)).toBe(true)
})

test('with read aloud open, the end of the chapter scrolls above the panel, and what is read is shown above it', async ({ page }) => {
  await reader(page)
  const panelTop = async () => (await page.locator('.tts-panel').boundingBox())!.y
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForTimeout(100)
  const nav = (await page.locator('.readernav').boundingBox())!
  expect(nav.y + nav.height).toBeLessThanOrEqual(await panelTop())
  // A paragraph low on the page, read: it is brought above the panel.
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.locator('.tts-play').click()
  await page.locator('.readercontent p').nth(5).click()
  await expect(page.locator('.tts-pos')).toHaveText('Paragraph 7 of 41')
  await expect.poll(async () => { const b = (await page.locator('.readercontent .tts-current').boundingBox())!; return b.y + b.height <= await panelTop() && b.y >= 0 }).toBe(true)
  // Folded, the page gives the space back.
  const before = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.locator('.tts-fold').click()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(before)
})

for (const theme of ['dark', 'light']) test(`the read-aloud panel, open and folded, meets WCAG AAA in the ${theme} theme`, async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  await fakeSpeech(page)
  await page.addInitScript(() => { (window as any).__ttsHold = true })
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { appTheme: theme, ttsPrefs: JSON.stringify({ voice: '' }) } })
  await page.locator('.libcard .primary').click()
  await page.locator('.tts-toggle').click()
  await page.locator('.tts-opts select').nth(2).selectOption('30')
  const tags = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
  const check = async () => (await new AxeBuilder({ page }).include('.tts-panel').withTags(tags).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', '))
  await page.waitForTimeout(300)
  expect(await check()).toEqual([])
  await page.locator('.tts-play').click()
  await page.locator('.tts-fold').click()
  await page.waitForTimeout(300)
  expect(await check()).toEqual([])
})
