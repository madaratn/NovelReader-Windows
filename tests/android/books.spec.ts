import fs from 'fs'
import path from 'path'
import { test, expect, type Page } from '@playwright/test'
import { quietCatalogues } from './catalogues'
import { BOOK_COPY_BASE, bookPins, codeHash, routeBookPins, serveBookCode } from '../book-code'
import crypto from 'node:crypto'
import qrcode from 'qrcode-generator'
import { sealedPc } from './pc-mock'
import { openSettings, openSettingsSection } from '../layout-audit'
import { fakeMangaDex } from '../ui/mangadex-fake'
import { fakeMangaEngine, SOURCES } from '../ui/manga-engine-fake'
import { pixels, colour } from '../png'
// The QR code of the phone link as the PC draws it (features/qr.tsx).
const QR_CELLS = (() => { const q = (qrcode as any)(0, 'M'); q.addData('192.168.1.5:4580/abcdefghjk'); q.make(); const n = q.getModuleCount(); return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c))) })()

// A small LNReader-style plugin, run by the in-page runtime (cheerio, @libs/fetch).
const PLUGIN = `
const cheerio = require('cheerio'); const { fetchApi } = require('@libs/fetch');
module.exports.default = {
  id: 'testsrc', name: 'Test Source', site: 'https://novels.test',
  async popularNovels(page) { const html = await (await fetchApi('https://novels.test/popular')).text(); const $ = cheerio.load(html); return $('a.n').map((i, a) => ({ name: $(a).text(), path: $(a).attr('href'), cover: '' })).get() },
  async searchNovels(q) { return (await this.popularNovels(1)).filter(n => n.name.toLowerCase().includes(q.toLowerCase())) },
  async parseNovel(path) { const $ = cheerio.load(await (await fetchApi('https://novels.test' + path)).text()); return { path, name: $('h1').text(), author: 'Auth', summary: $('p.s').text(), chapters: $('a.c').map((i, a) => ({ name: $(a).text(), path: $(a).attr('href') })).get() } },
  async parseChapter(path) { return '<p>Text of ' + path + '</p>' }
}`
const MANIFEST = [{ id: 'testsrc', name: 'Test Source', lang: 'English', version: '1.0.0', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', iconUrl: '' }]

test.beforeEach(async ({ page }) => {
  await quietCatalogues(page)
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(MANIFEST) }))
  // The offline translator's files (this repo's release): unavailable unless a test answers them.
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/**', r => r.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  await serveBookCode(page, 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', PLUGIN)
  await page.route('https://novels.test/popular', r => r.fulfill({ contentType: 'text/html', body: '<a class="n" href="/novel/shadow">Shadow Slave</a><a class="n" href="/novel/lotm">Lord of the Mysteries</a>' }))
  await page.route('https://novels.test/novel/shadow', r => r.fulfill({ contentType: 'text/html', body: '<h1>Shadow Slave</h1><p class="s">A boy and his shadow.</p><a class="c" href="/c/1">Chapter 1</a><a class="c" href="/c/2">Chapter 2</a>' }))
  await page.addInitScript((notes) => {
    if (window !== window.top) return // (not in the book sources' sandboxed frame: it has no storage)
    (window as any).Capacitor = { getPlatform: () => 'android', isNativePlatform: () => true }
    if (!sessionStorage.getItem('__seeded')) { localStorage.clear(); localStorage.setItem('onboarded', '1'); localStorage.setItem('whatsNewSeen', notes); localStorage.setItem('homeAtStart', '0'); localStorage.setItem('lang', 'en'); localStorage.setItem('enabledPlugins', JSON.stringify(['testsrc'])); sessionStorage.setItem('__seeded', '1') }
  }, (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || '')
})

test('Android: book sources run in the app, search, open a novel, read a chapter, keep it offline', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/')
  await expect(page.locator('html')).toHaveClass(/android/)
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main input').first().press('Enter')
  await expect(page.locator('main')).toContainText('Shadow Slave', { timeout: 15000 })
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  // Added: parseNovel ran in the page too (chapters fetched from the site)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').map((n: any) => [n.name, n.chapterCount ?? n.chapters?.length])), { timeout: 15000 }).toEqual([['Shadow Slave', 2]])
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await expect(page.locator('main')).toContainText('Chapter 2', { timeout: 15000 })
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1', { timeout: 15000 })
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/android-novel.png' })
})

// Checked code (src/lib/book-pins.ts): the source's newest code waits to be approved, so the app
// runs the approved copy published beside the list; a new source is not even asked.
test('Android: a source whose newest code waits runs its approved copy; a new source is left out', async ({ page }) => {
  const url = MANIFEST[0].url, newUrl = url.replace('testsrc.js', 'newsrc.js')
  const changed = PLUGIN.replace('async searchNovels(q) {', "async searchNovels(q) { return [{ name: 'Changed Code', path: '/novel/x', cover: '' }];")
  const hits: string[] = []
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([...MANIFEST, { ...MANIFEST[0], id: 'newsrc', name: 'New Source', url: newUrl }]) }))
  await page.route(url, r => { hits.push('upstream'); r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: changed }) })
  await page.route(newUrl, r => { hits.push('new'); r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: PLUGIN }) })
  await page.route(BOOK_COPY_BASE + '**', r => { hits.push('copy'); r.fulfill({ contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' }, body: PLUGIN }) })
  const until = new Date(Date.now() + 2 * 86400e3).toISOString(), since = new Date().toISOString()
  await routeBookPins(page, bookPins({ [url]: PLUGIN }, { 'testsrc.js': { h: codeHash(changed), since, until }, 'newsrc.js': { h: codeHash(PLUGIN), since, until } }))
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main input').first().press('Enter')
  await expect(page.locator('main')).toContainText('Shadow Slave', { timeout: 15000 })
  await expect(page.locator('main')).not.toContainText('Changed Code')
  expect(hits.filter(h => h !== 'upstream')).toEqual(['copy'])
})

// Videos: the interface talks to the engine inside the app over HTTP
// (http://127.0.0.1:4567, like on the PC), here a scripted fake.
test('Android: a series plays through the engine in the app', async ({ page }) => {
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
  const calls: string[] = []
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    calls.push(p)
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/' + n, episode_number: n })))
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [] }])
    return json([])
  })
  await page.addInitScript(() => {
    localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series')
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }]))
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  await page.locator('.media-hero .primary').click()
  await expect(page.locator('.remote-player video')).toHaveAttribute('src', /^http:\/\/127\.0\.0\.1:4567\/api\/v1\/proxy\?/)
  await expect.poll(() => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
  expect(calls).toContain('/api/v1/anime/42/videos')
  // Phone layout: the video right under Back, above the poster and the source choice (which
  // pushed it to the middle of the screen), and the player's buttons on one row.
  const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!
  const [video, hero, picker, subs, more] = await Promise.all(['.remote-player video', '.media-hero', '.source-picker', '.player-trackbar .trackbtn', '.player-trackbar .player-more'].map(box))
  expect(video.y).toBeLessThan(hero.y)
  expect(video.y).toBeLessThan(picker.y)
  expect(Math.abs(more.y - subs.y)).toBeLessThan(4)
  // Phone layout: the player takes the width, nothing sticks out on the side.
  const m = await page.evaluate(() => { const main = document.querySelector('main')!.getBoundingClientRect(), p = document.querySelector('.remote-player video')!.getBoundingClientRect(); return { main: main.width, player: p.width, overflow: document.documentElement.scrollWidth - innerWidth, wide: [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.tagName + '.' + e.className).slice(0, 5) } })
  console.log(JSON.stringify(m))
})

// Fresh install: no video source yet. Search says so and leads to Sources.
test('Android: search with no video source points to Sources', async ({ page }) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const p = new URL(r.request().url()).pathname
    const body = p === '/api/v1/health' ? { status: 'ok' } : p === '/api/v1/sources' ? { manga: [], anime: [] } : []
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
  })
  await page.addInitScript(() => { localStorage.setItem('mode', 'anime'); localStorage.setItem('lastPage:anime', 'animeSearch') })
  await page.goto('/')
  await expect(page.locator('.no-source')).toContainText('No source installed yet')
  await page.locator('main input').first().fill('Naruto')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.locator('main')).not.toContainText('Choose at least one language.')
  await page.locator('.no-source').getByRole('button', { name: 'Open Sources' }).click()
  await expect(page.locator('.no-source')).toHaveCount(0)
  // Settings › Sources, on Anime (the section of the search)
  await expect(page.locator('.settings-section-head h1')).toHaveText('Sources')
  await expect(page.locator('.sources-kinds [role=tab][aria-selected=true]')).toHaveText('Anime')
  await expect(page.locator('.sources-intro')).toHaveText('The sites your anime come from.')
})

test('Android: a video site behind a Cloudflare check: the app waits while the engine checks it, then gives up as usual', async ({ page }) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  let checking = true, texts: any = null
  const held: any[] = []
  await page.clock.install()
  await page.route('http://127.0.0.1:4567/**', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const p = new URL(r.request().url()).pathname
    if (p === '/api/v1/sitecheck/texts') { texts = r.request().postDataJSON(); return r.fulfill({ contentType: 'application/json', headers: cors, body: '{"ok":true}' }) }
    if (p === '/api/v1/sitecheck') return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ busy: checking, shown: checking, host: checking ? 'french-anime.com' : '' }) })
    if (p.endsWith('/popular')) { held.push(r); return }
    const body = p === '/api/v1/health' ? { status: 'ok' } : p === '/api/v1/sources' ? { manga: [], anime: [] } : []
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(body) })
  })
  await page.goto('/')
  // The words of the check page go to the engine in the app's language.
  await page.evaluate(() => (window as any).novelReader.miwayomiStatus())
  await expect.poll(() => texts).toEqual({ title: 'Site check: {site}', hint: 'This site checks that you are not a robot. Tick the box if one appears; this window closes by itself afterwards.', cancel: 'Cancel' })
  const ask = () => page.evaluate(() => { (window as any).__r = null; (window as any).novelReader.miwayomiFetch('/api/v1/anime/7/popular?page=1').then((x: any) => { (window as any).__r = { ok: x } }, (e: any) => { (window as any).__r = { err: String(e.message) } }) })
  const result = () => page.evaluate(() => (window as any).__r)
  const wait = async (ms: number) => { for (let t = 0; t < ms; t += 2000) { await page.clock.runFor(2000); await page.waitForTimeout(30) } }
  // The usual limit (20 s) passes while the site is being checked: still waiting.
  await ask()
  await expect.poll(() => held.length).toBe(1)
  await wait(50000)
  expect(await result()).toBeNull()
  // Checked: the answer comes, and is the one used.
  checking = false
  await held[0].fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ animes: [{ title: 'Black Clover', url: '/bc' }], hasNextPage: false }) })
  await expect.poll(result).toEqual({ ok: { animes: [{ title: 'Black Clover', url: '/bc' }], hasNextPage: false } })
  // No check under way: given up at the usual limit.
  await ask()
  await expect.poll(() => held.length).toBe(2)
  await wait(22000)
  await expect.poll(result).toEqual({ err: 'Miwayomi request timed out after 20 s (/api/v1/anime/7/popular)' })
})

// In-app updates: a newer APK on GitHub is downloaded in the background, then
// "Install" opens Android's installer (native Updater plugin, faked here). The latest version is
// read from the checksum file of the latest release (github.com's downloads: no hourly limit);
// the GitHub API, here at its hourly limit as on a phone network many phones share, is not needed.
test('Android: update found on GitHub, downloaded, Install opens the installer', async ({ page }) => {
  let api = 0
  await page.route('https://api.github.com/**', r => { api++; return r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"API rate limit exceeded"}' }) })
  // The checksums published with the release: the download is checked against them.
  const SHA = 'ab'.repeat(32)
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/latest/download/SHA256SUMS-android.txt', r => r.fulfill({ contentType: 'text/plain', body: SHA + '  NovelReader-99.0.0.apk\n' }))
  await page.addInitScript(() => {
    const w = window as any
    w.__updater = { downloads: [] as any[], installs: 0 }
    let progress: any = null
    w.Capacitor.Plugins = { Updater: {
      addListener: (_: string, cb: any) => { progress = cb; return { remove() {} } },
      download: async (o: any) => { w.__updater.downloads.push(o); progress?.({ percent: 50 }); await new Promise(r => setTimeout(r, 300)); progress?.({ percent: 100 }); return { size: o.size } },
      install: async () => { w.__updater.installs++; return { started: true } },
      canInstall: async () => ({ allowed: true, downloaded: true }),
    } }
  })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'About')
  await page.locator('main').getByRole('button', { name: 'Check for updates' }).click()
  await expect(page.locator('.update-banner')).toContainText('NovelReader 99.0.0 is downloaded. Tap Install and confirm')
  // Scrolled down, the banner stays visible under the top bar (not hidden behind it).
  await page.evaluate(() => { (document.scrollingElement || document.documentElement).scrollTop = 600; document.querySelector('main')?.scrollTo(0, 600) })
  const bar = await page.locator('.m-top').boundingBox(), banner = await page.locator('.update-banner').boundingBox()
  expect(banner!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height)
  await expect(page.locator('.update-banner')).toBeInViewport()
  await expect(page.locator('main')).toContainText('Version 99.0.0 is downloaded: tap Install, Android asks you to confirm.')
  await expect(page.locator('main')).not.toContainText('idle for 15 minutes')
  expect(await page.evaluate(() => (window as any).__updater.downloads)).toEqual([{ url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/NovelReader-99.0.0.apk', size: 0, sha256: SHA }])
  expect(api).toBe(0)
  await page.locator('.update-banner').getByRole('button', { name: 'Install' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__updater.installs)).toBe(1)
})

// The latest release's file cannot be read (a release without the Android build, GitHub down…):
// the GitHub API's list is used instead.
test('Android: update check falls back to the GitHub API when the latest release names no APK', async ({ page }) => {
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/latest/download/SHA256SUMS-android.txt', r => r.fulfill({ status: 404, body: 'Not Found' }))
  await page.route('https://api.github.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([
    { tag_name: 'source-status', assets: [{ name: 'source-status.json' }] },
    { tag_name: 'v99.0.0', assets: [{ name: 'NovelReader-99.0.0.apk', browser_download_url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/NovelReader-99.0.0.apk', size: 1234 }, { name: 'SHA256SUMS-android.txt', browser_download_url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/SHA256SUMS-android.txt', size: 89 }] },
  ]) }))
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/SHA256SUMS-android.txt', r => r.fulfill({ contentType: 'text/plain', body: 'ef'.repeat(32) + '  NovelReader-99.0.0.apk\n' }))
  await page.addInitScript(() => {
    const w = window as any
    w.__updater = { downloads: [] as any[] }
    w.Capacitor.Plugins = { Updater: { addListener: () => ({ remove() {} }), download: async (o: any) => { w.__updater.downloads.push(o) }, install: async () => ({ started: true }), canInstall: async () => ({ allowed: true }) } }
  })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'About')
  await page.locator('main').getByRole('button', { name: 'Check for updates' }).click()
  await expect(page.locator('.update-banner')).toContainText('99.0.0')
  expect(await page.evaluate(() => (window as any).__updater.downloads)).toEqual([{ url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/NovelReader-99.0.0.apk', size: 1234, sha256: 'ef'.repeat(32) }])
})

// Beta releases are opt-in. Switching back to stable must invalidate any queued
// beta APK before it can be presented for installation.
test('Android: beta channel is opt-in, persistent and can be turned off safely', async ({ page }) => {
  const stable='https://github.com/madaratn/NovelReader-Windows/releases/download/v99.0.0/NovelReader-99.0.0.apk'
  const beta='https://github.com/madaratn/NovelReader-Windows/releases/download/v100.0.0/NovelReader-100.0.0.apk'
  let requests=0
  await page.route('https://api.github.com/**',r=>{
    requests++
    return r.fulfill({contentType:'application/json',body:JSON.stringify([
      {tag_name:'v100.0.0',prerelease:true,assets:[{name:'NovelReader-100.0.0.apk',browser_download_url:beta,size:1500},{name:'SHA256SUMS-android.txt',browser_download_url:beta.replace(/[^/]+$/,'SHA256SUMS-android.txt'),size:89}]},
      {tag_name:'v99.0.0',prerelease:false,assets:[{name:'NovelReader-99.0.0.apk',browser_download_url:stable,size:1200},{name:'SHA256SUMS-android.txt',browser_download_url:stable.replace(/[^/]+$/,'SHA256SUMS-android.txt'),size:89}]},
      {tag_name:'v101.0.0',prerelease:true,assets:[{name:'NovelReader-101.0.0.apk',browser_download_url:'https://evil.test/fake.apk',size:1}]},
    ])})
  })
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/*/SHA256SUMS-android.txt',r=>{const v=/download\/v([\d.]+)\//.exec(r.request().url())![1];return r.fulfill({contentType:'text/plain',body:'cd'.repeat(32)+'  NovelReader-'+v+'.apk\n'})})
  // (the stable channel reads the latest release's checksum file, without the API)
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/latest/download/SHA256SUMS-android.txt',r=>r.fulfill({contentType:'text/plain',body:'cd'.repeat(32)+'  NovelReader-99.0.0.apk\n'}))
  await page.addInitScript(()=>{
    const w=window as any
    w.__updater={downloads:[] as any[],installs:0}
    w.Capacitor.Plugins={Updater:{
      addListener:()=>({remove(){}}),
      download:async(o:any)=>{w.__updater.downloads.push(o)},
      install:async()=>{w.__updater.installs++;return{started:true}},
      canInstall:async()=>({allowed:true}),
    }}
  })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button',{name:'More'}).click()
  await page.locator('.m-sheet').getByRole('button',{name:'Settings'}).click()
  await openSettingsSection(page, 'About')
  const toggle=page.locator('main').getByRole('checkbox',{name:/Receive beta versions/})
  await expect(toggle).not.toBeChecked()
  await page.locator('main').getByRole('button',{name:'Check for updates'}).click()
  await expect(page.locator('.update-banner')).toContainText('99.0.0')
  expect((await page.evaluate(()=>(window as any).__updater.downloads)).map((v:any)=>v.url)).toEqual([stable])

  await toggle.check()
  await expect(page.locator('.update-banner')).toContainText('100.0.0')
  expect((await page.evaluate(()=>(window as any).__updater.downloads)).map((v:any)=>v.url)).toEqual([stable,beta])
  expect(await page.evaluate(()=>localStorage.getItem('androidBetaUpdates'))).toBe('1')

  await toggle.uncheck()
  await expect(page.locator('.update-banner')).toContainText('99.0.0')
  expect(await page.evaluate(()=>localStorage.getItem('androidBetaUpdates'))).toBe('0')
  await page.locator('.update-banner').getByRole('button',{name:'Install'}).click()
  expect(await page.evaluate(()=>(window as any).__updater.installs)).toBe(1)
  expect(requests).toBeGreaterThanOrEqual(1) // (the beta channel asks the API; the stable one does not)

  await page.reload()
  await page.locator('.m-bottom').getByRole('button',{name:'More'}).click()
  await page.locator('.m-sheet').getByRole('button',{name:'Settings'}).click()
  await openSettingsSection(page, 'About')
  await expect(page.locator('main').getByRole('checkbox',{name:/Receive beta versions/})).not.toBeChecked()
})

