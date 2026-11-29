import { test, expect } from '@playwright/test'
import { setup, novel } from './helpers'

// A novel shared with a friend: a link to a small web page that opens it in NovelReader
// (docs/novel/index.html -> novelreader://novel?…). On the PC the text is copied.
test('share a novel: the text with its link is copied', async ({ page }) => {
  await setup(page, { library: [novel('/fiction/42/the-lantern-road', 'The Lantern Road', 3)] })
  await page.goto('/')
  await page.evaluate(() => { const w = window as any; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { w.__copied = t } }, configurable: true }) })
  await page.locator('.libtitle').first().click()
  await page.locator('.novelhead').getByRole('button', { name: 'Share' }).click()
  await expect(page.locator('.share-btn')).toHaveText('Link copied')
  const text = await page.evaluate(() => (window as any).__copied)
  expect(text).toBe('Read “The Lantern Road” with me on NovelReader: https://madaratn.github.io/NovelReader-Windows/novel/#s=src1&sn=Royal+Road&p=%2Ffiction%2F42%2Fthe-lantern-road&n=The+Lantern+Road&a=Test+Author')
})

test('a shared link opens the novel, ready to read or to add; one from an unknown source says so', async ({ page }) => {
  await setup(page, { library: [] })
  await page.addInitScript(() => { const w = window as any; const base = w.novelReader; w.novelReader = { ...base, takeDeepLink: async () => sessionStorage.getItem('__deep') || '' }; if (!sessionStorage.getItem('__deep')) sessionStorage.setItem('__deep', 'novelreader://novel?s=src3&p=%2Fnovel%2Fshadow&n=Shadow+Slave') })
  await page.goto('/')
  await expect(page.locator('.novelhead h1')).toHaveText('Shadow Slave')
  await expect(page.locator('.preview-bar')).toContainText('Not in your library')
  await expect(page.locator('.chapterrow')).toHaveCount(12)
  // The source was put in place on this device.
  expect(Object.keys(await page.evaluate(() => JSON.parse(localStorage.getItem('installedSources') || '{}')))).toContain('src3')
  await page.locator('.preview-bar').getByRole('button', { name: '＋ Add to library' }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').map((n: any) => n.name))).toEqual(['Shadow Slave'])
  // A source NovelReader does not know.
  await page.evaluate(() => sessionStorage.setItem('__deep', 'novelreader://novel?s=nowhere&p=%2Fx&n=Lost'))
  await page.reload()
  await expect(page.locator('.anime-toast.error')).toContainText('The shared novel could not be opened: NovelReader does not know the source of this novel (nowhere).')
})
