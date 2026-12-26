import { test, expect, Page } from '@playwright/test'
import { open } from './helpers'
import { fakeMangaDex, TITLES, OFFICIAL } from './mangadex-fake'

// Books › Manga & manhwa (src/features/manga.tsx, src/lib/manga.ts): MangaDex, in the language
// chosen; titles open on their page, their chapters in the picture reader, and go to the library.
const go = async (page: Page) => {
  await page.locator('.sidebar').getByRole('button', { name: 'Manga & manhwa', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Manga & manhwa', level: 1 })).toBeVisible()
}
const card = (page: Page, name: string) => page.locator('.resultcard').filter({ has: page.getByRole('heading', { name, exact: true }) })

test('manga and manhwa in Books: popular on MangaDex, a title and its chapters, read in the picture reader, added to the library', async ({ page }) => {
  await open(page, { library: [] })
  const { asked } = await fakeMangaDex(page)
  await go(page)
  // (The site lists "Crown Harbor" first, but only links to its publisher's site: not shown, nothing of it can be read here.)
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  // One question for the latest chapter of every title listed, then one for the title in doubt.
  const latest = asked.filter(u => u.pathname === '/chapter')
  expect(latest).toHaveLength(1); expect(latest[0].searchParams.getAll('ids[]')).toHaveLength(4)
  const doubt = asked.filter(u => /\/feed$/.test(u.pathname) && u.searchParams.get('limit') === '1')
  expect(doubt.map(u => u.pathname)).toEqual(['/manga/' + OFFICIAL.id + '/feed'])
  expect([doubt[0].searchParams.get('includeExternalUrl'), doubt[0].searchParams.getAll('translatedLanguage[]').join()]).toEqual(['0', 'en'])
  const list = asked.find(u => u.pathname === '/manga')!
  expect(list.searchParams.get('order[followedCount]')).toBe('desc')
  expect(list.searchParams.getAll('availableTranslatedLanguage[]')).toEqual(['en'])
  // Safe and suggestive only, never what MangaDex rates for adults.
  expect(list.searchParams.getAll('contentRating[]')).toEqual(['safe', 'suggestive'])
  await expect(card(page, 'Solo Lantern').locator('small')).toHaveText('MangaDex · English')
  await expect(card(page, 'Solo Lantern').locator('img')).toHaveAttribute('src', /^https:\/\/uploads\.mangadex\.org\/covers\/11111111-1111-4111-8111-111111111111\/c1111\.png\.256\.jpg$/)

  // Its page: the chapters in order, one per number (the group with most chapters), no link elsewhere.
  await card(page, 'Solo Lantern').getByRole('button', { name: 'Read' }).click()
  await expect(page.getByRole('heading', { name: 'Solo Lantern', level: 1 })).toBeVisible()
  await expect(page.locator('main')).toContainText('Han Jae')
  await expect(page.locator('.novel-genres li')).toHaveText(['Manhwa', 'Action', 'Long Strip'])
  await expect(page.locator('.novel-summary')).toContainText('The story of Solo Lantern.')
  const chapters = page.locator('.chapterlist button').filter({ hasText: /Chapter|One-shot/ })
  await expect(chapters).toHaveCount(4)
  await expect(chapters.first()).toContainText('Chapter 1 · The first light')
  await expect(chapters.nth(3)).toContainText('One-shot')

  // A chapter: its pictures, from MangaDex@Home, in the picture reader.
  await chapters.first().click()
  const pics = page.locator('.comic-pic img')
  await expect(pics).toHaveCount(4)
  await expect(pics.first()).toHaveAttribute('src', 'https://md.test/token/data/hc0000001/1.svg')
  await expect(page.locator('.comic-pic.ok').first()).toBeVisible()
  expect(asked.some(u => u.pathname === '/at-home/server/c0000001-0000-4000-8000-000000000001')).toBe(true)
})

test('manga in another language: the titles in it, and added to the library like a novel', async ({ page }) => {
  await open(page, { library: [] })
  const { asked } = await fakeMangaDex(page)
  await go(page)
  await page.getByLabel('Language').selectOption('fr')
  await expect(page.locator('.resultcard h3').first()).toHaveText('La Lanterne solitaire')
  expect(asked.filter(u => u.pathname === '/manga').pop()!.searchParams.getAll('availableTranslatedLanguage[]')).toEqual(['fr'])
  await expect(card(page, 'La Lanterne solitaire').locator('small')).toHaveText('MangaDex · Français')
  await card(page, 'La Lanterne solitaire').getByRole('button', { name: /Add/ }).click()
  await expect(card(page, 'La Lanterne solitaire').getByRole('button', { name: /Open/ })).toBeVisible()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]'))
  expect(saved[0]).toMatchObject({ id: 'mangadex.fr:/title/' + TITLES[0].id, name: 'La Lanterne solitaire', chapterCount: 4 })
  expect(saved[0].source).toMatchObject({ kind: 'manga', code: 'fr', url: 'builtin:manga/mangadex#fr' })
  // (The language stays for next time.)
  await page.reload()
  await go(page)
  await expect(page.getByLabel('Language')).toHaveValue('fr')
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.locator('.libcard')).toContainText('La Lanterne solitaire')
})

