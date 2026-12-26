import { test, expect, type Page } from '@playwright/test'
import { setup, novel, open } from './helpers'
import { fakeMangaDex } from './mangadex-fake'
import { pixels } from '../png'

// The livelier interface: a title's page opens on a band of its cover's colours (ui/common.tsx:
// HeroBand), the cover that was pressed flies to its place there (lib/motion.ts), and Discover
// opens on a title in the spotlight over a row of the latest releases (ui/showcase.tsx).
const COVER = (hue: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,55%)"/><stop offset="1" stop-color="hsl(${hue + 200},65%,35%)"/></linearGradient></defs><rect width="200" height="300" fill="url(#g)"/><circle cx="60" cy="90" r="50" fill="#fff8"/></svg>`
const covers = (page: Page) => page.route('https://img.test/**', r => { const n = Number(/(\d+)\.svg/.exec(r.request().url())?.[1] || 0); return r.fulfill({ contentType: 'image/svg+xml', body: COVER((n * 47) % 360) }) })
const BOOK = novel('ss', 'Shadow Slave', 60, { author: 'Guiltythree', cover: 'https://img.test/2.svg', genres: ['Fantasy', 'Action'], summary: 'Growing up in poverty, Sunny never expected anything good from life.' } as any)
const TAGS = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
const axe = async (page: Page, where = 'main') => { const { default: AxeBuilder } = await import('@axe-core/playwright'); await page.waitForTimeout(600); return (await new AxeBuilder({ page }).include(where).withTags(TAGS).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')) }
// Notes every copy of a cover that crosses the screen from now on (lib/motion.ts), in window.__flights.
const watchFlights = (page: Page) => page.evaluate(() => { const w = window as any; w.__flights = []; w.__flightsSeen?.disconnect(); (w.__flightsSeen = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if ((n as HTMLElement).classList?.contains('cover-flight')) { w.__flights.push({ tag: (n as HTMLElement).tagName, hidden: (n as HTMLElement).getAttribute('aria-hidden'), lands: ['left', 'top', 'width', 'height'].map(k => Math.round(parseFloat((n as HTMLElement).style[k as any]))) }) } })).observe(document.body, { childList: true }) })
const flights = (page: Page) => page.evaluate(() => (window as any).__flights.length as number)
const openBook = async (page: Page) => { await page.locator('.libcard, .librow').filter({ hasText: 'Shadow Slave' }).first().locator('.libtitle').click(); await expect(page.locator('.novelhead h1')).toHaveText('Shadow Slave') }

// Titles for the fake video engine: eight popular ones, ten latest.
const POPULAR = ['Lanterns', 'Severance', 'The Bear', 'Dune Prophecy', 'Slow Horses', 'Shrinking', 'Silo', 'Andor'], LATEST = ['Fresh One', 'Fresh Two', 'Fresh Three', 'Fresh Four', 'Fresh Five', 'Fresh Six', 'Fresh Seven', 'Fresh Eight', 'Fresh Nine', 'Fresh Ten']
async function videoEngine(page: Page, opts: { noLatest?: boolean } = {}) {
  await page.addInitScript(({ POPULAR, LATEST, opts }) => {
    const w = window as any, base = w.novelReader
    w.__asked = [] as string[]
    const list = (names: string[], from: number) => ({ animes: names.map((t, i) => ({ title: t, url: '/s/' + (from + i), thumbnail_url: 'https://img.test/' + (from + i) + '.svg' })), hasNextPage: false })
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567', version: 'test' }),
      miwayomiFetch: async (path: string) => {
        w.__asked.push(path)
        if (path.includes('/details')) return { title: 'Fresh Two', description: 'New this week.', genre: ['Drama'], status: 1, thumbnail_url: 'https://img.test/21.svg' }
        if (path.includes('/episodes')) return Array.from({ length: 4 }, (_, i) => ({ url: '/ep/' + (i + 1), name: 'S1 E' + (i + 1), episode_number: i + 1 }))
        if (path.includes('/extensions/installed')) return [{ name: 'Mapple', pkg: 'mapple' }]
        if (path.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }] }
        if (path.includes('/latest')) { if (opts.noLatest) throw new Error('Miwayomi HTTP 500 — {"error":"Latest is not supported by this source"}'); return list(LATEST, 20) }
        if (path.includes('/popular')) return list(POPULAR, 1)
        return []
      } }
  }, { POPULAR, LATEST, opts })
}
const discover = async (page: Page, storage: Record<string, string> = {}, opts: { noLatest?: boolean } = {}) => {
  await covers(page)
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([{ id: 'series:42:/s/1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/s/1', episodes: 4, addedAt: 1 }]), ...storage } })
  await videoEngine(page, opts)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Discover', level: 1 })).toBeVisible()
}

