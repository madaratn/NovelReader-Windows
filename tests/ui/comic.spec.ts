import { test, expect, Page, BrowserContext } from '@playwright/test'
import { setup, novel } from './helpers'

// Chapters made of pictures (manhwa, manga, webtoons) open in the picture reader: one long strip,
// or page by page (right to left for manga); the place is kept by picture; a picture the site
// refuses to the app is asked for as the site's page would; downloads keep the pictures.
const base = novel('m1', 'Solo Lantern', 3)
const M = { ...base, genres: ['Manhwa'], source: { ...base.source, site: 'https://www.royalroad.com' } }
const PAGES = 8
// A page: a tall picture with its number (big enough not to look like a placeholder).
const svg = (ch: string, i: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200" viewBox="0 0 800 1200"><rect width="800" height="1200" fill="hsl(${(Number(i) * 40) % 360} 60% 45%)"/><text x="400" y="600" font-size="160" text-anchor="middle" fill="#fff">${ch}-${i}</text>${'<circle cx="100" cy="100" r="40" fill="#0003"/>'.repeat(30)}</svg>`

async function start(page: Page, context: BrowserContext, opts: { refused?: boolean, reading?: any } = {}) {
  const asked: string[] = [], viaApp: string[] = []
  await context.route('https://img.test/**', r => {
    const u = new URL(r.request().url()), [, ch, p] = /\/c(\d+)\/p(\d+)/.exec(u.pathname) || []
    asked.push(u.pathname)
    // Picture 3 of each chapter: only for the site's own pages (the app's plain request is refused).
    if (opts.refused && p === '3') return r.fulfill({ status: 403, body: 'hotlink' })
    return r.fulfill({ contentType: 'image/svg+xml', body: svg(ch, p) })
  })
  await page.exposeFunction('__asSite', async (url: string, referer: string) => {
    viaApp.push(new URL(url).pathname + ' ' + referer)
    const [, ch, p] = /\/c(\d+)\/p(\d+)/.exec(url) || []
    return Array.from(Buffer.from(svg(ch, p)))
  })
  await setup(page, { library: [M], reading: opts.reading || {} })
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
const openChapter = async (page: Page, n = 1) => {
  await page.locator('.libcard', { hasText: 'Solo Lantern' }).locator('.libtitle').click()
  await page.locator('.chapterrow', { hasText: 'Chapter ' + n + ':' }).first().click()
}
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
