import { test, expect } from '@playwright/test'
import { setup, novel } from './helpers'

// A chapter in Arabic whose page does not say it reads right to left (many sources): each
// paragraph still reads right to left, aligned right, punctuation on the right side; an English
// paragraph in the same chapter stays left to right.
test('Arabic paragraphs read right to left even when the chapter does not say so', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__chapterOverride = '<p>كان الليل طويلا، والريح تعصف بالنوافذ القديمة في البيت الكبير.</p><p id="short">"لماذا تأخرت؟" سألته أمه.</p><p id="en">He said nothing.</p>' })
  await setup(page, { library: [novel('ar1', 'ملوك الروايات', 3)] })
  await page.goto('/')
  await page.locator('.libtitle').first().click()
  await page.locator('.chapterrow').first().click()
  const art = page.locator('.readercontent')
  await expect(art.locator('#short')).toBeVisible()
  const r = await page.evaluate(() => {
    const box = (sel: string) => { const p = document.querySelector(sel) as HTMLElement, rg = document.createRange(); rg.selectNodeContents(p); const t = rg.getBoundingClientRect(), b = p.getBoundingClientRect(); return { left: Math.round(t.left - b.left), right: Math.round(b.right - t.right) } }
    // Where the last character (the full stop) is drawn: on the left end of an Arabic line.
    const p = document.querySelector('#short') as HTMLElement, tn = p.firstChild as Text, end = document.createRange(); end.setStart(tn, tn.length - 1); end.setEnd(tn, tn.length)
    const dot = end.getBoundingClientRect(), b = p.getBoundingClientRect()
    return { ar: box('#short'), en: box('#en'), dotFromLeft: Math.round(dot.left - b.left), width: Math.round(b.width) }
  })
  expect(r.ar.right).toBeLessThanOrEqual(2)             // (aligned right)
  expect(r.ar.left).toBeGreaterThan(40)
  expect(Math.abs(r.dotFromLeft - r.ar.left)).toBeLessThan(12)   // (the full stop ends the sentence: at its left end)
  expect(r.en.left).toBeLessThanOrEqual(2)              // (English: left, as before)
  expect(r.en.right).toBeGreaterThan(40)
})