for (const [name, w, h] of [['PC', 1280, 800], ['phone size', 390, 844]] as const) test(`a title's page opens on a band of its cover's colours: decoration only, the cover overlaps it and the words start under it (${name})`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h })
  await covers(page)
  await setup(page, { library: [BOOK], reading: { ss: { index: 12, progress: 0.3 } } })
  await page.goto('/')
  await openBook(page)
  const band = page.locator('.novelhead .hero-band')
  await expect(band).toHaveAttribute('aria-hidden', 'true')
  await expect(band.locator('canvas.wash.on')).toHaveCount(1)
  expect((await band.innerText()).trim()).toBe('')
  await page.waitForTimeout(700) // (the cover has landed, the page has come in)
  const g = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const b = r('.novelhead .hero-band'), c = r('.novelhead-cover .libcover'), head = r('.novelhead')
    // Every piece of text of the head: none of it over the band.
    const texts = [...document.querySelectorAll('.novelhead-meta *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())).map(e => e.getBoundingClientRect()).filter(x => x.width && x.height)
    return { band: [b.top, b.bottom, b.left, b.right].map(Math.round), coverTop: Math.round(c.top), coverBottom: Math.round(c.bottom), firstText: Math.round(Math.min(...texts.map(x => x.top))), head: [Math.round(head.left), Math.round(head.right)], wide: document.documentElement.scrollWidth <= innerWidth }
  })
  expect(g.firstText).toBeGreaterThanOrEqual(g.band[1] - 1)
  expect(g.coverTop).toBeLessThan(g.band[1] - 20); expect(g.coverBottom).toBeGreaterThan(g.band[1])
  expect([g.band[2], g.band[3]]).toEqual(g.head)
  expect(g.wide).toBe(true)
  expect(await axe(page)).toEqual([])
})

for (const [name, w, h] of [['PC', 1280, 800], ['phone size', 390, 844]] as const) test(`the library's "continue" card shows its cover on a glow of its colours, beside the words and never under them (${name})`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h })
  await covers(page)
  // The last title read has a cover; the one before it has none.
  await setup(page, { library: [BOOK, novel('ml', 'Mother of Learning', 80)], reading: { ss: { index: 12, at: Date.now() - 3600_000 }, ml: { index: 3, at: Date.now() - 7200_000 } } })
  await page.goto('/')
  const card = page.locator('.lib-resume'), art = card.locator('.lib-resume-art')
  await expect(card.locator('h2')).toHaveText('Shadow Slave')
  await expect(art).toHaveAttribute('aria-hidden', 'true')
  await expect(art.locator('canvas.spot-glow.on')).toHaveCount(1)
  await expect(art.locator('.spot-poster img.libcover.loaded')).toHaveCount(1)
  const where = () => page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const a = r('.lib-resume-art'), c = r('.lib-resume')
    const on = (x: DOMRect) => !(x.right <= a.left + 0.5 || x.left >= a.right - 0.5 || x.bottom <= a.top + 0.5 || x.top >= a.bottom - 0.5)
    return { words: on(r('.lib-resume-meta')), button: on(r('.lib-resume .primary')), atTheEdge: Math.round(c.right - a.right) <= 1 && Math.round(a.top - c.top) <= 1, wide: document.documentElement.scrollWidth <= innerWidth }
  })
  expect(await where()).toEqual({ words: false, button: false, atTheEdge: true, wide: true })
  expect(await axe(page, '.lib-resume')).toEqual([])
  // Light theme: the same.
  await page.evaluate(() => localStorage.setItem('appTheme', 'light')); await page.reload()
  await expect(card.locator('h2')).toHaveText('Shadow Slave')
  expect(await axe(page, '.lib-resume')).toEqual([])
  // It continues the title, as before.
  await card.locator('.primary').click()
  await expect(page.locator('.readerbar-title small')).toHaveText('Chapter 13: The Road')
})

