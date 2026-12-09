import fs from 'fs'
import { test, expect, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'

// Your own lists on the phone (features/lists.tsx): "Add to a list" on a title's page (a sheet from
// the bottom), "My lists" under More, sharing through Android's share sheet; a video source that
// does not work now is said on the library card.
const NOTES = (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || ''

async function phone(page: Page, storage: Record<string, string> = {}) {
  await quietCatalogues(page)
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const p = new URL(r.request().url()).pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 2 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }, { id: '43', name: 'LaMovie', lang: 'en', type: 'anime', pkg: 'lamovie' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/' + n, episode_number: n })))
    return json([])
  })
  await page.addInitScript(({ notes, storage }) => {
    const w = window as any
    w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { Link: { shareText: async (o: any) => { w.__shared = o } } } }
    if (!sessionStorage.getItem('__seeded')) {
      localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en')
      localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series')
      localStorage.setItem('seriesLibrary', JSON.stringify([
        { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() },
        { id: 'series2', name: 'The Bear', sourceId: '43', sourceName: 'LaMovie', url: '/series/2', thumbnail: '', episodes: 3, addedAt: Date.now() - 1000 }]))
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v)
      sessionStorage.setItem('__seeded', '1')
    }
  }, { notes: NOTES, storage })
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/android/)
}

test('Android: a list made from a title page, found under More › My lists, shared through Android', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await phone(page)
  await page.locator('.libcard', { hasText: 'Lanterns' }).locator('.libtitle').click()
  await page.locator('.media-hero').getByRole('button', { name: 'Add to a list' }).click()
  const sheet = page.locator('.ul-sheet')
  // A sheet from the bottom of the screen, the whole width.
  const box = await sheet.boundingBox(), vp = page.viewportSize()!
  expect(Math.round(box!.width)).toBe(vp.width)
  expect(Math.round(box!.y + box!.height)).toBe(vp.height)
  await sheet.getByRole('textbox', { name: 'List name' }).fill('À voir')
  await sheet.getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.ul-toast')).toContainText('List “À voir” created with “Lanterns”.')
  // The toast's button opens the list.
  await page.locator('.ul-toast').getByRole('button', { name: 'Open the list' }).click()
  await expect(page.locator('.ul-head h1')).toHaveText('À voir')
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Lanterns'])
  // Under More: My lists.
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await expect(page.locator('.m-sheet-item', { hasText: 'My lists' })).toHaveAttribute('aria-current', 'page')
  await page.locator('.m-sheet-item', { hasText: 'My lists' }).click()
  await expect(page.locator('.ul-card')).toHaveCount(1)
  await expect(page.locator('.ul-card')).toContainText('1 TV series')
  await page.locator('.ul-card').click()
  // Shared with Android's share sheet: the text with the link.
  await page.locator('.ul-head').getByRole('button', { name: 'Share' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.text || '')).toMatch(/^My list “À voir” on NovelReader: https:\/\/madaratn\.github\.io\/NovelReader-Windows\/list\/#z\.[\w-]+$/)
  expect(errors).toEqual([])
})

test('Android: a library title whose source does not work now says so on its card', async ({ page }) => {
  await phone(page, { videoSourceRuns: JSON.stringify({ lamovie: { fail: Date.now() - 600e3, n: 3 } }) })
  await expect(page.locator('.libcard', { hasText: 'The Bear' }).locator('.lib-trouble')).toContainText('Source not working now')
  await expect(page.locator('.libcard', { hasText: 'Lanterns' }).locator('.lib-trouble')).toHaveCount(0)
  const link = page.locator('.libcard', { hasText: 'The Bear' }).locator('.lib-trouble').getByRole('button', { name: 'Other source' })
  const b = await link.boundingBox()
  expect(b!.height).toBeGreaterThanOrEqual(24)
})
