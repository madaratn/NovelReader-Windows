import fs from 'fs'
import path from 'path'
import { test, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'
import { allProblems } from '../layout-audit'

// Phone review (not a regular test): screenshots of the screens and states the layout test does
// not visit (novel page, reader, a chapter error and its choices, moving a novel, every settings
// tab, a title page, the player…), at the size of a common phone (412×915, or POLISH_W/POLISH_H),
// in English and French, with what the layout audit finds on each (a report next to them).
// Run: POLISH=1 [POLISH_OUT=dir] npx playwright test -c playwright.android.config.ts tests/android/polish-capture.spec.ts
// (Not while another Playwright run uses test-results: each run empties it.)
test.skip(!process.env.POLISH, 'review captures only')
const OUT = process.env.POLISH_OUT || '/tmp/polish'
const PLUGIN = `
const { fetchApi } = require('@libs/fetch');
module.exports.default = {
  id: 'testsrc', name: 'Test Source', site: 'https://novels.test/',
  async popularNovels() { return [{ name: 'Shadow Slave', path: 'novel/shadow', cover: '' }, { name: 'The Extraordinarily Long Title Of A Story That Never Seems To End Volume Twelve', path: 'novel/long', cover: '' }] },
  async searchNovels(q) { return (await this.popularNovels()).filter(n => n.name.toLowerCase().includes(q.toLowerCase())) },
  async parseNovel(path) { return { path, name: path.endsWith('long') ? 'The Extraordinarily Long Title Of A Story That Never Seems To End Volume Twelve' : 'Shadow Slave', author: 'Guiltythree', summary: 'Growing up in poverty, Sunny never expected anything good from life. However, even he did not anticipate being chosen by the Nightmare Spell and becoming one of the Awakened.', genres: 'Action, Fantasy, Mystery', status: 'Ongoing', chapters: Array.from({ length: 60 }, (_, i) => ({ name: 'Chapter ' + (i + 1) + ': ' + (i % 3 ? 'The Road' : 'A Very Long Chapter Title That Goes On And On'), path: 'c/' + (i + 1) })) } },
  async parseChapter(path) { if (path === 'c/2' || path === 'c/40') { const r = await fetchApi('https://novels.test/' + path); await r.text(); throw new Error('Captcha error, please open in webview') } return Array.from({ length: 30 }, (_, i) => '<p>Paragraph ' + (i + 1) + ' of ' + path + '. Sunny looked at the dark sky, where no stars were shining, and thought about the long road ahead of him.</p>').join('') }
}`
const MANIFEST = [{ id: 'testsrc', name: 'Test Source', site: 'https://novels.test/', lang: 'English', version: '1.0.0', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', iconUrl: '' },
  { id: 'other', name: 'Another Source', site: 'https://other.test/', lang: 'English', version: '1.0.0', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/other.js', iconUrl: '' }]
const NOTES = (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || ''

async function phone(page: Page, lang: string) {
  await page.setViewportSize({ width: Number(process.env.POLISH_W || 412), height: Number(process.env.POLISH_H || 915) })
  await quietCatalogues(page)
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, body: '{}' }))
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MANIFEST) }))
  await page.route(MANIFEST[0].url, r => r.fulfill({ contentType: 'text/javascript', body: PLUGIN }))
  await page.route(MANIFEST[1].url, r => r.fulfill({ contentType: 'text/javascript', body: PLUGIN.replace("id: 'testsrc', name: 'Test Source'", "id: 'other', name: 'Another Source'") }))
  await page.route('https://novels.test/**', r => r.fulfill({ contentType: 'text/html', body: '<title>Just a moment...</title>' }))
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'Two detectives investigate a murder in the heartland that leads them into a mystery bigger than they imagined.', genre: 'Superhero, Crime, Drama', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json(Array.from({ length: 8 }, (_, i) => ({ name: `S1 E${i + 1} - An Episode Title`, url: '/ep/' + (i + 1), episode_number: i + 1 })))
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [] }])
    return json([])
  })
  await page.addInitScript(([notes, lang]) => {
    if (window !== window.top) return
    const w = window as any
    w.Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { SiteCheck: { solve: async () => ({ ok: false }) } } }
    if (sessionStorage.getItem('__seeded')) return
    sessionStorage.setItem('__seeded', '1')
    localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', lang)
    localStorage.setItem('enabledPlugins', JSON.stringify(['testsrc', 'other']))
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 8, addedAt: Date.now(), genres: ['Superhero', 'Crime'] }]))
  }, [NOTES, lang])
}

