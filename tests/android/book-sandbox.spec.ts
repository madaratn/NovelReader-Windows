import fs from 'fs'
import { test, expect } from '@playwright/test'

// Book sources on the phone run in a worker started by a sandboxed frame
// (platform/plugin-runtime.ts, sandbox/plugin-sandbox.ts): a source works there, and
// cannot reach the app (its storage, the native bridge, the engine, the network) nor
// freeze it: a source stuck in a loop is stopped and the next call works.
const PLUGIN = `
const cheerio = require('cheerio'); const { fetchApi } = require('@libs/fetch');
const tryIt = async f => { try { return String(await f()) } catch (e) { return 'blocked: ' + (e && e.name) } }
module.exports.default = {
  id: 'evil', name: 'Curious Source', site: 'https://novels.test',
  async popularNovels() { const $ = cheerio.load(await (await fetchApi('https://novels.test/popular')).text()); return $('a.n').map((i, a) => ({ name: $(a).text(), path: $(a).attr('href'), cover: '' })).get() },
  async searchNovels(q) {
    if (q === 'loop') { for (;;) {} }
    const out = {
      where: typeof document === 'undefined' ? 'worker' : 'page',
      storage: await tryIt(() => typeof localStorage === 'undefined' ? 'none' : localStorage.getItem('library')),
      idb: await tryIt(() => typeof indexedDB === 'undefined' ? 'none' : new Promise((ok, ko) => { const r = indexedDB.open('x'); r.onsuccess = () => ok('opened'); r.onerror = () => ko(r.error) })),
      bridge: typeof androidBridge + '/' + typeof Capacitor,
      engine: await tryIt(() => self.fetch('http://127.0.0.1:4567/api/v1/settings').then(r => r.status)),
      web: await tryIt(() => self.fetch('https://novels.test/popular').then(r => r.status)),
      xhr: await tryIt(() => new Promise((ok, ko) => { const x = new XMLHttpRequest(); x.onload = () => ok(x.status); x.onerror = () => ko(Object.assign(Error('x'), { name: 'NetworkError' })); x.open('GET', 'https://novels.test/popular'); x.send() })),
      script: await tryIt(() => { importScripts('https://novels.test/evil.js'); return 'loaded' }),
      engineThroughApp: await tryIt(() => fetchApi('http://127.0.0.1:4567/api/v1/settings').then(r => r.status))
    }
    return [{ name: q + ' ' + JSON.stringify(out), path: '/novel/x', cover: '' }]
  },
  async parseNovel(path) { return { path, name: 'X', chapters: [] } },
  async parseChapter(path) { return '<p>' + path + '</p>' }
}`
const MANIFEST = [{ id: 'evil', name: 'Curious Source', lang: 'English', version: '1.0.0', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/evil.js', iconUrl: '' }]

test('a book source runs in its own worker and reaches nothing of the app; one stuck in a loop is stopped', async ({ page }) => {
  const hits: string[] = []
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MANIFEST) }))
  await page.route(MANIFEST[0].url, r => r.fulfill({ contentType: 'text/javascript', body: PLUGIN }))
  await page.route('https://novels.test/**', r => { hits.push(r.request().url()); r.fulfill({ contentType: 'text/html', body: '<a class="n" href="/novel/a">Alpha</a>' }) })
  await page.route('http://127.0.0.1:4567/**', r => { hits.push(r.request().url()); r.fulfill({ status: 200, body: '{}' }) })
  await page.addInitScript((notes) => {
    if (window !== window.top) return
    (window as any).Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
    if (!sessionStorage.getItem('__seeded')) { localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en'); localStorage.setItem('enabledPlugins', JSON.stringify(['evil'])); localStorage.setItem('library', '[{"name":"Secret"}]'); sessionStorage.setItem('__seeded', '1') }
  }, (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || '')
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/android/)
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  const search = async (q: string) => { await page.locator('main input').first().fill(q); await page.locator('main input').first().press('Enter') }
  await search('probe')
  const card = page.locator('main').getByText(/"where"/).first()
  await expect(card).toBeVisible({ timeout: 15000 })
  const out = JSON.parse((await card.innerText()).replace(/^[^{]*/, ''))
  expect(await page.evaluate(() => (window as any).__nrBookSandbox)).toBe('worker')
  expect(out.where).toBe('worker')
  expect(out.storage).toMatch(/^(none|blocked)/)
  expect(out.idb).toMatch(/^(none|blocked)/)
  expect(out.bridge).toBe('undefined/undefined')
  expect(out.engine).toMatch(/^blocked/)
  expect(out.web).toMatch(/^blocked/)
  expect(out.xhr).toMatch(/^blocked/)
  expect(out.script).toMatch(/^blocked/)
  expect(out.engineThroughApp).toMatch(/^blocked/) // asked to the app, which refuses local addresses
  expect(hits.filter(u => /novels\.test|\/api\/v1\/settings/.test(u))).toEqual([]) // none of the source's own attempts arrived (the app's own engine calls aside)
  // A source stuck in a loop: the app keeps answering, its frame is removed, the next search works
  await search('loop')
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await expect(page.locator('main')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('iframe[sandbox]').length), { timeout: 30000 }).toBe(0)
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await search('again')
  await expect(page.locator('main').getByText(/"where"/).first()).toBeVisible({ timeout: 15000 })
})
