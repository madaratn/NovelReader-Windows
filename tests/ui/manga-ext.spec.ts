import { test, expect, Page } from '@playwright/test'
import { open } from './helpers'
import { fakeMangaDex } from './mangadex-fake'
import { fakeMangaEngine, SOURCES } from './manga-engine-fake'

// Books › Manga & manhwa with the sites added from "More sources…" (src/lib/manga-ext.ts,
// src/features/manga.tsx): Keiyoushi's sources run by the engine, next to MangaDex.
const go = async (page: Page) => {
  await page.locator('.sidebar').getByRole('button', { name: 'Manga & manhwa', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Manga & manhwa', level: 1 })).toBeVisible()
}
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Manga and manhwa sources' })
const row = (page: Page, name: string) => dialog(page).locator('.move-hit').filter({ has: page.locator('b', { hasText: new RegExp('^' + name + '$') }) })
const source = (page: Page) => page.locator('.manga-source select')
const start = async (page: Page, opts: Parameters<typeof fakeMangaEngine>[1] = {}) => {
  await open(page, { library: [] })
  await fakeMangaDex(page)
  const engine = await fakeMangaEngine(page, opts)
  await go(page)
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  return engine
}

test('more sources: the catalogue for the language, a site added and read through the engine, down to a chapter\'s pictures and the library', async ({ page }) => {
  const engine = await start(page)
  await expect(source(page).locator('option')).toHaveText(['MangaDex'])
  await page.getByRole('button', { name: 'More sources…' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Sources in English' })).toBeVisible()
  // English ones, and the site that has one address for several languages; never the ones for adults, nor another
  // language's. The recommended one first, then the sites for everyone before the mixed one, which says what it is.
  await expect(dialog(page).locator('.move-hit b')).toHaveText(['Asura Scans', 'Zebra Scans', 'Many Tongues', 'Toonily'])
  await expect(dialog(page).locator('.move-intro')).toContainText('Sites for adults only are not listed.')
  await expect(row(page, 'Asura Scans').locator('small')).toHaveText('asurascans.test · recommended')
  await expect(row(page, 'Many Tongues').locator('small')).toHaveText('many.test · several languages')
  await expect(row(page, 'Toonily').locator('small')).toHaveText('toonily.test · also has titles for adults')
  await dialog(page).getByRole('searchbox', { name: 'Find a source' }).fill('zeb')
  await expect(dialog(page).locator('.move-hit b')).toHaveText(['Zebra Scans'])
  await dialog(page).getByRole('searchbox', { name: 'Find a source' }).fill('nothing like it')
  await expect(dialog(page)).toContainText('No source by that name in this language.')
  await dialog(page).getByRole('searchbox', { name: 'Find a source' }).fill('')

  // Added: it becomes the page's source; its extension is put in the engine, with the JAR its catalogue gives.
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(source(page)).toHaveValue('kei.' + SOURCES.asura)
  await expect(source(page).locator('option')).toHaveText(['MangaDex', 'Asura Scans'])
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 1', 'Blade 2', 'Blade 3'])
  await expect(page.locator('.resultcard small').first()).toHaveText('Asura Scans')
  const install = (await engine.asked()).find(a => a.path === '/api/v1/extensions/install')!
  expect([install.method, /asurascans-v1\.6\.1\.apk$/.test(install.body.apk), /asurascans-v1\.6\.1\.jar$/.test(install.body.jar)]).toEqual(['POST', true, true])
  // Covers come through the engine, asked as the site's own pages do.
  await expect(page.locator('.resultcard img').first()).toHaveAttribute('src', 'http://127.0.0.1:4567/api/v1/proxy?sourceId=' + SOURCES.asura + '&url=' + encodeURIComponent('https://cdn.test/' + SOURCES.asura + '/1.jpg'))
  await expect(page.locator('.resultcard img.loaded').first()).toBeVisible()
  await page.getByRole('tab', { name: 'Latest' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 3', 'Blade 2', 'Blade 1'])

  // A title: its chapters in reading order, without the one the site has not opened; a manhwa, said among its genres.
  await page.locator('.resultcard').filter({ hasText: 'Blade 2' }).getByRole('button', { name: 'Read' }).click()
  await expect(page.getByRole('heading', { name: 'Blade 2', level: 1 })).toBeVisible()
  await expect(page.locator('.novel-genres li')).toHaveText(['Manhwa', 'Action', 'Fantasy'])
  await expect(page.locator('main')).toContainText('Kim, Lee')
  const chapters = page.locator('.chapterlist button').filter({ hasText: /^Chapter/ })
  await expect(chapters).toHaveText([/Chapter 1/, /Chapter 2/, /Chapter 3/])
  expect((await engine.asked()).filter(a => /\/(details|chapters)\?/.test(a.path)).map(a => a.path.split('/').pop())).toEqual(expect.arrayContaining(['details?url=%2Fseries%2F2&title=Blade%202', 'chapters?url=%2Fseries%2F2&title=Blade%202']))

  // A chapter: its pictures through the engine, each as the source asks for it.
  await chapters.first().click()
  const pics = page.locator('.comic-pic img')
  await expect(pics).toHaveCount(3)
  await expect(pics.nth(1)).toHaveAttribute('src', 'http://127.0.0.1:4567/api/v1/manga/' + SOURCES.asura + '/image?index=1&page=&url=' + encodeURIComponent('https://img.test/series/2/c/1/2.webp'))
  await expect(page.locator('.comic-pic.ok').first()).toBeVisible()
  // (A manhwa: one long strip.)
  await expect(page.locator('.comic.pages')).toHaveCount(0)
  expect((await engine.asked()).some(a => a.path.endsWith('/pages?url=%2Fseries%2F2%2Fc%2F1&name=&manga=%2Fseries%2F2&title=Blade%202'))).toBe(true)
})

test('a title from an added site goes to the library like any other, and opens again after a restart, the engine asked with its name', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'More sources…' }).click()
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await page.locator('.resultcard').filter({ hasText: 'Blade 1' }).getByRole('button', { name: /Add/ }).click()
  await expect(page.locator('.resultcard').filter({ hasText: 'Blade 1' }).getByRole('button', { name: /Open/ })).toBeVisible()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]')[0])
  expect([saved.id, saved.source.id, saved.source.url, saved.source.name, saved.chapters.length, saved.genres]).toEqual(['kei.' + SOURCES.asura + ':/series/1', 'kei.' + SOURCES.asura, 'builtin:manga/kei#' + SOURCES.asura, 'Asura Scans', 3, ['Manhwa', 'Action', 'Fantasy']])
  expect(saved.cover).toBe('http://127.0.0.1:4567/api/v1/proxy?sourceId=' + SOURCES.asura + '&url=' + encodeURIComponent('https://cdn.test/' + SOURCES.asura + '/1.jpg'))

  // After a restart: the choice of source is kept, and the engine, which has lost the extension, gets it again.
  await page.reload()
  await fakeMangaDex(page)
  const engine = await fakeMangaEngine(page)
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await page.locator('.libcard, .librow').filter({ hasText: 'Blade 1' }).first().click()
  await expect(page.getByRole('heading', { name: 'Blade 1', level: 1 })).toBeVisible()
  await page.locator('.chapterlist button').filter({ hasText: /^Chapter 2/ }).click()
  await expect(page.locator('.comic-pic img')).toHaveCount(3)
  const asked = (await engine.asked()).map(a => a.path.split('?')[0])
  expect(asked.indexOf('/api/v1/extensions/install')).toBeGreaterThan(-1)
  expect(asked.indexOf('/api/v1/extensions/install')).toBeLessThan(asked.indexOf('/api/v1/manga/' + SOURCES.asura + '/pages'))
  await go(page)
  await expect(source(page)).toHaveValue('kei.' + SOURCES.asura)
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 1', 'Blade 2', 'Blade 3'])
})

test('chapters of a title from an added site are downloaded with their pictures, and read without the engine', async ({ page }) => {
  await start(page)
  // (Real pictures for this one: what is kept is what the engine gave, as it is.)
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAASElEQVR4Xu3RQREAIAwEMUAR/lUgCRWdfDYG2pvdb826a/bCmX1/XgO0CmgV0CqgVUCrgFYBrQJaBbQKaBXQKqBVQKuAVgHtA3ViAhC79xhCAAAAAElFTkSuQmCC', 'base64')
  let served = 0
  await page.route('http://127.0.0.1:4567/api/v1/manga/**', r => { if (!new URL(r.request().url()).pathname.endsWith('/image')) return r.fallback(); served++; return r.fulfill({ contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: PNG }) })
  await page.getByRole('button', { name: 'More sources…' }).click()
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await page.locator('.resultcard').filter({ hasText: 'Blade 1' }).getByRole('button', { name: /Add/ }).click()
  await page.locator('.resultcard').filter({ hasText: 'Blade 1' }).getByRole('button', { name: /Open/ }).click()
  await expect(page.getByRole('heading', { name: 'Blade 1', level: 1 })).toBeVisible()
  const id = 'kei.' + SOURCES.asura + ':/series/1'
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await expect.poll(() => page.evaluate(i => (window as any).novelReader.offlineList(i), id), { timeout: 15_000 }).toHaveLength(3)
  const kept: string[] = await page.evaluate(async i => { const nr = (window as any).novelReader, keys: string[] = await nr.offlineList(i); return Promise.all(keys.map(k => nr.offlineGet(i, k))) }, id)
  for (const html of kept) expect((html.match(/<img src="data:image\/png;base64,/g) || []).length).toBe(3)
  expect(served).toBe(9)
  // The engine gone (another device, or stopped): the chapter is read from what was kept.
  await page.route('http://127.0.0.1:4567/**', r => r.abort('connectionrefused'))
  await page.evaluate(() => { (window as any).novelReader.miwayomiFetch = async () => { throw new Error('fetch failed') } })
  await page.locator('.chapterlist button').filter({ hasText: /^Chapter 2/ }).click()
  const pics = page.locator('.comic-pic img')
  await expect(pics).toHaveCount(3)
  await expect(pics.first()).toHaveAttribute('src', /^data:image\/png;base64,/)
  await expect.poll(() => pics.first().evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(64)
})

test('each language keeps its own source; a site is taken away from the catalogue; the book search asks the sites added', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'More sources…' }).click()
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await expect(page.locator('.resultcard h3').first()).toHaveText('Blade 1')
  // A search on the site.
  await page.getByRole('searchbox', { name: 'Search a manga or a manhwa' }).fill('blade 3')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 3'])
  await page.getByRole('button', { name: 'Back to the lists' }).click()
  // Arabic has its own choice: MangaDex until a site is added for it.
  await page.locator('.discover-bar select').first().selectOption('ar')
  await expect(source(page).locator('option')).toHaveText(['MangaDex'])
  await page.getByRole('button', { name: 'More sources…' }).click()
  await expect(dialog(page).getByRole('heading', { name: 'Sources in العربية' })).toBeVisible()
  await expect(dialog(page).locator('.move-hit b')).toHaveText(['Team X', 'Many Tongues'])
  await row(page, 'Team X').getByRole('button', { name: 'Add Team X' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['سيف 1', 'سيف 2', 'سيف 3'])
  await page.locator('.discover-bar select').first().selectOption('en')
  await expect(source(page)).toHaveValue('kei.' + SOURCES.asura)
  await expect(page.locator('.resultcard h3').first()).toHaveText('Blade 1')
  // Back to MangaDex by the choice of source.
  await source(page).selectOption({ label: 'MangaDex' })
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])

  // The search of all the book sources asks the sites added too, by the same language choice.
  await page.locator('.qs-open').click().then(() => page.locator('.qs-all').click())
  await page.fill('.search-main input', 'Blade 2')
  await page.locator('.search-main button').click()
  const found = page.locator('.resultcard').filter({ hasText: 'Blade 2' })
  await expect(found).toHaveCount(1)
  await expect(found.locator('small')).toHaveText('Manga & manhwa Asura Scans')

  // Taken away: the page is MangaDex's again, and the site is no longer searched.
  await go(page)
  await source(page).selectOption({ label: 'Asura Scans' })
  await page.getByRole('button', { name: 'More sources…' }).click()
  await expect(row(page, 'Asura Scans').getByRole('button', { name: 'Open' })).toBeVisible()
  await row(page, 'Asura Scans').getByRole('button', { name: 'Remove Asura Scans' }).click()
  await expect(row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' })).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Close' }).click()
  await expect(source(page).locator('option')).toHaveText(['MangaDex'])
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mangaSources') || '[]').map((p: any) => p.name))).toEqual(['Team X'])
})

test('an engine from before these sources: said so, nothing offered; a site that fails says so in its own words, with a way to try again', async ({ page }) => {
  await start(page, { old: true })
  await page.getByRole('button', { name: 'More sources…' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('These sources need the latest version of the app: update it, then come back.')
  await expect(dialog(page).locator('.move-hit')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  // A site that answers with a refusal.
  await page.reload()
  await fakeMangaDex(page)
  await fakeMangaEngine(page, { installed: [SOURCES.asura] })
  await go(page)
  await page.getByRole('button', { name: 'More sources…' }).click()
  await page.evaluate(() => { const w = window as any, real = w.novelReader.miwayomiFetch; w.novelReader.miwayomiFetch = async (p: string, ...rest: any[]) => { if (/\/popular\?/.test(p) && !w.__siteBack) throw new Error("Error invoking remote method 'anime:miwayomiFetch': Error: Miwayomi HTTP 500 — {\"error\":\"canceled due to java.io.IOException: HTTP error 403\"}"); return real(p, ...rest) } })
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await expect(page.locator('main > .manga-page > .anime-toast, .manga-page .anime-toast').first()).toContainText('HTTP error 403')
  await page.evaluate(() => { (window as any).__siteBack = true })
  await page.locator('.manga-page .anime-toast').getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 1', 'Blade 2', 'Blade 3'])
})

for (const [theme, phone] of [['dark', false], ['light', true]] as const) test(`the catalogue of sources and a site's lists meet WCAG AAA (${theme} theme${phone ? ', phone size' : ''})`, async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  await open(page, { library: [], storage: { appTheme: theme } })
  await fakeMangaDex(page)
  if (phone) { await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { localStorage.setItem('mode', 'books'); localStorage.setItem('lastPage:books', 'manga') }); await page.reload(); await fakeMangaDex(page) }
  else await go(page)
  await fakeMangaEngine(page)
  await expect(page.locator('.resultcard')).toHaveCount(3)
  const tags = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
  const check = async (where = 'main') => { await page.waitForTimeout(300); return (await new AxeBuilder({ page }).include(where).withTags(tags).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')) }
  await page.getByRole('button', { name: 'More sources…' }).click()
  await expect(dialog(page).locator('.move-hit')).toHaveCount(4)
  expect(await check('.manga-sources')).toEqual([])
  if (phone) {
    // Everything within the screen, and fingers' worth of buttons.
    const box = (await dialog(page).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390)
    for (const b of await dialog(page).locator('.move-row button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  await row(page, 'Asura Scans').getByRole('button', { name: 'Add Asura Scans' }).click()
  await expect(page.locator('.resultcard h3').first()).toHaveText('Blade 1')
  expect(await check()).toEqual([])
  if (phone) expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