// Cast (served by the engine in the app) and online subtitles (run in the app).
test('Android: cast a series to a TV, and find subtitles online', async ({ page }) => {
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
  const castCalls: any[] = []
  let playing = true
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', async r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p.startsWith('/api/v1/cast/')) {
      const body = r.request().postData() ? JSON.parse(r.request().postData()!) : null
      castCalls.push([p.slice(13), body])
      if (p.endsWith('/scan')) return json([{ id: 'dlna:tv1', name: 'Salon TV (192.168.178.184)', kind: 'dlna', host: '192.168.1.20' }])
      if (p.endsWith('/start')) return json({ device: { id: 'dlna:tv1', name: 'Salon TV (192.168.178.184)', kind: 'dlna' }, url: 'http://192.168.1.5:4570/t/x/4567/api/v1/proxy' })
      if (p.endsWith('/status')) return json({ time: 42, duration: 1440, playing, state: playing ? 'playing' : 'paused_playback' })
      if (p.endsWith('/control')) { if (body.action === 'pause') playing = false; return json({ ok: true }) }
      return json({ ok: true })
    }
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/health') return json({ status: 'ok' })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([{ name: 'S1 E1', url: '/ep/1', episode_number: 1 }])
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: '720p', headers: {}, subtitleTracks: [], audioTracks: [] }])
    return json([])
  })
  await page.route('https://v2.sg.media-imdb.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ d: [{ id: 'tt1234567', l: 'Lanterns', y: 2024, qid: 'tvSeries' }] }) }))
  await page.route('https://sub.wyzie.io/search**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ id: 's1', url: 'https://sub.wyzie.io/c/s1.srt', language: 'en', display: 'English', release: 'Lanterns.S01E01.WEB', format: 'srt', downloadCount: 9 }]) }))
  await page.route('https://sub.wyzie.io/c/**', r => r.fulfill({ contentType: 'text/plain', body: '1\r\n00:00:01,000 --> 00:00:04,000\r\nThe lanterns are lit.\r\n' }))
  await page.addInitScript(() => {
    localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series'); localStorage.setItem('wyzieKey', 'k'); localStorage.setItem('subAutoOnline', '0')
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 1, addedAt: Date.now() }]))
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect(page.locator('.remote-player video')).toHaveAttribute('src', /127\.0\.0\.1:4567\/api\/v1\/proxy/)
  // Subtitles found online, added to the player.
  await page.getByRole('button', { name: /Subtitles/ }).first().click()
  await expect(page.locator('.sub-finder')).not.toContainText('Written by AI')
  await page.locator('.sub-results button', { hasText: 'Lanterns.S01E01.WEB' }).click()
  await expect.poll(() => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => [...v.textTracks].map(t => t.label).join('|'))).toContain('English')
  // Cast: TVs found by the engine, then the remote control.
  await page.locator('.cast-btn').click()
  await page.locator('.cast-menu').getByRole('button', { name: /Salon TV/ }).click()
  await expect(page.locator('.cast-panel')).toContainText('Playing on Salon TV')
  await expect(page.locator('.cast-seek')).toContainText('0:42')
  // The remote holds everything it shows, and covers nothing of the buttons above and below it.
  const fit = await page.evaluate(() => {
    const r = (e: Element) => e.getBoundingClientRect(), panel = document.querySelector('.cast-panel')!, p = r(panel)
    const inside = [...panel.children].every(c => { const b = r(c); return b.top >= p.top - 1 && b.bottom <= p.bottom + 1 && b.left >= p.left - 1 && b.right <= p.right + 1 })
    const covered = [...document.querySelectorAll('.media-player-top button, .media-player-top select')].filter(e => !panel.contains(e) && r(e).height > 0 && getComputedStyle(e).visibility !== 'hidden').filter(e => { const b = r(e); return b.bottom > p.top + 1 && b.top < p.bottom - 1 && b.right > p.left && b.left < p.right }).map(e => e.textContent)
    return { inside, covered, wide: document.documentElement.scrollWidth <= innerWidth }
  })
  expect(fit).toEqual({ inside: true, covered: [], wide: true })
  await page.locator('.cast-panel').screenshot({ path: 'test-results/cast-phone.png' })
  await page.locator('.cast-panel').getByRole('button', { name: 'Pause' }).click()
  await expect.poll(() => castCalls.some(c => c[0] === 'control' && c[1].action === 'pause')).toBe(true)
  const start = castCalls.find(c => c[0] === 'start')[1]
  expect(start.deviceId).toBe('dlna:tv1')
  expect(start.url).toMatch(/^http:\/\/127\.0\.0\.1:4567\/api\/v1\/proxy\?/)
  await page.locator('.cast-panel').getByRole('button', { name: 'Stop casting (continue on this phone)' }).click()
  await expect(page.locator('.cast-panel')).toHaveCount(0)
  expect(castCalls.some(c => c[0] === 'stop')).toBe(true)
})

// Phone layout: modes on top, at most 5 tabs at the bottom (no sideways scrolling),
// PC-only pages hidden, full screen while reading.
test('Android: phone navigation fits the screen and gets out of the way to read', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
  await expect(page.locator('.m-top [role=tab]')).toHaveText(['Books', 'Anime', 'Series', 'Movies', 'Music'])
  for (const tab of await page.locator('.m-top [role=tab]').all()) expect((await tab.boundingBox())!.width).toBeGreaterThanOrEqual(44)
  await expect(page.locator('.m-bottom button')).toHaveCount(5)
  expect(await fits()).toBe(true)
  for (const b of await page.locator('.m-bottom button').all()) { const box = (await b.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(48); expect(box.x + box.width).toBeLessThanOrEqual(360) }
  await page.locator('.m-top').getByRole('tab', { name: 'Anime' }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await expect(page.locator('.m-sheet')).toContainText('Settings')
  await expect(page.locator('.m-sheet')).toContainText('Local Videos')
  await expect(page.locator('.m-sheet')).not.toContainText('Internet Archive')
  await expect(page.locator('.m-sheet')).toContainText('Downloads')
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  // The list of the sections first; each one in the words of the phone
  await expect(page.locator('.settings-home-item b')).toHaveText(['General', 'Profiles', 'Sources', 'Video', 'Notifications', 'Sync', 'Backup & storage', 'About'])
  await openSettingsSection(page, 'General')
  await expect(page.locator('main')).toContainText('Like the phone')
  await openSettingsSection(page, 'Notifications')
  await expect(page.locator('main')).not.toContainText('Windows notification')
  await openSettingsSection(page, 'Sync')
  await expect(page.locator('main')).toContainText('Sync with your PC')
  await expect(page.locator('main')).not.toContainText('Sync between PCs')
  // Read a chapter: no bars around the text.
  await page.locator('.m-top').getByRole('tab', { name: 'Books' }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1')
  await expect(page.locator('.m-bottom')).toHaveCount(0)
  await expect(page.locator('.m-top')).toHaveCount(0)
  expect(await fits()).toBe(true)
})

// Text size in the reader applies to the whole chapter, also when the site forces
// sizes in its HTML (inline styles, <font>), not only to the title.
test('Android: reader text size changes the chapter text, not only the title', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1')
  // What some sites send: sizes and fonts written into the text.
  await page.evaluate(() => { const d = document.querySelector('.readercontent > div')!; d.insertAdjacentHTML('beforeend', '<p id="styled" style="font-size:13px;font-family:Arial"><span style="font-size:12px" id="inner">Small text from the site</span></p><p><font size="2" id="font">Old font tag</font></p>') })
  const sizes = () => page.evaluate(() => ['.readercontent h1', '#styled', '#inner', '#font'].map(s => parseFloat(getComputedStyle(document.querySelector(s)!).fontSize)))
  const [h1, p, inner, font] = await sizes()
  expect(p).toBeCloseTo(h1 / 1.5, 0); expect(inner).toBe(p); expect(font).toBe(p)
  await page.locator('.readertools').getByRole('button', { name: 'Aa' }).click()
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Larger text' }).click()
  const after = await sizes()
  expect(after[1]).toBe(p + 4); expect(after[2]).toBe(p + 4); expect(after[3]).toBe(p + 4)
  expect(after[0]).toBeCloseTo((p + 4) * 1.5, 0)
})

test('Android: while reading, the screen stays on and keeps the brightness chosen for reading', async ({ page }) => {
  await page.addInitScript(() => { if (window !== window.top) return; const w = window as any; w.__awake = []; w.__bright = []; w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Player: { keepAwake: async (o: any) => { w.__awake.push(o.on) }, brightness: async (o: any) => { w.__bright.push(o.value) } } } })
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1')
  const awake = () => page.evaluate(() => (window as any).__awake.at(-1))
  const bright = () => page.evaluate(() => (window as any).__bright.at(-1))
  await expect.poll(awake).toBe(true)
  // The phone's own brightness until one is chosen for reading.
  expect(await page.evaluate(() => (window as any).__bright.length)).toBe(0)
  await page.locator('.readertools').getByRole('button', { name: 'Aa' }).click()
  const auto = page.locator('.readersettings').getByRole('button', { name: 'Auto', exact: true })
  await expect(auto).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('slider', { name: 'Reading brightness' }).fill('80')
  await expect.poll(bright).toBe(0.8)
  await expect(auto).toHaveAttribute('aria-pressed', 'false')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('readerPrefs') || '{}').brightness)).toBe(80)
  // Auto: the phone's own again; once more: back to 80 %.
  await auto.click()
  await expect.poll(bright).toBe(-1)
  await auto.click()
  await expect.poll(bright).toBe(0.8)
  await page.screenshot({ path: 'test-results/android-reading-screen.png' })
  // Out of the book: the phone's own brightness and screen timeout.
  await page.locator('.readerbar .backbtn').click()
  await expect.poll(bright).toBe(-1)
  await expect.poll(awake).toBe(false)
})

