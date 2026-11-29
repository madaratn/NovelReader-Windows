import { test, expect, Page } from '@playwright/test'
import { setup, novel } from './helpers'

// Reading fonts inside the app: four for the text, and an Arabic one that draws only the
// Arabic letters (its row shown only for a chapter with Arabic in it).
const open = async (page: Page, html: string) => {
  await page.addInitScript(h => { (window as any).__chapterOverride = h }, html)
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)] })
  await page.goto('/')
  await page.locator('.libtitle').first().click()
  await page.locator('.chapterrow').first().click()
  await page.locator('.readercontent p').first().waitFor()
}
const family = (page: Page) => page.locator('.readercontent').evaluate(el => getComputedStyle(el).fontFamily)
const loaded = (page: Page) => page.evaluate(() => [...(document as any).fonts].filter((f: any) => f.status === 'loaded').map((f: any) => f.family.replace(/"/g, '')).join(','))

test('four fonts for the text; for an Arabic chapter, its own Arabic font, kept for next time', async ({ page }) => {
  await open(page, '<p>He opened the door and waited.</p><p>كان الليل طويلا، والريح تعصف بالنوافذ.</p>')
  await page.locator('.readersettings-btn').click()
  const fontRow = page.locator('.readersettings .rs-row').filter({ has: page.getByText('Font', { exact: true }) })
  await expect(fontRow.getByRole('radio')).toHaveText(['Serif', 'Sans', 'Literata', 'Easy to read'])
  expect(await fontRow.getByRole('radio', { name: 'Literata' }).evaluate(el => getComputedStyle(el).fontFamily)).toMatch(/NR Literata/)   // (each shown in itself)
  await fontRow.getByRole('radio', { name: 'Literata' }).click()
  expect(await family(page)).toMatch(/^"?NR Naskh"?, "?NR Literata"?/)
  await expect.poll(() => loaded(page)).toMatch(/NR Literata/)
  await expect.poll(() => loaded(page)).toMatch(/NR Naskh/)                 // (the Arabic paragraph, in Naskh)
  const arabicRow = page.locator('.readersettings .rs-row').filter({ has: page.getByText('Arabic font', { exact: true }) })
  await expect(arabicRow.getByRole('radio')).toHaveText(['نسخ · Naskh', 'أميري · Amiri', 'System'])
  await arabicRow.getByRole('radio', { name: /Amiri/ }).click()
  expect(await family(page)).toMatch(/^"?NR Amiri"?, "?NR Literata"?/)
  await expect.poll(() => loaded(page)).toMatch(/NR Amiri/)
  await arabicRow.getByRole('radio', { name: 'System' }).click()
  expect(await family(page)).toMatch(/^"?NR Literata"?/)
  await fontRow.getByRole('radio', { name: 'Easy to read' }).click()
  expect(await family(page)).toMatch(/^"?NR Atkinson"?/)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('readerPrefs')))!)).toMatchObject({ font: 'atkinson', arabicFont: 'system' })
})

test('a chapter without Arabic: no Arabic font row, and no Arabic font loaded', async ({ page }) => {
  await open(page, '<p>Only English here, from the first line to the last.</p>')
  await page.locator('.readersettings-btn').click()
  await expect(page.locator('.readersettings').getByText('Arabic font', { exact: true })).toHaveCount(0)
  await page.waitForTimeout(400)
  expect(await loaded(page)).not.toMatch(/NR Naskh|NR Amiri/)
})
