import { test, expect, Page, BrowserContext } from '@playwright/test'
import { setup, novel } from './helpers'
import { pixels, colour } from '../png'

// Chapters made of pictures (manhwa, manga, webtoons) open in the picture reader: one long strip,
// or page by page (right to left for manga); the place is kept by picture; a picture the site
// refuses to the app is asked for as the site's page would; downloads keep the pictures.
const base = novel('m1', 'Solo Lantern', 3), base2 = novel('m2', 'Ink Blade', 3), base3 = novel('m3', 'Plain Tale', 3)
// (A title whose source does not say what it is: a manga, a manhwa…)
const PLAIN = { ...base3, genres: ['Action'], source: { ...base3.source, site: 'https://www.royalroad.com' } }
const M = { ...base, genres: ['Manhwa'], source: { ...base.source, site: 'https://www.royalroad.com' } }
// A Japanese manga (read page by page, from the right, until told otherwise).
const MANGA = { ...base2, genres: ['Manga', 'Action'], source: { ...base2.source, site: 'https://www.royalroad.com' } }
const PAGES = 8
// A page: a tall picture with its number (big enough not to look like a placeholder), a red band
// along its top and a blue one along its bottom (to see on the screen that all of it is there).
const svg = (ch: string, i: string, h = 1200) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}" viewBox="0 0 800 ${h}"><rect width="800" height="${h}" fill="hsl(${(Number(i) * 40) % 360} 60% 45%)"/><rect width="800" height="48" fill="#f00"/><rect y="${h - 48}" width="800" height="48" fill="#00f"/><text x="400" y="${h / 2}" font-size="160" text-anchor="middle" fill="#fff">${ch}-${i}</text>${'<circle cx="100" cy="100" r="40" fill="#0003"/>'.repeat(30)}</svg>`

async function start(page: Page, context: BrowserContext, opts: { refused?: boolean, reading?: any, strip?: boolean, library?: any[] } = {}) {
  const asked: string[] = [], viaApp: string[] = []
  await context.route('https://img.test/**', r => {
    const u = new URL(r.request().url()), [, ch, p] = /\/c(\d+)\/p(\d+)/.exec(u.pathname) || []
    asked.push(u.pathname)
    // Picture 3 of each chapter: only for the site's own pages (the app's plain request is refused).
    if (opts.refused && p === '3') return r.fulfill({ status: 403, body: 'hotlink' })
    // (`strip`: the second picture of each chapter is a piece of a long strip, five pages tall.)
    return r.fulfill({ contentType: 'image/svg+xml', body: svg(ch, p, opts.strip && p === '2' ? 6000 : 1200) })
  })
  await page.exposeFunction('__asSite', async (url: string, referer: string) => {
    viaApp.push(new URL(url).pathname + ' ' + referer)
    const [, ch, p] = /\/c(\d+)\/p(\d+)/.exec(url) || []
    return Array.from(Buffer.from(svg(ch, p)))
  })
  await setup(page, { library: opts.library || [M], reading: opts.reading || {} })
  await page.addInitScript(({ pages }) => {
    const w = window as any
    w.novelReader.parseChapter = async (_s: any, path: string) => {
      const ch = String(path).replace(/\D/g, '')
      if (w.__textChapter) return '<p>' + 'The lantern light trembled across the old stone corridor. '.repeat(60) + '</p><img src="https://img.test/c9/p1.svg"><p>' + 'They walked on. '.repeat(40) + '</p>'
      return '<p>Chapter ' + ch + '</p>' + Array.from({ length: pages }, (_, i) => `<img src="https://img.test/c${ch}/p${i + 1}.svg" alt="">`).join('') + '<p>Thanks for reading!</p>'
    }
    // The site's way (main process on the PC, native requests on the phone).
    w.novelReader.comicImage = async (url: string, referer: string) => ({ type: 'image/svg+xml', data: new Uint8Array(await w.__asSite(url, referer)) })
  }, { pages: PAGES })
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
  return { asked, viaApp }
}
const openChapter = async (page: Page, n = 1, title = 'Solo Lantern') => {
  await page.locator('.libcard', { hasText: title }).locator('.libtitle').click()
  await page.locator('.chapterrow', { hasText: 'Chapter ' + n + ':' }).first().click()
}
// What is drawn at the very top and at the very bottom of the page's place, in the middle of its width.
// (Asked again until it is what is expected, where it matters: a page that opens fades in.)
const edges = async (page: Page) => {
  const box = (await page.locator('.comic-stage').boundingBox())!
  const shot = pixels(await page.screenshot({ clip: { x: Math.round(box.x + box.width / 2) - 2, y: Math.ceil(box.y), width: 4, height: Math.floor(box.height) - 1 } }))
  return [colour(shot.at(2, 8)), colour(shot.at(2, shot.height - 8))]
}
const stageScroll = (page: Page) => page.locator('.comic-stage').evaluate(el => ({ top: Math.round(el.scrollTop), max: Math.round(el.scrollHeight - el.clientHeight) }))
const settle = async (page: Page) => { let last = -1; await expect.poll(async () => { const now = (await stageScroll(page)).top, same = now === last; last = now; return same }, { intervals: [120] }).toBe(true) }
const shown = (page: Page) => page.evaluate(() => { const kids = [...document.querySelectorAll<HTMLElement>('.comic-pic')]; return kids.findIndex(k => k.getBoundingClientRect().bottom > 70) })