test('Android: a word chosen by a long press: the bar comes under it (the phone menu is above) and translates it', async ({ page }) => {
  await page.route('https://translate.googleapis.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(['Texte']) }))
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1')
  // A long press selects a word: no mouse button goes up, the selection just changes.
  const bottom = await page.evaluate(() => { const p = document.querySelector('.readercontent p')!; const r = document.createRange(); r.setStart(p.firstChild!, 0); r.setEnd(p.firstChild!, 4); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); return r.getBoundingClientRect().bottom })
  const bar = page.locator('.selbar')
  await expect(bar).toBeVisible()
  await expect(bar).toHaveClass(/below/)
  expect((await bar.boundingBox())!.y).toBeGreaterThan(bottom)
  expect((await bar.locator('.selcolor').first().boundingBox())!.height).toBeGreaterThanOrEqual(34)
  await bar.getByRole('button', { name: 'Translate' }).tap()
  await expect(bar.locator('.seltr-out')).toHaveText('Texte')
  await expect(page.locator('.readerbar')).toBeVisible()
})

test('Android: share a novel with a friend: the phone\'s share sheet gets the text and its link', async ({ page }) => {
  await page.addInitScript(() => { if (window !== window.top) return; const w = window as any; w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Link: { ...((w.Capacitor.Plugins || {}).Link || {}), take: async () => ({ url: '' }), takeFile: async () => ({}), shareText: async (o: any) => { w.__shared = o } } } })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('.novel-more').getByRole('button', { name: 'More actions' }).click()
  await page.locator('.novel-more').getByRole('button', { name: 'Share' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.text)).toBe('Read “Shadow Slave” with me on NovelReader: https://madaratn.github.io/NovelReader-Windows/novel/#s=testsrc&sn=Test+Source&p=%2Fnovel%2Fshadow&n=Shadow+Slave&a=Auth')
  expect(await page.evaluate(() => (window as any).__shared.chooserTitle)).toBe('Share')
})

// Unfolded phone / tablet: the left menu shows the page names and folds to icons.
test('Android tablet: the left menu folds and unfolds', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 900 })
  await page.goto('/')
  const side = page.locator('aside.sidebar')
  const width = async () => (await side.boundingBox())!.width
  await expect(side.getByText('Discover')).toBeVisible()
  await expect.poll(width).toBeGreaterThan(180)
  await side.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(side.getByText('Discover')).toBeHidden()
  await expect.poll(width).toBeLessThan(80)
  await expect(side.getByRole('button', { name: 'Discover' })).toBeVisible()
  await page.reload()
  await expect.poll(width).toBeLessThan(80)
  await side.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(side.getByText('Discover')).toBeVisible()
  await expect.poll(width).toBeGreaterThan(180)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test('Android: a source that fails on a phone is marked as failing, whatever the PC check says', async ({ page }) => {
  const S = 'https://github.com/madaratn/NovelReader-Windows/releases/download/source-status/'
  await page.route(S + 'source-status.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ at: '2026-11-10T00:00:00Z', results: [{ name: 'Good', pkg: 'p.good', state: 'ok', detail: '' }, { name: 'PcOnly', pkg: 'p.pconly', state: 'ok', detail: '' }, { name: 'Untested', pkg: 'p.untested', state: 'partial', detail: 'x' }, { name: 'Guarded', pkg: 'p.guarded', state: 'ok', detail: '' }] }) }))
  await page.route(S + 'source-status-android.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ at: '2026-11-11T00:00:00Z', tested: 2, results: [{ name: 'Good', pkg: 'p.good', state: 'ok', detail: '' }, { name: 'PcOnly', pkg: 'p.pconly', state: 'dead', detail: '12 titles → no stream' }, { name: 'Untested', pkg: 'p.untested', state: 'dead', detail: '30 titles → error: timeout: videos' }, { name: 'Guarded', pkg: 'p.guarded', state: 'dead', detail: 'error: Miwayomi HTTP 500 — {"error":"Pending Cloudflare challenge at https://g.test/"}' }] }) }))
  await page.goto('/')
  await page.waitForFunction(() => !!(window as any).novelReader?.sourceStatus)
  const st = await page.evaluate(() => (window as any).novelReader.sourceStatus())
  expect(st.results.map((r: any) => r.state)).toEqual(['ok', 'dead', 'partial', 'blocked'])
  expect(st.results[1].detail).toBe('On Android: 12 titles → no stream')
  // A Cloudflare check on the phone: the person can pass it in the app, so it is not a failure.
  expect(st.results[3].detail).toMatch(/^On Android: .*Cloudflare/)
  // No phone sweep published yet: the PC check is used as it is.
  await page.unroute(S + 'source-status-android.json')
  await page.route(S + 'source-status-android.json', r => r.fulfill({ status: 404, body: '' }))
  const pc = await page.evaluate(() => (window as any).novelReader.sourceStatus())
  expect(pc.results.map((r: any) => r.state)).toEqual(['ok', 'ok', 'partial', 'ok'])
})

test('Android: sync with the PC through the file the PC wrote (library, positions), and back', async ({ page }) => {
  // The file as the PC left it in the cloud folder.
  const pcFile = { app: 'NovelReader', version: 1, at: Date.now() - 60000, deviceId: 'pc1', deviceName: 'PC-SALON', data: {
    seriesLibrary: JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', episodes: 2, addedAt: Date.now() - 90000 }]),
    'reading:n1': JSON.stringify({ chapter: 3, at: Date.now() - 80000 }) } }
  await page.addInitScript((file) => {
    const w = window as any
    w.__file = { picked: false, text: JSON.stringify(file), writes: 0 }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Sync: {
      status: async () => ({ enabled: w.__file.picked, file: w.__file.picked ? 'library-sync.json' : null, deviceName: 'Google Pixel 8' }),
      choose: async () => { w.__file.picked = true; return {} },
      read: async () => ({ text: w.__file.text }),
      write: async ({ text }: any) => { w.__file.text = text; w.__file.writes++; return {} },
      disable: async () => { w.__file.picked = false; return {} } } }
  }, pcFile)
  await page.goto('/')
  await page.evaluate(() => { localStorage.setItem('animeLibrary', JSON.stringify([{ id: 'a1', name: 'Phone Anime', sourceId: '7', sourceName: 'S', url: '/a/1', episodes: 1, addedAt: Date.now() }])) })
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'Sync')
  await page.locator('.sync-file').getByRole('button', { name: 'Choose the sync file…' }).click()
  const block = page.locator('.settings-block', { hasText: 'Sync with your PC' })
  await expect(block).toContainText('library-sync.json')
  await expect(block).toContainText('Last synced')
  // The PC's series arrived here; the phone's anime went into the file, signed by the phone.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').map((x: any) => x.name))).toEqual(['Lanterns'])
  expect(await page.evaluate(() => localStorage.getItem('reading:n1'))).toContain('"chapter":3')
  const written = JSON.parse(await page.evaluate(() => (window as any).__file.text))
  expect(written.app).toBe('NovelReader'); expect(written.deviceName).toBe('Google Pixel 8'); expect(written.deviceId).not.toBe('pc1')
  expect(JSON.parse(written.data.animeLibrary).map((x: any) => x.name)).toEqual(['Phone Anime'])
  expect(JSON.parse(written.data.seriesLibrary).map((x: any) => x.name)).toEqual(['Lanterns'])
  // A file that is not NovelReader's is refused, nothing is overwritten.
  await page.evaluate(() => { (window as any).__file.text = '{"hello":1}'; (window as any).__file.writes = 0 })
  await block.getByRole('button', { name: 'Sync now' }).click()
  await expect(block.getByRole('alert')).toContainText('not a NovelReader file')
  await block.getByRole('button', { name: 'Stop syncing' }).click()
  await expect(page.locator('.sync-file').getByRole('button', { name: 'Choose the sync file…' })).toBeVisible()
})

test('Android: videos can be kept offline (Downloads page, engine calls, wording without "PC")', async ({ page }) => {
  const calls: string[] = []
  const item = { id: 'series_s1_abc', kind: 'series', mediaId: 's1', mediaName: 'Lanterns', episodeUrl: '/ep/1', episodeName: 'S1 E1', episodeNo: 1, mediaKey: 'series:s1:/ep/1', state: 'done', progress: 1, size: 52428800, type: 'hls', file: 'index.m3u8', title: '720p', subtitles: [], createdAt: 2, finishedAt: 3 }
  const running = { ...item, id: 'series_s1_def', episodeUrl: '/ep/2', episodeName: 'S1 E2', episodeNo: 2, state: 'downloading', progress: 0.4, bytes: 1000, file: '', size: 0 }
  let list: any[] = [item, running]
  await page.route('http://127.0.0.1:4567/api/v1/**', async r => {
    const u = new URL(r.request().url()), p = u.pathname.replace('/api/v1/', '')
    calls.push(r.request().method() + ' ' + p + (r.request().postData() ? ' ' + r.request().postData() : ''))
    const json = (b: any) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(b) })
    if (p === 'dl/list') return json(list)
    if (p === 'dl/usage') return json({ bytes: 52428800, count: 1, folder: '/x' })
    if (p === 'dl/version') return json({ version: list.length })
    if (p === 'dl/remove') { list = list.filter(x => x.id !== JSON.parse(r.request().postData() || '{}').id); return json({ ok: true }) }
    if (p === 'dl/cancel') { list = list.filter(x => x.id !== JSON.parse(r.request().postData() || '{}').id); return json({ ok: true }) }
    if (p === 'health') return json({ status: 'ok' })
    if (p === 'sources') return json({ manga: [], anime: [] })
    return json({})
  })
  await page.goto('/')
  await page.evaluate(() => { localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'downloads') })
  await page.reload()
  const main = page.locator('main')
  await expect(main).toContainText('Episodes and movies saved on this device.')
  await expect(main).toContainText('Lanterns')
  await expect(main).toContainText('S1 E1')
  await expect(main).toContainText('1 video · 52.4 MB')
  await expect(main.getByRole('button', { name: 'Open folder' })).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).novelReader.dlBase())).toBe('http://127.0.0.1:4567/api/v1/dl/file')
  // The numbers reach the engine in the form it reads (whole numbers, episode number as a number).
  await page.evaluate(() => (window as any).novelReader.dlConfigure({ maxHeight: 720, limit: 1048576.4 }))
  expect(calls).toContain('POST dl/configure {"maxHeight":720,"limit":1048576}')
  // An engine refusal is shown as its own sentence.
  await page.unroute('http://127.0.0.1:4567/api/v1/**')
  await page.route('http://127.0.0.1:4567/api/v1/dl/start', r => r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'This episode has no stream that can be downloaded.' }) }))
  const err = await page.evaluate(() => (window as any).novelReader.dlStart({ kind: 'series', mediaId: 's1', episodeUrl: '/e', candidates: [] }).then(() => '', (e: any) => e.message))
  expect(err).toBe('This episode has no stream that can be downloaded.')
})

test('Android: notifications setting, and the list of titles checked while the app is closed', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__n = { asked: 0, shown: [] as any[], watch: [] as any[] }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Notify: {
      status: async () => ({ granted: true }), request: async () => { w.__n.asked++; return { granted: true } },
      show: async (o: any) => { w.__n.shown.push(o); return {} }, watch: async (o: any) => { w.__n.watch.push(o); return {} } } }
    if (!localStorage.getItem('seriesLibrary')) {
      localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 's1', name: 'Lanterns', sourceId: '42', url: '/series/1', episodes: 10 }, { id: 's2', name: 'Dropped', sourceId: '42', url: '/series/2', episodes: 4, shelf: 'dropped' }, { id: 's3', name: 'Tunisian', sourceId: '777000000000000216', url: 'pl:x', episodes: 3 }]))
      localStorage.setItem('animeLibrary', JSON.stringify([{ id: 'a1', title: 'Frieren', sourceId: '7', path: '/a/1', episodes: 28 }]))
    }
  })
  await page.goto('/')
  // The library goes to the closed-app check: no dropped title, no YouTube source; permission asked once.
  await expect.poll(() => page.evaluate(() => (window as any).__n.watch.length), { timeout: 10000 }).toBeGreaterThan(0)
  const w = await page.evaluate(() => (window as any).__n.watch.at(-1))
  expect(w.enabled).toBe(true)
  expect(JSON.parse(w.items)).toEqual([{ name: 'Frieren', sourceId: '7', url: '/a/1', episodes: 28 }, { name: 'Lanterns', sourceId: '42', url: '/series/1', episodes: 10 }])
  expect(await page.evaluate(() => (window as any).__n.asked)).toBe(1)
  // Settings: the choice exists on Android, without the word "Windows"; turning it off stops the check.
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'Notifications')
  const box = page.getByLabel('Show a notification when new episodes are found')
  await expect(box).toBeChecked()
  await box.uncheck()
  await expect.poll(() => page.evaluate(() => (window as any).__n.watch.at(-1).enabled), { timeout: 10000 }).toBe(false)
})

test('Android: engine streams are asked directly (not through the native relay), the rest is unchanged', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any, log: string[] = []
    w.__log = log
    // What Capacitor installs before the app: the browser's own calls kept aside, the relayed ones in place.
    const realOpen = XMLHttpRequest.prototype.open
    w.CapacitorWebXMLHttpRequest = { open: function (this: any, m: string, u: string) { log.push('xhr direct ' + u); return realOpen.call(this, m, 'data:text/plain,x') } }
    XMLHttpRequest.prototype.open = function (this: any, m: string, u: any) { (this as any)._url = u; log.push('xhr relayed ' + u); return realOpen.call(this, m, 'data:text/plain,x') } as any
    w.CapacitorWebFetch = async (r: any) => { log.push('fetch direct ' + (typeof r === 'string' ? r : r.url)); return new Response('d') }
    w.fetch = async (r: any) => { log.push('fetch relayed ' + (typeof r === 'string' ? r : r.url)); return new Response('r') }
  })
  await page.goto('/')
  await page.waitForFunction(() => !!(window as any).novelReader)
  const log = await page.evaluate(async () => {
    const w = window as any; w.__log.length = 0
    const E = 'http://127.0.0.1:4567/api/v1/'
    for (const u of [E + 'hls?url=a', E + 'proxy?url=b', E + 'dl/file/x/v.mp4', E + 'sources', 'https://example.com/a.m3u8']) { const x = new XMLHttpRequest(); x.open('GET', u); if (u.includes('/hls?')) w.__log.push('_url=' + JSON.stringify((x as any)._url)) }
    const p = new XMLHttpRequest(); p.open('POST', E + 'proxy?url=b')
    await fetch(E + 'proxy?url=c'); await fetch(E + 'health'); await fetch(E + 'proxy?url=c', { method: 'POST' }); await fetch(new Request(E + 'hls?url=d'))
    return w.__log
  })
  expect(log).toEqual([
    'xhr direct http://127.0.0.1:4567/api/v1/hls?url=a', '_url=""',
    'xhr direct http://127.0.0.1:4567/api/v1/proxy?url=b',
    'xhr direct http://127.0.0.1:4567/api/v1/dl/file/x/v.mp4',
    'xhr relayed http://127.0.0.1:4567/api/v1/sources',
    'xhr relayed https://example.com/a.m3u8',
    'xhr relayed http://127.0.0.1:4567/api/v1/proxy?url=b',
    'fetch direct http://127.0.0.1:4567/api/v1/proxy?url=c',
    'fetch relayed http://127.0.0.1:4567/api/v1/health',
    'fetch relayed http://127.0.0.1:4567/api/v1/proxy?url=c',
    'fetch direct http://127.0.0.1:4567/api/v1/hls?url=d',
  ])
})

