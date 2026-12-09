// Settings of a video source (its extension's own: language, address of the site, options),
// opened under the source in Sources › Installed sources, read and saved by the engine.
import { test, expect, type Page } from '@playwright/test'
import { setup, openSourcesSettings } from './helpers'

const PREFS = [
  { key: 'preferred_lang', title: 'Langue préférée', summary: '%s', type: 'list', value: 'vostfr', values: ['vostfr', 'vf'], labels: ['VOSTFR', 'VF'] },
  { key: 'override_baseurl', title: 'Override BaseUrl', summary: 'For temporary uses. Restart the app to apply.', type: 'text', value: 'https://anime-sama.fr' },
  { key: 'skip_filler', title: 'Skip fillers', summary: null, type: 'switch', value: 'false' },
  { key: 'hosters', title: 'Enabled hosters', summary: null, type: 'multi', value: 'sibnet,vidmoly' },
  { key: null, title: 'A note', summary: 'Not a setting', type: 'unknown', value: null },
]

async function open(page: Page, prefs: 'ok' | 'none' | 'old') {
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'anime' } })
  await page.addInitScript((prefs: string) => {
    const w = window as any, base = w.novelReader
    w.__posted = []
    w.novelReader = { ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (p: string, method?: string, body?: any) => {
        if (p.includes('/extensions/installed')) return [{ name: 'Aniyomi: Anime-Sama', pkg: 'p.as' }, { name: 'Plain', pkg: 'p.plain' }]
        if (p === '/api/v1/sources') return { anime: [{ id: '77', name: 'Anime-Sama', lang: 'fr', pkg: 'p.as' }, { id: '78', name: 'Plain', lang: 'en', pkg: 'p.plain' }] }
        if (p === '/api/v1/sources/77/prefs' && method === 'POST') { w.__posted.push(body); return { ok: true } }
        if (p === '/api/v1/sources/77/prefs') {
          if (prefs === 'old') throw new Error('Miwayomi HTTP 404 — Not Found')
          return { sourceId: '77', name: 'Anime-Sama', configurable: true, prefs: (window as any).__prefs }
        }
        if (p === '/api/v1/sources/78/prefs') return { sourceId: '78', name: 'Plain', configurable: false, prefs: [] }
        return []
      } }
  }, prefs)
  await page.addInitScript((list: any[]) => { (window as any).__prefs = list }, PREFS)
  await page.goto('/')
  await openSourcesSettings(page)
  await expect(page.locator('.source-health')).toBeVisible()
}
const posted = (page: Page) => page.evaluate(() => (window as any).__posted)

test('a source\'s own settings: a list, an address, a switch; each change is saved', async ({ page }) => {
  await open(page, 'ok')
  const row = page.locator('.health-row', { hasText: 'Anime-Sama' })
  await row.getByRole('button', { name: 'Settings of Anime-Sama' }).click()
  const box = page.getByRole('group', { name: 'Settings of Anime-Sama' })
  await expect(box.locator('.pref-row')).toHaveCount(4)
  // A list: its choices by name, the one made selected ("%s" summaries are not shown).
  const lang = box.getByRole('combobox', { name: 'Langue préférée' })
  await expect(lang).toHaveValue('vostfr')
  expect(await lang.locator('option').allTextContents()).toEqual(['VOSTFR', 'VF'])
  await expect(box).not.toContainText('%s')
  await lang.selectOption('vf')
  await expect.poll(() => posted(page)).toEqual([{ preferred_lang: 'vf' }])
  await expect(box.locator('.pref-saved')).toHaveText('✓ Saved')
  // A switch is sent as true / false.
  await box.getByRole('checkbox', { name: /Skip fillers/ }).check()
  await expect.poll(() => posted(page)).toEqual([{ preferred_lang: 'vf' }, { skip_filler: true }])
  // A text: saved with its button (or Enter), only when changed.
  const url = box.getByRole('textbox', { name: 'Override BaseUrl' })
  await expect(url).toHaveValue('https://anime-sama.fr')
  await expect(box.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await url.fill('https://anime-sama.org ')
  await box.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => posted(page)).toEqual([{ preferred_lang: 'vf' }, { skip_filler: true }, { override_baseurl: 'https://anime-sama.org' }])
  await expect(box.getByRole('button', { name: 'Save' })).toHaveCount(0)
  // Several choices at once: shown, not changed here.
  await expect(box.locator('.pref-multi')).toHaveText('sibnet, vidmoly')
  await box.getByRole('button', { name: 'Close' }).click()
  await expect(box).toHaveCount(0)
})

test('a source without settings says so; an older engine says what is needed', async ({ page }) => {
  await open(page, 'old')
  await page.locator('.health-row', { hasText: 'Plain' }).getByRole('button', { name: 'Settings of Plain' }).click()
  await expect(page.getByRole('group', { name: 'Settings of Plain' })).toContainText('This source has no settings.')
  await page.locator('.health-row', { hasText: 'Anime-Sama' }).getByRole('button', { name: 'Settings of Anime-Sama' }).click()
  await expect(page.getByRole('group', { name: 'Settings of Anime-Sama' })).toContainText('The settings of sources need the latest version of the app on this device.')
  // (One source's settings at a time.)
  await expect(page.locator('.source-settings')).toHaveCount(1)
})
