import { test, expect, type Page } from '@playwright/test'
import { setup } from './helpers'

// Rows of covers, in the manner of the streaming apps (ui/showcase.tsx: PosterRow):
//  - "More like this" at the foot of a film's, a series' or an anime's page (features/title-extras.tsx),
//  - "Because you liked…" on Discover, under the latest releases (features/media.tsx),
//  - a row keeps its place while it loads, so that what is under it does not move.
const COVER = (hue: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${hue + 200},65%,35%)"/></linearGradient></defs><rect width="200" height="300" fill="url(#g)"/></svg>`
const covers = (page: Page) => page.route('https://img.test/**', r => { const n = Number(/(\d+)\.svg/.exec(r.request().url())?.[1] || 0); return r.fulfill({ contentType: 'image/svg+xml', body: COVER((n * 47) % 360) }) })
const TAGS = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
const axe = async (page: Page, where = 'main') => { const { default: AxeBuilder } = await import('@axe-core/playwright'); await page.waitForTimeout(600); return (await new AxeBuilder({ page }).include(where).withTags(TAGS).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')) }

const LANTERNS = { id: 'series:42:/s/1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/s/1', episodes: 6, addedAt: Date.now(), cover: 'https://img.test/1.svg' }
const BEAR = { id: 'series:42:/s/2', name: 'The Bear', sourceId: '42', sourceName: 'Mapple', url: '/s/2', episodes: 6, addedAt: Date.now() - 1000, cover: 'https://img.test/2.svg' }
// The public catalogue (Cinemeta): "Lanterns" is a drama and a mystery; the most watched of each genre.
const meta = (n: number, name: string, genres: string[], rating: string, year: string) => ({ imdb_id: 'tt' + n, id: 'tt' + n, name, genres, imdbRating: rating, releaseInfo: year, poster: 'https://img.test/' + (40 + n) + '.svg' })
const DRAMA = [meta(100, 'Lanterns', ['Drama', 'Mystery'], '8.4', '2024'), meta(1, 'Slow Horses', ['Drama', 'Thriller'], '8.5', '2022'), meta(2, 'The Bear', ['Drama', 'Comedy'], '8.6', '2022'), meta(3, 'Dark', ['Drama', 'Mystery'], '8.7', '2017'), meta(5, 'Succession', ['Drama'], '8.8', '2018'), meta(7, 'Better Call Saul', ['Drama', 'Crime'], '9.0', '2015')]
const MYSTERY = [meta(3, 'Dark', ['Drama', 'Mystery'], '8.7', '2017'), meta(4, 'Severance', ['Mystery', 'Sci-Fi'], '8.7', '2022'), meta(9, 'True Detective', ['Mystery', 'Crime', 'Drama'], '8.9', '2014')]
// The closest first (two genres shared), then the best rated.
const LIKE = ['True Detective', 'Dark', 'Better Call Saul', 'Succession', 'Severance', 'The Bear', 'Slow Horses']
async function cinemeta(page: Page, opts: { ms?: number } = {}) {
  const asked: string[] = []
  await page.route('https://v3-cinemeta.strem.io/**', async r => {
    const u = decodeURIComponent(r.request().url()); asked.push(u.replace('https://v3-cinemeta.strem.io', ''))
    const json = (body: any) => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) })
    if (u.includes('/catalog/') && opts.ms) await new Promise(f => setTimeout(f, opts.ms))
    if (u.includes('search=Lanterns')) return json({ metas: [DRAMA[0]] })
    if (u.includes('genre=Drama')) return json({ metas: DRAMA })
    if (u.includes('genre=Mystery')) return json({ metas: MYSTERY })
    return json(u.includes('/meta/') ? { meta: null } : { metas: [] })
  })
  return asked
}
// The video engine: one source, its popular and latest titles, any title's page and episodes.
async function engine(page: Page, opts: { latestMs?: number, noLatest?: boolean } = {}) {
  await page.addInitScript(opts => {
    const w = window as any, base = w.novelReader
    w.__asked = [] as string[]
    const NAMES: Record<string, string> = { '/s/1': 'Lanterns', '/s/2': 'The Bear', '/a/1': 'Frieren' }
    const list = (p: string, from: number) => ({ animes: Array.from({ length: 8 }, (_, i) => ({ title: p + ' ' + (i + 1), url: '/s/' + (from + i), thumbnail_url: 'https://img.test/' + (from + i) + '.svg' })), hasNextPage: false })
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567', version: 'test' }),
      miwayomiFetch: async (path: string) => {
        w.__asked.push(path)
        const url = decodeURIComponent((/[?&]url=([^&]+)/.exec(path) || [])[1] || '')
        if (path.includes('/details')) return { title: NAMES[url] || 'A title', description: 'A quiet town and a mystery.', genre: ['Drama', 'Mystery'], status: 1 }
        if (path.includes('/episodes')) return Array.from({ length: 6 }, (_, i) => ({ url: '/ep/' + (i + 1), name: 'S1 E' + (i + 1), episode_number: i + 1 }))
        if (path.includes('/extensions/installed')) return [{ name: 'Mapple', pkg: 'mapple' }]
        if (path.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }] }
        if (path.includes('/latest')) { if (opts.latestMs) await new Promise(f => setTimeout(f, opts.latestMs)); if (opts.noLatest) throw new Error('Miwayomi HTTP 500 — {"error":"Latest is not supported by this source"}'); return list('Fresh', 20) }
        if (path.includes('/popular')) return list('Popular', 60)
        return []
      } }
  }, opts)
}
const start = async (page: Page, storage: Record<string, string>, opts: { latestMs?: number, noLatest?: boolean, catalogueMs?: number } = {}) => {
  await covers(page)
  await setup(page, { storage })
  const asked = await cinemeta(page, { ms: opts.catalogueMs })
  await engine(page, opts)
  await page.goto('/')
  return asked
}
const openLanterns = async (page: Page) => { await page.locator('.libcard', { hasText: 'Lanterns' }).locator('.libcard-cover').click(); await expect(page.locator('.media-hero h1')).toHaveText('Lanterns') }