test('Android: direct sync with the PC on the home Wi-Fi (link typed once), quiet when away from home', async ({ page }) => {
  // The PC's relay (electron/engine-share.cjs), with the file as the PC left it.
  let file: any = { app: 'NovelReader', version: 1, at: Date.now() - 60000, deviceId: 'pc1', deviceName: 'PC-SALON', data: { seriesLibrary: JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', url: '/series/1', episodes: 2, addedAt: Date.now() - 90000 }]) } }
  let home = true
  const posts: any[] = []
  const urls: string[] = []
  const pcSide = sealedPc('abcdefghjk', (op, data) => {
    if (op === 'hello') return { app: 'NovelReader', device: 'PC-SALON', sync: true }
    if (op === 'sync-get') return file
    if (op === 'sync-put') { file = data; posts.push(file); return { at: Date.now() } }
    throw Error('Unknown request.')
  })
  await page.route('http://192.168.1.5:4580/**', async r => {
    if (!home) return r.abort('connectionrefused')
    urls.push(r.request().url())
    if (!await pcSide.handle(r)) await r.fulfill({ status: 404, body: '' })
  })
  await page.goto('/')
  await page.evaluate(() => { localStorage.setItem('animeLibrary', JSON.stringify([{ id: 'a1', name: 'Phone Anime', sourceId: '7', url: '/a/1', episodes: 1, addedAt: Date.now() }])) })
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'Sync')
  const block = page.locator('.pc-link')
  await expect(block).toContainText('Sync with your PC')
  // The camera (faked: a picture of the PC's QR code) reads the link: nothing to type.
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 400; (window as any).__qrCanvas = c
    navigator.mediaDevices.getUserMedia = async () => (c as any).captureStream(10)
  })
  await block.getByRole('button', { name: 'Scan the QR code' }).click()
  const scanner = page.getByRole('dialog', { name: 'Scan the QR code' })
  await expect(scanner.locator('video')).toBeVisible()
  // Draw the QR code the PC would show (same generator), then keep the picture moving so frames are produced.
  await page.evaluate((cells) => {
    const c = (window as any).__qrCanvas as HTMLCanvasElement, x = c.getContext('2d')!, n = cells.length, q = 4, s = 400 / (n + q * 2)
    const draw = () => { x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 400); x.fillStyle = '#000'; cells.forEach((row: boolean[], r: number) => row.forEach((on, col) => { if (on) x.fillRect(Math.floor((col + q) * s), Math.floor((r + q) * s), Math.ceil(s), Math.ceil(s)) })) }
    draw(); (window as any).__qrTimer = setInterval(draw, 100)
  }, QR_CELLS)
  await expect(scanner).toHaveCount(0, { timeout: 15000 })
  await expect(block.getByRole('status')).toContainText('Your library is now shared with your PC.')
  // Both ways at once: the PC's series here, the phone's anime on the PC, signed by the phone.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').map((x: any) => x.name))).toEqual(['Lanterns'])
  await expect.poll(() => posts.length).toBeGreaterThan(0)
  expect(JSON.parse(posts.at(-1).data.animeLibrary).map((x: any) => x.name)).toEqual(['Phone Anime'])
  expect(posts.at(-1).deviceId).not.toBe('pc1'); expect(posts.at(-1).app).toBe('NovelReader')
  // Sealed messages only: the code never travelled, nothing went in clear
  expect(urls.every(u => u === 'http://192.168.1.5:4580/p/' + pcSide.keys.id)).toBe(true)
  expect(pcSide.seen.map(m => m.op)).toContain('hello')
  await expect(block).toContainText('Last synced')
  await expect(page.locator('.sync-file')).toHaveCount(0)
  // Away from home, and the PC not reachable through the internet either: a calm sentence, the library is untouched, nothing written.
  home = false; const n = posts.length
  await page.evaluate(() => { (window as any).__linkRemote = async () => { throw new Error('peer-unavailable') } })
  await block.getByRole('button', { name: 'Sync now' }).click()
  await expect(block.getByRole('alert')).toContainText('Sync resumes as soon as it is on and connected to the internet')
  expect(posts.length).toBe(n)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').length)).toBe(1)
  await block.getByRole('button', { name: 'Unlink' }).click()
  await expect(page.locator('.sync-file')).toBeVisible()
})

test('Android: sync with the PC from anywhere: through the internet when its Wi-Fi address is out of reach', async ({ page }) => {
  let file: any = { app: 'NovelReader', version: 1, at: Date.now() - 60000, deviceId: 'pc1', deviceName: 'PC-SALON', data: { seriesLibrary: JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', url: '/series/1', episodes: 2, addedAt: Date.now() }]) } }
  const posts: any[] = [], names: string[] = []
  let wifi = 0
  const pcSide = sealedPc('abcdefghjk', (op, data) => {
    if (op === 'hello') return { app: 'NovelReader', device: 'PC-SALON', sync: true }
    if (op === 'sync-get') return file
    if (op === 'sync-put') { file = data; posts.push(file); return { at: Date.now() } }
    if (op === 'inbox') return { now: Date.now(), items: [] }
    throw Error('Unknown request.')
  })
  // At a friend's: the PC's address on the home Wi-Fi leads nowhere; the PC is reached through the internet.
  await page.route('http://192.168.1.5:4580/**', r => { wifi++; return r.abort('addressunreachable') })
  await page.exposeFunction('__pcThroughInternet', async (name: string, body: string) => { names.push(name); return pcSide.reply(body) })
  await page.addInitScript(() => {
    if (window !== window.top) return
    (window as any).__linkRemote = (name: string, body: string) => (window as any).__pcThroughInternet(name, body)
    if (!sessionStorage.getItem('__linked')) { localStorage.setItem('pcEngine', 'http://192.168.1.5:4580/e/abcdefghjk'); sessionStorage.setItem('__linked', '1') }
  })
  await page.goto('/')
  await page.evaluate(() => { localStorage.setItem('animeLibrary', JSON.stringify([{ id: 'a1', name: 'Phone Anime', sourceId: '7', url: '/a/1', episodes: 1, addedAt: Date.now() }])) })
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'Sync')
  const block = page.locator('.pc-link')
  await block.getByRole('button', { name: 'Sync now' }).click()
  // Both ways, as at home: the PC's series here, the phone's anime on the PC.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').map((x: any) => x.name)), { timeout: 15000 }).toEqual(['Lanterns'])
  await expect.poll(() => posts.length).toBeGreaterThan(0)
  expect(JSON.parse(posts.at(-1).data.animeLibrary).map((x: any) => x.name)).toEqual(['Phone Anime'])
  await expect(block).toContainText('Last synced')
  await expect(block.locator('.pc-link-route')).toHaveText('Reached through the internet: you are not on the Wi-Fi of the PC.')
  // The PC's name on the connection server comes from the link's key (the code itself never travels).
  expect(names.length).toBeGreaterThan(0)
  expect(names.every(n => n === pcSide.peer)).toBe(true)
  expect(names.join(' ')).not.toContain('abcdefghjk')
  // The test of the link answers through the internet too; the Wi-Fi address is not tried again at every message.
  const before = wifi
  await block.getByRole('button', { name: 'Test the link' }).click()
  await expect(block.getByRole('status')).toContainText('Your PC answers.')
  expect(wifi - before).toBeLessThanOrEqual(1)
})

test('Android: backup saved to a file the person chooses, and restored from one', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__files = JSON.parse(sessionStorage.getItem('__files') || '{"saved":null,"open":""}')
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Files: {
      save: async (o: any) => { w.__files.saved = o; sessionStorage.setItem('__files', JSON.stringify(w.__files)); return { ok: true, path: o.name } },
      open: async () => w.__files.open ? { ok: true, name: 'x.json', text: w.__files.open } : { ok: false, canceled: true } } }
    if (!localStorage.getItem('library')) localStorage.setItem('library', JSON.stringify([{ id: 'n1', name: 'Shadow Slave', pluginId: 'testsrc', path: '/novel/shadow', chapters: [] }, { id: 'local:0123456789abcdef01234567', name: 'Harbour', source: { id: 'local', name: 'TXT', local: true }, local: { file: 'harbour.txt', format: 'txt' }, chapters: [{ name: 'Chapter 1', path: 'c1' }], chapterCount: 1 }]))
    w.confirm = () => true
  })
  await page.goto('/')
  // One of the person's own books, its text on the phone.
  await page.evaluate(() => (window as any).novelReader.offlineSave('local:0123456789abcdef01234567', 'c1', '<p>The harbour lights.</p>', 'Harbour'))
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'Backup & storage')
  const block = page.locator('.backup-block')
  await expect(block).toContainText('stored on this device')
  await expect(block).not.toContainText('Automatic backups')
  await block.getByRole('button', { name: 'Export a backup…' }).click()
  await expect(block.getByRole('status')).toContainText(/Backup saved: NovelReader-backup-\d{4}-\d\d-\d\d\.json/)
  const saved = await page.evaluate(() => (window as any).__files.saved)
  const payload = JSON.parse(saved.text)
  expect(payload.app).toBe('NovelReader'); expect(JSON.parse(payload.data.library)[0].name).toBe('Shadow Slave')
  expect(payload.books).toEqual({ 'local:0123456789abcdef01234567': { name: 'Harbour', chapters: { c1: '<p>The harbour lights.</p>' } } })
  // A file that is not a backup: refused, nothing changes.
  await page.evaluate(() => { (window as any).__files.open = '{"hello":1}' })
  await block.getByRole('button', { name: 'Restore from a file…' }).click()
  await expect(block.getByRole('status')).toContainText('not a NovelReader backup')
  // A real backup with another library: restored.
  const lib = JSON.parse(payload.data.library)
  payload.data.library = JSON.stringify([{ id: 'n2', name: 'Lord of the Mysteries', pluginId: 'testsrc', path: '/novel/lotm', chapters: [] }, lib[1]])
  await page.evaluate(t => { const w = window as any; w.__files.open = t; sessionStorage.setItem('__files', JSON.stringify(w.__files)) }, JSON.stringify(payload))
  // (As on another phone: the book's text is not here before the restore.)
  await page.evaluate(() => (window as any).novelReader.offlineRemove('local:0123456789abcdef01234567'))
  await block.getByRole('button', { name: 'Restore from a file…' }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').map((x: any) => x.name))).toEqual(['Lord of the Mysteries', 'Harbour'])
  await expect.poll(() => page.evaluate(() => (window as any).novelReader?.offlineGet?.('local:0123456789abcdef01234567', 'c1'))).toBe('<p>The harbour lights.</p>')
})

test('Android, app closed: the hidden page finds the novels with new chapters, once, through the native bridge', async ({ page }) => {
  // The host (ChapterCheck.java) seen from the page: web requests and the final report.
  await page.addInitScript(() => {
    if (window !== window.top) return // (not in the book sources' sandboxed frame)
    const w = window as any, real = window.fetch.bind(window)
    w.Capacitor = undefined
    w.__bg = { done: null as any, http: [] as string[] }
    w.NRBackground = {
      http: (id: number, json: string) => { const q = JSON.parse(json); w.__bg.http.push(q.method + ' ' + q.url)
        // (Like the phone: its native HTTP cannot reach the page's own address.)
        if (q.url.startsWith(location.origin + '/')) { setTimeout(() => w.__nrHttp(id, { error: 'Unable to resolve host "localhost"' }), 0); return }
        real(q.url, { method: q.method, headers: q.headers, body: q.body || undefined }).then(async (r: Response) => { const b = new Uint8Array(await r.arrayBuffer()); let s = ''; b.forEach(x => { s += String.fromCharCode(x) }); const h: any = {}; r.headers.forEach((v, k) => { h[k] = v }); w.__nrHttp(id, { status: r.status, headers: h, url: q.url, body: btoa(s) }) }, (e: any) => w.__nrHttp(id, { error: String(e) })) },
      done: (json: string) => { w.__bg.done = JSON.parse(json) } }
    const src = { id: 'testsrc', name: 'Test Source', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', lang: 'English' }
    if (!localStorage.getItem('library')) localStorage.setItem('library', JSON.stringify([
      { id: 'n1', name: 'Shadow Slave', source: src, path: '/novel/shadow', chapters: [{ name: 'Chapter 1', path: '/c/1' }] },          // the site has more
      { id: 'n2', name: 'Dropped', source: src, path: '/novel/shadow', chapters: [{ name: 'Chapter 1', path: '/c/1' }], shelf: 'dropped' },
      { id: 'n3', name: 'Gone', source: src, path: '/novel/missing', chapters: [{ name: 'Chapter 1', path: '/c/1' }] }]))
  })
  await page.route('https://novels.test/novel/missing', r => r.fulfill({ status: 404, body: '' }))
  await page.goto('/#bg-chapters')
  await expect.poll(() => page.evaluate(() => (window as any).__bg.done), { timeout: 20000 }).not.toBeNull()
  const first = await page.evaluate(() => (window as any).__bg)
  expect(first.done.names).toEqual(['Shadow Slave'])
  expect(first.http).toContain('GET https://novels.test/novel/shadow')
  expect(first.http.filter((u: string) => u.includes('plugin-sandbox'))).toEqual([]) // the page's own files never go through the phone
  // The interface itself is not started in that page.
  await expect(page.locator('.app')).toHaveCount(0)
  // The app will run its own check as soon as it opens.
  expect(await page.evaluate(() => localStorage.getItem('lastUpdateCheck'))).toBe('0')
  // Six hours later, nothing changed on the site: nothing to announce.
  await page.reload()
  await expect.poll(() => page.evaluate(() => (window as any).__bg.done), { timeout: 20000 }).not.toBeNull()
  expect(await page.evaluate(() => (window as any).__bg.done.names)).toEqual([])
  // Turned off in Settings: no request at all.
  await page.evaluate(() => localStorage.setItem('notifyNewChapters', '0'))
  await page.reload()
  await expect.poll(() => page.evaluate(() => (window as any).__bg.done), { timeout: 20000 }).not.toBeNull()
  expect(await page.evaluate(() => (window as any).__bg)).toMatchObject({ done: { skipped: true, names: [] }, http: [] })
})

test('Android: "Continue on my phone" sent from the PC is offered here and opens the book at its chapter', async ({ page }) => {
  let items: any[] = []
  const t0 = Date.now()
  const pcSide = sealedPc('abcdefghjk', (op, data) => {
    if (op === 'inbox') return { now: t0, items: items.filter(x => x.at > Number(data?.after || 0)) }
    if (op === 'sync-get') return null
    return {}
  })
  await page.route('http://192.168.1.5:4580/**', async r => { if (!await pcSide.handle(r)) await r.fulfill({ status: 404, body: '' }) })
  await page.addInitScript(() => {
    if (localStorage.getItem('pcEngine')) return
    localStorage.setItem('pcEngine', 'http://192.168.1.5:4580/e/abcdefghjk')
    const src = { id: 'testsrc', name: 'Test Source', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', lang: 'English' }
    localStorage.setItem('library', JSON.stringify([{ id: 'n1', name: 'Shadow Slave', source: src, path: '/novel/shadow', chapters: [{ name: 'Chapter 1', path: '/novel/shadow/1' }, { name: 'Chapter 2', path: '/novel/shadow/2' }] }]))
    localStorage.setItem('reading:n1', JSON.stringify({ index: 1, progress: 0, at: Date.now() }))
  })
  await page.goto('/')
  // The first look only sets the clock; nothing sent before is offered.
  await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('pcInboxAt')))).toBe(t0)
  await expect(page.locator('.incoming-toast')).toHaveCount(0)
  items = [{ at: t0 + 5000, kind: 'books', id: 'n1', name: 'Shadow Slave', sub: 'Chapter 2', url: '', next: false }]
  const toast = page.locator('.incoming-toast')
  await expect(toast).toContainText('Sent from your PC', { timeout: 15000 })
  await expect(toast).toContainText('Shadow Slave')
  await toast.getByRole('button', { name: 'Continue' }).click()
  await expect(toast).toHaveCount(0)
  await expect(page.locator('.readerpage')).toContainText('Chapter 2', { timeout: 15000 })
  // Offered once.
  await page.waitForTimeout(7000)
  await expect(page.locator('.incoming-toast')).toHaveCount(0)
})

