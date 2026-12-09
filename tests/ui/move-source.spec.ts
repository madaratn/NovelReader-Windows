import { test, expect, Page } from '@playwright/test'
import { setup, novel } from './helpers'

// Moving a novel to another source: its place (the chapter with the same number), its
// notes and its downloaded chapters go with it; undo puts everything back. A title whose
// source no longer answers says so, with the way out.
const SS = novel('n1', 'Shadow Slave', 30) // on "Royal Road" (src1)
const DAY = 86400e3

async function start(page: Page, extra: { library?: any[], storage?: Record<string, string> } = {}) {
  await setup(page, {
    library: extra.library || [SS], reading: { n1: { index: 19, scroll: 0.4 } }, // reading "Chapter 20"
    storage: {
      annotations: JSON.stringify([
        { id: 'a1', novelId: 'n1', novelName: 'Shadow Slave', chapterPath: 'ch-20', chapterIndex: 19, chapterTitle: 'Chapter 20: The Road', kind: 'bookmark', para: 3, text: 'The lantern light', at: Date.now() - DAY },
        { id: 'a2', novelId: 'n1', novelName: 'Shadow Slave', chapterPath: 'ch-25', chapterIndex: 24, chapterTitle: 'Chapter 25: The Road', kind: 'highlight', para: 1, start: 0, end: 9, text: 'Paragraph', note: 'Keep this', color: 'green', at: Date.now() - DAY }]),
      ...(extra.storage || {})
    }
  })
  await page.addInitScript(() => {
    const w = window as any
    // Two chapters of the old source downloaded.
    if (!sessionStorage.getItem('__offseed')) { sessionStorage.setItem('__offline', JSON.stringify({ n1: { 'ch-20': '<p>twenty</p>', 'ch-21': '<p>twenty-one</p>' } })); sessionStorage.setItem('__offseed', '1') }
    // The other sources number their list with a prologue first, under other addresses.
    const base = w.novelReader.parseNovel
    w.novelReader.parseNovel = async (pl: any, path: string) => {
      if (String(path).startsWith('/novel/ss-')) { await new Promise(r => setTimeout(r, 120)); return { name: 'Shadow Slave', author: 'Guiltythree', cover: '', genres: 'Action, Mystery', chapters: [{ name: 'Prologue', path: 'p0' }, ...Array.from({ length: 40 }, (_, i) => ({ name: 'Ch. ' + (i + 1) + ' - Light', path: 'b-' + (i + 1) }))] } }
      if (pl?.id === 'src1' && w.__src1Down) throw new Error('site down')
      return base(pl, path)
    }
  })
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
}
const ls = (page: Page, k: string) => page.evaluate(k => localStorage.getItem(k), k)

test('a novel moves to another source with its place, its notes and its downloads; undo puts it back', async ({ page }) => {
  await start(page)
  await page.locator('.libcard', { hasText: 'Shadow Slave' }).locator('.libtitle').click()
  await page.getByRole('button', { name: 'Change source' }).click()
  const box = page.getByRole('dialog', { name: 'Move to another source' })
  await expect(box).toContainText('“Shadow Slave” is read on Royal Road.')
  // The English and multi-language sources are searched; the ones with the same title are listed.
  await expect(box.locator('.searchstatus')).toContainText('7 sources have this title', { timeout: 15_000 })
  await expect(box.locator('.searchstatus')).toContainText('1 source did not answer.')
  await expect(box.locator('.move-hit')).toHaveCount(7)
  await expect(box.locator('.move-hit').first()).toContainText('EN Source 2')
  // One of them: its chapters, and where the reading goes on (the same chapter number, after its prologue).
  await box.locator('.move-hit').first().getByRole('button', { name: 'See' }).click()
  await expect(box.locator('.move-detail')).toContainText('41 chapters · the last one: “Ch. 40 - Light”')
  await expect(box.locator('.move-land')).toContainText('You continue at “Ch. 20 - Light”. Same chapter number.')
  await box.getByRole('button', { name: 'Move here' }).click()
  await expect(box).toHaveCount(0)
  await expect(page.locator('.move-toast')).toContainText('“Shadow Slave” is now read on EN Source 2. You continue at “Ch. 20 - Light”. 2 downloaded chapters came along.')
  // The page is the new one: its source, its chapters, the same place.
  await expect(page.locator('.novelhead-meta p').first()).toContainText('EN Source 2')
  await expect(page.locator('.chaptercount')).toHaveText('41 chapters')
  await expect(page.locator('.chapterrow.current')).toContainText('Ch. 20 - Light')
  const id = 'src2:/novel/ss-2'
  expect(JSON.parse((await ls(page, 'reading:' + id))!)).toMatchObject({ index: 20, path: 'b-20', scroll: 0.4 })
  expect(await ls(page, 'reading:n1')).toBeNull()
  const lib = JSON.parse((await ls(page, 'library'))!)
  expect(lib.map((n: any) => n.id)).toEqual([id])
  expect(lib[0]).toMatchObject({ name: 'Shadow Slave', source: { id: 'src2' }, chapterCount: 41, movedFrom: { id: 'n1', source: 'Royal Road' } })
  expect(lib[0].genres).toEqual(expect.arrayContaining(['Action', 'Mystery']))
  const notes = JSON.parse((await ls(page, 'annotations'))!)
  expect(notes.map((a: any) => [a.novelId, a.chapterPath, a.chapterIndex])).toEqual([[id, 'b-20', 20], [id, 'b-25', 25]])
  expect(await page.evaluate(id => (window as any).novelReader.offlineList(id), id)).toEqual(['b-20', 'b-21'])
  await expect(page.getByRole('button', { name: /2 saved passages/ })).toBeVisible()
  // Undo: the old source, the old place, the old notes.
  await page.locator('.move-toast').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.novelhead-meta p').first()).toContainText('Royal Road')
  await expect(page.locator('.chapterrow.current')).toContainText('Chapter 20: The Road')
  expect(JSON.parse((await ls(page, 'library'))!).map((n: any) => n.id)).toEqual(['n1'])
  expect(JSON.parse((await ls(page, 'reading:n1'))!)).toMatchObject({ index: 19, path: 'ch-20' })
  expect(await ls(page, 'reading:' + id)).toBeNull()
  expect(JSON.parse((await ls(page, 'annotations'))!).map((a: any) => [a.novelId, a.chapterPath])).toEqual([['n1', 'ch-20'], ['n1', 'ch-25']])
  expect(await page.evaluate(() => (window as any).novelReader.offlineList('n1'))).toEqual(['ch-20', 'ch-21'])
  expect(await page.evaluate(id => (window as any).novelReader.offlineList(id), id)).toEqual([])
})