test('a chapter of pictures opens as a long strip; the place is kept by picture; + and − change the width', async ({ page, context }) => {
  await start(page, context)
  await openChapter(page)
  const strip = page.locator('.comic.strip')
  await expect(strip.locator('.comic-pic')).toHaveCount(PAGES)
  await expect(page.locator('.readercontent')).toHaveCount(0)
  await expect.poll(() => strip.getByRole('img', { name: 'Page 1 of 8' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800)
  // The text tools are not there (reading aloud, translation, find); the settings are the picture ones.
  await expect(page.locator('.tts-toggle')).toHaveCount(0)
  await expect(page.locator('.find-toggle')).toHaveCount(0)
  await page.locator('.readersettings-btn').click()
  const settings = page.getByRole('dialog', { name: 'Reading settings' })
  await expect(settings.getByRole('radio', { name: 'Long strip' })).toHaveAttribute('aria-checked', 'true')
  // The screen while reading, as for novels: on for 15 minutes after the last touch by default.
  await expect(settings.getByRole('radiogroup', { name: 'Screen stays on' }).getByRole('radio', { name: '15 min' })).toHaveAttribute('aria-checked', 'true')
  await expect(settings.locator('.comic-width')).toHaveText('820 px')
  await page.locator('.readerbar-title').click()
  // Wider with +, narrower with −.
  await page.keyboard.press('+')
  await expect(strip).toHaveAttribute('style', /--comic-w: 960px/)
  await page.keyboard.press('-'); await page.keyboard.press('-')
  await expect(strip).toHaveAttribute('style', /--comic-w: 720px/)
  // Down to picture 6: kept, and reopened there.
  await strip.locator('.comic-pic').nth(5).evaluate(el => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 70 + 200 }))
  await expect.poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('reading:m1')))!)).toMatchObject({ index: 0, img: 5 })
  const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('reading:m1')))!)
  expect(saved.imgY).toBeGreaterThan(0.1)
  await page.reload()
  await page.locator('.libcard', { hasText: 'Solo Lantern' }).getByRole('button', { name: /Continue/ }).click()
  await expect(page.locator('.comic.strip .comic-pic')).toHaveCount(PAGES)
  await expect.poll(() => shown(page)).toBe(5)
})