test('Android: one of my books opened on the PC: its text comes from the PC through the link, a few chapters at a time', async ({ page }) => {
  const ID = 'local:0123456789abcdef01234567'
  const pcBook: Record<string, string> = Object.fromEntries(Array.from({ length: 5 }, (_, i) => ['c' + (i + 1), '<p>Harbour chapter ' + (i + 1) + '.</p>']))
  let has = true
  const pcSide = sealedPc('abcdefghjk', (op, data) => {
    if (op === 'book-get') {
      if (!has || data?.id !== ID) return { total: 0, from: 0, chapters: [] }
      const all = Object.keys(pcBook), from = Number(data.from) || 0
      return { total: all.length, from, chapters: all.slice(from, from + 2).map(p => ({ path: p, html: pcBook[p] })) }
    }
    if (op === 'inbox') return { now: Date.now(), items: [] }
    if (op === 'sync-get') return null
    return {}
  })
  await page.route('http://192.168.1.5:4580/**', async r => { if (!await pcSide.handle(r)) await r.fulfill({ status: 404, body: '' }) })
  await page.addInitScript(id => {
    if (localStorage.getItem('pcEngine')) return
    localStorage.setItem('pcEngine', 'http://192.168.1.5:4580/e/abcdefghjk')
    localStorage.setItem('library', JSON.stringify([{ id, name: 'Harbour', source: { id: 'local', name: 'TXT', local: true }, local: { file: 'harbour.txt', format: 'txt' }, chapters: Array.from({ length: 5 }, (_, i) => ({ name: 'Chapter ' + (i + 1), path: 'c' + (i + 1) })), chapterCount: 5 }]))
  }, ID)
  await page.goto('/')
  await page.locator('main').getByText('Harbour').first().click()
  const bar = page.locator('.local-missing')
  await expect(bar).toContainText('Get it from your PC, or open the same file here')
  await bar.getByRole('button', { name: 'Get it from my PC' }).click()
  await expect(page.locator('.local-origin')).toContainText('From your file “harbour.txt”')
  expect(pcSide.seen.filter(m => m.op === 'book-get').map(m => m.data.from)).toEqual([0, 2, 4])
  await page.locator('.chapterrow', { hasText: 'Chapter 5' }).click()
  await expect(page.locator('.readercontent')).toContainText('Harbour chapter 5.')
  // A book the PC does not have either: said plainly.
  has = false
  await page.locator('.backbtn').first().click()
  await expect(page.locator('.novelhead h1')).toHaveText('Harbour')
  await page.evaluate(id => (window as any).novelReader.offlineRemove(id), ID)
  await page.reload()
  if (!await page.locator('.novelhead').count()) await page.locator('.libcard', { hasText: 'Harbour' }).first().click()
  await page.locator('.local-missing').getByRole('button', { name: 'Get it from my PC' }).click()
  await expect(page.locator('.local-missing-err')).toHaveText('Your PC does not have the text of this book either.')
})

test('Android: read aloud uses the phone voices (paragraph after paragraph, word highlight, Stop on the notification)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any, listeners: any[] = []
    w.__tts = { spoken: [] as any[], hold: [] as boolean[], cancels: 0, emit: (e: any) => listeners.forEach(f => f(e)) }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Tts: {
      addListener: (_n: string, f: any) => { listeners.push(f); return { remove() {} } },
      voices: async () => ({ ready: true, voices: [{ voiceURI: 'fr-fr-x-vlf-local', name: 'français (France)', lang: 'fr-FR', localService: true }, { voiceURI: 'en-us-x-sfg-local', name: 'English (United States)', lang: 'en-US', localService: true }] }),
      speak: async (o: any) => { w.__tts.spoken.push(o) }, cancel: async () => { w.__tts.cancels++ }, hold: async (o: any) => { w.__tts.hold.push(o.on) } } }
  })
  await page.goto('/')
  // The browser interface the reader relies on is there, backed by the phone.
  const r = await page.evaluate(async () => {
    const w = window as any, log: string[] = []
    await new Promise(x => setTimeout(x, 100))
    const voices = speechSynthesis.getVoices().map(v => v.lang)
    const u = new SpeechSynthesisUtterance('Bonjour tout le monde'); u.rate = 1.25; u.voice = speechSynthesis.getVoices()[0]
    u.onstart = () => log.push('start'); u.onboundary = (e: any) => log.push('word ' + e.charIndex + '+' + e.charLength); u.onend = () => log.push('end'); u.onerror = (e: any) => log.push('error ' + e.error)
    speechSynthesis.speak(u)
    const id = w.__tts.spoken[0].id
    w.__tts.emit({ id, type: 'start' }); w.__tts.emit({ id, type: 'boundary', start: 8, end: 12 }); w.__tts.emit({ id: 'other', type: 'end' }); w.__tts.emit({ id, type: 'end' })
    // A second paragraph, cut by the next one (as the reader does when jumping).
    const u2 = new SpeechSynthesisUtterance('Deux'); u2.onerror = (e: any) => log.push('error ' + e.error); u2.onend = () => log.push('end2')
    speechSynthesis.speak(u2); speechSynthesis.cancel()
    w.__tts.emit({ id: w.__tts.spoken[1].id, type: 'end' }) // late event of the cancelled one: ignored
    let stopped = 0; window.addEventListener('nr-tts-stop', () => stopped++); w.__tts.emit({ type: 'stopped' })
    return { voices, log, spoken: w.__tts.spoken, hold: w.__tts.hold, cancels: w.__tts.cancels, stopped }
  })
  expect(r.voices).toEqual(['fr-FR', 'en-US'])
  expect(r.log).toEqual(['start', 'word 8+4', 'end', 'error interrupted'])
  expect(r.spoken[0]).toMatchObject({ text: 'Bonjour tout le monde', voice: 'fr-fr-x-vlf-local', lang: 'fr-FR', rate: 1.25 })
  expect(r.hold).toEqual([true]) // kept alive while reading; released only after 20 s of silence
  expect(r.cancels).toBe(1); expect(r.stopped).toBe(1)
})

test('Android: the literature voices go through the phone\'s engine (model, download with progress, speech back as samples, kept going)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any, listeners: any[] = []
    w.__voices = { installs: [] as any[], synth: [] as any[], hold: [] as boolean[] }
    // 0, half, minus half, full scale: 16-bit little-endian, in base64.
    const pcm = btoa(String.fromCharCode(0, 0, 0x00, 0x40, 0x00, 0xc0, 0xff, 0x7f))
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}),
      Voices: { addListener: (_n: string, f: any) => { listeners.push(f); return { remove() {} } },
        model: async () => ({ ready: w.__voices.installs.length > 0, engine: true }),
        install: async (o: any) => { w.__voices.installs.push(o); listeners.forEach(f => f({ done: 1000 })); return { ok: true } },
        synth: async (o: any) => { w.__voices.synth.push(o); return { pcm, rate: 24000 } } },
      Tts: { addListener: () => ({ remove() {} }), voices: async () => ({ ready: true, voices: [] }), hold: async (o: any) => { w.__voices.hold.push(o.on) } } }
  })
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const nr = (window as any).novelReader, w = window as any, progress: number[] = []
    const before = await nr.voicesModel()
    const off = nr.onVoicesProgress((p: any) => progress.push(p.done))
    const done = await nr.voicesInstall({ url: 'https://github.com/madaratn/NovelReader-Windows/releases/download/voices-model/kokoro-v1.0.int8.onnx', sha256: 'a'.repeat(64), size: 5 })
    off()
    const after = await nr.voicesModel()
    const audio = await nr.voicesSynth({ ids: [50, 83], style: Array(256).fill(0.1), speed: 1.25 })
    await nr.readingHold(true)
    return { before, done, after, progress, audio: Array.from(audio as Float32Array), isFloat: audio instanceof Float32Array, synth: w.__voices.synth[0], hold: w.__voices.hold }
  })
  expect(r.before).toEqual({ ready: false, engine: true })
  expect(r.done).toEqual({ ok: true }); expect(r.progress).toEqual([1000])
  expect(r.after).toEqual({ ready: true, engine: true })
  expect(r.isFloat).toBe(true)
  expect(r.audio).toEqual([0, 0.5, -0.5, 32767 / 32768])
  expect(r.synth).toMatchObject({ ids: [50, 83], speed: 1.25 }); expect(r.synth.style).toHaveLength(256)
  expect(r.hold).toEqual([true])
})

test('Android: videos stored on the phone (a folder chosen once, files listed and played)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__folders = [] as string[]
    w.Capacitor.convertFileSrc = (u: string) => u.replace('content://', 'https://localhost/_capacitor_content_/')
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Files: {
      folders: async () => ({ folders: w.__folders }),
      addFolder: async () => { w.__folders = ['Movies/Anime']; return { folders: w.__folders } },
      removeFolder: async ({ folder }: any) => { w.__folders = w.__folders.filter((f: string) => f !== folder); return { folders: w.__folders } },
      listVideos: async () => ({ videos: w.__folders.length ? [
        { name: 'E10.mkv', folder: 'Movies/Anime', relPath: 'Frieren/E10.mkv', size: 300e6, mtime: 2, uri: 'content://com.android.externalstorage.documents/tree/primary%3AMovies/document/primary%3AMovies%2FFrieren%2FE10.mkv' },
        { name: 'E2.mkv', folder: 'Movies/Anime', relPath: 'Frieren/E2.mkv', size: 280e6, mtime: 1, uri: 'content://com.android.externalstorage.documents/tree/primary%3AMovies/document/primary%3AMovies%2FFrieren%2FE2.mkv' }] : [] }) } }
    if (!localStorage.getItem('mode')) { localStorage.setItem('mode', 'anime'); localStorage.setItem('lastPage:anime', 'localVideos') }
  })
  await page.goto('/')
  const main = page.locator('main')
  await expect(main).toContainText('Play video files stored on this device.')
  await main.getByRole('button', { name: /Add (a )?folder/ }).first().click()
  // Listed in natural order (E2 before E10), grouped by their folder.
  await expect(main.locator('.localcard')).toHaveCount(2)
  expect(await main.locator('.localcard .localname').allInnerTexts()).toEqual(['E2.mkv', 'E10.mkv'])
  await main.locator('.localcard', { hasText: 'E2.mkv' }).click()
  await expect(main.locator('video')).toHaveAttribute('src', 'https://localhost/_capacitor_content_/com.android.externalstorage.documents/tree/primary%3AMovies/document/primary%3AMovies%2FFrieren%2FE2.mkv')
})

test('Android: a book site behind a Cloudflare check is passed in the app, then searched normally', async ({ page }) => {
  let hits = 0
  await page.unroute('https://novels.test/popular')
  await page.route('https://novels.test/popular', r => {
    hits++
    if (hits === 1) return r.fulfill({ status: 403, contentType: 'text/html', headers: { 'cf-mitigated': 'challenge' }, body: '<html><head><title>Just a moment...</title></head><body>challenge-platform</body></html>' })
    return r.fulfill({ contentType: 'text/html', body: '<a class="n" href="/novel/shadow">Shadow Slave</a>' })
  })
  await page.addInitScript(() => {
    const w = window as any
    w.__solves = []
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), SiteCheck: { solve: async (o: any) => { w.__solves.push(o); return { ok: true, cookie: 'cf_clearance=ok', userAgent: 'Mozilla/5.0 TestWebView' } } } }
  })
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main input').first().press('Enter')
  await expect(page.locator('main')).toContainText('Shadow Slave', { timeout: 15000 })
  const solves = await page.evaluate(() => (window as any).__solves)
  expect(solves.length).toBe(1)
  expect(solves[0].url).toBe('https://novels.test/popular')
  expect(solves[0].show).toBe(true) // a real check: shown if it wants a click
  expect(hits).toBe(2)
  // The pass is kept for the next requests to that site.
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('siteChecks') || '{}'))
  expect(kept['novels.test'].cookie).toBe('cf_clearance=ok')
  expect(kept['novels.test'].ua).toBe('Mozilla/5.0 TestWebView')
})

