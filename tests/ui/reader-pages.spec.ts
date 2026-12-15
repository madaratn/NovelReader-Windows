import { test, expect, Page } from '@playwright/test'
import { setup, novel } from './helpers'

// A novel page by page (like a book), and a chapter that scrolls by itself.
const LONG = (n: number, word = 'The lantern light trembled across the old stone corridor as the travellers paused to listen.') =>
  '<p>' + Array.from({ length: n }, (_, i) => `Paragraph ${i + 1}. ${word} ${word}`).join('</p><p>') + '</p>'

async function start(page: Page, prefs: any, extra: { reading?: any, rtl?: boolean, phone?: boolean } = {}) {
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)], reading: extra.reading || {}, storage: { readerPrefs: JSON.stringify({ theme: 'dark', size: 20, leading: 1.85, width: 'medium', font: 'serif', ...prefs }) } })
  await page.addInitScript(({ rtl, phone, html }) => {
    const w = window as any
    w.__chapterOverride = rtl ? '<p>' + Array.from({ length: 160 }, (_, i) => 'الفقرة ' + (i + 1) + '. ارتجف ضوء الفانوس عبر الممر الحجري القديم بينما توقف المسافرون للاستماع.').join('</p><p>') + '</p>' : html
    if (phone) w.Capacitor = { Plugins: { Player: { volumeKeys: async (o: any) => { (w.__volumeKeys ||= []).push(o.on) } } } }
  }, { rtl: !!extra.rtl, phone: !!extra.phone, html: LONG(160) })
  await page.goto('/')
  await expect(page.locator('.libcard', { hasText: 'The Lantern Road' })).toBeVisible()
}
const openChapter = async (page: Page, n = 1) => {
  await page.locator('.libcard', { hasText: 'The Lantern Road' }).locator('.libtitle').click()
  await page.locator('.chapterrow', { hasText: 'Chapter ' + n + ':' }).first().click()
}
const where = (page: Page) => page.locator('.pagedfoot-no').innerText()
const pages = async (page: Page) => Number(/of (\d+)/.exec(await where(page))![1])
// The page the footer names is the one on screen (its slide has ended).
const settled = (page: Page) => expect.poll(() => page.evaluate(() => { const el = document.querySelector('.readercontent') as HTMLElement, n = Number(/Page (\d+)/.exec(document.querySelector('.pagedfoot-no')!.textContent!)![1]) - 1; return Math.abs(Math.abs(el.scrollLeft) - n * (el.clientWidth + 48)) < 1 })).toBe(true)
// The first words of the page shown, and whether they are on the page shown now.
const topWords = (page: Page) => page.evaluate(() => {
  const el = document.querySelector('.readercontent') as HTMLElement, b = el.getBoundingClientRect()
  const r = (document as any).caretRangeFromPoint(b.left + 6, b.top + 4) as Range
  const p = (r.startContainer.parentElement as HTMLElement).closest('p')!
  return { i: [...el.querySelectorAll('p')].indexOf(p), off: r.startOffset }
})
const onScreen = (page: Page, w: { i: number, off: number }) => page.evaluate(w => {
  const el = document.querySelector('.readercontent') as HTMLElement, b = el.getBoundingClientRect()
  const tn = el.querySelectorAll('p')[w.i].firstChild as Text
  const r = document.createRange(); r.setStart(tn, w.off); r.setEnd(tn, Math.min(tn.length, w.off + 1))
  const q = r.getClientRects()[0]; return q.left >= b.left - 1 && q.right <= b.right + 1 && q.top >= b.top - 1 && q.bottom <= b.bottom + 1
}, w)