test('a series\' page ends on "More like this": the closest titles first; one of the library opens from there, another is looked for on the sources', async ({ page }) => {
  const asked = await start(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([LANTERNS, BEAR]) })
  await openLanterns(page)
  const row = page.getByRole('region', { name: 'More like this' })
  await expect(row.locator('.row-card-name')).toHaveText(LIKE)
  // What each one is: its year and rating, or that it is in the library already.
  const sub = (name: string) => row.getByRole('listitem').filter({ hasText: name }).locator('small')
  await expect(sub('Dark')).toHaveText('2017 · ★ 8.7')
  await expect(sub('The Bear')).toHaveText('✓ In your library')
  // At the foot of the page: under the episodes.
  const y = await page.evaluate(() => { const r = (el: Element) => el.getBoundingClientRect(); return { row: r(document.querySelector('.posterrow')!).top, episodes: Math.max(...[...document.querySelectorAll('.episodecard')].map(e => r(e).bottom)) } })
  expect(y.row).toBeGreaterThan(y.episodes)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await axe(page)).toEqual([])
  // Another title: looked for on the sources.
  await row.getByRole('button', { name: /Severance/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Severance')
  await expect.poll(() => page.evaluate(() => (window as any).__asked.some((p: string) => /search/.test(p) && /Severance/.test(decodeURIComponent(p))))).toBe(true)
  // Back on the page, the row is there at once: the catalogue is not asked again.
  const before = asked.length
  await page.locator('.sidebar').getByRole('button', { name: 'Series Library', exact: true }).click()
  await openLanterns(page)
  await expect(row.locator('.row-card-name')).toHaveText(LIKE)
  expect(asked.slice(before).filter(u => u.includes('/catalog/'))).toEqual([])
  // One of the library: its own page, from there.
  await row.getByRole('button', { name: /The Bear/ }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('The Bear')
  // (The catalogue does not know that one here: no row, and nothing else on the page changes.)
  await expect(page.locator('.episodecard').first()).toBeVisible()
  await expect(page.locator('.posterrow')).toHaveCount(0)
})

test('"More like this" in the light theme and at phone size: within the screen, the row moves under the finger', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page, { appTheme: 'light', mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([LANTERNS]) })
  await openLanterns(page)
  const row = page.getByRole('region', { name: 'More like this' })
  await expect(row.getByRole('listitem')).toHaveCount(7)
  await row.scrollIntoViewIfNeeded()
  expect(await axe(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // No arrows at this size; the track itself scrolls sideways.
  await expect(row.getByRole('button', { name: 'Further in the row' })).toBeHidden()
  const track = row.locator('.posterrow-track')
  expect(await track.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'auto')).toBe(true)
  await track.evaluate(el => el.scrollTo({ left: 300 }))
  await expect.poll(() => track.evaluate(el => Math.round(el.scrollLeft))).toBeGreaterThan(200) // (it settles on a cover's edge)
  expect(await page.evaluate(() => Math.round(scrollX))).toBe(0)
})

