import { test, expect, type Page } from '@playwright/test'
import { setup } from './helpers'

// The audio wanted, chosen under the video search (features/media.tsx: AudioBar).
const EN = { id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }, FR = { id: '50', name: 'Site Franco', lang: 'fr', pkg: 'sitefranco' }, ES = { id: '60', name: 'Sitio', lang: 'es', pkg: 'sitio' }
async function start(page: Page, sources: any[], storage: Record<string, string> = {}) {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'seriesSearch', ...storage } })
  await page.addInitScript(sources => {
    const w = window as any, base = w.novelReader
    w.__searched = []
    const hit = (title: string, url: string) => ({ title, url, thumbnail_url: '' })
    const found: Record<string, any[]> = { '42': [hit('Lanterns', '/en/1'), hit('Lanterns Dark', '/en/2')], '50': [hit('Lanterns', '/fr/1'), hit('Lanterns Zero VF', '/fr/3')], '60': [hit('Lanterns', '/es/1')] }
    w.novelReader = { ...base, miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567', version: 'test' }), miwayomiFetch: async (p: string) => {
      if (p.includes('/extensions/installed')) return sources.map((s: any) => ({ name: s.name, pkg: s.pkg }))
      if (p.endsWith('/sources')) return { anime: sources }
      const id = /\/anime\/(\d+)\/search/.exec(p)?.[1]
      if (id) { w.__searched.push(id); return { animes: found[id] || [], hasNextPage: false } }
      return [] } }
  }, sources)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Find a title everywhere' })).toBeVisible()
}
const search = async (page: Page) => { await page.locator('.search-main input').fill('lanterns'); await page.locator('.search-main button').click(); await expect(page.locator('.searchstatus:not(.running)')).toBeVisible() }
const bar = (page: Page) => page.getByRole('group', { name: 'Audio wanted' })
const searched = (page: Page) => page.evaluate(() => [...(window as any).__searched].sort())

test('French audio chosen under the search: French sources are searched and come first', async ({ page }) => {
  await start(page, [EN, FR, ES])
  // Nothing wanted: as before, English sources only by default.
  await expect(bar(page).getByRole('button', { name: 'Any audio' })).toHaveAttribute('aria-pressed', 'true')
  await search(page)
  expect(await searched(page)).toEqual(['42'])
  await bar(page).getByRole('button', { name: 'French' }).click()
  expect(await page.evaluate(() => localStorage.getItem('audioWanted'))).toBe('["fr"]')
  await expect(page.locator('.audio-note')).toHaveCount(0)
  await page.evaluate(() => { (window as any).__searched = [] })
  await search(page)
  expect(await searched(page)).toEqual(['42', '50'])
  // The same title: the French source is the one that plays; then the titles likely in French.
  await expect(page.locator('.resultcard h3')).toHaveText(['Lanterns', 'Lanterns Zero VF', 'Lanterns Dark'])
  await expect(page.locator('.resultcard').first()).toContainText('2 sources · Site Franco')
  await expect(page.locator('.resultcard').nth(1).locator('.lang-tag.audio')).toHaveText('Audio: French')
  await expect(page.locator('.lang-tag.audio')).toHaveCount(1)
  // Back to any audio.
  await bar(page).getByRole('button', { name: 'Any audio' }).click()
  await expect(page.locator('.resultcard').first()).toContainText('2 sources · Mapple')
  expect(await page.evaluate(() => localStorage.getItem('audioWanted'))).toBeNull()
})

test('no French source installed: French can still be chosen, and the page says what is missing', async ({ page }) => {
  await start(page, [EN])
  await bar(page).getByRole('button', { name: 'French' }).click()
  await expect(page.locator('.audio-note')).toContainText('No source in French is installed')
  await search(page)
  expect(await searched(page)).toEqual(['42'])
  await expect(page.locator('.resultcard')).toHaveCount(2)
  await page.locator('.audio-note').getByRole('button', { name: 'Open Sources' }).click()
  await expect(page.getByRole('heading', { name: 'Find a title everywhere' })).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`the search with its audio choice meets WCAG AAA at phone size (${theme})`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page, [EN], { appTheme: theme, audioWanted: '["fr"]' })
  await expect(page.locator('.audio-note')).toBeVisible()
  await search(page)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `/tmp/shots/mx/audio-${theme}.png` })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const { default: AxeBuilder } = await import('@axe-core/playwright')
  const v = (await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()).violations
  expect(v.map(x => x.id + ': ' + x.nodes.map(n => n.target.join(' ')).join(', '))).toEqual([])
})