test('a search for a manga, then back to the lists', async ({ page }) => {
  await open(page, { library: [] })
  const { asked } = await fakeMangaDex(page)
  await go(page)
  await page.getByRole('searchbox', { name: 'Search a manga or a manhwa' }).fill('ink')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Ink Blade'])
  const q = asked.filter(u => u.pathname === '/manga').pop()!
  expect(q.searchParams.get('title')).toBe('ink')
  expect(q.searchParams.get('order[relevance]')).toBe('desc')
  await page.getByRole('searchbox', { name: 'Search a manga or a manhwa' }).fill('nothing like it')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('No manga or manhwa by that name in this language.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Back to the lists' }).click()
  await expect(page.locator('.resultcard h3')).toHaveCount(3)
})

test('a title MangaDex only links to the publisher\'s site for: not in the lists nor in its search, and said so when opened from the book search', async ({ page }) => {
  await open(page, { library: [] })
  const { asked } = await fakeMangaDex(page)
  await go(page)
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  await page.getByRole('tab', { name: 'Latest' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Paper Moon', 'Ink Blade', 'Solo Lantern'])
  // (What was learnt is kept: the title in doubt is not asked about again, on this list or after a restart.)
  expect(asked.filter(u => /\/feed$/.test(u.pathname) && u.searchParams.get('limit') === '1')).toHaveLength(1)
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('mangaUnreadable') || '{}')))).toEqual(['44444444-4444-4444-8444-444444444444|en'])
  await page.getByRole('searchbox', { name: 'Search a manga or a manhwa' }).fill('crown')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('Nothing found')).toBeVisible()
  await expect(page.locator('.resultcard')).toHaveCount(0)
  // The search across all the sources lists what each site lists: opened from there, the title says why it cannot be read.
  await page.locator('.qs-open').click().then(() => page.locator('.qs-all').click())
  await page.fill('.search-main input', 'Crown')
  await page.locator('.search-main button').click()
  const found = page.locator('.resultcard').filter({ hasText: 'Crown Harbor' })
  await expect(found).toHaveCount(1)
  await found.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.locator('.search-toast')).toContainText('Could not open this title: MangaDex only links to the publisher’s site for this title in English: its chapters cannot be read here. It is also listed in: Français, Español.')
  await expect(page.locator('.novelhead')).toHaveCount(0)
  // Nor is it added to the library with nothing to read.
  await found.getByRole('button', { name: /Add/ }).click()
  await expect(page.locator('.search-toast')).toContainText('its chapters cannot be read here')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').length)).toBe(0)
})

test('MangaDex busy: said so, with a way to try again', async ({ page }) => {
  await open(page, { library: [] })
  await fakeMangaDex(page, { busy: true })
  await go(page)
  await expect(page.getByRole('alert')).toContainText('MangaDex is busy')
  await expect(page.getByRole('alert').getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('the book search finds manga too, in the languages chosen for it', async ({ page }) => {
  await open(page, { library: [] })
  await fakeMangaDex(page)
  await page.locator('.qs-open').click().then(() => page.locator('.qs-all').click())
  await page.fill('.search-main input', 'Solo')
  await page.locator('.search-main button').click()
  const found = page.locator('.resultcard').filter({ hasText: 'Solo Lantern' })
  await expect(found).toHaveCount(1)
  await expect(found.locator('small')).toHaveText('Manga & manhwa MangaDex · English')
})

test('a Japanese manga opens page by page, right to left; a manhwa in one long strip; then as the person chose', async ({ page }) => {
  await open(page, { library: [] })
  await fakeMangaDex(page)
  await go(page)
  const read = async (name: string) => {
    await go(page)
    await card(page, name).getByRole('button', { name: 'Read' }).click()
    await page.locator('.chapterlist button').first().click()
    await expect(page.locator('.comic-pic').first()).toBeVisible()
  }
  await read('Ink Blade')
  await expect(page.locator('.comic.pages.rtl')).toBeVisible()
  await read('Solo Lantern')
  await expect(page.locator('.comic.pages')).toHaveCount(0)
  // Once a way is chosen for manga (here: kept as the last one used in a manga), it is the one for manga.
  await page.evaluate(() => localStorage.setItem('comicPrefs', JSON.stringify({ width: 820, fit: 'screen', manga: { mode: 'strip', rtl: false } })))
  await read('Ink Blade')
  await expect(page.locator('.comic.pages')).toHaveCount(0)
  await expect(page.locator('.comic.strip')).toBeVisible()
})

for (const [theme, phone] of [['dark', false], ['light', true]] as const) test(`the manga page and a manga's page meet WCAG AAA (${theme} theme${phone ? ', phone size' : ''})`, async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  await open(page, { library: [], storage: { appTheme: theme } })
  await fakeMangaDex(page)
  if (phone) { await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { localStorage.setItem('mode', 'books'); localStorage.setItem('lastPage:books', 'manga') }); await page.reload() }
  else await go(page)
  await expect(page.locator('.resultcard')).toHaveCount(3)
  const tags = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
  const check = async () => { await page.waitForTimeout(300); return (await new AxeBuilder({ page }).include('main').withTags(tags).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')) }
  expect(await check()).toEqual([])
  await card(page, 'Solo Lantern').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novel-genres li').first()).toBeVisible()
  expect(await check()).toEqual([])
})