test('page by page: keys, edges, the last page leads to the next chapter, back into the previous one at its last page; the place is kept', async ({ page }) => {
  await start(page, { flow: 'pages' })
  await openChapter(page)
  await expect(page.locator('.readerpage')).toHaveClass(/flow-pages/)
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  const n = await pages(page)
  expect(n).toBeGreaterThan(3)
  // Nothing scrolls: the chapter is in pages.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(2)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 2 of ${n}`)
  await page.keyboard.press('Space')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 3 of ${n}`)
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 4 of ${n}`)
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 3 of ${n}`)
  // The edges of the page: right is the next page, left the previous one.
  const box = (await page.locator('.readercontent').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height / 2)
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 4 of ${n}`)
  await page.mouse.click(box.x + box.width * 0.08, box.y + box.height / 2)
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 3 of ${n}`)
  // What is shown is that page (the text of a later paragraph is in view).
  expect(await page.locator('.readercontent').evaluate((el: HTMLElement) => Math.abs(el.scrollLeft))).toBeGreaterThan(0)
  // The place: the same share of the chapter as when it scrolls.
  await expect.poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('reading:n1')))!).scroll).toBeCloseTo(2 / (n - 1), 2)
  // The last page, then the next chapter at its first page.
  await page.keyboard.press('End')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${n} of ${n}`)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 2')
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  // Back from its first page: the previous chapter, at its last page.
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 1')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${n} of ${n}`)
  // A bigger text: more pages, and the page shown still starts with… the same words, on screen.
  await page.keyboard.press('Home')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await settled(page)
  const words = await topWords(page)
  await page.keyboard.press('+'); await page.keyboard.press('+'); await page.keyboard.press('+')
  await expect.poll(() => pages(page)).toBeGreaterThan(n)
  expect(await onScreen(page, words)).toBe(true)
  await page.keyboard.press('-'); await page.keyboard.press('-'); await page.keyboard.press('-')
  await expect.poll(() => pages(page)).toBe(n)
  expect(await onScreen(page, words)).toBe(true)
  // The window made narrower (a phone turned): the same.
  await page.setViewportSize({ width: 900, height: 860 })
  await expect.poll(() => onScreen(page, words)).toBe(true)
})

test('page by page and scrolling share the place; the middle of the page shows and hides the bars', async ({ page }) => {
  await start(page, { flow: 'scroll' })
  await openChapter(page)
  // Halfway down while scrolling…
  await page.evaluate(() => window.scrollTo({ top: (document.documentElement.scrollHeight - window.innerHeight) / 2 }))
  await expect.poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('reading:n1')))!).scroll).toBeCloseTo(0.5, 1)
  // …pages: about the middle page.
  await page.locator('.readersettings-btn').click()
  await page.getByRole('radio', { name: 'Pages' }).click()
  await page.locator('.readerbar-title').click()
  await expect(page.locator('.readerpage')).toHaveClass(/flow-pages/)
  const n = await pages(page), p = Number(/Page (\d+)/.exec(await where(page))![1]) - 1
  expect(Math.abs(p / (n - 1) - 0.5)).toBeLessThan(0.1)
  await expect(page.locator('.autoscroll-toggle')).toHaveCount(0) // (scrolling by itself is for a chapter that scrolls)
  // Hidden bars give their room to the text (taller pages), the page keeps its first words, nothing scrolls.
  await settled(page)
  const words = await topWords(page), tall = (await page.locator('.readercontent').boundingBox())!.height
  const box = (await page.locator('.readercontent').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.locator('.readerbar')).toBeHidden()
  await expect.poll(async () => (await page.locator('.readercontent').boundingBox())!.height).toBeGreaterThan(tall + 30)
  expect(await onScreen(page, words)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1)
  await expect(page.locator('.pagedfoot input[type=range]')).toHaveCSS('opacity', '0')
  await page.waitForTimeout(300)
  const box2 = (await page.locator('.readercontent').boundingBox())!
  await page.mouse.click(box2.x + box2.width / 2, box2.y + box2.height / 2)
  await expect(page.locator('.readerbar')).toBeVisible()
  expect(await onScreen(page, words)).toBe(true)
  // Back to scrolling: the chapter is where the page was, its first words near the top.
  await page.locator('.readersettings-btn').click()
  await page.getByRole('radio', { name: 'Scrolling' }).click()
  await page.locator('.readerbar-title').click()
  await expect(page.locator('.readerpage')).not.toHaveClass(/flow-pages/)
  const at = await page.evaluate(w => {
    const tn = document.querySelectorAll('.readercontent p')[w.i].firstChild as Text
    const r = document.createRange(); r.setStart(tn, w.off); r.setEnd(tn, Math.min(tn.length, w.off + 1))
    return r.getClientRects()[0].top
  }, words)
  expect(at).toBeGreaterThan(40)
  expect(at).toBeLessThan(260)
})