test('a "continue" card for a title without a cover shows the colours of its name', async ({ page }) => {
  await setup(page, { library: [novel('ml', 'Mother of Learning', 80)], reading: { ml: { index: 3, at: Date.now() - 7200_000 } } })
  await page.goto('/')
  const art = page.locator('.lib-resume .lib-resume-art')
  await expect(art.locator('.spot-poster .libcover.placeholder')).toHaveCount(1)
  await expect(art.locator('img')).toHaveCount(0)
  expect(await art.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient')
  expect(await axe(page, '.lib-resume')).toEqual([])
})

test('the band and the glow are the cover\'s own colours, drawn small and stretched: no blur filter anywhere on these pages', async ({ page }) => {
  await covers(page)
  // Two novels of the same name's colours but different covers: one green at its top left, one blue.
  const green = { ...BOOK, id: 'g', path: 'g', name: 'Same Name', cover: 'https://img.test/2.svg' }, blue = { ...BOOK, id: 'b', path: 'b', name: 'Same Name', cover: 'https://img.test/5.svg' }
  await setup(page, { library: [green, blue], reading: { g: { index: 3, at: Date.now() - 1000 } } })
  await page.emulateMedia({ reducedMotion: 'reduce' }) // (what is drawn at rest)
  await page.goto('/')
  const filters = () => page.evaluate(() => [...document.querySelectorAll('main *')].map(e => getComputedStyle(e)).filter(c => /blur/.test(c.filter) || /blur/.test((c as any).backdropFilter || '')).length)
  // (A point near the top of the picture's left side, where nothing fades it yet: at `x` of the width.)
  const topLeft = async (sel: string, x = 0.12) => { const b = (await page.locator(sel).boundingBox())!; const shot = pixels(await page.screenshot({ clip: { x: b.x, y: b.y, width: b.width, height: b.height } })); return shot.at(b.width * x, b.height * 0.1) }
  // The library's "continue" card: the glow behind the cover is green like its cover.
  await expect(page.locator('.lib-resume .spot-glow.on')).toHaveCount(1)
  await expect.poll(async () => { const [r, g, b] = await topLeft('.lib-resume-art', 0.7); return g > r + 12 && g > b + 12 }).toBe(true)
  expect(await filters()).toBe(0)
  // Each title's page: its band takes its own cover's colours.
  for (const [n, check] of [[0, (r: number, g: number, b: number) => g > r + 25 && g > b + 25], [1, (r: number, g: number, b: number) => b > r + 25 && b > g + 25]] as const) {
    await page.locator('.libcard .libcard-cover').nth(n).click()
    await expect(page.locator('.hero-band canvas.wash.on')).toHaveCount(1)
    await expect.poll(async () => { const [r, g, b] = await topLeft('.hero-band'); return check(r, g, b) }).toBe(true)
    expect(await filters()).toBe(0)
    await page.locator('.backbtn').click()
  }
})

test('a giant cover is not opened whole for its colours: the band keeps the colours of the name, the cover itself still shows', async ({ page }) => {
  // (4000 x 6000 points: 24 million, three times what is drawn small.)
  await page.route('https://img.test/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="6000"><rect width="4000" height="6000" fill="#0a7"/></svg>' }))
  await setup(page, { library: [BOOK], reading: { ss: { index: 3, at: Date.now() - 1000 } } })
  await page.goto('/')
  await expect(page.locator('.lib-resume .spot-poster img.libcover.loaded')).toHaveCount(1)
  await openBook(page)
  await expect(page.locator('.novelhead-cover img.libcover.loaded')).toHaveCount(1)
  await page.waitForTimeout(500)
  await expect(page.locator('.hero-band canvas.wash')).toHaveCount(1)
  await expect(page.locator('.hero-band canvas.wash.on')).toHaveCount(0)
  expect(await page.locator('.hero-band').evaluate(el => getComputedStyle(el).backgroundImage)).toContain('linear-gradient')
})

test('the cover that was pressed flies to its place on the title\'s page, and never with less motion asked for', async ({ page }) => {
  await covers(page)
  await setup(page, { library: [BOOK] })
  await page.goto('/')
  const watch = () => watchFlights(page)
  await expect(page.locator('.libcard img.libcover.loaded').first()).toBeVisible()
  await watch()
  await openBook(page)
  // One copy of the cover crossed the screen (not read out, not pressed), and it is gone; the real one is there.
  await expect.poll(() => flights(page)).toBe(1)
  const flight = await page.evaluate(() => (window as any).__flights[0])
  expect([flight.tag, flight.hidden]).toEqual(['IMG', 'true'])
  await expect(page.locator('.cover-flight')).toHaveCount(0)
  // It landed exactly where the real cover is, and that one is simply there: it does not come in a second time.
  const real = await page.evaluate(() => { const el = document.querySelector('.novelhead-cover')!, r = el.getBoundingClientRect(); return { box: [r.left, r.top, r.width, r.height].map(Math.round), opacity: getComputedStyle(el).opacity, moving: el.getAnimations().length } })
  expect(real).toEqual({ box: flight.lands, opacity: '1', moving: 0 })
  await expect(page.locator('.novelhead-cover')).not.toHaveClass(/landing/)
  await expect(page.locator('.novelhead-cover .libcover')).toBeVisible()
  // Less motion: the page simply appears.
  await page.locator('.backbtn').click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await watch()
  await openBook(page)
  await page.waitForTimeout(500)
  expect(await flights(page)).toBe(0)
  await expect(page.locator('.novelhead-cover .libcover')).toBeVisible()
})

