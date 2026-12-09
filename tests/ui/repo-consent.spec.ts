import { test, expect } from '@playwright/test'
import { setup, openSourcesSettings } from './helpers'

// Video extensions are programs that run in the engine: a repository NovelReader does not
// know is added only once the person agrees, and stays marked as added by them.
test('a video repository NovelReader does not know: said plainly, added only once agreed, marked', async ({ page }) => {
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'anime', sourcesAdvanced: '1' } })
  await page.addInitScript(() => { const iv = setInterval(() => { const w = window as any; if (!w.novelReader) return; clearInterval(iv); w.novelReader.miwayomiStatus = async () => ({ online: true }); w.novelReader.miwayomiFetch = async () => [] }, 0) })
  await page.goto('/')
  await openSourcesSettings(page)
  const rows = page.locator('.repo-row')
  await expect(rows).toHaveCount(3)
  await expect(page.locator('.repo-custom')).toHaveCount(0) // the repositories NovelReader starts with
  const input = page.getByLabel('Repository URL (index.min.json)')
  // Not a repository address
  await input.fill('http://example.com/index.min.json')
  await page.getByRole('button', { name: 'Add repository' }).click()
  await expect(page.getByRole('alert')).toContainText('starts with https:// and ends with .json')
  // An unknown one: explained, nothing added until agreed
  await input.fill('https://raw.githubusercontent.com/someone/repo/main/index.min.json')
  await page.getByRole('button', { name: 'Add repository' }).click()
  const ask = page.getByRole('alertdialog', { name: 'A repository NovelReader does not know' })
  await expect(ask).toContainText('programs that run on this device')
  await expect(ask).toContainText('someone/repo')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  await expect(ask).toHaveCount(0)
  await expect(rows).toHaveCount(3)
  await page.getByRole('button', { name: 'Add repository' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'I trust it, add it' }).click()
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(3)).toContainText('Added by you · not checked by NovelReader')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('animeRepos') || '[]'))
  expect(saved.at(-1)).toEqual({ name: 'Custom repository', url: 'https://raw.githubusercontent.com/someone/repo/main/index.min.json', enabled: true })
})

// Checked Nov 2026 (main.tsx KNOWN_REPO_LIST): what each known repository holds is said, and MSR
// (three sources in Hindi, rarely updated) is off unless the person turns it on.
test('the known repositories say what they hold; MSR is off by default, once, then as the person sets it', async ({ page }) => {
  const MSR = 'https://raw.githubusercontent.com/msrofficial/anime-repo/repo/index.min.json'
  const YUZONO = 'https://raw.githubusercontent.com/yuzono/anime-repo/repo/index.min.json'
  // A list saved by an older version, with MSR on.
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'anime', sourcesAdvanced: '1',
    animeRepos: JSON.stringify([{ name: 'Yūzōnō', url: YUZONO, enabled: true }, { name: 'MSR', url: MSR, enabled: true }]) } })
  await page.addInitScript(() => { const iv = setInterval(() => { const w = window as any; if (!w.novelReader) return; clearInterval(iv); w.novelReader.miwayomiStatus = async () => ({ online: true }); w.novelReader.miwayomiFetch = async () => [] }, 5) })
  await page.goto('/')
  await openSourcesSettings(page)
  const rows = page.locator('.repo-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).locator('.repo-note')).toHaveText('About 250 sources, the most in French and Arabic. Its code is public and built automatically.')
  await expect(rows.nth(1).locator('.repo-note')).toHaveText('Three sources in Hindi, rarely updated. Off unless you need them.')
  await expect(rows.nth(2).locator('.repo-note')).toHaveText('About 100 sources, mostly in English. Its code is public, built automatically and signed.')
  const msr = rows.nth(1).getByRole('checkbox')
  await expect(msr).not.toBeChecked()
  await expect(rows.nth(0).getByRole('checkbox')).toBeChecked()
  expect((await page.evaluate(() => JSON.parse(localStorage.getItem('animeRepos') || '[]'))).find((r: any) => /msrofficial/.test(r.url)).enabled).toBe(false)
  // Turned back on by the person: it stays on.
  await msr.check()
  await page.reload()
  await openSourcesSettings(page)
  await expect(page.locator('.repo-row').nth(1).getByRole('checkbox')).toBeChecked()
})