test('page by page, right to left: keys, edges, the end of the chapter, back into the previous one at its last page', async ({ page, context }) => {
  await start(page, context)
  await openChapter(page)
  await page.locator('.readersettings-btn').click()
  const settings = page.getByRole('dialog', { name: 'Reading settings' })
  await settings.getByRole('radio', { name: 'Page by page' }).click()
  await settings.getByRole('radio', { name: 'Right to left (manga)' }).click()
  await page.locator('.readerbar-title').click()
  const pages = page.locator('.comic.pages')
  await expect(pages.getByRole('img', { name: 'Page 1 of 8' })).toBeVisible()
  await expect(pages.locator('.comic-pageno')).toHaveText('1 / 8')
  // Right to left: ← is the next page, → the previous one.
  await page.keyboard.press('ArrowLeft')
  await expect(pages.locator('.comic-pageno')).toHaveText('2 / 8')
  await page.keyboard.press('ArrowRight')
  await expect(pages.locator('.comic-pageno')).toHaveText('1 / 8')
  // A tap on the left edge: the next page (right to left).
  const box = (await pages.locator('.comic-stage').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2)
  await expect(pages.locator('.comic-pageno')).toHaveText('2 / 8')
  // The last page, then the end of the chapter, then the next one.
  await page.keyboard.press('End')
  await expect(pages.locator('.comic-pageno')).toHaveText('8 / 8')
  await page.keyboard.press('ArrowLeft')
  await expect(pages.locator('.comic-end')).toContainText('End of the chapter')
  await pages.getByRole('button', { name: 'Next chapter →' }).click()
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 2')
  await expect(page.locator('.comic.pages .comic-pageno')).toHaveText('1 / 8')
  // Back from its first page: the previous chapter, at its last page.
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 1')
  await expect(page.locator('.comic.pages .comic-pageno')).toHaveText('8 / 8')
  // Kept for this title.
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('comicMode:m1')))!)).toEqual({ mode: 'pages', rtl: true })
  // The middle hides the bars, and shows them again.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.locator('.readerbar')).toHaveClass(/hidden/)
  await page.waitForTimeout(400) // (two taps closer than that are a double tap: a zoom)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.locator('.readerbar')).not.toHaveClass(/hidden/)
})