test('a title whose source no longer answers says so, in the library and on its page, with the way out', async ({ page }) => {
  // Three failed checks for new chapters over three days.
  await start(page, { library: [{ ...SS, fails: 2, failSince: Date.now() - 3 * DAY }] })
  await page.evaluate(() => { (window as any).__src1Down = true })
  const card = page.locator('.libcard', { hasText: 'Shadow Slave' })
  await expect(card.locator('.lib-trouble')).toHaveCount(0) // two failures: not yet
  await page.getByRole('button', { name: 'Check for new chapters' }).click()
  await expect(card.locator('.lib-trouble')).toContainText('Source silent for 3 days')
  // Its page says it too; the button opens the move.
  await card.locator('.libtitle').click()
  await expect(page.locator('.trouble-bar')).toContainText('Royal Road has not answered for 3 days: its chapters may not open any more.')
  await page.locator('.trouble-bar').getByRole('button', { name: 'Find it on another source' }).click()
  await expect(page.getByRole('dialog', { name: 'Move to another source' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Move to another source' })).toHaveCount(0)
  // The source answers again: the notice goes.
  await page.evaluate(() => { (window as any).__src1Down = false })
  await page.locator('.backbtn').click()
  await page.getByRole('button', { name: 'Check for new chapters' }).click()
  await expect(card.locator('.lib-trouble')).toHaveCount(0)
  expect(JSON.parse((await ls(page, 'library'))!)[0]).toMatchObject({ fails: 0 })
})

test('a source set aside by the check: its titles show the way out at once', async ({ page }) => {
  await start(page, { storage: { bookFails: JSON.stringify({ src1: { n: 3, at: Date.now() - DAY } }) } })
  const card = page.locator('.libcard', { hasText: 'Shadow Slave' })
  await expect(card.locator('.lib-trouble')).toContainText('Source silent for 3 days')
  await card.locator('.lib-trouble').getByRole('button', { name: 'Change source' }).click()
  await expect(page.getByRole('dialog', { name: 'Move to another source' })).toBeVisible()
})

test('a chapter that does not load offers "Change source": the novel moves and that chapter opens there', async ({ page }) => {
  await start(page)
  // The old source no longer gives its chapters.
  await page.evaluate(() => { const w = window as any, real = w.novelReader.parseChapter; w.novelReader.parseChapter = async (pl: any, path: string) => { if (pl?.id === 'src1') throw new Error("Error invoking remote method 'plugin:parseChapter': Error: Content not found (404), it may have been removed from this source."); return real(pl, path) } })
  await page.locator('.libcard', { hasText: 'Shadow Slave' }).locator('.libtitle').click()
  await page.locator('.chapterrow', { hasText: 'Chapter 25:' }).click()
  const alert = page.locator('[role=alert]')
  await expect(alert).toContainText('Could not load chapter:')
  await expect(alert.getByRole('button', { name: 'Pass the site check' })).toHaveCount(0) // (not a site check)
  await alert.getByRole('button', { name: 'Change source' }).click()
  const box = page.getByRole('dialog', { name: 'Move to another source' })
  await expect(box.locator('.searchstatus')).toContainText('7 sources have this title', { timeout: 15_000 })
  await box.locator('.move-hit').first().getByRole('button', { name: 'See' }).click()
  await box.getByRole('button', { name: 'Move here' }).click()
  await expect(box).toHaveCount(0)
  // Chapter 25 there (after its prologue), open in the reader.
  await expect(page.locator('.readerbar-title small')).toHaveText('Ch. 25 - Light')
  await expect(page.locator('[role=alert]')).toHaveCount(0)
  expect(JSON.parse((await ls(page, 'library'))!).map((n: any) => n.id)).toEqual(['src2:/novel/ss-2'])
})

test('offline: no "Change source" in the chapter error (another source would not help)', async ({ page, context }) => {
  await start(page)
  await page.evaluate(() => { (window as any).novelReader.parseChapter = async () => { throw new Error('Content not found (404), it may have been removed from this source.') } })
  await page.locator('.libcard', { hasText: 'Shadow Slave' }).locator('.libtitle').click()
  await context.setOffline(true)
  await page.locator('.chapterrow', { hasText: 'Chapter 26:' }).click()
  await expect(page.locator('[role=alert]')).toContainText('You are offline and this chapter is not downloaded.')
  await expect(page.getByRole('button', { name: 'Change source' })).toHaveCount(1) // (the page's own button only)
  await expect(page.locator('[role=alert]').getByRole('button', { name: 'Change source' })).toHaveCount(0)
  await context.setOffline(false)
})