test('an anime\'s page: what AniList\'s users suggest after it, without the title itself nor anything for adults', async ({ page }) => {
  await covers(page)
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([{ id: 'anime1', name: 'Frieren', sourceId: '42', sourceName: 'Mapple', url: '/a/1', episodes: 6, addedAt: Date.now(), cover: 'https://img.test/5.svg' }]) } })
  const recs: any[] = []
  await page.route('https://graphql.anilist.co/**', async r => {
    const body = r.request().postDataJSON()
    if (!String(body.query).includes('recommendations')) return r.fulfill({ contentType: 'application/json', body: '{"data":{}}' })
    recs.push(body.variables)
    const rec = (id: number, title: string, extra: any = {}) => ({ rating: 50, mediaRecommendation: { id, title: { english: title, romaji: title }, synonyms: [], seasonYear: 2023, coverImage: { large: 'https://img.test/' + (70 + id) + '.svg' }, averageScore: 85, genres: ['Adventure'], isAdult: false, ...extra } })
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { a0: { title: { english: "Frieren: Beyond Journey's End", romaji: 'Sousou no Frieren' }, recommendations: { nodes: [rec(1, 'Dungeon Meshi'), rec(2, 'Not for children', { isAdult: true }), rec(3, 'Spice and Wolf'), rec(4, 'Sousou no Frieren Special', { synonyms: ['Frieren'] }), rec(5, 'Mushishi', { seasonYear: 2005, averageScore: 86 })] } } } }) })
  })
  await engine(page)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Frieren' }).locator('.libcard-cover').click()
  await expect(page.locator('.media-hero h1')).toHaveText('Frieren')
  const row = page.getByRole('region', { name: 'More like this' })
  await expect(row.locator('.row-card-name')).toHaveText(['Dungeon Meshi', 'Spice and Wolf', 'Mushishi'])
  await expect(row.getByRole('listitem').filter({ hasText: 'Mushishi' }).locator('small')).toHaveText('2005 · ★ 8.6')
  expect(recs).toEqual([{ s0: 'Frieren' }])
  await row.getByRole('button', { name: /Mushishi/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Mushishi')
})

test('a film\'s page ends on "More like this" too, from the films of its genres', async ({ page }) => {
  await covers(page)
  await setup(page, { storage: { mode: 'movies', 'lastPage:movies': 'movies', movieLibrary: JSON.stringify([{ id: 'movie:42:/s/1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/s/1', episodes: 1, addedAt: Date.now(), cover: 'https://img.test/1.svg' }]) } })
  const asked = await cinemeta(page)
  await engine(page)
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).locator('.libcard-cover').click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  const row = page.getByRole('region', { name: 'More like this' })
  await expect(row.locator('.row-card-name')).toHaveText(LIKE)
  // (Asked of the catalogue of films, not of series.)
  expect(asked.filter(u => u.includes('/catalog/')).every(u => u.startsWith('/catalog/movie/'))).toBe(true)
  await row.getByRole('button', { name: /Succession/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Succession')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find a title everywhere')
  await expect.poll(() => page.evaluate(() => (window as any).__asked.some((p: string) => /search/.test(p) && /Succession/.test(decodeURIComponent(p))))).toBe(true)
})

test('a title looked for from a row is searched at once, with the languages left as they are (it used to stop on "Choose at least one language")', async ({ page }) => {
  await start(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([LANTERNS]) })
  expect(await page.evaluate(() => localStorage.getItem('mediaLangs:Series'))).toBeNull()
  await openLanterns(page)
  await page.getByRole('region', { name: 'More like this' }).getByRole('button', { name: /Dark/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Dark')
  await expect.poll(() => page.evaluate(() => (window as any).__asked.filter((p: string) => /\/search\?/.test(p)).map((p: string) => new URLSearchParams(p.split('?')[1]).get('query')))).toEqual(['Dark'])
  await expect(page.getByText('Choose at least one language.')).toHaveCount(0)
  // A language taken away by hand is still respected: nothing is searched without one.
  await page.locator('.langbar .chip', { hasText: 'English' }).click()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('Choose at least one language.')).toBeVisible()
})