test('a picture the site refuses to the app is asked for as the site would; downloads keep the pictures (offline)', async ({ page, context }) => {
  const { viaApp } = await start(page, context, { refused: true })
  await openChapter(page)
  const third = page.locator('.comic.strip').getByRole('img', { name: 'Page 3 of 8' })
  await third.scrollIntoViewIfNeeded()
  await expect.poll(() => third.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800)
  expect(await third.getAttribute('src')).toMatch(/^blob:/)
  expect(viaApp).toEqual(['/c1/p3.svg https://www.royalroad.com/'])
  // Downloaded: every picture inside the chapter kept.
  await page.locator('.backbtn').click()
  await page.getByRole('button', { name: 'Download', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).novelReader.offlineList('m1')), { timeout: 15_000 }).toHaveLength(3)
  const kept: string = await page.evaluate(() => (window as any).novelReader.offlineGet('m1', 'ch-1'))
  expect((kept.match(/<img src="data:image\/svg\+xml;base64,/g) || []).length).toBe(PAGES)
  // Without a connection: the pictures are there.
  await context.route('https://img.test/**', r => r.abort('internetdisconnected'))
  await page.locator('.chapterrow', { hasText: 'Chapter 2:' }).first().click()
  await expect(page.locator('.comic.strip .comic-pic')).toHaveCount(PAGES)
  await expect.poll(() => page.locator('.comic.strip').getByRole('img', { name: 'Page 1 of 8' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800)
})

test('a novel chapter with an illustration stays a page of text', async ({ page, context }) => {
  await start(page, context)
  await page.evaluate(() => { (window as any).__textChapter = true })
  await openChapter(page)
  await expect(page.locator('.readercontent')).toContainText('The lantern light trembled')
  await expect(page.locator('.comic')).toHaveCount(0)
  await expect(page.locator('.tts-toggle')).toBeVisible()
})

test('page by page: a double tap zooms where it was made, and back; the page can be moved while zoomed', async ({ page, context }) => {
  await start(page, context)
  await page.evaluate(() => localStorage.setItem('comicMode:m1', JSON.stringify({ mode: 'pages', rtl: false })))
  await openChapter(page)
  const stage = page.locator('.comic.pages .comic-stage'), zoom = page.locator('.comic-zoom')
  await expect(page.locator('.comic.pages .comic-pageno')).toHaveText('1 / 8')
  const box = (await stage.boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 3)
  await expect(zoom).toHaveAttribute('style', /scale\(2\.5\)/)
  await expect(page.locator('.comic.pages')).toHaveClass(/zoomed/)
  // Zoomed: an edge tap does not turn the page, a drag moves it.
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height / 2)
  await expect(page.locator('.comic.pages .comic-pageno')).toHaveText('1 / 8')
  const before = await zoom.getAttribute('style')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2 - 60, { steps: 6 }); await page.mouse.up()
  expect(await zoom.getAttribute('style')).not.toBe(before)
  await page.waitForTimeout(400)
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await expect(zoom).toHaveAttribute('style', /scale\(1\)/)
  // Not zoomed: the right edge turns the page (left to right).
  await page.waitForTimeout(400)
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height / 2)
  await expect(page.locator('.comic.pages .comic-pageno')).toHaveText('2 / 8')
})

for (const [w, h] of [[1280, 800], [1024, 600], [800, 1000]] as const) test(`page by page, a whole page: all of it is in the window, top to bottom (${w} x ${h})`, async ({ page, context }) => {
  await page.setViewportSize({ width: w, height: h })
  await start(page, context)
  await page.evaluate(() => localStorage.setItem('comicMode:m1', JSON.stringify({ mode: 'pages', rtl: false })))
  await openChapter(page)
  const stage = page.locator('.comic.pages .comic-stage'), img = stage.getByRole('img', { name: 'Page 1 of 8' })
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800)
  await expect(page.locator('.comic.pages')).not.toHaveClass(/scrolls/)
  // (Up to 0.85.1 a page taller than the window was cut off at the bottom, with nothing to scroll.)
  if (w > h) await expect.poll(() => edges(page)).toEqual(['red', 'blue'])
  const m = await page.evaluate(() => {
    const st = document.querySelector('.comic-stage')!.getBoundingClientRect(), im = document.querySelector<HTMLImageElement>('.comic-pic img')!, b = im.getBoundingClientRect()
    const k = Math.min(b.width / im.naturalWidth, b.height / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k
    return { inside: b.top >= st.top - 1 && b.bottom <= st.bottom + 1 && b.left >= st.left - 1 && b.right <= st.right + 1, fit: getComputedStyle(im).objectFit, drawn: [Math.round(dw), Math.round(dh)], stage: [Math.round(st.width), Math.round(st.height)], bottom: Math.round(st.bottom), win: innerHeight, pageScrolls: document.documentElement.scrollHeight > innerHeight + 1 }
  })
  expect([m.inside, m.fit, m.pageScrolls]).toEqual([true, 'contain', false])
  // As large as the place allows: one of its two sizes is the place's.
  expect(m.drawn[0] === m.stage[0] || m.drawn[1] === m.stage[1]).toBe(true)
  expect(m.drawn[0]).toBeLessThanOrEqual(m.stage[0]); expect(m.drawn[1]).toBeLessThanOrEqual(m.stage[1])
  expect(m.bottom).toBeLessThanOrEqual(m.win)
  // (A narrow window: the page takes the width, with room above and under it; its two ends are on the screen.)
  if (w <= h) {
    const box = (await stage.boundingBox())!, top = box.y + (box.height - m.drawn[1]) / 2
    await expect.poll(async () => { const shot = pixels(await page.screenshot({ clip: { x: Math.round(box.x + box.width / 2) - 2, y: Math.round(top), width: 4, height: m.drawn[1] } })); return [colour(shot.at(2, 8)), colour(shot.at(2, shot.height - 8))] }).toEqual(['red', 'blue'])
  }
})

test('page by page at full width: the page scrolls down; Space goes down it, then on to the next; the wheel pushed again at its end too', async ({ page, context }) => {
  await start(page, context)
  await page.evaluate(() => localStorage.setItem('comicMode:m1', JSON.stringify({ mode: 'pages', rtl: false })))
  await openChapter(page)
  const pages = page.locator('.comic.pages'), stage = pages.locator('.comic-stage'), no = pages.locator('.comic-pageno')
  await expect(pages.getByRole('img', { name: 'Page 1 of 8' })).toBeVisible()
  await page.locator('.readersettings-btn').click()
  const settings = page.getByRole('dialog', { name: 'Reading settings' })
  await expect(settings.getByRole('radiogroup', { name: 'Page size' }).getByRole('radio', { name: 'Whole page' })).toHaveAttribute('aria-checked', 'true')
  // (The width is the strip's: not offered for a whole page.)
  await expect(settings.locator('.comic-width')).toHaveCount(0)
  await settings.getByRole('radio', { name: 'Full width' }).click()
  await expect(settings.locator('.comic-width')).toHaveText('820 px')
  await page.locator('.readerbar-title').click()
  await expect(pages).toHaveClass(/scrolls/)
  // The picture at the width chosen, taller than its place: the top is there, the bottom is further down.
  const img = stage.getByRole('img', { name: 'Page 1 of 8' })
  expect(Math.round((await img.boundingBox())!.width)).toBe(820)
  await expect.poll(() => edges(page)).toEqual(['red', expect.not.stringMatching(/^blue$/)])
  const first = await stageScroll(page)
  expect([first.top, first.max > 300]).toEqual([0, true])
  // Space: further down the page, to its end; then the next page, from its top.
  await page.keyboard.press(' ')
  await expect.poll(async () => (await stageScroll(page)).top).toBeGreaterThan(200)
  await settle(page)
  for (let i = 0; i < 4 && (await stageScroll(page)).top < first.max - 2; i++) { await page.keyboard.press(' '); await settle(page) }
  expect((await stageScroll(page)).top).toBeGreaterThanOrEqual(first.max - 2)
  await expect.poll(async () => (await edges(page))[1]).toBe('blue')
  await expect(no).toHaveText('1 / 8')
  await page.keyboard.press(' ')
  await expect(no).toHaveText('2 / 8')
  expect((await stageScroll(page)).top).toBe(0)
  // Shift and Space at the top: the page before.
  await page.keyboard.press('Shift+ ')
  await expect(no).toHaveText('1 / 8')
  // The wheel scrolls the page; pushed again once at the end, it turns it.
  const box = (await stage.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 3000)
  await expect.poll(async () => { const s = await stageScroll(page); return s.max - s.top }).toBeLessThanOrEqual(2)
  await expect(no).toHaveText('1 / 8')
  await page.waitForTimeout(450)
  await page.mouse.wheel(0, 120)
  await expect(no).toHaveText('2 / 8')
  await page.waitForTimeout(450)
  await page.mouse.wheel(0, -120)
  await expect(no).toHaveText('1 / 8')
  // The edges still turn the page. (The scroll bar is not an edge: a press on it is left to it.
  // The browser of the tests draws none, so a press beside the page's place stands for it.)
  await stage.evaluate(el => { const r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, clientX: r.right + 4, clientY: r.top + 200 })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, clientX: r.right + 4, clientY: r.top + 200 })) })
  await expect(no).toHaveText('1 / 8')
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2)
  await expect(no).toHaveText('2 / 8')
  // + makes it wider, as in the strip.
  await page.keyboard.press('+')
  await expect.poll(async () => Math.round((await stage.getByRole('img', { name: 'Page 2 of 8' }).boundingBox())!.width)).toBeGreaterThan(900)
  // Kept: the page size for every title, the way for this kind of title.
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('comicPrefs')))!)).toEqual({ width: 960, fit: 'width', strip: { mode: 'pages', rtl: false } })
})

