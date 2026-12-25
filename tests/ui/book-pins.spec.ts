import { test, expect } from '@playwright/test'
import { open, nav, PLUGINS, STUB_CODE } from './helpers'
import { BOOK_COPY_BASE, BOOK_PINS_URL, bookPins, codeHash } from '../book-code'

// Checked code of the book sources (src/lib/book-pins.ts): a source runs only in an approved
// version of its code. Here src2's newest code waits (its approved copy runs), src6 is a new
// source being checked (left out of search, shown in Sources), src4 is approved as it is.
const DAY = 86400e3
const src = (n: number) => PLUGINS.find(p => p.id === 'src' + n)!
const path = (n: number) => src(n).url.split('/src/plugins/')[1]
const COPY = '/* the approved version of src2 */' + ' '.repeat(60)
const waiting = (code: string, days: number, why?: string[]) => ({ h: codeHash(code), since: new Date(Date.now() - DAY).toISOString(), until: new Date(Date.now() + days * DAY).toISOString(), ...(why ? { why } : {}) })
function list(copy = COPY) {
  return bookPins({ [src(4).url]: STUB_CODE }, {
    [path(2)]: waiting(STUB_CODE, 2, ['address stats.example.net']),
    [path(6)]: waiting('/* new source */', 3),
  }, { [path(2)]: [codeHash(copy)] })
}
const plugins = [src(2), src(4), src(6)]

test('a source still being checked is left out of search; Sources says which and until when', async ({ page }) => {
  await open(page, { library: [], plugins, bookPins: list() })
  await page.locator('.qs-open').click().then(() => page.locator('.qs-all').click())
  // (The two novel sources that may run, and MangaDex in English.)
  await expect(page.locator('.langcount')).toHaveText('3 sources selected')
  await page.fill('.search-main input', 'shadow slave')
  await page.locator('.search-main button').click()
  await expect(page.locator('.searchstatus:not(.running)')).toContainText('3 sources checked', { timeout: 15_000 })
  const searched = await page.evaluate(() => (window as any).__calls.search as string[])
  expect(searched.sort()).toEqual(['src2', 'src4'])
  await nav(page, 'Sources')
  const box = page.locator('.book-code')
  await expect(box.locator('summary')).toContainText('Checked code · 2 sources being checked')
  await expect(box.locator('summary')).toContainText('Each new version of a source’s code waits 3 days unchanged before it runs here (7 days when it reaches a new address)')
  await expect(box.locator('summary')).toContainText('List of checked versions received just now.')
  await box.locator('summary').click()
  const items = box.locator('.book-code-list li')
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('EN Source 2')
  await expect(items.nth(0)).toContainText('New version being checked until')
  await expect(items.nth(0)).toContainText('the previous one runs meanwhile · reaches stats.example.net')
  await expect(items.nth(1)).toContainText('EN Source 6New source · usable from')
  const row = page.locator('.sourcerow.code-new')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('EN Source 6')
  await expect(row.locator('.health')).toContainText('Being checked until')
  await expect(row.getByRole('button', { name: 'Test' })).toBeDisabled()
  // Testing the sources in my languages leaves it out too.
  await expect(page.getByRole('button', { name: /Test the sources in my languages \(2\)/ })).toBeVisible()
})

test('a source whose newest code waits opens with its approved copy; a copy that does not match is refused', async ({ page }) => {
  const copies: string[] = []
  await page.route(BOOK_COPY_BASE + '**', r => { copies.push(r.request().url()); r.fulfill({ contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: COPY }) })
  await open(page, { library: [], plugins: [src(2)], bookPins: list() })
  await page.locator('.qs-open').click().then(() => page.locator('.qs-all').click())
  await page.fill('.search-main input', 'shadow slave')
  await page.locator('.search-main button').click()
  await expect(page.locator('.searchstatus:not(.running)')).toBeVisible({ timeout: 15_000 })
  await page.locator('.resultcard').first().getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.locator('.novelhead h1')).toBeVisible()
  expect(copies).toEqual([BOOK_COPY_BASE + codeHash(COPY) + '.js'])
  // The copy served is not the approved version: nothing runs, and the reason is said.
  await page.unroute(BOOK_COPY_BASE + '**')
  await page.route(BOOK_COPY_BASE + '**', r => r.fulfill({ contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: COPY + ';evil()' }))
  await page.getByRole('button', { name: '← Back' }).click()
  await page.locator('.resultcard').first().getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.locator('.search-toast.error')).toContainText('Could not open this title: The checked version of this book source cannot be downloaded right now. Try again later.')
})

test('French: the panel; the list is asked for again only when it is due', async ({ page }) => {
  await open(page, { library: [], plugins, lang: 'fr', bookPins: list() })
  await nav(page, 'Sources')
  const box = page.locator('.book-code')
  await expect(box.locator('summary')).toContainText('Code vérifié · 2 sources en vérification')
  await expect(box.locator('summary')).toContainText('Chaque nouvelle version du code d’une source attend 3 jours sans changer avant de tourner ici (7 jours si elle contacte une nouvelle adresse)')
  await box.locator('summary').click()
  await expect(box.locator('.book-code-list li').nth(0)).toContainText('Nouvelle version en vérification jusqu’au')
  await expect(box.locator('.book-code-list li').nth(0)).toContainText('la précédente tourne en attendant · contacte stats.example.net')
  await expect(page.locator('.sourcerow.code-new .health')).toContainText('En vérification jusqu’au')
  // The app asks for the list again only when it is due (one request here).
  const asked: string[] = []
  page.on('request', r => { if (r.url() === BOOK_PINS_URL) asked.push(r.url()) })
  await nav(page, 'Bibliothèque')
  await nav(page, 'Sources')
  expect(asked).toEqual([])
})
