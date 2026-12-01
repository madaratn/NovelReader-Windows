import { test, expect, type Page } from '@playwright/test'
import { setup } from './helpers'

// PC: the permission box of the video sources (electron/engine-box.cjs, src/features/engine-box.tsx).
type Box = { available: boolean, on: boolean, active: boolean, fellBack: { at: number, why: string } | null, refusals: { right: string, at: string, ext: string, count: number }[] }
const ON: Box = { available: true, on: true, active: true, fellBack: null, refusals: [] }

async function withBox(page: Page, box: Box | null, storage: Record<string, string> = {}) {
  await setup(page, { storage: { settingsTab: 'video', ...storage } })
  await page.addInitScript((box: Box | null) => {
    const w = window as any, base = w.novelReader
    w.__box = { st: box, calls: [] as boolean[], cbs: new Set<any>(), emit(st: any) { this.st = st; this.cbs.forEach((f: any) => f(st)) } }
    w.novelReader = { ...base,
      ...(box ? {
        engineBox: async () => w.__box.st,
        engineSetBox: async (on: boolean) => { w.__box.calls.push(on); await new Promise(r => setTimeout(r, 300)); w.__box.st = { ...w.__box.st, on, active: on, fellBack: null, refusals: [] }; return w.__box.st },
        onEngineBox: (cb: any) => { w.__box.cbs.add(cb); return () => { w.__box.cbs.delete(cb) } },
      } : {}),
      reportCollect: async () => ({ app: '0.59.0', electron: '34.0.0', os: 'Windows_NT 10.0.26100 x64', engine: { running: true, tag: 'v0.2.9-novelreader', box: w.__box.st }, mainLogs: [], engineLogs: [] }),
      reportRedact: async (t: string) => t,
      reportCopy: async (t: string) => { w.__copied = t; return true },
    }
  }, box)
  await page.goto('/')
}
const openSettings = (page: Page) => page.locator('.sidebar .nav-item', { hasText: 'Settings' }).click()

test('Settings › Video: the box is on; switching it off and on again restarts the engine', async ({ page }) => {
  await withBox(page, ON)
  await openSettings(page)
  const section = page.locator('.engine-box')
  await expect(section.getByRole('heading', { name: 'Video sources' })).toBeVisible()
  const box = section.getByRole('checkbox', { name: 'Keep video sources in a box (recommended)' })
  await expect(box).toBeChecked()
  await expect(section.locator('.engine-box-state')).toHaveText('On: the video sources run in the box.')
  await box.uncheck()
  await expect(section.locator('.engine-box-state')).toHaveText('Off: video sources have the same rights as NovelReader on this PC.')
  await box.check()
  await expect(section.locator('.engine-box-state')).toHaveText('On: the video sources run in the box.')
  expect(await page.evaluate(() => (window as any).__box.calls)).toEqual([false, true])
})

test('what the box refused: counted in Settings, listed in the problem report', async ({ page }) => {
  await withBox(page, { ...ON, refusals: [
    { right: '("java.io.FilePermission" "C:\\Users\\ali\\Documents\\notes.txt" "read")', at: 'eu.kanade.tachiyomi.lib.Helper.read', ext: 'aniyomi-en.wcofun-v14.1', count: 2 },
    { right: '("java.lang.RuntimePermission" "createClassLoader")', at: '', ext: '', count: 1 }] })
  await openSettings(page)
  await expect(page.locator('.engine-box-state')).toHaveText('On. The box refused 3 requests of sources since NovelReader started (listed in the problem report).')
  await page.locator('.settings-tabs').getByRole('tab', { name: 'About' }).click()
  await page.locator('.report-panel').getByRole('button', { name: 'Copy the report' }).click()
  await expect(page.locator('.report-panel')).toContainText('Report copied')
  const text = await page.evaluate(() => (window as any).__copied as string)
  expect(text).toContain('Video engine: running · v0.2.9-novelreader · box: on')
  expect(text).toContain('--- Refused by the box of the video sources ---\n2× ("java.io.FilePermission" "C:\\Users\\ali\\Documents\\notes.txt" "read") · eu.kanade.tachiyomi.lib.Helper.read · aniyomi-en.wcofun-v14.1\n1× ("java.lang.RuntimePermission" "createClassLoader")')
})

test('the engine could not start in the box: a banner once, and Settings says so', async ({ page }) => {
  await withBox(page, ON)
  const banner = page.locator('.engine-box-notice')
  await expect(page.locator('main h1').first()).toBeVisible()
  await expect(banner).toHaveCount(0)
  // The main process says the engine stopped before it answered in the box.
  const fail = () => page.evaluate(() => { const b = (window as any).__box; b.emit({ ...b.st, active: false, fellBack: { at: 1764570000000, why: 'exit 1' } }) })
  await fail()
  await expect(banner).toHaveText(/The video engine could not start in the box that protects your PC from video sources: it runs without it until NovelReader restarts\./)
  await openSettings(page)
  await expect(page.getByRole('alert').filter({ hasText: 'The video engine stopped when it started in the box' })).toBeVisible()
  await banner.getByRole('button', { name: 'OK' }).click()
  await expect(banner).toHaveCount(0)
  // Not again for the same stop.
  await page.reload()
  await openSettings(page)
  await expect(page.locator('.engine-box-state')).toHaveText('On: the video sources run in the box.')
  await fail()
  await expect(page.locator('.engine-box-state')).toContainText('runs without it until NovelReader restarts')
  await expect(banner).toHaveCount(0)
})

test('no box on this device (phone, or an app without the engine): nothing shown', async ({ page }) => {
  await withBox(page, null)
  await openSettings(page)
  await expect(page.locator('.settings-panel h2', { hasText: 'Playback' })).toBeVisible()
  await expect(page.locator('.engine-box')).toHaveCount(0)
})