test('a piece of a long strip read page by page: at full width by itself, and it scrolls to its end', async ({ page, context }) => {
  await start(page, context, { strip: true })
  await page.evaluate(() => localStorage.setItem('comicMode:m1', JSON.stringify({ mode: 'pages', rtl: false })))
  await openChapter(page)
  const pages = page.locator('.comic.pages'), stage = pages.locator('.comic-stage'), no = pages.locator('.comic-pageno')
  await expect.poll(() => stage.getByRole('img', { name: 'Page 1 of 8' }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(800)
  await expect(pages).not.toHaveClass(/scrolls/)
  await expect.poll(() => edges(page)).toEqual(['red', 'blue'])
  await page.keyboard.press('ArrowRight')
  await expect(no).toHaveText('2 / 8')
  // Five pages tall: fitted to the window it would be a ribbon. It takes the width and scrolls.
  await expect(pages).toHaveClass(/scrolls/)
  await expect.poll(() => stage.getByRole('img', { name: 'Page 2 of 8' }).evaluate((i: HTMLImageElement) => i.naturalHeight)).toBe(6000)
  expect(Math.round((await stage.getByRole('img', { name: 'Page 2 of 8' }).boundingBox())!.width)).toBe(820)
  const s = await stageScroll(page)
  expect([s.top, s.max > 5000]).toEqual([0, true])
  await expect.poll(async () => (await edges(page))[0]).toBe('red')
  await stage.evaluate(el => el.scrollTo(0, el.scrollHeight))
  await expect.poll(async () => (await edges(page))[1]).toBe('blue')
  // At its end, ↓ goes on: a page again, whole.
  await page.keyboard.press('ArrowDown')
  await expect(no).toHaveText('3 / 8')
  await expect(pages).not.toHaveClass(/scrolls/)
  await expect.poll(() => edges(page)).toEqual(['red', 'blue'])
})

test('the way of reading is kept by kind of title: a manga set left to right leaves the manhwa in its long strip', async ({ page, context }) => {
  await start(page, context, { library: [M, MANGA, PLAIN] })
  // (As 0.85.1 left it after a manga was read: one choice for everything, which opened every manhwa page by page.)
  await page.evaluate(() => localStorage.setItem('comicPrefs', JSON.stringify({ mode: 'pages', rtl: true, width: 960 })))
  await openChapter(page, 1, 'Solo Lantern')
  await expect(page.locator('.comic.strip')).toBeVisible()
  await expect(page.locator('.comic.strip')).toHaveAttribute('style', /--comic-w: 960px/)
  // A manga: page by page, from the right, by itself. Set left to right here.
  await page.locator('.backbtn').click()
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await openChapter(page, 1, 'Ink Blade')
  await expect(page.locator('.comic.pages.rtl')).toBeVisible()
  await page.locator('.readersettings-btn').click()
  await page.getByRole('dialog', { name: 'Reading settings' }).getByRole('radio', { name: 'Left to right' }).click()
  await expect(page.locator('.comic.pages')).not.toHaveClass(/rtl/)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('comicPrefs')))!)).toEqual({ width: 960, fit: 'screen', manga: { mode: 'pages', rtl: false } })
  // The manhwa: still its long strip.
  await page.locator('.backbtn').click()
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await openChapter(page, 2, 'Solo Lantern')
  await expect(page.locator('.comic.strip')).toBeVisible()
  await expect(page.locator('.comic.pages')).toHaveCount(0)
  // A title whose source does not say what it is opens as a strip; set page by page, it is so for
  // the titles like it, not for the manhwa.
  await page.locator('.backbtn').click()
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await openChapter(page, 1, 'Plain Tale')
  await expect(page.locator('.comic.strip')).toBeVisible()
  await page.locator('.readersettings-btn').click()
  await page.getByRole('dialog', { name: 'Reading settings' }).getByRole('radio', { name: 'Page by page' }).click()
  await expect(page.locator('.comic.pages')).toBeVisible()
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('comicPrefs')))!)).toEqual({ width: 960, fit: 'screen', manga: { mode: 'pages', rtl: false }, other: { mode: 'pages', rtl: false } })
  await page.locator('.backbtn').click()
  await page.locator('.sidebar').getByRole('button', { name: 'Library', exact: true }).click()
  await openChapter(page, 3, 'Solo Lantern')
  await expect(page.locator('.comic.strip')).toBeVisible()
})