test('a text written right to left turns its pages the other way', async ({ page }) => {
  await start(page, { flow: 'pages' }, { rtl: true })
  await openChapter(page)
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  const n = await pages(page)
  expect(n).toBeGreaterThan(2)
  expect(await page.locator('.readercontent').evaluate((el: HTMLElement) => el.style.direction)).toBe('rtl')
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 2 of ${n}`)
  const box = (await page.locator('.readercontent').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.08, box.y + box.height / 2) // the left edge: the next page
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 3 of ${n}`)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 2 of ${n}`)
})

test('scrolling by itself: it scrolls, a key pauses it, faster and slower, then on into the next chapter', async ({ page }) => {
  await start(page, { flow: 'scroll', autoSpeed: 10 })
  await openChapter(page)
  await page.getByRole('button', { name: 'Scroll by itself' }).click()
  const bar = page.getByRole('toolbar', { name: 'Scrolling by itself' })
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Speed 10')
  const y0 = await page.evaluate(() => window.scrollY)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y0 + 60)
  // The place is saved while it scrolls (not only once it stops).
  await expect.poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('reading:n1')))!).scroll, { timeout: 4000 }).toBeGreaterThan(0)
  // A key (or a hand on the page) pauses it.
  await page.keyboard.press('ArrowDown')
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Paused')
  const y1 = await page.evaluate(() => window.scrollY)
  await page.waitForTimeout(500)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y1)).toBeLessThan(80) // (the key's own step, no more)
  await bar.getByRole('button', { name: 'Slower' }).click()
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Paused')
  await bar.getByRole('button', { name: 'Go on' }).click()
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Speed 9')
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('readerPrefs')))!).autoSpeed).toBe(9)
  // The wheel pauses it too; its own buttons do not.
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, 120)
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Paused')
  await bar.getByRole('button', { name: 'Go on' }).click()
  await bar.getByRole('button', { name: 'Faster' }).click()
  await bar.getByRole('button', { name: 'Slower' }).click()
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Speed 9')
  // Near the end: on into the next chapter, still scrolling.
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight - window.innerHeight - 40 }))
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 2', { timeout: 10_000 })
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Speed 9')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(30)
  // Paused, then the next chapter by hand: still paused (a pause is the reader's choice).
  await bar.getByRole('button', { name: 'Pause' }).click()
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }))
  await page.locator('.readernext').click()
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 3')
  await expect(bar.locator('.autoscroll-speed')).toHaveText('Paused')
  await bar.getByRole('button', { name: 'Stop scrolling by itself' }).click()
  await expect(bar).toHaveCount(0)
})

test('scrolling by itself keeps the screen on while it scrolls, and only then', async ({ page }) => {
  // (Reading itself keeps the screen on for a while after each touch: not here, to see the scrolling alone.)
  await start(page, { flow: 'scroll', autoSpeed: 5, awake: 'system' })
  await page.addInitScript(() => { const w = window as any; const set = () => { if (w.novelReader && !w.novelReader.__awakeWrapped) { w.novelReader.keepAwake = async (on: boolean) => { (w.__awake ||= []).push(on); return on }; w.novelReader.__awakeWrapped = true } }; set(); setInterval(set, 50) })
  await page.reload()
  await openChapter(page)
  await page.getByRole('button', { name: 'Scroll by itself' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__awake?.at(-1))).toBe(true)
  const bar = page.getByRole('toolbar', { name: 'Scrolling by itself' })
  await bar.getByRole('button', { name: 'Pause' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__awake?.at(-1))).toBe(false)
  await bar.getByRole('button', { name: 'Go on' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__awake?.at(-1))).toBe(true)
  await page.locator('.backbtn').click()
  await expect.poll(() => page.evaluate(() => (window as any).__awake?.at(-1))).toBe(false)
})

test('while reading, the screen stays on (and bright) for the time chosen after the last touch, then the PC decides again', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => { const w = window as any; const set = () => { if (w.novelReader && !w.novelReader.__awakeWrapped) { w.novelReader.keepAwake = async (on: boolean) => { (w.__awake ||= []).push(on); return on }; w.novelReader.__awakeWrapped = true } }; set(); setInterval(set, 50) })
  await start(page, { flow: 'scroll' })
  const awake = () => page.evaluate(() => (window as any).__awake?.at(-1))
  await openChapter(page)
  await expect.poll(awake).toBe(true)
  // 15 minutes by default: still on after 14 without a touch, off after 15.
  await page.clock.fastForward('14:00')
  expect(await awake()).toBe(true)
  await page.clock.fastForward('01:30')
  await expect.poll(awake).toBe(false)
  // Reading on (a scroll) turns it back on.
  await page.mouse.wheel(0, 300)
  await expect.poll(awake).toBe(true)
  // Always: as long as the book is open.
  await page.locator('.readersettings-btn').click()
  await page.getByRole('radio', { name: 'Always' }).click()
  await page.clock.fastForward('45:00')
  expect(await awake()).toBe(true)
  // System: as the PC decides.
  await page.getByRole('radio', { name: 'System' }).click()
  await expect.poll(awake).toBe(false)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('readerPrefs') || '{}').awake)).toBe('system')
  // 5 minutes; leaving the book lets go at once. No brightness on a PC.
  await page.getByRole('radio', { name: '5 min', exact: true }).click()
  await expect.poll(awake).toBe(true)
  await expect(page.getByRole('slider', { name: 'Reading brightness' })).toHaveCount(0)
  await page.locator('.backbtn').click()
  await expect.poll(awake).toBe(false)
})

test('on the phone, the volume buttons turn the pages when asked (and only in the reader)', async ({ page }) => {
  await start(page, { flow: 'pages' }, { phone: true })
  await openChapter(page)
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  await page.locator('.readersettings-btn').click()
  await page.getByRole('checkbox', { name: 'The volume buttons turn the pages' }).check()
  await page.locator('.readerbar-title').click()
  await expect.poll(() => page.evaluate(() => (window as any).__volumeKeys?.at(-1))).toBe(true)
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('nrVolume'), { dir: 1 })))
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 2 of \d+$/)
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event('nrVolume'), { dir: -1 })))
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  // Reading aloud: the volume buttons are the volume again (and turn pages once it is closed).
  await page.locator('.tts-toggle').click()
  await expect.poll(() => page.evaluate(() => (window as any).__volumeKeys?.at(-1))).toBe(false)
  await page.locator('.tts-close').click()
  await expect.poll(() => page.evaluate(() => (window as any).__volumeKeys?.at(-1))).toBe(true)
  // Out of the reader: the volume buttons are the volume again.
  await page.locator('.backbtn').click()
  await expect.poll(() => page.evaluate(() => (window as any).__volumeKeys?.at(-1))).toBe(false)
})

test('in pages, finding a word and reading aloud turn to the page with the text; a highlight leaves the page where it is', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    class U { text: string; rate = 1; voice: any = null; lang = ''; onend: any; onerror: any; _x = false; constructor(t: string) { this.text = t } }
    w.SpeechSynthesisUtterance = U
    let cur: any = null
    const ss = { getVoices: () => [{ name: 'Zira', lang: 'en-US', voiceURI: 'zira', localService: true }], addEventListener() {}, removeEventListener() {},
      speak(u: any) { cur = u; if (w.__ttsHold) return; setTimeout(() => { if (cur === u && !u._x) { cur = null; u.onend && u.onend() } }, 30) },
      cancel() { if (cur) { const u = cur; u._x = true; cur = null; u.onerror && u.onerror({ error: 'interrupted' }) } }, pause() {}, resume() {}, speaking: false, paused: false }
    Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true })
  })
  await start(page, { flow: 'pages' })
  const html = LONG(120).replace('Paragraph 95.', 'Paragraph 95. The quartermaster')
  await page.evaluate(h => { (window as any).__chapterOverride = h }, html)
  await openChapter(page)
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  const n = await pages(page)
  const onPage = (sel: string) => page.evaluate(s => { const el = document.querySelector(s)!, a = document.querySelector('.readercontent')!.getBoundingClientRect(), r = el.getClientRects()[0]; return r.left >= a.left - 1 && r.right <= a.right + 1 }, sel)
  // Find: the word late in the chapter brings its page.
  await page.keyboard.press('Control+f')
  await page.keyboard.type('quartermaster')
  await expect(page.locator('.findcount')).toHaveText('1 of 1')
  await expect.poll(async () => Number(/Page (\d+)/.exec(await where(page))![1])).toBeGreaterThan(Math.floor(n * 0.6))
  await expect.poll(() => page.evaluate(() => { const r = [...(CSS as any).highlights.get('nr-find-current')][0].getClientRects()[0], a = document.querySelector('.readercontent')!.getBoundingClientRect(); return r.left >= a.left - 1 && r.right <= a.right + 1 })).toBe(true)
  await page.keyboard.press('Escape')
  // Reading aloud from the start: the pages follow the paragraph being read.
  await page.keyboard.press('Home')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page 1 of ${n}`)
  await page.locator('.tts-toggle').click()
  await page.locator('.tts-play').click()
  await expect.poll(async () => Number(/Page (\d+)/.exec(await where(page))![1]), { timeout: 10_000 }).toBeGreaterThan(2)
  await page.evaluate(() => { (window as any).__ttsHold = true })
  await page.waitForTimeout(700)
  await expect.poll(() => onPage('.readercontent .tts-current')).toBe(true)
  // A tap on the edge turns the page and does not make the reading jump back to the tapped paragraph.
  const pos = await page.locator('.tts-pos').innerText()
  const box = (await page.locator('.readercontent').boundingBox())!
  const before = Number(/Page (\d+)/.exec(await where(page))![1])
  await page.mouse.click(box.x + box.width * 0.92, box.y + box.height / 2)
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${before + 1} of ${n}`)
  await page.waitForTimeout(300)
  await expect(page.locator('.tts-pos')).toHaveText(pos)
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${before + 1} of ${n}`)
  await page.locator('.tts-close').click()
  // A highlight: the selection bar comes, the page stays.
  const here = await where(page)
  await expect.poll(() => page.evaluate(() => { const el = document.querySelector('.readercontent') as HTMLElement; return Math.abs(el.scrollLeft) % (el.clientWidth + 48) })).toBe(0)
  await page.evaluate(() => {
    const a = document.querySelector('.readercontent')!.getBoundingClientRect()
    const p = [...document.querySelectorAll('.readercontent p')].find(e => { const r = e.getClientRects()[0]; return r && r.left >= a.left - 1 && r.right <= a.right + 1 })!
    const r = document.createRange(); r.setStart(p.firstChild!, 0); r.setEnd(p.firstChild!, 9)
    const sel = window.getSelection()!; sel.removeAllRanges(); sel.addRange(r)
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await expect(page.locator('.selbar')).toBeVisible()
  await page.locator('.selcolor.c-green').click()
  await expect(page.locator('.selsaved')).toHaveText('Highlighted')
  await page.waitForTimeout(400)
  expect(await where(page)).toBe(here)
})