test('Discover opens on a title in the spotlight and a row of the latest releases, over the popular ones', async ({ page }) => {
  await discover(page)
  const spot = page.getByRole('region', { name: 'In the spotlight' })
  await expect(spot.locator('.media-kicker')).toHaveText('Popular on Mapple')
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Lanterns')
  // Its buttons are its card's: this one is in the library already.
  await expect(spot.getByRole('button', { name: /In your library/ })).toBeVisible()
  // The next ones, by hand (nothing moves by itself).
  await expect(spot.locator('.billboard-nav span')).toHaveText('1 / 5')
  await page.waitForTimeout(1200)
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Lanterns')
  await spot.getByRole('button', { name: 'Next title' }).click()
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Severance')
  await expect(spot.getByRole('button', { name: /Watch/ })).toBeVisible(); await expect(spot.getByRole('button', { name: /Add/ })).toBeVisible()
  await spot.getByRole('button', { name: 'Previous title' }).click(); await spot.getByRole('button', { name: 'Previous title' }).click()
  await expect(spot.locator('.billboard-nav span')).toHaveText('5 / 5')
  // The latest releases: a row that scrolls sideways, by its arrows.
  const row = page.getByRole('region', { name: 'Latest on Mapple' })
  await expect(row.getByRole('listitem')).toHaveCount(10)
  await expect(row.locator('.row-card-name').first()).toHaveText('Fresh One')
  const track = row.locator('.posterrow-track')
  await expect(row.getByRole('button', { name: 'Earlier in the row' })).toHaveCount(0)
  await row.getByRole('button', { name: 'Further in the row' }).click()
  await expect.poll(() => track.evaluate(el => Math.round(el.scrollLeft))).toBeGreaterThan(200)
  await expect(row.getByRole('button', { name: 'Earlier in the row' })).toBeVisible()
  // The page itself does not scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // The popular ones, as before, under their own heading.
  await expect(page.getByRole('heading', { name: 'Popular', level: 2 })).toBeVisible()
  await expect(page.locator('.resultcard h3')).toHaveText(POPULAR)
  // The latest list is asked for once: the row and the "Latest" list share it.
  await row.getByRole('button', { name: 'See all' }).click()
  await expect(page.getByRole('tab', { name: 'Latest' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.resultcard h3')).toHaveText(LATEST)
  await expect(page.locator('.billboard')).toHaveCount(0)
  expect((await page.evaluate(() => (window as any).__asked as string[])).filter(p => p.includes('/latest'))).toHaveLength(1)
})

test('a cover of the row opens its title; a source without a list of latest releases shows no row', async ({ page }) => {
  await discover(page)
  const row = page.getByRole('region', { name: 'Latest on Mapple' })
  await expect(row.locator('.row-card img.libcover.loaded').nth(1)).toBeVisible()
  await watchFlights(page)
  await row.getByRole('button', { name: 'Fresh Two' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Fresh Two')
  await expect(page.locator('.media-hero .hero-band')).toHaveCount(1)
  // (Its cover came from the row.)
  await expect.poll(() => flights(page)).toBe(1)
  await expect(page.locator('.cover-flight')).toHaveCount(0)
  // (Its page has the band too, and nothing written on it.)
  const g = await page.evaluate(() => { const b = document.querySelector('.media-hero .hero-band')!.getBoundingClientRect(), h = document.querySelector('.media-hero h1')!.getBoundingClientRect(), k = document.querySelector('.media-hero .media-kicker')!.getBoundingClientRect(); return [Math.round(b.bottom), Math.round(Math.min(h.top, k.top))] })
  expect(g[1]).toBeGreaterThanOrEqual(g[0] - 1)
  // From the spotlight, its poster flies too.
  await page.locator('.backbtn').click()
  const spot = page.getByRole('region', { name: 'In the spotlight' })
  await spot.getByRole('button', { name: 'Next title' }).click()
  await expect(spot.locator('.spot-poster img.libcover.loaded')).toBeVisible()
  await watchFlights(page)
  await spot.getByRole('button', { name: /Watch/ }).click()
  await expect(page.locator('.media-hero h1')).toBeVisible()
  await expect.poll(() => flights(page)).toBe(1)
  await page.goto('about:blank')
  await discover(page, {}, { noLatest: true })
  await expect(page.locator('.billboard')).toBeVisible()
  await expect(page.locator('.resultcard h3')).toHaveText(POPULAR)
  await expect(page.locator('.posterrow')).toHaveCount(0)
})

test('Books › Discover opens on a title in the spotlight too: added or read from there; not on Latest', async ({ page }) => {
  await covers(page)
  await setup(page)
  // (The source's popular novels have covers here; its latest ones too.)
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    w.novelReader = { ...base, popularPlugin: async (_pl: any, pg: number, latest: boolean) => pg > 1 ? [] : [1, 2, 3].map(i => ({ name: (latest ? 'Fresh ' : 'Popular ') + i, path: '/novel/' + (latest ? 'new-' : 'pop-') + i, cover: 'https://img.test/' + (latest ? 10 + i : i) + '.svg' })) }
  })
  await page.goto('/')
  await page.locator('.sidebar').getByRole('button', { name: 'Discover', exact: true }).click()
  const spot = page.getByRole('region', { name: 'In the spotlight' })
  await expect(spot.locator('.media-kicker')).toHaveText(/^Popular on \S/)
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Popular 1')
  await expect(spot.locator('.billboard-nav span')).toHaveText('1 / 3')
  await expect(page.locator('.resultcard h3')).toHaveText(['Popular 1', 'Popular 2', 'Popular 3'])
  expect(await axe(page)).toEqual([])
  // Added from the spotlight: its card says so too.
  await spot.getByRole('button', { name: /Add/ }).click()
  await expect(spot.getByRole('button', { name: /Open/ })).toBeVisible()
  await expect(page.locator('.resultcard').filter({ hasText: 'Popular 1' }).getByRole('button', { name: /Open/ })).toBeVisible()
  // The latest ones: the list alone.
  await page.getByRole('tab', { name: 'Latest' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Fresh 1', 'Fresh 2', 'Fresh 3'])
  await expect(page.locator('.billboard')).toHaveCount(0)
  // Back on the popular ones, the spotlight starts over; the next title is read from there.
  await page.getByRole('tab', { name: 'Popular' }).click()
  await spot.getByRole('button', { name: 'Next title' }).click()
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Popular 2')
  await spot.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.locator('.novelhead h1')).toBeVisible()
  await expect(page.locator('.novelhead .hero-band')).toHaveCount(1)
})

test('Manga & manhwa opens on a title in the spotlight: read or added from there; not on Latest nor in a search', async ({ page }) => {
  await open(page, { library: [] })
  await fakeMangaDex(page)
  await page.locator('.sidebar').getByRole('button', { name: 'Manga & manhwa', exact: true }).click()
  const spot = page.getByRole('region', { name: 'In the spotlight' })
  await expect(spot.locator('.media-kicker')).toHaveText('Popular on MangaDex · English')
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Solo Lantern')
  await expect(spot.locator('.billboard-nav span')).toHaveText('1 / 3')
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  expect(await axe(page)).toEqual([])
  // Added from the spotlight: its card says so too.
  await spot.getByRole('button', { name: /Add/ }).click()
  await expect(spot.getByRole('button', { name: /Open/ })).toBeVisible()
  await expect(page.locator('.resultcard').filter({ hasText: 'Solo Lantern' }).getByRole('button', { name: /Open/ })).toBeVisible()
  // The next one, read from there.
  await spot.getByRole('button', { name: 'Next title' }).click()
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Ink Blade')
  await spot.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ink Blade', level: 1 })).toBeVisible()
  await expect(page.locator('.novelhead .hero-band')).toHaveCount(1)
  await page.locator('.backbtn').click()
  // Latest and a search: the list alone.
  await expect(page.locator('.billboard')).toBeVisible()
  await page.getByRole('tab', { name: 'Latest' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Paper Moon', 'Ink Blade', 'Solo Lantern'])
  await expect(page.locator('.billboard')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Popular' }).click()
  await expect(page.locator('.billboard')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search a manga or a manhwa' }).fill('ink')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('.billboard')).toHaveCount(0)
})

for (const [theme, phone] of [['dark', false], ['light', true]] as const) test(`Discover with its spotlight and its row meets WCAG AAA (${theme} theme${phone ? ', phone size' : ''})`, async ({ page }) => {
  if (phone) await page.setViewportSize({ width: 390, height: 844 })
  await discover(page, { appTheme: theme })
  await expect(page.locator('.billboard')).toBeVisible()
  await expect(page.locator('.posterrow .row-card')).toHaveCount(10)
  expect(await axe(page)).toEqual([])
  if (phone) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const b = (await page.locator('.billboard').boundingBox())!
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(390)
    for (const btn of await page.locator('.billboard button').all()) expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})