test('Android: profiles — each person has their own library, the sources stay shared', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('__lib')) { sessionStorage.setItem('__lib', '1'); localStorage.setItem('library', JSON.stringify([{ id: 'n1', name: 'Shadow Slave', pluginId: 'testsrc', path: '/novel/shadow', chapters: [] }])) } })
  await page.goto('/')
  await page.evaluate(async () => { await (window as any).novelReader.profileCreate('Sam') })
  // Settings › Profiles is there on the phone
  await page.locator('.m-bottom button').last().click()
  await page.locator('.m-sheet-item', { hasText: 'Settings' }).click()
  await openSettingsSection(page, 'Profiles')
  const panel = page.locator('.profiles-panel')
  await expect(panel.locator('.pf-row')).toHaveCount(2)
  await Promise.all([page.waitForEvent('load'), panel.locator('.pf-row').nth(1).getByRole('button', { name: 'Switch' }).click()])
  // The app reloads on Sam's profile: empty library, same sources and language
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nrProfiles') || '{}').current)).not.toBe('default')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('library'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('enabledPlugins'))).toContain('testsrc')
  expect(await page.evaluate(() => localStorage.getItem('lang'))).toBe('en')
  await page.evaluate(() => localStorage.setItem('library', JSON.stringify([{ id: 'n2', name: 'Lord of the Mysteries', pluginId: 'testsrc', path: '/novel/lotm', chapters: [] }])))
  // Back to the main profile: its library comes back, Sam's is kept aside
  const ready = () => page.waitForFunction(() => typeof (window as any).novelReader?.profileSwitch === 'function')
  await ready()
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => (window as any).novelReader.profileSwitch('default'))])
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').map((n: any) => n.name))).toEqual(['Shadow Slave'])
  await ready()
  const id = await page.evaluate(() => JSON.parse(localStorage.getItem('nrProfiles')!).list[1].id)
  await Promise.all([page.waitForEvent('load'), page.evaluate((i) => (window as any).novelReader.profileSwitch(i), id)])
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('library') || '[]').map((n: any) => n.name))).toEqual(['Lord of the Mysteries'])
})

test('Android: lock-screen controls follow the video, and the "Continue" widget opens the title', async ({ page }) => {
  const clip = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.webm'))
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  await page.route('http://127.0.0.1:4567/**', r => {
    const p = new URL(r.request().url()).pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/proxy') return r.fulfill({ status: 200, body: clip, headers: { ...cors, 'Content-Type': 'video/webm' } })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/' + n, episode_number: n })))
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 720p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [] }])
    return json([])
  })
  await page.route('https://graphql.anilist.co/**', r => r.fulfill({ contentType: 'application/json', body: '{"data":{}}' }))
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, body: '{}' }))
  await page.addInitScript(() => {
    const w = window as any
    localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series')
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: 'https://img.test/l.jpg', episodes: 3, addedAt: Date.now() }]))
    const listeners: Record<string, any[]> = {}
    const on = (name: string, f: any) => { (listeners[name] = listeners[name] || []).push(f); return Promise.resolve({ remove: () => {} }) }
    w.__native = { media: [] as any[], widget: [] as any[], cleared: 0, fire: (name: string, e: any) => (listeners[name] || []).forEach(f => f(e)) }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}),
      Media: { update: async (o: any) => { w.__native.media.push(o) }, clear: async () => { w.__native.cleared++ }, addListener: (n: string, f: any) => on('media:' + n, f) },
      Widget: { update: async (o: any) => { w.__native.widget.push(o) }, take: async () => ({}), addListener: (n: string, f: any) => on('widget:' + n, f) } }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play().catch(() => {}) })
  await expect.poll(() => page.evaluate(() => { const l = (window as any).__native.media; return l[l.length - 1] })).toMatchObject({ title: 'Lanterns', artist: 'Season 1 · Episode 1', art: 'https://img.test/l.jpg', hasNext: true, hasPrev: false })
  // "Next" on the lock screen plays episode 2
  await page.evaluate(() => (window as any).__native.fire('media:action', { action: 'next' }))
  await expect.poll(() => page.evaluate(() => { const l = (window as any).__native.media; return l[l.length - 1]?.artist })).toBe('Season 1 · Episode 2')
  // "Pause" pauses the video
  await page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play().catch(() => {}) })
  await page.evaluate(() => (window as any).__native.fire('media:action', { action: 'pause' }))
  await expect.poll(() => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  // The widget is told what is in progress, and a tap on it opens the title
  await page.evaluate(() => { localStorage.setItem('lastEpInfo:series1', JSON.stringify({ url: '/ep/2', name: 'S1 E2', n: 2, at: Date.now() })); document.dispatchEvent(new Event('visibilitychange')) })
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => page.evaluate(() => { const l = (window as any).__native.widget; return l[l.length - 1] })).toMatchObject({ title: 'Lanterns', kind: 'series', id: 'series1', cover: 'https://img.test/l.jpg' })
  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }))
  await page.locator('.backbtn').first().click()
  await expect(page.locator('.media-hero')).toHaveCount(0)
  await page.evaluate(() => (window as any).__native.fire('widget:open', { kind: 'series', id: 'series1' }))
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
})

test('Android: kids profile — parent code for Settings and for leaving, stored hashed', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => typeof (window as any).novelReader?.profileParental === 'function')
  const sam = await page.evaluate(async () => { const nr = (window as any).novelReader; const p = await nr.profileCreate('Sam'); await nr.profileParental({ newPin: '1234' }); await nr.profileParental({ pin: '1234', id: p.id, kids: true }); return p.id })
  expect(await page.evaluate(() => localStorage.getItem('nrProfiles'))).not.toContain('1234')
  await Promise.all([page.waitForEvent('load'), page.evaluate((id) => (window as any).novelReader.profileSwitch(id), sam)])
  await page.waitForFunction(() => typeof (window as any).novelReader?.profileSwitch === 'function')
  // Settings asks for the code
  await page.locator('.m-bottom button').last().click()
  await page.locator('.m-sheet-item', { hasText: 'Settings' }).click()
  const gate = page.locator('.pin-gate')
  await expect(gate).toBeVisible()
  await expect(page.locator('.profiles-panel')).toHaveCount(0)
  await gate.getByLabel('Parent code').fill('0000')
  await gate.getByRole('button', { name: 'Unlock' }).click()
  await expect(gate.getByRole('alert')).toHaveText('Wrong code.')
  await gate.getByLabel('Parent code').fill('1234')
  await gate.getByRole('button', { name: 'Unlock' }).click()
  await openSettingsSection(page, 'Profiles')
  await expect(page.locator('.profiles-panel')).toBeVisible()
  await expect(page.locator('.profiles-panel .pf-row').nth(1)).toContainText('In use')
  // Leaving the kids profile without the code is refused by the profile store itself
  const err = await page.evaluate(() => (window as any).novelReader.profileSwitch('default').then(() => '', (e: any) => String(e.message)))
  expect(err).toBe('Wrong parent code')
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => (window as any).novelReader.profileSwitch('default', '1234'))])
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nrProfiles') || '{}').current)).toBe('default')
})

test('Android: download the rest of the season, on Wi-Fi only', async ({ page }) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  const started: string[] = []
  await page.route('http://127.0.0.1:4567/**', async r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3, 4].map(n => ({ name: `S1 E${n}`, url: '/ep/1-' + n, episode_number: n, season: 1 })).concat([1, 2].map(n => ({ name: `S2 E${n}`, url: '/ep/2-' + n, episode_number: n, season: 2 }))))
    if (p.endsWith('/videos')) return json([{ videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 720p', headers: {} }])
    if (p === '/api/v1/dl/start') { const b = r.request().postDataJSON(); started.push(b.episodeUrl); return json({ id: 'd' + started.length }) }
    if (p === '/api/v1/dl/list') return json(started.map((u2, i) => ({ id: 'd' + (i + 1), kind: 'series', mediaId: 'series1', mediaName: 'Lanterns', episodeUrl: u2, episodeName: '', mediaKey: '', state: 'queued', progress: 0 })))
    if (p.startsWith('/api/v1/dl/')) return json({ ok: true, bytes: 0, count: 0 })
    return json([])
  })
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, body: '{}' }))
  await page.addInitScript(() => {
    const w = window as any
    localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'series')
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', addedAt: Date.now() }]))
    // Watched up to S1 E2
    localStorage.setItem('lastEpInfo:series1', JSON.stringify({ url: '/ep/1-2', name: 'S1 E2', n: 2, at: Date.now() }))
    const listeners: any[] = []
    w.__net = { state: { connected: true, unmetered: false, wifi: false }, set: (s: any) => { w.__net.state = s; listeners.forEach(f => f(s)) } }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Net: { status: async () => w.__net.state, addListener: (n: string, f: any) => { listeners.push(f); return Promise.resolve({ remove() {} }) } } }
  })
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('mediapos:series:series1:/ep/1-2', JSON.stringify({ t: 0, d: 0, done: true, at: Date.now() })))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  const box = page.locator('.batch-dl')
  await box.getByLabel('How many episodes').selectOption({ label: 'The rest of the season' })
  await box.getByLabel('Wi-Fi only').check()
  // On mobile data: nothing starts, the episodes wait for Wi-Fi
  await box.getByRole('button', { name: /Download the next episodes/ }).click()
  await expect(box.locator('.batch-dl-msg')).toHaveText('2 episodes will download on Wi-Fi.')
  expect(started).toEqual([])
  await expect(page.locator('.ep-dl', { hasText: '📶' })).toHaveCount(2)
  // Wi-Fi comes back: S1 E3 and E4 start (not season 2)
  await page.evaluate(() => (window as any).__net.set({ connected: true, unmetered: true, wifi: true }))
  await expect.poll(() => started.slice().sort()).toEqual(['/ep/1-3', '/ep/1-4'])
})

test('Android: Video sources › Advanced stays inside the screen (long repository addresses)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mode', 'anime'); localStorage.setItem('lastPage:anime', 'anime'); localStorage.setItem('sourcesAdvanced', '1')
    localStorage.setItem('animeRepos', JSON.stringify([{ name: 'Yūzōnō', url: 'https://raw.githubusercontent.com/yuzono/anime-repo/repo/index.min.json', enabled: true }, { name: 'salmanbappi', url: 'https://raw.githubusercontent.com/salmanbappi/extensions-repository-with-a-very-long-name/main/index.min.json', enabled: true }]))
  })
  await page.goto('/')
  // Settings › Sources (the section in use: Anime), under More
  await openSettingsSection(page, 'Sources')
  await expect(page.locator('.sources-advanced-body')).toBeVisible()
  const over = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    return [...document.querySelectorAll('.sources-advanced, .sources-advanced-body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > vw + 1 }).map(e => (e.className || e.tagName).toString().slice(0, 40)).slice(0, 8)
  })
  expect(over).toEqual([])
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth)).toBe(true)
  if (process.env.SHOT) await page.locator('.sources-advanced').screenshot({ path: process.env.SHOT })
})

test('Android: a long novel opens around the chapter being read; "Show current chapter" goes to it', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__long')) return; sessionStorage.setItem('__long', '1')
    const chapters = Array.from({ length: 1200 }, (_, i) => ({ name: 'Chapter ' + (i + 1), path: '/c/' + (i + 1) }))
    localStorage.setItem('library', JSON.stringify([{ id: 'long', name: 'The Long Road', author: 'Auth', path: '/novel/long', source: { id: 'testsrc', name: 'Test Source', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', lang: 'English' }, chapterCount: 1200, chapters, addedAt: Date.now(), cover: '' }]))
    localStorage.setItem('reading:long', JSON.stringify({ index: 799, path: '/c/800', at: Date.now() }))
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'The Long Road' }).locator('.libcard-cover').click()
  await expect(page.locator('.novelhead h1')).toHaveText('The Long Road')
  // The page scrolls here (the list has no scroll bar of its own): it stays on the cover and "Continue",
  // and the list holds the chapters around the 800th, not the 799 before it.
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(0)
  expect(await page.locator('.chapterrow').count()).toBeLessThanOrEqual(260)
  await expect(page.locator('.chapterrow').first()).toContainText('Chapter 760')
  // "Show current chapter" used to do nothing on a phone (it moved a list that does not scroll). It is under "⋯",
  // with the other actions of the novel: "Continue" stays alone in sight, and the chapters start higher.
  await expect(page.locator('.novelhead .libraryactions > button')).toHaveText(['Continue · Ch. 800'])
  await page.locator('.novel-more').getByRole('button', { name: 'More actions' }).click()
  await expect(page.locator('.novel-more .more-pop > button')).toHaveText(['Show current chapter', 'Change source', 'Share', 'Add to a list', 'Export as EPUB'])
  await page.getByRole('button', { name: 'Show current chapter' }).click()
  await expect(page.locator('.chapterrow.current')).toBeInViewport()
  await expect(page.locator('.chapterrow.current')).toContainText('Reading · Ch. 800')
  // The earlier chapters on request, added above without moving the screen.
  await page.locator('.show-earlier').scrollIntoViewIfNeeded()
  const first = page.locator('.chapterrow').first(), y = (await first.boundingBox())!.y
  await page.locator('.show-earlier').click()
  await expect.poll(() => page.locator('.chapterrow').count()).toBeGreaterThan(400)
  expect(Math.abs((await page.locator('.chapterrow', { hasText: /^✓?Chapter 760/ }).first().boundingBox())!.y - y)).toBeLessThanOrEqual(2)
  await expect(page.locator('.chapterrow').first()).toContainText('Chapter 520')
})

test('Android: a book opened with the app from another one (a file manager, downloads), read, then exported as EPUB', async ({ page }) => {
  const txt = Buffer.from('Chapter 1\nOn the phone.\n\nChapter 2\nStill on the phone.\n')
  await page.route('**/__opened/book.txt', r => r.fulfill({ body: txt, contentType: 'text/plain' }))
  await page.addInitScript(() => {
    if (window !== window.top) return
    const w = window as any
    w.__files = { saved: null }
    w.Capacitor.convertFileSrc = (p: string) => '/__opened/' + p.split('/').pop()
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}),
      Files: { save: async (o: any) => { const b = atob(o.data || ''); w.__files.saved = { name: o.name, type: o.type, size: b.length, head: b.slice(30, 58) }; return { ok: true, path: o.name } } },
      Link: { take: async () => ({ url: '' }), takeFile: async () => { if (sessionStorage.getItem('__took')) return {}; sessionStorage.setItem('__took', '1'); return { path: '/data/user/0/com.madaratn.novelreader/cache/opened/book.txt', name: 'book.txt' } }, addListener: async () => ({ remove() {} }) } }
  })
  await page.goto('/')
  // Opened with the app: in the library, its page shown, read from the phone's own storage.
  await expect(page.locator('.novelhead h1')).toHaveText('book')
  await expect(page.locator('.local-origin')).toContainText('book.txt')
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Chapter 1', 'Chapter 2'])
  await page.locator('.chapterrow', { hasText: 'Chapter 2' }).click()
  await expect(page.locator('.readercontent')).toContainText('Still on the phone.')
  // Every file can be picked on the phone (books are not always labelled as such): the wrong ones are refused.
  expect(await page.locator('input.book-file-input').getAttribute('accept')).toBeNull()
  // Exported: the system asks where, the EPUB is written (binary, through the Files plugin).
  await page.locator('.backbtn').first().click()
  await page.locator('.novelhead').waitFor()
  await page.locator('.novel-more').getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('button', { name: 'Export as EPUB' }).click()
  await expect(page.locator('.epub-export')).toContainText('Saved: book.epub')
  await expect(page.locator('.epub-export').getByRole('button', { name: 'Show in the folder' })).toHaveCount(0)
  const saved = await page.evaluate(() => (window as any).__files.saved)
  expect([saved.name, saved.type, saved.head]).toEqual(['book.epub', 'application/epub+zip', 'mimetypeapplication/epub+zip'])
  expect(saved.size).toBeGreaterThan(1000)
})