for (const theme of ['Light', 'Dark'] as const) test(`the picture reader page by page meets WCAG AAA: a whole page, a page at full width, its settings (${theme} reading theme)`, async ({ page, context }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  await start(page, context)
  await page.evaluate(() => localStorage.setItem('comicMode:m1', JSON.stringify({ mode: 'pages', rtl: false })))
  await openChapter(page)
  await expect(page.locator('.comic.pages .comic-pic.ok')).toBeVisible()
  const tags = ['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21a', 'wcag21aa', 'wcag21aaa', 'wcag22aa', 'best-practice']
  const check = async () => { await page.waitForTimeout(300); return (await new AxeBuilder({ page }).include('main').withTags(tags).analyze()).violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')) }
  await page.locator('.readersettings-btn').click()
  const settings = page.getByRole('dialog', { name: 'Reading settings' })
  await settings.getByRole('button', { name: theme, exact: true }).click()
  expect(await check()).toEqual([])
  await settings.getByRole('radio', { name: 'Full width' }).click()
  await expect(page.locator('.comic.pages')).toHaveClass(/scrolls/)
  expect(await check()).toEqual([])
  await page.locator('.readerbar-title').click()
  await expect(settings).toHaveCount(0)
  expect(await check()).toEqual([])
  // The page that scrolls can be reached and moved from the keyboard.
  await expect(page.locator('.comic-stage')).toHaveAttribute('tabindex', '0')
  await expect(page.getByRole('group', { name: 'Page 1 of 8' })).toBeVisible()
})
