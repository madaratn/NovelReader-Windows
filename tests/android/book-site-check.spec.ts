import fs from 'fs'
import { test, expect, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'

// Book sources that check their site's answer the way LNReader's own ones do (FreeWebNovel,
// LibRead, ReadNovelFull… : assertNoChallenge): the address that answered must be on the site
// asked for, and a check page ("Just a moment…") means "Captcha error, please open in webview".
const PLUGIN = `
const { fetchApi } = require('@libs/fetch');
const hostBase = u => { const m = String(u).match(/^https?:\\/\\/([^/?#]+)/i); const h = (m ? m[1] : '').toLowerCase().replace(/^www\\./, ''); if (!h) return ''; const p = h.split('.'); if (p.length > 1) p.pop(); return p.join('.') };
const check = (html, asked, answered) => { if (asked && answered && hostBase(asked) !== hostBase(answered)) throw new Error('Captcha error, please open in webview'); if (/<title>just a moment/i.test(html)) throw new Error('Captcha error, please open in webview') };
module.exports.default = {
  id: 'checked', name: 'Checked Source', site: 'https://novels.test/',
  async popularNovels() { return [{ name: 'Alpha Road', path: 'novel/alpha', cover: '' }] },
  async searchNovels(q) { return [{ name: 'Alpha Road', path: 'novel/alpha', cover: '' }] },
  async parseNovel(path) { return { path, name: 'Alpha Road', author: 'A', chapters: [{ name: 'Chapter 1', path: 'c/1' }, { name: 'Chapter 2', path: 'c/2' }] } },
  async parseChapter(path) { const url = this.site + path; const r = await fetchApi(url); const html = await r.text(); check(html, url, r.url); return html }
}`
const MANIFEST = [{ id: 'checked', name: 'Checked Source', site: 'https://novels.test/', lang: 'English', version: '1.0.0', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/checked.js', iconUrl: '' }]

async function phone(page: Page, extra?: () => void) {
  await quietCatalogues(page)
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MANIFEST) }))
  await page.route(MANIFEST[0].url, r => r.fulfill({ contentType: 'text/javascript', body: PLUGIN }))
  await page.addInitScript((notes) => {
    if (window !== window.top) return
    (window as any).Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
    if (!sessionStorage.getItem('__seeded')) { localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en'); localStorage.setItem('enabledPlugins', JSON.stringify(['checked'])); sessionStorage.setItem('__seeded', '1') }
  }, (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || '')
  if (extra) await page.addInitScript(extra)
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('alpha')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Alpha Road').first().click()
}

test("Android: sources get the site's address back (the phone's native HTTP answers at its own): no false \"Captcha error\"", async ({ page }) => {
  const asked: string[] = []
  // As on a phone: Capacitor's native HTTP answers a GET at the app's own address,
  // <app>/_capacitor_http_interceptor_?u=<the site's address> (here for the source's site).
  await page.route(/\/_capacitor_http_interceptor_\?/, r => {
    const site = new URL(r.request().url()).searchParams.get('u') || ''
    asked.push(site)
    r.fulfill({ contentType: 'text/html', body: '<title>Chapter</title><p>The road of ' + site.split('/').pop() + '</p>' })
  })
  await phone(page, () => {
    if (window !== window.top) return
    const own = window.fetch.bind(window)
    window.fetch = (input: any, init?: any) => {
      const url = String(typeof input === 'string' ? input : input?.url || '')
      if (url.startsWith('https://novels.test/') && String(init?.method || 'GET').toUpperCase() === 'GET') return own(location.origin + '/_capacitor_http_interceptor_?u=' + encodeURIComponent(url), init)
      return own(input, init)
    }
  })
  await page.locator('main').getByText('Chapter 1', { exact: true }).first().click()
  await expect(page.locator('.readercontent')).toContainText('The road of 1')
  await expect(page.locator('[role=alert]')).toHaveCount(0)
  expect(asked).toContain('https://novels.test/c/1')
})

test('Android: a chapter refused by its site\'s check offers "Pass the site check": the check opens at once, then the chapter', async ({ page }) => {
  let passed = false
  await page.route('https://novels.test/**', r => {
    if (r.request().url().endsWith('/__passed')) { passed = true; return r.fulfill({ body: 'ok' }) }
    // (a check page that our own detection does not know, answered 200: only the source sees it)
    if (!passed) return r.fulfill({ contentType: 'text/html', body: '<title>Just a moment...</title><p>Checking</p>' })
    r.fulfill({ contentType: 'text/html', body: '<title>Chapter</title><p>Past the check: ' + r.request().url().split('/').pop() + '</p>' })
  })
  await phone(page, () => {
    if (window !== window.top) return
    const w = window as any
    w.__solves = []
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), SiteCheck: { solve: async (o: any) => { w.__solves.push(o); if (!o.showNow) return { ok: false }; await fetch('https://novels.test/__passed'); return { ok: true, cookie: 'cf_clearance=abc', userAgent: 'Mozilla/5.0 (Linux; Android 14; wv)' } } } }
  })
  await page.locator('main').getByText('Chapter 1', { exact: true }).first().click()
  const alert = page.locator('[role=alert]')
  await expect(alert).toContainText('This site is checking that you are not a robot')
  await alert.getByRole('button', { name: 'Pass the site check' }).click()
  await expect(page.locator('.readercontent')).toContainText('Past the check: 1')
  const solves = await page.evaluate(() => (window as any).__solves)
  expect(solves.at(-1)).toMatchObject({ url: 'https://novels.test/c/1', show: true, showNow: true })
})
