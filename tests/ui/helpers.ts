import { expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { mockMusicSources } from '../music-online-mock'
import { bookPins, routeBookPins } from '../book-code'
// The version whose notes are packed in the interface: "What's new" stays closed in the tests.
export const NOTES_VERSION = (/^##\s*NovelReader\s+([\d.]+)/m.exec(fs.readFileSync('build/release-notes.md', 'utf8')) || [])[1] || ''

// ---------------------------------------------------------------------------
// Fake Electron bridge (window.novelReader) and test data.
// The renderer only talks to Electron through this object, so replacing it
// lets the UI run in a normal browser with deterministic behaviour.
// ---------------------------------------------------------------------------

export type Novel = { id: string, name: string, author?: string, path?: string, source?: any, chapterCount: number, chapters: { name: string, path: string }[], addedAt?: number, cover?: string, shelf?: string }

export function novel(id: string, name: string, chapters: number, extra: Partial<Novel> = {}): Novel {
  return {
    id, name, author: 'Test Author', path: id, source: { id: 'src1', name: 'Royal Road', url: 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/src1.js', lang: 'English' },
    chapterCount: chapters, chapters: Array.from({ length: chapters }, (_, i) => ({ name: `Chapter ${i + 1}: The Road`, path: `ch-${i + 1}` })),
    addedAt: Date.now() - 3600_000, cover: '', ...extra
  }
}

export type Setup = {
  storage?: Record<string, string>      // localStorage entries applied before the app starts (first load only)
  onboarded?: boolean                    // skip the welcome guide (default true)
  lang?: 'en' | 'fr'                     // UI language (default en)
  library?: Novel[]
  reading?: Record<string, { index: number, scroll?: number, at?: number }>
  plugins?: any[]                        // LNReader manifest served to the app
  newChapters?: Record<string, number>   // parseNovel returns this many chapters for a novel path
  videos?: { relPath: string, file?: string, subtitles?: any[] }[] // Local Videos (file in tests/ui/fixtures, stubbed subtitle list)
  slowSources?: boolean                  // make each source take ~2 s (to test Stop)
  bookPins?: any                         // list of checked book source code (default: approves every source's code)
}

export const PLUGINS = (() => {
  const langs: [string, number][] = [['English', 12], ['French', 4], ['Spanish', 4], ['Multi', 2]]
  const out: any[] = []; let k = 0
  for (const [lang, n] of langs) for (let i = 0; i < n; i++) { k++; out.push({ id: 'src' + k, name: `${lang.slice(0, 2).toUpperCase()} Source ${k}`, site: `https://site${k}.test`, lang, version: '1.0.' + k, url: `https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/src${k}.js`, iconUrl: '' }) }
  return out
})()

// What a book source's code is in these tests (the bridge below answers for the sources).
export const STUB_CODE = '/* plugin */' + ' '.repeat(80)

export async function setup(page: Page, s: Setup = {}) {
  // Release dates (src/lib/airing.ts): nothing announced, unless a test says otherwise.
  await page.route('https://graphql.anilist.co/**', r => r.fulfill({ contentType: 'application/json', body: '{"data":{}}' }))
  // MangaDex (Books › Manga & manhwa, and the book search): nothing, unless a test says otherwise (tests/ui/mangadex-fake.ts).
  await page.route('https://api.mangadex.org/**', r => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"result":"ok","data":[],"total":0}' }))
  await page.route('https://www.wikidata.org/**', r => r.fulfill({ contentType: 'application/json', body: '{}' }))
  // Genres of library titles (src/lib/genre-enrich.ts): no superhero list, no title found, unless a test says otherwise.
  await page.route('https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/superheroes/**', r => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  await page.route('https://query.wikidata.org/**', r => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"results":{"bindings":[]}}' }))
  await page.route('https://v3-cinemeta.strem.io/**', r => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: r.request().url().includes('/meta/') ? '{"meta":null}' : '{"metas":[]}' }))
  await page.route('https://api.tvmaze.com/**', r => r.fulfill({ status: 404, contentType: 'application/json', body: '{}' }))
  // The offline translator's files (this repo's release): unavailable unless a test answers them
  // (tests/ui/offline-translate.spec.ts routes them again, which takes precedence).
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/**', r => r.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  // Same for the audio language listener's files (tests/ui/listen.spec.ts, listen-real.spec.ts).
  await page.route('https://github.com/madaratn/NovelReader-Windows/releases/download/listen-model/**', r => r.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  // Online music (Discover): fixed answers (tests/music-online-mock.ts; a test can route them again).
  await mockMusicSources(page)
  await page.route('**/plugins.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(s.plugins ?? PLUGINS) }))
  await page.route('https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/**', r => r.fulfill({ contentType: 'text/javascript', body: STUB_CODE }))
  // The list of checked code (src/lib/book-pins.ts) approves that code for the sources served and the library's.
  await routeBookPins(page, s.bookPins ?? bookPins(Object.fromEntries([...(s.plugins ?? PLUGINS).map((p: any) => p.url), ...(s.library || []).map(n => n.source?.url), novel('', '', 0).source.url].filter(Boolean).map(u => [u, STUB_CODE]))))
  const storage: Record<string, string> = { ...(s.storage || {}) }
  if (s.onboarded !== false) storage.onboarded = '1'
  storage.lang = s.lang || 'en'
  if (storage.whatsNewSeen == null) storage.whatsNewSeen = NOTES_VERSION
  if (storage.homeAtStart == null) storage.homeAtStart = '0' // the "Continue" panel stays closed at start in the tests
  if (storage.cardView == null) storage.cardView = 'list' // the detailed list, unless a test asks for the covers (the app's default)
  if (s.library) storage.library = JSON.stringify(s.library)
  for (const [id, r] of Object.entries(s.reading || {})) storage['reading:' + id] = JSON.stringify({ path: 'ch-' + (r.index + 1), at: Date.now() - 2 * 3600_000, ...r })
  await page.addInitScript(([storage, newChapters, videos, slow]) => {
    // Seed storage once per test (reloads keep what the app saved).
    if (!sessionStorage.getItem('__seeded')) { localStorage.clear(); for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1') }
    const autos: any[] = JSON.parse(sessionStorage.getItem('__autos') || '[]')
    const saveAutos = () => sessionStorage.setItem('__autos', JSON.stringify(autos))
    const w = window as any
    w.__calls = { search: [] as string[], parseChapter: 0 }
    const vids = (videos || []).map((v: any, i: number) => ({ name: v.relPath.split('/').pop(), folder: 'D:/Videos', relPath: v.relPath, size: 1_000_000 * (i + 1), mtime: Date.now() - i * 86400_000, url: '/fixtures/' + (v.file || 'clip.webm') + '?v=' + encodeURIComponent(v.relPath), subtitles: v.subtitles || [] }))
    let folders = vids.length ? ['D:/Videos'] : []
    w.novelReader = {
      // Online music goes through the PC's relay (nrstream://, electron/media-stream.cjs): here /__media.
      mediaUrl: (u: string) => { (w.__media ||= []).push(String(u)); return '/__media?u=' + encodeURIComponent(String(u)) },
      searchPlugin: async (pl: any, q: string) => {
        w.__calls.search.push(pl.id)
        const n = Number(String(pl.id).replace(/\D/g, '')) || 0
        await new Promise(r => setTimeout(r, (60 + (n * 37) % 240) * (slow ? 8 : 1)))
        if (n === 3) throw new Error('source down')
        if (q === 'the') return [{ name: 'The Probe', path: '/p' }]
        if (n % 2 === 0) return [{ name: 'Shadow Slave', path: '/novel/ss-' + n }, { name: 'Shadow Slave Side Stories', path: '/novel/sss-' + n }]
        return [{ name: 'Unrelated', path: '/u' }]
      },
      translate: async (o: any) => { w.__translated = (w.__translated || 0) + 1; return o.texts.map((x: string) => '[' + o.to + '] ' + x.toUpperCase()) },
      pluginGenres: async () => [{ label: 'Action', value: 'action' }, { label: 'Romance', value: 'romance' }, { label: 'Xianxia', value: 'xianxia' }],
      popularPlugin: async (pl: any, page: number, latest: boolean, genre?: any) => {
        w.__calls.popular = (w.__calls.popular || []).concat(pl.id + ':' + page + ':' + (latest ? 'latest' : 'popular') + (genre ? ':' + genre : ''))
        if (genre) return page > 1 ? [] : [{ name: 'Genre ' + genre + ' novel', path: '/novel/g-' + genre, cover: '' }]
        if (latest) throw new Error("Error invoking remote method 'plugin:popular': Error: popularNovels unavailable")
        return page > 2 ? [] : [1, 2, 3].map(i => ({ name: 'Popular ' + ((page - 1) * 3 + i), path: '/novel/pop-' + ((page - 1) * 3 + i), cover: '' }))
      },
      parseNovel: async (_pl: any, path: string) => {
        await new Promise(r => setTimeout(r, 80))
        const count = (newChapters || {})[path] ?? 12
        return { name: 'Shadow Slave', author: 'Guiltythree', cover: '', genres: 'Action, Fantasy', chapters: Array.from({ length: count }, (_, i) => ({ name: `Chapter ${i + 1}: The Road`, path: `ch-${i + 1}` })) }
      },
      parseChapter: async (_src: any, path: string) => {
        w.__calls.parseChapter++
        if (w.__chapterOverride) return w.__chapterOverride
        const n = String(path).replace(/\D/g, '')
        return '<p>' + Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} of chapter ${n}. The lantern light trembled across the old stone corridor as the travellers paused to listen.`).join('</p><p>') + '</p>'
      },
      miwayomiStatus: async () => ({ online: false, baseUrl: 'http://127.0.0.1:4567' }), miwayomiDebug: async () => ({}), miwayomiFetch: async () => [],
      localFolders: async () => folders, localAddFolder: async () => (folders = ['D:/Videos']), localRemoveFolder: async () => (folders = []), localListVideos: async () => (folders.length ? vids.map(({ subtitles, ...v }: any) => v) : []),
      localTracks: async (url: string) => ({ subtitles: (vids.find((v: any) => v.url === url) || { subtitles: [] }).subtitles }),
      localSubtitle: async (url: string, id: string) => { (w.__subCalls ||= []).push(id); await new Promise(r => setTimeout(r, 50)); if (id === 'broken') throw new Error("Error invoking remote method 'local:subtitle': Error: These subtitles use an unsupported compression."); return 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nCue from ' + id + '\n' },
      archiveSearch: async () => [], archiveFiles: async () => ({ files: [], hasTorrent: false }),
      torrentStart: async () => ({}), torrentStartMagnet: async () => ({}), torrentStatus: async () => ({ state: 'stopped' }), torrentStop: async () => true,
      backupAuto: async (payload: any, force?: boolean) => {
        const last = autos[0]
        if (!force && last && JSON.stringify(last.p.data) === JSON.stringify(payload.data)) return { saved: false, name: last.name }
        const name = 'auto-' + (Date.now() + autos.length) + '.json'; autos.unshift({ name, p: payload }); autos.splice(10); saveAutos(); return { saved: true, name }
      },
      backupListAuto: async () => autos.map(a => ({ name: a.name, novels: JSON.parse(a.p.data.library || '[]').length, keys: 0, exportedAt: a.p.exportedAt })),
      backupReadAuto: async (name: string) => autos.find(a => a.name === name).p,
      backupExport: async () => ({ ok: true, path: 'C:/Users/test/Documents/NovelReader-backup.json', novels: 1 }),
      backupImport: async () => ({ ok: false, canceled: true }), backupOpenFolder: async () => true,
      // Offline chapter store, kept for the tab session.
      offlineSave: async (novelId: string, path: string, html: string) => { const o = JSON.parse(sessionStorage.getItem('__offline') || '{}'); (o[novelId] ||= {})[path] = html; sessionStorage.setItem('__offline', JSON.stringify(o)); return true },
      offlineGet: async (novelId: string, path: string) => (JSON.parse(sessionStorage.getItem('__offline') || '{}')[novelId] || {})[path] ?? null,
      offlineList: async (novelId: string) => Object.keys(JSON.parse(sessionStorage.getItem('__offline') || '{}')[novelId] || {}),
      offlineRemove: async (novelId: string) => { const o = JSON.parse(sessionStorage.getItem('__offline') || '{}'); delete o[novelId]; sessionStorage.setItem('__offline', JSON.stringify(o)); return true },
      offlineUsage: async () => { const o = JSON.parse(sessionStorage.getItem('__offline') || '{}'); for (const k of Object.keys(o)) if (k.startsWith('local:')) delete o[k]; const n = Object.values(o).reduce((a: number, x: any) => a + Object.keys(x).length, 0); return { bytes: n * 4000, chapters: n, novels: Object.keys(o).length } },
      offlineClear: async () => { const o = JSON.parse(sessionStorage.getItem('__offline') || '{}'); for (const k of Object.keys(o)) if (!k.startsWith('local:')) delete o[k]; sessionStorage.setItem('__offline', JSON.stringify(o)); return true },
      // A file the person saves (an EPUB): kept for the test to read.
      saveFile: async (o: any) => { if (w.__saveCancel) return { ok: false, canceled: true }; w.__saved = { name: o.name, type: o.type, data: Array.from(o.data as Uint8Array) }; return { ok: true, path: 'C:/Users/test/Documents/' + o.name } },
      revealFile: async (path: string) => { w.__revealed = path; return true },
      importLNReader: async () => (w.__lnImport || { ok: false, canceled: true }),
      // Folder sync: the 'cloud file' lives in sessionStorage; tests can play the other PC.
      syncStatus: async () => { const c = JSON.parse(sessionStorage.getItem('__syncCfg') || '{}'); const f = JSON.parse(sessionStorage.getItem('__syncFile') || 'null'); return { enabled: !!c.folder, folder: c.folder || null, file: c.folder ? c.folder + '/NovelReader/library-sync.json' : null, deviceId: 'this-pc', deviceName: 'THIS-PC', remote: f ? { deviceName: f.deviceName, deviceId: f.deviceId, at: f.at } : null } },
      syncChoose: async () => { sessionStorage.setItem('__syncCfg', JSON.stringify({ folder: 'C:/Users/test/OneDrive' })); return w.novelReader.syncStatus() },
      syncDisable: async () => { sessionStorage.removeItem('__syncCfg'); return w.novelReader.syncStatus() },
      syncRead: async () => JSON.parse(sessionStorage.getItem('__syncFile') || 'null'),
      syncWrite: async (data: any) => { const at = Date.now(); sessionStorage.setItem('__syncFile', JSON.stringify({ app: 'NovelReader', version: 1, at, deviceId: 'this-pc', deviceName: 'THIS-PC', data })); return { at } },
      appVersion: async () => '0.2.0', focusWindow: async () => { w.__focused = (w.__focused || 0) + 1; return true },
      updateStatus: async () => w.__update, updateCheck: async () => { w.__update = { state: 'up-to-date', version: '0.2.0', checkedAt: Date.now() }; w.__updateCb && w.__updateCb(w.__update); return w.__update },
      updateInstall: async () => { w.__installed = true; return true },
      updateBusy: async (o: any) => { w.__busy = o; return true },
      onUpdateStatus: (cb: any) => { w.__updateCb = cb; return () => { w.__updateCb = null } }
    }
    w.__update = { state: 'idle', version: '0.2.0' }
    w.__emitUpdate = (st: any) => { w.__update = st; w.__updateCb && w.__updateCb(st) }
    // Windows notifications: record them; pretend the window is in the background when asked.
    w.__notes = []
    w.Notification = class { onclick: any; constructor(title: string, opts: any) { w.__notes.push({ title, body: opts && opts.body }); w.__lastNote = this } }
    if (sessionStorage.getItem('__background')) document.hasFocus = () => false
  }, [storage, s.newChapters || {}, s.videos || [], !!s.slowSources] as const)
}

export async function open(page: Page, s: Setup = {}) {
  await setup(page, s)
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
}

/** Fake speech synthesis: each utterance "ends" after 30 ms. */
export async function fakeSpeech(page: Page) {
  await page.addInitScript(() => {
    const w = window as any
    w.__spoken = []
    class U { text: string; rate = 1; voice: any = null; lang = ''; onend: any; onerror: any; _x = false; constructor(t: string) { this.text = t } }
    w.SpeechSynthesisUtterance = U
    let cur: any = null
    const voices = [{ name: 'Microsoft Hortense', lang: 'fr-FR', voiceURI: 'hortense', localService: true }, { name: 'Microsoft Zira', lang: 'en-US', voiceURI: 'zira', localService: true }, { name: 'Microsoft Denise Online (Natural)', lang: 'fr-FR', voiceURI: 'denise', localService: false }]
    const ss = {
      getVoices: () => voices, addEventListener() {}, removeEventListener() {},
      speak(u: any) { cur = u; w.__cur = u; w.__spoken.push({ text: u.text.slice(0, 40), voice: u.voice && u.voice.name, rate: u.rate }); if (w.__ttsHold) return; setTimeout(() => { if (cur === u && !u._x) { cur = null; u.onend && u.onend() } }, 30) },
      cancel() { if (cur) { const u = cur; u._x = true; cur = null; u.onerror && u.onerror({ error: 'interrupted' }) } }
    }
    Object.defineProperty(window, 'speechSynthesis', { value: ss, configurable: true })
  })
}

// Downloads, Local Videos and Internet Archive are tabs of the "Files" entry when a mode has several.
export const nav = async (page: Page, label: string) => {
  // The sources of every section are in Settings › Sources (the section in use is shown first).
  if (label === 'Sources') return openSourcesSettings(page)
  const item = page.locator('.sidebar .nav-item', { hasText: label })
  if (['Downloads', 'Local Videos', 'Internet Archive'].includes(label) && !(await item.count())) {
    await page.locator('.sidebar .nav-item', { hasText: 'Files' }).click()
    return page.locator('.files-tabs [role=tab]', { hasText: label }).click()
  }
  return item.click()
}

/** Settings › Sources, on the kind of the section in use (or [kind]: Books, Anime, Series, Movies). */
export async function openSourcesSettings(page: Page, kind?: string) {
  await page.locator('aside.sidebar .nav-item.subtle').last().click() // (Settings, the last one)
  await page.locator('.settings-tabs [role=tab]', { hasText: /^Sources$/ }).click()
  if (kind) await page.locator('.sources-kinds [role=tab]', { hasText: kind }).click()
  await page.locator('.sources-kind-panel').waitFor()
}
