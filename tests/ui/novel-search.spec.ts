import { test, expect, Page } from '@playwright/test'
import { setup, novel } from './helpers'

// Searching the text of a whole novel, and the Find bar of a chapter: capitals and accents set
// aside, across formatting; a match found in the novel opens its chapter on that very match.
const filler = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}: the lantern light trembled across the old stone corridor as the travellers paused to listen.`).join('\n\n')
const BOOK = `Chapter 1\nÉlodie walked to the river. The water was cold.\n\n${filler(10, 'Line')}\n\nChapter 2\nNobody spoke. The town was quiet.\n\n${filler(10, 'Row')}\n\nChapter 3\nAt dawn, elodie came back.\n\n${filler(60, 'Verse')}\n\nThen ELODIE smiled, and the night ended.\n`

async function book(page: Page, prefs: any = {}) {
  await setup(page, { library: [], storage: { readerPrefs: JSON.stringify({ theme: 'dark', size: 20, leading: 1.85, width: 'medium', font: 'serif', ...prefs }) } })
  await page.goto('/')
  await page.setInputFiles('input.book-file-input', { name: 'river.txt', mimeType: 'text/plain', buffer: Buffer.from(BOOK) })
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novelhead h1')).toHaveText('river')
}
const current = (page: Page) => page.evaluate(() => { const h = (CSS as any).highlights.get('nr-find-current'); if (!h) return null; const r = [...h][0] as Range, b = r.getBoundingClientRect(); return { text: r.toString(), top: b.top, bottom: b.bottom, left: b.left, right: b.right, vh: innerHeight } })

test('search the whole novel: every match with its words around it; a tap opens the chapter on that match', async ({ page }) => {
  await book(page)
  await page.getByRole('button', { name: 'Search the text' }).click()
  const box = page.locator('.novelsearch')
  await expect(box.locator('.novelsearch-scope')).toHaveText('In all 3 chapters of this book.')
  await box.getByRole('textbox', { name: 'Search the text of the novel' }).fill('elodie')
  await box.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(box.locator('.novelsearch-status')).toHaveText('“elodie”: 3 matches in 2 chapters')
  const results = box.locator('.novelsearch-results > li')
  await expect(results.locator('.novelsearch-ch b')).toHaveText(['Chapter 1', 'Chapter 3'])
  await expect(results.nth(1).locator('mark')).toHaveText(['elodie', 'ELODIE'])
  await expect(results.nth(0).locator('.novelsearch-snip')).toContainText('Élodie walked to the river.')
  // The last match, far down chapter 3: its chapter opens there, the Find bar on it.
  await results.nth(1).locator('.novelsearch-snip').nth(1).click()
  await expect(page.locator('.readerbar-title small')).toHaveText('Chapter 3')
  await expect(page.locator('.findcount')).toHaveText('2 of 2')
  await expect.poll(async () => (await current(page))?.text).toBe('ELODIE')
  await expect.poll(async () => { const c = await current(page); return !!c && c.top > 60 && c.bottom < c.vh - 40 }).toBe(true)
  // Back on the novel: the search is still there.
  await page.locator('.findbar').getByRole('button', { name: 'Close' }).click()
  await page.locator('.backbtn').first().click()
  await page.getByRole('button', { name: 'Search the text' }).click()
  await expect(box.locator('.novelsearch-status')).toHaveText('“elodie”: 3 matches in 2 chapters')
  await box.getByRole('button', { name: 'Back to the chapters' }).click()
  await expect(page.locator('.chapterrow')).toHaveCount(3)
})

test('in pages too: the page with the match is the one shown', async ({ page }) => {
  await book(page, { flow: 'pages' })
  await page.getByRole('button', { name: 'Search the text' }).click()
  await page.locator('.novelsearch input').fill('ELODIE smiled')
  await page.locator('.novelsearch input').press('Enter')
  await page.locator('.novelsearch-snip').first().click()
  await expect(page.locator('.findcount')).toHaveText('1 of 1')
  await expect.poll(async () => Number(/Page (\d+)/.exec(await page.locator('.pagedfoot-no').innerText())?.[1])).toBeGreaterThan(1)
  await expect.poll(async () => { const c = await current(page); const a = await page.locator('.readercontent').boundingBox(); return !!c && !!a && c.left >= a.x - 1 && c.right <= a.x + a.width + 1 }).toBe(true)
})

test('the Find bar of a chapter: capitals, accents and formatting do not get in the way', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__chapterOverride = '<p>The dark <em>night</em> fell over Élodie and her café.</p><p>Elodie slept.</p>' })
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)] })
  await page.goto('/')
  await page.locator('.libtitle').first().click()
  await page.locator('.chapterrow').first().click()
  await page.keyboard.press('Control+f')
  await page.keyboard.type('dark night')
  await expect(page.locator('.findcount')).toHaveText('1 of 1')
  await expect.poll(async () => (await current(page))?.text).toBe('dark night')
  await page.locator('.findbar input').fill('ELODIE')
  await expect(page.locator('.findcount')).toHaveText('1 of 2')
  await page.locator('.findbar input').fill('cafe')
  await expect(page.locator('.findcount')).toHaveText('1 of 1')
})

test('a novel from a source: only its downloaded chapters are searched, and it says so', async ({ page }) => {
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)] })
  await page.goto('/')
  await page.locator('.libtitle').first().click()
  await expect(page.getByRole('button', { name: 'Search the text' })).toBeDisabled()
  await page.evaluate(() => sessionStorage.setItem('__offline', JSON.stringify({ n1: { 'ch-1': '<p>A lantern in the dark.</p>', 'ch-2': '<p>No light here.</p>' } })))
  await page.reload(); await page.locator('.libtitle').first().click()
  await page.getByRole('button', { name: 'Search the text' }).click()
  await expect(page.locator('.novelsearch-scope')).toHaveText('In the 2 downloaded chapters of 3: download the others to search them too.')
  await page.locator('.novelsearch input').fill('lantern')
  await page.locator('.novelsearch input').press('Enter')
  await expect(page.locator('.novelsearch-status')).toHaveText('“lantern”: 1 match in 1 chapter')
})

test('a name typed in the chapter filter that no title has: searched in the text with one tap', async ({ page }) => {
  await book(page)
  await page.getByPlaceholder('Filter by title or chapter number…').fill('Élodie')
  await expect(page.locator('.chapterempty')).toHaveText('No chapter matches.')
  await page.getByRole('button', { name: 'Search “Élodie” in the text of the chapters' }).click()
  await expect(page.locator('.novelsearch input')).toHaveValue('Élodie')
  await expect(page.locator('.novelsearch-status')).toHaveText('“Élodie”: 3 matches in 2 chapters')
})

test('phone: the novel page keeps "Continue" in sight, the other actions under "⋯", the chapter tools on fewer rows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await setup(page, { lang: 'fr', library: [novel('n1', 'The Lantern Road', 40)], reading: { n1: { index: 12 } } })
  await page.goto('/')
  await page.evaluate(() => sessionStorage.setItem('__offline', JSON.stringify({ n1: { 'ch-1': '<p>A</p>' } })))
  await page.reload(); await page.locator('.libtitle').first().click()
  await expect(page.locator('.novelhead .libraryactions > button')).toHaveText(['Reprendre · Ch. 13'])
  await expect(page.locator('.offlinebar').getByRole('button', { name: 'Supprimer les téléchargements' })).toHaveCount(0)
  await page.locator('.novel-more .more-btn').click()
  await expect(page.locator('.novel-more .more-pop > button')).toHaveText(['Voir le chapitre en cours', 'Changer de source', 'Partager', 'Ajouter à une liste', 'Exporter en EPUB', 'Supprimer les téléchargements'])
  await page.keyboard.press('Escape')
  // The order: short on a phone ("1 → 40"), its full name read out.
  await expect(page.getByRole('radio', { name: 'Plus récents d’abord' })).toHaveText('40 → 1')
  const top = async (s: string) => (await page.locator(s).boundingBox())!.y
  expect(Math.abs(await top('.chapter-order') - await top('.hideread'))).toBeLessThan(8)
  const h = (await page.locator('.chapter-order').boundingBox())!.height
  expect(h).toBeLessThan(60)
})
