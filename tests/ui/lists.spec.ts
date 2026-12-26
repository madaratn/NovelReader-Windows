import fs from 'fs'
import { test, expect, type Page } from '@playwright/test'
import { setup, novel } from './helpers'

// Your own lists (features/lists.tsx, lib/lists.ts): made from a title's page, films, series and
// novels together; opened from "My lists"; shared by a link that a friend opens in the app. And
// video sources that do not work now (lib/source-health.ts): said on the card and the page, with a
// source that works; searches and playback try the working ones first.
// The video engine is a scripted fake (as in video-library.spec.ts).

const DAY = 86400e3
const vid = (kind: string, i: number, name: string, extra: any = {}) => ({ id: kind + i, name, sourceId: '42', sourceName: 'Mapple', url: '/' + kind + '/' + i, thumbnail: '', episodes: kind === 'movie' ? 1 : 8, addedAt: Date.now() - i * 3600_000, ...extra })

async function start(page: Page, storage: Record<string, string>, library: any[] = []) {
  await setup(page, { storage, library })
  await page.addInitScript(() => {
    const w = window as any
    const eps = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Episode ${i + 1}`, url: '/ep/' + (i + 1), episode_number: i + 1 }))
    const NAMES: Record<string, string> = { '/movie/0': 'Iron Man', '/movie/1': 'Thor', '/series/0': 'Daredevil', '/series/1': 'Lanterns', '/s/bear': 'The Bear' }
    w.__videosAsked = []
    w.__searchDelay = {}
    const base = w.novelReader
    w.novelReader = {
      ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (path: string) => {
        const url = decodeURIComponent((/[?&]url=([^&]+)/.exec(path) || [])[1] || '')
        if (path.includes('/details')) return { title: NAMES[url] || 'A title', description: 'A story.', genre: ['Action'], status: 2 }
        if (path.includes('/episodes')) return path.includes('/movie/') ? eps(1) : eps(8)
        if (path.includes('/hosters')) return { legacy: true, hosters: [] }
        const vs = /\/anime\/(\d+)\/videos/.exec(path)?.[1]
        if (vs) { w.__videosAsked.push(vs); return [{ videoUrl: 'https://cdn.test/' + vs + '.mp4', videoTitle: 'From ' + vs + ' - 720p', headers: {}, subtitleTracks: [], audioTracks: [] }] }
        const ss = /\/anime\/(\d+)\/search/.exec(path)?.[1]
        if (ss) { await new Promise(r => setTimeout(r, w.__searchDelay[ss] || 0)); return [{ title: 'Lanterns', url: '/series/1', thumbnail_url: '' }] }
        if (path.includes('/extensions/installed')) return [{ name: 'Mapple', pkg: 'mapple' }, { name: 'LaMovie', pkg: 'lamovie' }]
        if (path.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }, { id: '43', name: 'LaMovie', lang: 'en', pkg: 'lamovie' }] }
        if (path.includes('/popular') || path.includes('/latest')) return { animes: [] }
        return []
      }
    }
  })
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
}
const lists = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('userLists') || '[]'))
const sheet = (page: Page) => page.locator('.ul-sheet')

test('lists: one made from a title page, films and a series together, opened from My lists; a title taken out comes back with Undo', async ({ page }) => {
  await start(page, {
    mode: 'movies', 'lastPage:movies': 'movies',
    movieLibrary: JSON.stringify([vid('movie', 0, 'Iron Man'), vid('movie', 1, 'Thor')]),
    seriesLibrary: JSON.stringify([vid('series', 0, 'Daredevil')])
  })
  // The first list: its name is asked, the title goes in it.
  await page.locator('.libcard', { hasText: 'Iron Man' }).locator('.libtitle').click()
  await expect(page.locator('.media-hero h1')).toHaveText('Iron Man')
  await page.locator('.media-hero').getByRole('button', { name: 'Add to a list' }).click()
  await expect(sheet(page)).toContainText('New list')
  await expect(sheet(page)).toContainText('Give your first list a name.')
  await sheet(page).getByRole('textbox', { name: 'List name' }).fill('Marvel')
  await sheet(page).getByRole('button', { name: 'Create' }).click()
  await expect(page.locator('.ul-toast')).toContainText('List “Marvel” created with “Iron Man”.')
  await expect(page.locator('.media-hero .ul-add')).toHaveText('In “Marvel”')
  // Another film, from the card of the library.
  await page.locator('aside.sidebar').getByRole('button', { name: 'Movie Library' }).click()
  await page.locator('.libcard', { hasText: 'Thor' }).getByRole('button', { name: 'More actions' }).click()
  await page.locator('.libcard', { hasText: 'Thor' }).getByRole('button', { name: 'Add to a list' }).click()
  const marvel = sheet(page).getByRole('button', { name: /Marvel/ })
  await expect(marvel).toHaveAttribute('aria-pressed', 'false')
  await marvel.click()
  await expect(marvel).toHaveAttribute('aria-pressed', 'true')
  await expect(marvel).toContainText('In this list')
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(sheet(page)).toHaveCount(0)
  // A series, from its page.
  await page.locator('.mode-switch').getByRole('tab', { name: 'Series' }).click()
  await page.locator('.libcard', { hasText: 'Daredevil' }).locator('.libtitle').click()
  await page.locator('.media-hero').getByRole('button', { name: 'Add to a list' }).click()
  await sheet(page).getByRole('button', { name: /Marvel/ }).click()
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  // My lists: the list, what it holds.
  await page.locator('aside.sidebar').getByRole('button', { name: 'My lists' }).click()
  const card = page.locator('.ul-card', { hasText: 'Marvel' })
  await expect(card).toContainText('3 titles · 2 movies, 1 TV series')
  await card.click()
  await expect(page.locator('.ul-head h1')).toHaveText('Marvel')
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Iron Man', 'Thor', 'Daredevil'])
  await expect(page.locator('.shelftab')).toHaveText(['All 3', 'Movies 2', 'Series 1'])
  await page.locator('.shelftab', { hasText: 'Series' }).click()
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Daredevil'])
  await page.locator('.shelftab', { hasText: 'All' }).click()
  // A title of the list opens its page (in the library: its own page).
  await page.locator('.ul-items .libtitle', { hasText: 'Thor' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Thor')
  await expect(page.locator('.mode-switch [aria-selected="true"]')).toHaveText('Movies')
  // Back comes back to the list.
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('.ul-head h1')).toHaveText('Marvel')
  // Taken out, then put back where it was.
  await page.locator('.ul-item', { hasText: 'Thor' }).getByRole('button', { name: 'More actions' }).click()
  await page.locator('.ul-item', { hasText: 'Thor' }).getByRole('button', { name: 'Take out of the list' }).click()
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Iron Man', 'Daredevil'])
  await expect(page.locator('.ul-toast')).toContainText('“Thor” taken out of the list.')
  await page.locator('.ul-toast').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Iron Man', 'Thor', 'Daredevil'])
  // Renamed.
  await page.locator('.ul-head').getByRole('button', { name: 'Rename' }).click()
  await sheet(page).getByRole('textbox', { name: 'List name' }).fill('Marvel & co')
  await sheet(page).getByRole('button', { name: 'Rename' }).click()
  await expect(page.locator('.ul-head h1')).toHaveText('Marvel & co')
  const saved = await lists(page)
  expect(saved.map((l: any) => [l.name, l.items.map((i: any) => i.kind + ':' + i.id)])).toEqual([['Marvel & co', ['movie:movie0', 'movie:movie1', 'series:series0']]])
  // Deleted, with Undo.
  await page.locator('.ul-head').getByRole('button', { name: 'Delete' }).click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.lists-page')).toBeVisible()
  await expect(page.locator('.ul-card')).toHaveCount(0)
  await page.locator('.ul-toast').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.ul-head h1')).toHaveText('Marvel & co')
})

test('lists: shared by a link; a friend opens it in the app and adds it; a title from a catalogue is searched on the sources; a pasted link updates it', async ({ page }) => {
  const at = Date.now() - DAY
  const shared = {
    id: 'cousin01', name: 'À voir avec mon cousin', at, nameAt: at, gone: {}, items: [
      { kind: 'movie', id: 'movie0', name: 'Iron Man', sourceId: '42', sourceName: 'Mapple', url: '/movie/0', at, pos: 1 },
      { kind: 'movie', id: 'cat:tt4154796', name: 'Avengers: Endgame', year: 2019, cover: 'https://images.metahub.space/poster/medium/tt4154796/img', at, pos: 2 },
      { kind: 'series', id: 'series:42:/s/bear', name: 'The Bear', sourceId: '42', sourceName: 'Mapple', url: '/s/bear', at, pos: 3 },
      { kind: 'book', id: 'src1:/fiction/7', name: 'Mother of Learning', author: 'nobody103', sourceId: 'src1', sourceName: 'Royal Road', url: '/fiction/7', at, pos: 4 }
    ]
  }
  await page.route('https://images.metahub.space/**', r => r.fulfill({ status: 404, body: '' }))
  await start(page, { mode: 'movies', 'lastPage:movies': 'movies', movieLibrary: JSON.stringify([vid('movie', 0, 'Iron Man')]), userLists: JSON.stringify([shared]) })
  await page.evaluate(() => { const w = window as any; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { w.__copied = t } }, configurable: true }) })
  await page.locator('aside.sidebar').getByRole('button', { name: 'My lists' }).click()
  await page.locator('.ul-card', { hasText: 'À voir avec mon cousin' }).click()
  await expect(page.locator('.ul-head p')).toHaveText('4 titles · 2 movies, 1 TV series, 1 novel')
  await expect(page.locator('.ul-item', { hasText: 'Iron Man' })).toContainText('In your library')
  await expect(page.locator('.ul-item', { hasText: 'Avengers: Endgame' })).toContainText('To find on your sources')
  await page.locator('.ul-head').getByRole('button', { name: 'Share' }).click()
  await expect(page.locator('.ul-toast')).toContainText('Link copied: send it to your friends.')
  const text: string = await page.evaluate(() => (window as any).__copied)
  expect(text).toMatch(/^My list “À voir avec mon cousin” on NovelReader: https:\/\/madaratn\.github\.io\/NovelReader-Windows\/list\/#z\.[\w-]+$/)
  const link = text.slice(text.indexOf('https://'))
  const data = link.slice(link.indexOf('#') + 1)
  // The friend: no list yet, NovelReader opened by the web page's button (novelreader://list?d=…).
  await page.evaluate(d => { localStorage.removeItem('userLists'); sessionStorage.setItem('__deep', 'novelreader://list?d=' + d) }, data)
  await page.addInitScript(() => { const w = window as any; const base = w.novelReader; w.novelReader = { ...base, takeDeepLink: async () => { const d = sessionStorage.getItem('__deep') || ''; sessionStorage.removeItem('__deep'); return d } } })
  await page.reload()
  const box = page.getByRole('dialog', { name: 'A list for you' })
  await expect(box).toContainText('À voir avec mon cousin')
  await expect(box).toContainText('4 titles · 2 movies, 1 TV series, 1 novel')
  await expect(box.locator('.ul-import-list li')).toHaveCount(4)
  await expect(box).toContainText('It joins your lists.')
  await box.getByRole('button', { name: 'Add to my lists' }).click()
  await expect(page.locator('.ul-toast')).toContainText('“À voir avec mon cousin” is in your lists.')
  await expect(page.locator('.ul-head h1')).toHaveText('À voir avec mon cousin')
  await expect(page.locator('.ul-items .libtitle')).toHaveText(['Iron Man', 'Avengers: Endgame', 'The Bear', 'Mother of Learning'])
  expect((await lists(page))[0].id).toBe('cousin01')
  // A catalogue title has no source: it is looked for on the friend's sources.
  await page.locator('.ul-item', { hasText: 'Avengers: Endgame' }).getByRole('button', { name: 'Find' }).click()
  await expect(page.locator('.search-main input')).toHaveValue('Avengers: Endgame')
  // The link pasted in "Open a link": the list is there already, nothing new in it.
  await page.locator('aside.sidebar').getByRole('button', { name: 'My lists' }).click()
  await page.locator('.lists-page').getByRole('button', { name: 'Open a link' }).click()
  const paste = sheet(page).getByRole('textbox', { name: 'Link of the list' })
  await paste.fill('https://example.test/not-a-list')
  await sheet(page).getByRole('button', { name: 'Open' }).click()
  await expect(sheet(page).locator('.ul-error')).toHaveText('This is not the link of a NovelReader list.')
  await paste.fill(link)
  await sheet(page).getByRole('button', { name: 'Open' }).click()
  await expect(box).toContainText('You already have this list')
  await box.getByRole('button', { name: 'Update my list' }).click()
  await expect(page.locator('.ul-toast')).toContainText('“À voir avec mon cousin” already had all these titles.')
  // A damaged link says so.
  await page.evaluate(() => sessionStorage.setItem('__deep', 'novelreader://list?d=z.AAAA'))
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'A list for you' })).toContainText('This link is damaged or incomplete.')
})

test('lists: the web page of a shared link shows the list, as text, and opens it in NovelReader', async ({ page, context }) => {
  const at = Date.now()
  const l = { id: 'marvel01', name: 'Marvel <3', at, nameAt: at, gone: {}, items: [
    { kind: 'movie', id: 'cat:tt0371746', name: 'Iron Man', year: 2008, at, pos: 1 },
    { kind: 'series', id: 'series:42:/s/dd', name: '<b>Daredevil</b>', sourceId: '42', sourceName: 'Mapple', url: '/s/dd', year: 2015, at, pos: 2 },
    { kind: 'book', id: 'rr:/f/1', name: 'Mother of Learning', sourceId: 'rr', url: '/f/1', at, pos: 3 }] }
  await start(page, { mode: 'movies', 'lastPage:movies': 'movies', userLists: JSON.stringify([l]) })
  await page.evaluate(() => { const w = window as any; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { w.__copied = t } }, configurable: true }) })
  await page.locator('aside.sidebar').getByRole('button', { name: 'My lists' }).click()
  await page.locator('.ul-card').click()
  await page.locator('.ul-head').getByRole('button', { name: 'Share' }).click()
  await expect(page.locator('.ul-toast')).toContainText('Link copied')
  const text: string = await page.evaluate(() => (window as any).__copied)
  const link = text.slice(text.indexOf('https://'))
  // The page published on GitHub Pages (docs/list/index.html).
  const web = await context.newPage()
  await web.route('https://madaratn.github.io/NovelReader-Windows/list/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync('docs/list/index.html', 'utf8') }))
  const errors: string[] = []; web.on('pageerror', e => errors.push(String(e)))
  await web.goto(link)
  await expect(web.locator('h1')).toHaveText('Marvel <3')
  await expect(web.locator('#count')).toHaveText('3 titres · 1 film, 1 série, 1 roman')
  await expect(web.locator('li .name')).toHaveText(['Iron Man', '<b>Daredevil</b>', 'Mother of Learning'])
  await expect(web.locator('li .kind')).toHaveText(['Film', 'Série', 'Roman'])
  expect(await web.locator('#open').getAttribute('href')).toBe('novelreader://list?d=' + link.slice(link.indexOf('#') + 1))
  expect(errors).toEqual([])
})

test('lists: a title of Discover › Genres goes in a list from its card', async ({ page }) => {
  await start(page, { mode: 'movies', 'lastPage:movies': 'movieDiscover', 'discoverTab:Movie': 'genres', 'discoverGenre:Movie': 'Action', userLists: JSON.stringify([{ id: 'action01', name: 'Action', at: 1, nameAt: 1, items: [], gone: {} }]) })
  await page.route('https://v3-cinemeta.strem.io/**', r => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ metas: [{ id: 'tt0372784', name: 'Batman Begins', releaseInfo: '2005', poster: 'https://images.metahub.space/poster/medium/tt0372784/img', genres: ['Action'], imdbRating: '8.2' }] }) }))
  await page.route('https://images.metahub.space/**', r => r.fulfill({ status: 404, body: '' }))
  await page.reload()
  const tab = page.locator('.discover-bar').getByRole('tab', { name: 'Genres' })
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click()
  const cardx = page.locator('.resultcard', { hasText: 'Batman Begins' })
  await cardx.getByRole('button', { name: 'Add “Batman Begins” to a list' }).click()
  await sheet(page).getByRole('button', { name: /Action/ }).click()
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await expect(cardx.getByRole('button', { name: '“Batman Begins” is in your lists' })).toBeVisible()
  expect((await lists(page))[0].items.map((i: any) => [i.kind, i.id, i.name, i.year])).toEqual([['movie', 'cat:tt0372784', 'Batman Begins', 2005]])
})

test('dead sources: a title whose source is not working says so, offers a source that works, and plays from it first; the working source leads in searches', async ({ page }) => {
  const now = Date.now()
  await start(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([vid('series', 1, 'Lanterns', { sourceId: '43', sourceName: 'LaMovie', alternates: [{ sourceId: '42', sourceName: 'Mapple', url: '/series/1' }] })]),
    // On this device: LaMovie failed twice in a row lately; a video played from Mapple yesterday.
    videoSourceRuns: JSON.stringify({ lamovie: { fail: now - 3600e3, n: 2 }, mapple: { ok: now - DAY, n: 0 } })
  })
  const cardx = page.locator('.libcard', { hasText: 'Lanterns' })
  await expect(cardx.locator('.lib-trouble')).toContainText('Source not working now')
  await cardx.locator('.lib-trouble').getByRole('button', { name: 'Other source' }).click()
  const bar = page.locator('.source-trouble')
  await expect(bar).toContainText('LaMovie is not working on this device now: its videos may not start.')
  await expect(page.locator('.source-picker select option')).toHaveText(['Automatic (the fastest that works)', 'LaMovie · site in English · not working now', 'Mapple · site in English'])
  // Playing: the source that works is tried before the broken one.
  await page.locator('.media-hero .primary').click()
  // (A moment after its page opens, the title's own source may be asked what audio its episode has
  // (features/episode-audio.tsx): that is not playing from it. What plays, and says so, is Mapple.)
  await expect.poll(() => page.evaluate(() => (window as any).__videosAsked)).toContain('42')
  await expect(page.locator('.media-player-top video')).toHaveAttribute('src', /sourceId=42&/)
  await expect(page.locator('.anime-toast.ok')).toContainText('LaMovie is not working now: playing from Mapple.')
  // The way out, for good: the title moves to Mapple.
  await bar.getByRole('button', { name: 'Watch on Mapple' }).click()
  await expect(page.locator('.media-hero p').first()).toContainText('Mapple')
  await expect(page.locator('.source-trouble')).toHaveCount(0)
  // A search: LaMovie answers first, but the result plays from Mapple (it works).
  await page.evaluate(() => { (window as any).__searchDelay = { '42': 400 } })
  await page.locator('aside.sidebar .qs-open').click()
  await page.locator('.qs-all').click()
  await page.locator('.search-main input').fill('Lanterns')
  await page.locator('.search-main input').press('Enter')
  await expect(page.locator('.resultcard', { hasText: 'Lanterns' }).locator('small').first()).toHaveText('2 sources · Mapple', { timeout: 10_000 })
  // The player noted it: Mapple worked again.
  const runs = await page.evaluate(() => JSON.parse(localStorage.getItem('videoSourceRuns') || '{}'))
  expect(runs.mapple.ok).toBeGreaterThan(now)
})