test('Discover: "Because you liked" the title finished last, without what the library has; "See all" opens For you', async ({ page }) => {
  await start(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([{ ...LANTERNS, shelf: 'completed', shelfAt: Date.now() }, BEAR]) })
  const row = page.getByRole('region', { name: 'Because you liked Lanterns' })
  await expect(row.locator('.row-card-name')).toHaveText(LIKE.filter(n => n !== 'The Bear'))
  await expect(row.getByRole('listitem').first().locator('small')).toHaveText('2014 · ★ 8.9')
  // In its place: the spotlight, the latest releases, this row, then the popular titles.
  const tops = await page.evaluate(() => ['.billboard', '[aria-label="Latest on Mapple"]', '[aria-label="Because you liked Lanterns"]', '.posterrow-title'].map(s => Math.round(document.querySelector(s)!.getBoundingClientRect().top)))
  expect([...tops].sort((a, b) => a - b)).toEqual(tops)
  expect(await axe(page)).toEqual([])
  // One of its titles: looked for on the sources.
  await row.getByRole('button', { name: /Dark/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Dark')
  // "See all": Discover › For you.
  await page.locator('.sidebar').getByRole('button', { name: 'Discover', exact: true }).click()
  await page.getByRole('region', { name: 'Because you liked Lanterns' }).getByRole('button', { name: 'See all' }).click()
  await expect(page.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true')
})

test('Discover without a title finished or watched: no "Because you liked" row, and the catalogue is not asked', async ({ page }) => {
  const asked = await start(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([LANTERNS]) })
  await expect(page.getByRole('region', { name: 'Latest on Mapple' }).getByRole('listitem')).toHaveCount(8)
  await expect(page.locator('.resultcard')).toHaveCount(8)
  await expect(page.locator('.posterrow')).toHaveCount(1)
  expect(asked.filter(u => u.includes('search='))).toEqual([])
})

test('the rows keep their place while they load: what is under them does not move when the covers arrive', async ({ page }) => {
  await start(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([{ ...LANTERNS, shelf: 'completed', shelfAt: Date.now() }]) }, { latestMs: 700, catalogueMs: 500 })
  const popular = page.locator('.posterrow-title'), top = () => popular.evaluate(el => Math.round(el.getBoundingClientRect().top + scrollY))
  await expect(popular).toBeVisible()
  // Both rows are announced as loading, with the shapes of what is coming and nothing to press.
  const coming = page.locator('.posterrow[aria-busy="true"]')
  await expect(coming).toHaveCount(2)
  await expect(coming.locator('h2')).toHaveText(['Latest on Mapple', 'Because you liked Lanterns'])
  await expect(coming.first().locator('.posterrow-coming')).toHaveAttribute('aria-hidden', 'true')
  expect(await coming.getByRole('button').count()).toBe(0)
  const before = await top()
  await expect(page.getByRole('region', { name: 'Latest on Mapple' }).getByRole('listitem')).toHaveCount(8)
  await expect(page.getByRole('region', { name: 'Because you liked Lanterns' }).getByRole('listitem')).toHaveCount(7)
  await expect(page.locator('.posterrow[aria-busy]')).toHaveCount(0)
  expect(await top()).toBe(before)
})

test('a source without a list of latest releases: its row goes, and no place is kept for it the next time', async ({ page }) => {
  await start(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: '[]' }, { noLatest: true, latestMs: 300 })
  await expect(page.locator('.resultcard')).toHaveCount(8)
  await expect(page.locator('.posterrow[aria-busy="true"]')).toHaveCount(1)
  await expect(page.locator('.posterrow')).toHaveCount(0)
  // Away and back: the popular titles come straight under the spotlight.
  await page.getByRole('tab', { name: 'Genres' }).click()
  await page.getByRole('tab', { name: 'Popular' }).click()
  await expect(page.locator('.resultcard')).toHaveCount(8)
  expect(await page.locator('.posterrow').count()).toBe(0)
  expect((await page.evaluate(() => (window as any).__asked as string[])).filter(p => p.includes('/latest'))).toHaveLength(1)
})