// "Report a problem" on the phone (DiagnosticsPlugin.java): the phone's versions and the app's own
// logs (the video engine's apart), copied or sent with the share sheet; secrets never in it.
test('Android: report a problem: the phone\'s versions and logs, copied or shared, secrets hidden', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    const w = window as any
    w.__copied = ''; w.__shared = null
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}),
      Diagnostics: {
        collect: async () => ({ app: '0.56.0', os: 'Android 15 (API 35) · Google Pixel 8', webview: '131.0.6778.39', locale: 'fr-TN', memoryMB: 7800, freeMB: 2100, lowMemory: false, uptimeMin: 9,
          mainLogs: ['17:55:01 W chromium: stalled'],
          engineLogs: ['17:55:02 I System.out: [novelreader] hoster-probe source=Kai hoster=Zeus videos=0', '17:55:03 I System.out: GET https://cdn.test/v.m3u8?token=abc123&x=1'] }),
        copy: async (o: any) => { w.__copied = o.text } },
      Link: { ...((w.Capacitor.Plugins || {}).Link || {}), take: async () => ({ url: '' }), takeFile: async () => ({}), addListener: async () => ({ remove() {} }), shareText: async (o: any) => { w.__shared = o } } }
    localStorage.setItem('partyRelay', JSON.stringify({ urls: 'turn:relay.test:3478', username: 'ali-relay', credential: 's3cretpass' }))
  })
  await page.goto('/')
  await page.evaluate(() => console.warn('relay login ali-relay / s3cretpass failed'))
  await page.locator('.m-bottom').getByRole('button', { name: 'More' }).click()
  await page.locator('.m-sheet').getByRole('button', { name: 'Settings' }).click()
  await openSettingsSection(page, 'About')
  const panel = page.locator('.report-panel')
  await panel.locator('.report-what').fill('Servers keep changing')
  await panel.getByRole('button', { name: 'Copy the report' }).click()
  await expect(panel).toContainText('Report copied')
  const text = await page.evaluate(() => (window as any).__copied as string)
  expect(text).toContain('What happened: Servers keep changing')
  expect(text).toContain('App: 0.56.0 · WebView 131.0.6778.39 · Android 15 (API 35) · Google Pixel 8')
  expect(text).toContain('Memory: 7800 MB (2100 MB free) · up 9 min · locale fr-TN')
  expect(text).toContain('--- Phone (Android, WebView) ---')
  expect(text).toContain('17:55:02 I System.out: [novelreader] hoster-probe source=Kai hoster=Zeus videos=0')
  expect(text).toContain('v.m3u8?token=***&x=1')
  expect(text).toContain('relay login *** / *** failed')
  expect(text).not.toContain('s3cretpass')
  expect(text).not.toContain('ali-relay')
  // The share sheet: to send it in a message directly.
  await panel.getByRole('button', { name: 'Share…' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__shared?.title)).toBe('NovelReader problem report')
  expect(await page.evaluate(() => (window as any).__shared.text)).toContain('What happened: Servers keep changing')
})

// Shadow Slave in the library from the global search, then its first chapter.
async function addShadowSlave(page: Page) {
  await page.goto('/')
  await page.locator('.m-bottom').getByRole('button', { name: 'Global Search' }).click()
  await page.locator('main input').first().fill('shadow')
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: '＋ Add', exact: true }).click()
}
async function openChapter(page: Page) {
  await page.locator('.m-bottom').getByRole('button', { name: 'Library' }).click()
  await page.locator('main').getByText('Shadow Slave').first().click()
  await page.locator('main').getByText('Chapter 1', { exact: false }).first().click()
  await expect(page.locator('main')).toContainText('Text of /c/1')
}

test('Android: Google refuses the translation: translate.google.com answers, and the chapter stays translated on the phone', async ({ page }) => {
  const hits = { googleapis: 0, web: 0, clients5: 0 }
  const cors = { 'Access-Control-Allow-Origin': '*' }
  await page.route('https://translate.googleapis.com/**', r => { hits.googleapis++; return r.fulfill({ status: 429, headers: cors, body: 'Too Many Requests' }) })
  await page.route('https://translate.google.com/**', r => {
    hits.web++
    expect(r.request().url()).toMatch(/^https:\/\/translate\.google\.com\/translate_a\/t\?client=gtx&/)
    const qs = new URLSearchParams(r.request().postData() || '').getAll('q')
    return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(qs.map(q => [q.toUpperCase(), 'en'])) })
  })
  await page.route('https://clients5.google.com/**', r => { hits.clients5++; return r.abort('namenotresolved') })
  await addShadowSlave(page)
  await openChapter(page)
  await page.locator('.translate-toggle').tap()
  await expect(page.locator('.readercontent p').first()).toHaveText('TEXT OF /C/1', { timeout: 10_000 })
  expect(hits).toEqual({ googleapis: 1, web: 1, clients5: 0 })
  // The app again: the translation comes from the phone.
  await page.reload()
  await openChapter(page)
  await page.locator('.translate-toggle').tap()
  await expect(page.locator('.readercontent p').first()).toHaveText('TEXT OF /C/1')
  expect(hits).toEqual({ googleapis: 1, web: 1, clients5: 0 })
})

test('Android: Google refuses everywhere and one address is not found (a DNS filter): the message is about Google, with each address in the details', async ({ page }) => {
  const hits = { googleapis: 0, web: 0, clients5: 0 }
  const cors = { 'Access-Control-Allow-Origin': '*' }
  await page.route('https://translate.googleapis.com/**', r => { hits.googleapis++; return r.fulfill({ status: 429, headers: cors, body: 'Too Many Requests' }) })
  await page.route('https://translate.google.com/**', r => { hits.web++; return r.fulfill({ status: 429, headers: cors, body: 'Too Many Requests' }) })
  await page.route('https://clients5.google.com/**', r => { hits.clients5++; return r.abort('namenotresolved') })
  await addShadowSlave(page)
  await openChapter(page)
  await page.locator('.translate-toggle').tap()
  const toast = page.locator('.search-toast')
  await expect(toast).toContainText('Google is limiting translations from your connection for now. NovelReader will try this chapter again in a minute.', { timeout: 15_000 })
  await expect(toast).not.toContainText('another source')
  await expect(toast.locator('.notice-details pre')).toContainText('translate.googleapis.com 429 · translate.google.com 429 · clients5.google.com')
  // Two rounds over the addresses, no more (a refusing Google is not hammered).
  expect(hits).toEqual({ googleapis: 2, web: 2, clients5: 2 })
  await expect(page.locator('.readercontent p').first()).toHaveText('Text of /c/1')
})

