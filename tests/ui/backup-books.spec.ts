import { test, expect, type Page } from '@playwright/test'
import { setup, nav } from './helpers'

// A full backup: with the text of the person's own books (EPUB / TXT opened from a file), which
// lives in the chapter store and not in the saved data. Restored on a device that has none of it.
const BOOK = 'Chapter 1\nThe lighthouse keeper counted the ships.\n\nChapter 2\nA storm came from the north.\n'

async function settingsLibrary(page: Page) {
  await nav(page, 'Settings')
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Backup & storage' }).click()
}

test('a backup carries the text of my own books; restored elsewhere, the book opens with its text', async ({ page }) => {
  await setup(page, { library: [] })
  await page.goto('/')
  await page.setInputFiles('input.book-file-input', { name: 'lighthouse.txt', mimeType: 'text/plain', buffer: Buffer.from(BOOK) })
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novelhead h1')).toHaveText('lighthouse')
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]')[0].id)
  expect(id).toMatch(/^local:[0-9a-f]{24}$/)
  await page.evaluate(() => { const w = window as any; w.novelReader.backupExport = async (p: any) => { sessionStorage.setItem('__backup', JSON.stringify(p)); return { ok: true, path: 'C:/Users/test/Documents/NovelReader-backup.json' } } })
  await settingsLibrary(page)
  const box = page.getByRole('checkbox', { name: 'With the text of my own book (EPUB / TXT)' })
  await expect(box).toBeChecked()
  await page.getByRole('button', { name: 'Export a backup…' }).click()
  await expect(page.locator('.backup-block .anime-toast')).toContainText('Backup saved')
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem('__backup') || 'null'))
  expect(Object.keys(saved.books)).toEqual([id])
  expect(saved.books[id].name).toBe('lighthouse')
  expect(saved.books[id].chapters.c1).toContain('The lighthouse keeper counted the ships.')
  expect(saved.books[id].chapters.c2).toContain('A storm came from the north.')
  // Without the books (unticked, remembered): the data alone.
  await box.uncheck()
  await page.getByRole('button', { name: 'Export a backup…' }).click()
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(sessionStorage.getItem('__backup') || 'null')))?.books).toBeUndefined()
  expect(await page.evaluate(() => localStorage.getItem('backupBooks'))).toBe('0')
  // Another device: nothing of it. The backup restored: the library and the book's text come back.
  await page.evaluate(() => { localStorage.setItem('library', '[]'); sessionStorage.removeItem('__offline') })
  await page.reload()
  await page.evaluate(b => { const w = window as any; w.novelReader.backupImport = async () => ({ ok: true, payload: JSON.parse(b), novels: 1 }) }, JSON.stringify(saved))
  page.on('dialog', d => { expect(d.message()).toContain('1 novel, one of your own books, with its text'); d.accept() })
  await settingsLibrary(page)
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Restore from a file…' }).click()])
  await nav(page, 'Library')
  await page.locator('.libtitle', { hasText: 'lighthouse' }).click()
  await page.locator('.chapterrow', { hasText: 'Chapter 2' }).click()
  await expect(page.locator('.readercontent')).toContainText('A storm came from the north.')
})