test('on a phone, the toolbar keeps all its buttons and scrolling by itself starts from the reading settings', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await start(page, { flow: 'scroll' }, { phone: true })
  await openChapter(page)
  await expect(page.locator('.autoscroll-toggle')).toBeHidden()
  // Every tool of the bar is inside the screen (none pushed off the edge).
  const out = await page.evaluate(() => [...document.querySelectorAll('.readertools > *')].filter(e => (e as HTMLElement).offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.left < 0 || r.right > innerWidth + 1).length)
  expect(out).toBe(0)
  await page.locator('.readersettings-btn').click()
  await page.getByRole('button', { name: 'Scroll by itself' }).click()
  await expect(page.locator('.readersettings')).toHaveCount(0)
  const bar = page.getByRole('toolbar', { name: 'Scrolling by itself' })
  await expect(bar.locator('.autoscroll-speed')).toHaveText(/^Speed \d+$/)
  // Its own buttons, touched, do not pause it.
  await bar.getByRole('button', { name: 'Faster' }).dispatchEvent('touchstart')
  await bar.getByRole('button', { name: 'Faster' }).click()
  await expect(bar.locator('.autoscroll-speed')).toHaveText(/^Speed \d+$/)
  // In pages, the settings offer no "scroll by itself".
  await bar.getByRole('button', { name: 'Stop scrolling by itself' }).click()
  await page.locator('.readersettings-btn').click()
  await page.getByRole('radio', { name: 'Pages' }).click()
  await expect(page.locator('.readersettings').getByRole('button', { name: 'Scroll by itself' })).toHaveCount(0)
  // (Switched to pages with the settings panel still open, hanging below the screen: once it is
  // closed, the pages are the same and a page turned stays turned.)
  // (The pages start where the scrolling had got to: page 1, or further on a slower machine.)
  const tall = (await page.locator('.readercontent').boundingBox())!.height
  await page.locator('.readerbar-title').click()
  await expect(page.locator('.readersettings')).toHaveCount(0)
  const pageNo = async () => Number(/^Page (\d+) of \d+$/.exec(await page.locator('.pagedfoot-no').innerText())?.[1])
  await expect.poll(pageNo).toBeGreaterThan(0)
  const from = await pageNo()
  await page.keyboard.press('ArrowRight')
  await expect.poll(pageNo).toBe(from + 1)
  await page.waitForTimeout(700)
  expect(await pageNo()).toBe(from + 1)
  expect((await page.locator('.readercontent').boundingBox())!.height).toBe(tall)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1)
})

test('the last page of the last chapter: the way forward is greyed, and trying it says there is nothing more for now', async ({ page }) => {
  await start(page, { flow: 'pages' })
  await openChapter(page, 3)
  await expect(page.locator('.pagedfoot-no')).toHaveText(/^Page 1 of \d+$/)
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled()
  await page.keyboard.press('End')
  const n = await pages(page)
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${n} of ${n}`)
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.pagedfoot-no')).toHaveText('This is the last chapter for now.')
  await expect(page.locator('.readerbar-title small')).toContainText('Chapter 3')
  await expect(page.locator('.pagedfoot-no')).toHaveText(`Page ${n} of ${n}`, { timeout: 4000 })
  // One page back: the way forward again.
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled()
})