test('Android: Google refuses: the phone offers its offline translator, picks the files meant for phones, and translates on the phone', async ({ page }) => {
  const cors = { 'Access-Control-Allow-Origin': '*' }
  await page.route('https://translate.googleapis.com/**', r => r.fulfill({ status: 429, headers: cors, body: 'Too Many Requests' }))
  await page.route('https://translate.google.com/**', r => r.fulfill({ status: 429, headers: cors, body: 'Too Many Requests' }))
  await page.route('https://clients5.google.com/**', r => r.abort('namenotresolved'))
  // The release's records (copied from Mozilla): a model for phones ("tiny", Android only) and one for the PC.
  const files: Record<string, Buffer> = { 'w.zst': Buffer.alloc(50_000, 1), 'phone-model.zst': Buffer.alloc(400_000, 2), 'phone-vocab.zst': Buffer.alloc(30_000, 3), 'pc-model.zst': Buffer.alloc(900_000, 4), 'pc-vocab.zst': Buffer.alloc(30_000, 5) }
  const att = (loc: string) => ({ hash: crypto.createHash('sha256').update(files[loc]).digest('hex'), size: files[loc].length, location: loc })
  const rec = (name: string, fileType: string, loc: string, architecture: string, filter: string) => ({ name, fileType, version: '3.0', architecture, sourceLanguage: 'en', targetLanguage: 'fr', attachment: att(loc), filter_expression: filter })
  const models = [rec('model.enfr.intgemm.alphas.bin', 'model', 'phone-model.zst', 'tiny', "env.appinfo.OS == 'Android'"), rec('vocab.enfr.spm', 'vocab', 'phone-vocab.zst', 'tiny', "env.appinfo.OS == 'Android'"), rec('model.enfr.intgemm.alphas.bin', 'model', 'pc-model.zst', 'base', "env.appinfo.OS != 'Android'"), rec('vocab.enfr.spm', 'vocab', 'pc-vocab.zst', 'base', "env.appinfo.OS != 'Android'")]
  const fetched: string[] = []
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/**', r => {
    const name = r.request().url().split('/').pop()!
    if (name === 'index.json') return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ wasm: [{ name: 'bergamot-translator', version: '4.0', attachment: att('w.zst'), filter_expression: '' }], models }) })
    fetched.push(name)
    return r.fulfill({ headers: cors, body: files[name] })
  })
  await page.addInitScript(() => {
    if (window !== window.top) return
    const w = window as any
    w.__nrOfflineEngine = () => {
      const port: any = { onmessage: null, terminate() {}, postMessage(m: any) {
        const reply = (d: any) => setTimeout(() => port.onmessage?.({ data: { id: m.id, ...d } }), 5)
        if (m.type === 'translate') return reply({ ok: true, texts: m.texts.map((t: string) => 'PHONE ' + t.toUpperCase()) })
        if (m.type === 'load' && !m.files && !w.__loaded) return reply({ error: 'need-files' })
        if (m.type === 'load') w.__loaded = true
        reply({ ok: true })
      } }
      return port
    }
  })
  await addShadowSlave(page)
  await page.evaluate(() => localStorage.setItem('translateTo', 'fr'))
  await openChapter(page)
  await page.locator('.translate-toggle').tap()
  const offer = page.locator('.search-toast').getByRole('button', { name: 'Translate offline (downloads 1 MB, once)' })
  await expect(offer).toBeVisible({ timeout: 15_000 })
  await offer.tap()
  await expect(page.locator('.readercontent p').first()).toHaveText('PHONE TEXT OF /C/1')
  expect(fetched.sort()).toEqual(['phone-model.zst', 'phone-vocab.zst', 'w.zst'])
})

test('Android: the read-aloud panel fits the phone, folds into one row that keeps reading, and says what is wrong in full', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__tts = { spoken: [] as any[] }
    w.Capacitor.Plugins = { ...(w.Capacitor.Plugins || {}), Tts: {
      addListener: () => ({ remove() {} }),
      voices: async () => ({ ready: true, voices: [{ voiceURI: 'en-us-x-sfg-local', name: 'English (United States)', lang: 'en-US', localService: true }] }),
      speak: async (o: any) => { w.__tts.spoken.push(o) }, cancel: async () => {}, hold: async () => {} },
      Voices: { model: async () => ({ ready: false, engine: true }), addListener: () => ({ remove() {} }) } }
  })
  await addShadowSlave(page)
  await openChapter(page)
  await page.locator('.tts-toggle').tap()
  const panel = page.locator('.tts-panel')
  // The phone's panel: the paragraph as "1 / 2" (said in full to a screen reader), no Windows tip,
  // the literature voices' tip instead, everything inside the screen.
  await expect(page.locator('.tts-pos-short')).toHaveText('1 / 2')
  await expect(page.locator('.tts-pos')).toHaveText('Paragraph 1 of 2')
  await expect(panel).not.toContainText('Windows')
  await expect(panel).toContainText('literature voices')
  const full = (await panel.boundingBox())!
  expect(full.x).toBeGreaterThanOrEqual(0)
  expect(full.x + full.width).toBeLessThanOrEqual(412)
  expect(full.height).toBeLessThan(340)
  // Folded: one row, big enough buttons, still reading.
  await page.locator('.tts-play').tap()
  await expect.poll(() => page.evaluate(() => (window as any).__tts.spoken.length)).toBeGreaterThan(0)
  await page.locator('.tts-fold').tap()
  const mini = (await panel.boundingBox())!
  expect(mini.height).toBeLessThan(70)
  expect(mini.x + mini.width).toBeLessThanOrEqual(412)
  for (const b of await panel.locator('button').all()) { const r = (await b.boundingBox())!; expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44) }
  await expect(page.locator('.tts-play')).toHaveAttribute('aria-label', 'Pause')
  // A literature voice not downloaded yet: the bar says so on a line of its own, not cut.
  await page.locator('.tts-play').tap()
  await page.evaluate(() => localStorage.setItem('ttsPrefs', JSON.stringify({ voice: 'kokoro:bm_george' })))
  await page.locator('.tts-close').tap()
  await page.locator('.tts-toggle').tap()
  await expect(panel).toHaveClass(/tts-mini/)
  await page.locator('.tts-play').tap()
  const err = page.locator('.tts-mini-err')
  await expect(err).toContainText('literature voices')
  expect(await err.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1)).toBe(true)
  expect((await panel.boundingBox())!.y + (await panel.boundingBox())!.height).toBeLessThanOrEqual(915)
})

test('Android: more manga sources: the catalogue for the language within the screen, a site added and read through the phone\'s engine', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/')
  await fakeMangaDex(page)
  const engine = await fakeMangaEngine(page)
  await page.locator('.m-bottom').getByRole('button', { name: 'Manga & manhwa' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  // The choice of source and the catalogue's button, within the screen.
  for (const sel of ['.manga-source select', '.manga-more-sources']) { const b = (await page.locator(sel).boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(412); expect(b.height).toBeGreaterThanOrEqual(44) }
  await page.getByRole('button', { name: 'More sources…' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Manga and manhwa sources' })
  await expect(dialog.locator('.move-hit b')).toHaveText(['Asura Scans', 'Zebra Scans', 'Many Tongues', 'Toonily'])
  await page.waitForTimeout(400)
  const box = (await dialog.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(412); expect(box.y + box.height).toBeLessThanOrEqual(915)
  for (const b of await dialog.locator('.move-row button, .manga-sources-filter, .home-head .iconbtn').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  // Added: the page is the site's, its covers through the engine.
  await dialog.getByRole('button', { name: 'Add Asura Scans' }).tap()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.manga-source select')).toHaveValue('kei.' + SOURCES.asura)
  await expect(page.locator('.resultcard h3')).toHaveText(['Blade 1', 'Blade 2', 'Blade 3'])
  await expect(page.locator('.resultcard img').first()).toHaveAttribute('src', 'http://127.0.0.1:4567/api/v1/proxy?sourceId=' + SOURCES.asura + '&url=' + encodeURIComponent('https://cdn.test/' + SOURCES.asura + '/1.jpg'))
  expect((await engine.asked()).some(a => a.path === '/api/v1/extensions/install' && /asurascans/.test(a.body.apk))).toBe(true)
  // A title, a chapter: its pictures through the engine, in one long strip (a manhwa).
  await page.locator('.resultcard').filter({ hasText: 'Blade 2' }).getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novel-genres li').first()).toHaveText('Manhwa')
  await page.locator('.chapterlist button').filter({ hasText: /^Chapter 1/ }).click()
  await expect(page.locator('.comic.strip .comic-pic img')).toHaveCount(3)
  await expect(page.locator('.comic-pic img').first()).toHaveAttribute('src', 'http://127.0.0.1:4567/api/v1/manga/' + SOURCES.asura + '/image?index=0&page=&url=' + encodeURIComponent('https://img.test/series/2/c/1/1.webp'))
  await expect(page.locator('.comic-pic.ok').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})

test('Android: a manga page by page is whole on the screen; a piece of a long strip takes the width and scrolls under the finger; a swipe sideways turns the page', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/')
  await fakeMangaDex(page)
  // Pages with a red band along the top and a blue one along the bottom; the second is a piece of a long strip.
  const pic = (h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}" viewBox="0 0 800 ${h}"><rect width="800" height="${h}" fill="#567"/><rect width="800" height="60" fill="#f00"/><rect y="${h - 60}" width="800" height="60" fill="#00f"/></svg>`
  await page.route('https://md.test/**', r => r.fulfill({ contentType: 'image/svg+xml', body: pic(/\/2s?\.svg$/.test(new URL(r.request().url()).pathname) ? 6000 : 1200) }))
  await page.locator('.m-bottom').getByRole('button', { name: 'Manga & manhwa' }).click()
  await page.locator('.resultcard').filter({ hasText: 'Ink Blade' }).getByRole('button', { name: 'Read' }).click()
  await page.locator('.chapterlist button').filter({ hasText: 'Chapter 1' }).first().click()
  const pages = page.locator('.comic.pages.rtl'), stage = pages.locator('.comic-stage'), no = pages.locator('.comic-pageno')
  await expect(pages.locator('.comic-pic.ok')).toBeVisible()
  await expect(no).toHaveText('1 / 4')
  // What is drawn in the middle of the width, a little under the top and above the bottom of a box.
  const ends = async (box: { x: number, y: number, width: number, height: number }) => { const shot = pixels(await page.screenshot({ clip: { x: Math.round(box.x + box.width / 2) - 2, y: Math.ceil(box.y), width: 4, height: Math.floor(box.height) - 1 } })); return [colour(shot.at(2, 8)), colour(shot.at(2, shot.height - 8))] }
  // A whole page: within the screen, its top and its bottom both there (it takes the width: room is left above and under).
  const st = (await stage.boundingBox())!
  expect(st.y + st.height).toBeLessThanOrEqual(915)
  const drawn = await pages.locator('.comic-pic img').evaluate((im: HTMLImageElement) => { const b = im.getBoundingClientRect(), k = Math.min(b.width / im.naturalWidth, b.height / im.naturalHeight); return { w: im.naturalWidth * k, h: im.naturalHeight * k } })
  expect(Math.round(drawn.w)).toBe(412); expect(drawn.h).toBeLessThanOrEqual(st.height)
  // (Asked again until it is so: a page that opens fades in.)
  await expect.poll(() => ends({ x: st.x, y: st.y + (st.height - drawn.h) / 2, width: st.width, height: drawn.h })).toEqual(['red', 'blue'])
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true)
  // A finger across the screen, as on a phone.
  const cdp = await page.context().newCDPSession(page)
  const drag = async (x0: number, y0: number, x1: number, y1: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] })
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 10, y: y0 + (y1 - y0) * i / 10 }] }); await page.waitForTimeout(16) }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  // From the right: the next page (a manga), a piece of a long strip. It takes the width and scrolls.
  await drag(80, 500, 320, 510)
  await expect(no).toHaveText('2 / 4')
  await expect(pages).toHaveClass(/scrolls/)
  await expect(pages.locator('.comic-pic.ok')).toBeVisible()
  expect(Math.round((await pages.locator('.comic-pic img').boundingBox())!.width)).toBe(412)
  await expect.poll(async () => (await ends(st))[0]).toBe('red')
  const top = () => stage.evaluate(el => Math.round(el.scrollTop))
  expect(await top()).toBe(0)
  await drag(200, 700, 205, 250)
  await expect.poll(top).toBeGreaterThan(300)
  await expect(no).toHaveText('2 / 4')
  // To its end: the bottom of the picture is there.
  await page.waitForTimeout(900)
  await stage.evaluate(el => el.scrollTo(0, el.scrollHeight))
  await expect.poll(async () => (await ends(st))[1]).toBe('blue')
  // A swipe sideways still turns the page, and the next one is whole again.
  await drag(80, 500, 320, 505)
  await expect(no).toHaveText('3 / 4')
  await expect(pages).not.toHaveClass(/scrolls/)
  expect(errors).toEqual([])
})

test('Android: manga and manhwa in Books, from the bottom bar: MangaDex lists, a title, its chapter in the picture reader, all within the screen', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.goto('/')
  await fakeMangaDex(page)
  // (The fourth page of Books on the bottom bar; the notes went under More.)
  await expect(page.locator('.m-bottom .m-tab')).toHaveText(['Library', 'Discover', 'Manga', 'Search', 'More'])
  await page.locator('.m-bottom').getByRole('button', { name: 'Manga & manhwa' }).click()
  await expect(page.getByRole('heading', { name: 'Manga & manhwa', level: 1 })).toBeVisible()
  await expect(page.locator('.resultcard h3')).toHaveText(['Solo Lantern', 'Ink Blade', 'Paper Moon'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const search = (await page.locator('.manga-search').boundingBox())!
  expect(search.x + search.width).toBeLessThanOrEqual(412)
  await page.locator('.resultcard').filter({ hasText: 'Solo Lantern' }).getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novel-genres li').first()).toHaveText('Manhwa')
  await page.locator('.chapterlist button').filter({ hasText: 'Chapter 1' }).click()
  await expect(page.locator('.comic-pic img')).toHaveCount(4)
  await expect(page.locator('.comic-pic.ok').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('Android: the livelier interface stays within the screen: the "continue" card with its cover on its glow, the band of a title\'s page, the spotlight of Manga & manhwa', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  await page.addInitScript(() => {
    if (window !== window.top || sessionStorage.getItem('__dyn')) return; sessionStorage.setItem('__dyn', '1')
    const cover = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#c2410c"/><circle cx="60" cy="90" r="50" fill="#fde68a"/></svg>')
    const chapters = Array.from({ length: 40 }, (_, i) => ({ name: 'Chapter ' + (i + 1), path: '/c/' + (i + 1) }))
    localStorage.setItem('library', JSON.stringify([{ id: 'dyn', name: 'The Ember Road', author: 'Auth', path: '/novel/dyn', source: { id: 'testsrc', name: 'Test Source', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/testsrc.js', lang: 'English' }, chapterCount: 40, chapters, addedAt: Date.now(), cover, genres: ['Fantasy'], summary: 'A road of embers.' }]))
    localStorage.setItem('reading:dyn', JSON.stringify({ index: 7, path: '/c/8', at: Date.now() - 3600e3 }))
  })
  await page.goto('/')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  // The "continue" card: the words and the button beside the art, never on it.
  const card = page.locator('.lib-resume')
  await expect(card.locator('h2')).toHaveText('The Ember Road')
  await expect(card.locator('.lib-resume-art canvas.spot-glow.on')).toHaveCount(1)
  const c = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const a = r('.lib-resume-art'), box = r('.lib-resume'), b = r('.lib-resume .primary')
    const on = (x: DOMRect) => !(x.right <= a.left + 0.5 || x.left >= a.right - 0.5 || x.bottom <= a.top + 0.5 || x.top >= a.bottom - 0.5)
    return { words: on(r('.lib-resume-meta')), button: on(b), inScreen: box.left >= 0 && box.right <= innerWidth, tall: b.height >= 44 }
  })
  expect(c).toEqual({ words: false, button: false, inScreen: true, tall: true }); expect(await fits()).toBe(true)
  // The title's page: a band of the cover's colours, the cover over its edge, the words under it.
  await page.locator('.libcard', { hasText: 'The Ember Road' }).locator('.libcard-cover').click()
  await expect(page.locator('.novelhead h1')).toHaveText('The Ember Road')
  await expect(page.locator('.novelhead .hero-band canvas.wash.on')).toHaveCount(1)
  // (Its colours are drawn small and stretched: no blur filter for the phone's graphics to work on.)
  expect(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(e => /blur/.test(getComputedStyle(e).filter)).length)).toBe(0)
  await expect(page.locator('.cover-flight')).toHaveCount(0)
  await page.waitForTimeout(700)
  const g = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect()
    const b = r('.novelhead .hero-band'), cv = r('.novelhead-cover .libcover')
    const texts = [...document.querySelectorAll('.novelhead-meta *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim())).map(e => e.getBoundingClientRect()).filter(x => x.width && x.height)
    return { under: Math.min(...texts.map(x => x.top)) >= b.bottom - 1, over: cv.top < b.bottom - 20 && cv.bottom > b.bottom, inScreen: b.left >= 0 && b.right <= innerWidth }
  })
  expect(g).toEqual({ under: true, over: true, inScreen: true }); expect(await fits()).toBe(true)
  // Manga & manhwa: a title in the spotlight, its buttons big enough for a finger.
  await fakeMangaDex(page)
  await page.locator('.m-bottom').getByRole('button', { name: 'Manga & manhwa' }).click()
  const spot = page.getByRole('region', { name: 'In the spotlight' })
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Solo Lantern')
  const box = (await spot.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(412)
  for (const b of await spot.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await spot.getByRole('button', { name: 'Next title' }).tap()
  await expect(spot.getByRole('heading', { level: 2 })).toHaveText('Ink Blade')
  expect(await fits()).toBe(true)
  expect(errors).toEqual([])
})

test('Android: rows of covers within the screen: the latest releases and "Because you liked" on Discover, "More like this" on a title\'s page, found on the sources at a tap', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)))
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  const searched: string[] = []
  const list = (p: string) => ({ animes: Array.from({ length: 8 }, (_, i) => ({ title: p + ' ' + (i + 1), url: '/s/' + p + i, thumbnail_url: '' })), hasNextPage: false })
  await page.route('http://127.0.0.1:4567/**', async r => {
    const u = new URL(r.request().url()), p = u.pathname
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const json = (b: any) => r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b) })
    if (p === '/api/v1/health') return json({ status: 'ok', service: 'miwayomi', mangaSources: 0, animeSources: 1 })
    if (p === '/api/v1/sources') return json({ manga: [], anime: [{ id: '42', name: 'Mapple', lang: 'en', type: 'anime', pkg: 'mapple' }] })
    if (p.endsWith('/details')) return json({ url: '/series/1', title: 'Lanterns', description: 'A mystery.', status: 2, thumbnail_url: '' })
    if (p.endsWith('/episodes')) return json([1, 2, 3].map(n => ({ name: `S1 E${n}`, url: '/ep/1-' + n, episode_number: n, season: 1 })))
    if (p.endsWith('/latest')) return json(list('Fresh'))
    if (p.endsWith('/popular')) return json(list('Popular'))
    if (p.endsWith('/search')) { searched.push(u.searchParams.get('query') || ''); return json({ animes: [] }) }
    return json([])
  })
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, body: '{}' }))
  // The public catalogue: "Lanterns" is a drama; the most watched dramas.
  const meta = (n: number, name: string, rating: string) => ({ imdb_id: 'tt' + n, id: 'tt' + n, name, genres: ['Drama'], imdbRating: rating, releaseInfo: '2019', poster: '' })
  await page.route('https://v3-cinemeta.strem.io/**', r => {
    const u = decodeURIComponent(r.request().url()), json = (b: any) => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) })
    if (u.includes('search=Lanterns')) return json({ metas: [meta(100, 'Lanterns', '8.4')] })
    if (u.includes('genre=Drama')) return json({ metas: [meta(100, 'Lanterns', '8.4'), meta(1, 'Slow Horses', '8.5'), meta(2, 'The Bear', '8.6'), meta(3, 'Dark', '8.7'), meta(4, 'Succession', '8.8'), meta(5, 'A Very Long Title That Takes Two Lines At Least', '8.1')] })
    return json(u.includes('/meta/') ? { meta: null } : { metas: [] })
  })
  await page.addInitScript(() => {
    if (window !== window.top || sessionStorage.getItem('__rows')) return; sessionStorage.setItem('__rows', '1')
    localStorage.setItem('mode', 'series'); localStorage.setItem('lastPage:series', 'seriesDiscover')
    localStorage.setItem('seriesLibrary', JSON.stringify([{ id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', addedAt: Date.now(), shelf: 'completed', shelfAt: Date.now() }]))
  })
  await page.goto('/')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && Math.round(scrollX) === 0)
  // Discover: the latest releases, then what is close to the title finished last.
  const latest = page.getByRole('region', { name: 'Latest on Mapple' }), liked = page.getByRole('region', { name: 'Because you liked Lanterns' })
  await expect(latest.getByRole('listitem')).toHaveCount(8)
  await expect(liked.locator('.row-card-name')).toHaveText(['Succession', 'Dark', 'The Bear', 'Slow Horses', 'A Very Long Title That Takes Two Lines At Least'])
  expect(await fits()).toBe(true)
  // A row scrolls sideways by itself, under the finger; the page does not.
  const track = liked.locator('.posterrow-track')
  expect(await track.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  await track.evaluate(el => el.scrollTo({ left: 400 }))
  await expect.poll(() => track.evaluate(el => Math.round(el.scrollLeft))).toBeGreaterThan(100)
  expect(await fits()).toBe(true)
  // Every card of a row is as tall as the others, whatever the length of its name.
  const heights = await liked.locator('.row-card').evaluateAll(els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().height)))])
  expect(heights).toHaveLength(1)
  for (const b of await liked.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  // The title's page ends on "More like this"; a tap looks the title up on the sources.
  await page.locator('.m-bottom').getByRole('button', { name: 'Series Library' }).click()
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  const more = page.getByRole('region', { name: 'More like this' })
  await expect(more.getByRole('listitem')).toHaveCount(5)
  await more.scrollIntoViewIfNeeded()
  expect(await fits()).toBe(true)
  await more.getByRole('button', { name: /Dark/ }).tap()
  await expect(page.locator('main input').first()).toHaveValue('Dark')
  await expect.poll(() => searched).toEqual(['Dark'])
  await expect(page.getByText('Choose at least one language.')).toHaveCount(0)
  expect(errors).toEqual([])
})