for (const lang of ['en', 'fr']) test(`phone review (${lang})`, async ({ page }) => {
  test.setTimeout(240_000)
  page.setDefaultTimeout(20_000)
  fs.mkdirSync(OUT, { recursive: true })
  const report: string[] = []
  let n = 0
  const shot = async (name: string, full = false) => {
    await page.waitForTimeout(400)
    const p = await allProblems(page, 44, { native: false }).catch(e => ['(audit failed: ' + e + ')'])
    report.push(`${++n}. ${name}: ${p.length ? p.join(' ; ') : 'ok'}`)
    await page.screenshot({ path: `${OUT}/${lang}-${String(n).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-')}.png`, fullPage: full })
  }
  const tap = (name: string | RegExp) => page.locator('.m-bottom').getByRole('button', { name }).click()
  const L = (en: string, fr: string) => lang === 'fr' ? fr : en
  await phone(page, lang)
  await page.goto('/')
  await tap(L('Global Search', 'Recherche'))
  await page.locator('main input').first().fill('s')
  await page.locator('main input').first().press('Enter')
  await page.locator('main').getByText('Shadow Slave').first().waitFor({ timeout: 15000 })
  await shot('search results')
  await page.locator('main').getByRole('button', { name: /＋/ }).first().click()
  await page.waitForTimeout(800)
  await tap(L('Library', 'Bibliothèque'))
  await shot('library')
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText(/Chapter 3:/).first().waitFor({ timeout: 15000 })
  await shot('novel page')
  await shot('novel page full', true)
  await page.locator('main').getByText(/Chapter 1:/).first().click()
  await page.locator('.readercontent').waitFor({ timeout: 15000 })
  await shot('reader')
  await page.locator('.readercontent').click({ position: { x: 200, y: 400 } })
  await shot('reader after a tap')
  const aa = page.getByRole('button', { name: /Aa|Reading settings|Réglages de lecture|Text|Texte/ }).first()
  if (await aa.count()) { await aa.click(); await shot('reader settings'); await page.keyboard.press('Escape') }
  // A chapter refused by its site (the next one): the error and its choices.
  await page.keyboard.press('ArrowRight')
  await page.locator('[role=alert]').waitFor({ timeout: 20000 })
  await shot('chapter error with choices')
  const move = page.locator('[role=alert]').getByRole('button', { name: L('Change source', 'Changer de source') })
  if (await move.count()) { await move.click(); await page.getByRole('dialog').waitFor(); await page.waitForTimeout(1500); await shot('move dialog') ; await page.keyboard.press('Escape') }
  // A chapter far down the list that does not load: is the error seen where the finger is?
  await page.evaluate(() => { localStorage.setItem('mode', 'books'); localStorage.setItem('lastPage:books', 'library') })
  await page.goto('/')
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.waitForTimeout(800)
  if (await page.locator('.readercontent').count()) { await page.locator('.readerbar .backbtn, .readerbar button').first().click().catch(() => {}); await page.waitForTimeout(500) }
  const far = page.locator('main').getByText(/Chapter 40:/).first()
  if (await far.count()) { await far.scrollIntoViewIfNeeded(); await far.click(); await page.waitForTimeout(1500); await shot('error after a chapter far down') }
  await page.evaluate(() => { localStorage.setItem('mode', 'books'); localStorage.setItem('lastPage:books', 'library') })
  await page.goto('/')
  await tap(L('More', 'Plus'))
  await shot('more sheet')
  await page.locator('.m-sheet').getByRole('button', { name: L('Settings', 'Réglages') }).click()
  await shot('settings')
  await shot('settings full', true)
  // Every section of the settings, from their list (French is the longest).
  if (lang === 'fr' || process.env.POLISH_TABS) {
    const items = page.locator('.settings-home-item')
    const count = await items.count()
    for (let i = 0; i < count; i++) { const name = (await items.nth(i).locator('b').innerText()).trim(); await items.nth(i).click(); await page.evaluate(() => window.scrollTo(0, 0)); await shot('settings section ' + name, true); await page.locator('.settings-section-head .backbtn').click() }
  }
  await page.evaluate(() => { localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series') })
  await page.goto('/')
  await shot('series library')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: L('Show episodes', 'Voir les épisodes') }).click()
  await page.locator('.media-hero h1').waitFor({ timeout: 15000 })
  await shot('series page')
  await shot('series page full', true)
  await page.locator('main').getByText(/S1 E1/).first().click()
  await page.waitForTimeout(2500)
  await shot('player')
  // Discover (books, then series by genre) and the "Continue" panel.
  for (const [mode, pg] of [['books', 'discover'], ['series', 'seriesDiscover']]) {
    await page.evaluate(([m, p]) => { localStorage.setItem('mode', m); localStorage.setItem('lastPage:' + m, p); if (m === 'series') localStorage.setItem('discoverTab:Series', 'genres') }, [mode, pg])
    await page.goto('/'); await page.waitForTimeout(1200); await shot('discover ' + mode)
  }
  const home = page.locator('.m-home')
  if (await home.count()) { await home.click(); await shot('continue panel') }
  fs.writeFileSync(`${OUT}/${lang}-report.txt`, report.join('\n') + '\n')
})
