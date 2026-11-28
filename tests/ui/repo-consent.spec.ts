import { test, expect } from '@playwright/test'
import { setup } from './helpers'

// Video extensions are programs that run in the engine: a repository NovelReader does not
// know is added only once the person agrees, and stays marked as added by them.
test('a video repository NovelReader does not know: said plainly, added only once agreed, marked', async ({ page }) => {
  await setup(page, { storage: { mode: 'anime', 'lastPage:anime': 'animeSources', sourcesAdvanced: '1' } })
  await page.addInitScript(() => { const iv = setInterval(() => { const w = window as any; if (!w.novelReader) return; clearInterval(iv); w.novelReader.miwayomiStatus = async () => ({ online: true }); w.novelReader.miwayomiFetch = async () => [] }, 0) })
  await page.goto('/')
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
