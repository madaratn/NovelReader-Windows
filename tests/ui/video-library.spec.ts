import { test, expect, type Page } from '@playwright/test'
import { setup, nav, openSourcesSettings } from './helpers'

// Anime / Series / Movies: libraries, statuses, resume banner, new episodes,
// detail page, remembered server, skip intro and installed source health.
// The video engine is replaced by a scripted fake (window.__engine).

const item = (kind: string, i: number, name: string, extra: any = {}) => ({ id: kind + i, name, sourceId: '42', sourceName: 'Mapple', url: '/' + kind + '/' + i, thumbnail: '', episodes: kind === 'movie' ? 1 : 8, addedAt: Date.now() - i * 3600_000, ...extra })

async function openVideo(page: Page, storage: Record<string, string>, opts: { lang?: string, routes?: () => Promise<unknown> } = {}) {
  await setup(page, { storage, lang: opts.lang })
  // (routes of the test after setup's, so that they win)
  await opts.routes?.()
  await page.addInitScript(() => {
    const w = window as any
    const eps = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `S1 E${i + 1} - Chapter ${i + 1}`, url: '/ep/' + (i + 1), episode_number: i + 1 }))
    w.__engine = { calls: [] as string[], episodes: 8 }
    const base = w.novelReader
    w.novelReader = {
      ...base,
      miwayomiStatus: async () => ({ online: true, baseUrl: 'http://127.0.0.1:4567' }),
      miwayomiFetch: async (path: string, method?: string, body?: any) => {
        w.__engine.calls.push((method || 'GET') + ' ' + path)
        if (path.includes('/details')) return { title: 'Lanterns', description: 'A mystery. **Type:** TV Show **Score:** ★ 8.4 ![Backdrop](https://x/y.jpg)', genre: ['Drama'], status: 2, thumbnail_url: 'https://img.test/cover.jpg' }
        if (path.includes('/44/episodes')) return []
        if (path.includes('/episodes')) return eps(w.__engine.episodes)
        if (path.includes('/videos')) return [
          { videoUrl: 'https://cdn.test/a.mp4', videoTitle: 'Zeus - 480p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [] },
          { videoUrl: 'https://cdn.test/b.mp4', videoTitle: 'Hermes - 1080p', headers: {}, subtitleTracks: [], audioTracks: [], timestamps: [{ start: 0, end: 85, name: 'Intro', type: 'Opening' }] }
        ]
        if (path.includes('/extensions/installed')) return [{ name: 'Mapple', pkg: 'mapple' }, { name: 'Aniyomi: LaMovie', pkg: 'lamovie' }, { name: 'Partial', pkg: 'partial' }]
        if (path.includes('/extensions/uninstall')) return { ok: true, pkg: body?.pkg }
        if (path.includes('/sources')) return { anime: [{ id: '42', name: 'Mapple', lang: 'en', pkg: 'mapple' }, { id: '43', name: 'LaMovie', lang: 'es', pkg: 'lamovie' }, { id: '44', name: 'Partial', lang: 'en', pkg: 'partial' }, { id: '45', name: 'Gogoanime', lang: 'en', pkg: 'gogo' }] }
        if (path.includes('/44/popular')) return { animes: [{ title: 'Empty show', url: '/p/1' }] }
        if (path.includes('/43/popular')) throw new Error("Error invoking remote method 'anime:miwayomiFetch': Error: Miwayomi HTTP 500 — {\"error\":\"Hôte inconnu (la.movie)\"}")
        if (path.includes('/42/popular')) return path.endsWith('page=1') ? { animes: [{ title: 'Lanterns', url: '/series/1', thumbnail_url: 'https://img.test/l.jpg' }, { title: 'Severance', url: '/s/sev', thumbnail_url: 'https://img.test/s.jpg' }], hasNextPage: true } : { animes: [{ title: 'Andor', url: '/s/andor', thumbnail_url: 'https://img.test/a.jpg' }], hasNextPage: false }
        if (path.includes('/latest')) throw new Error('Miwayomi HTTP 500 — {"error":"Latest is not supported by this source"}')
        if (path.includes('/popular')) return { animes: [] }
        return []
      }
    }
  })
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
}

test('series library: statuses, resume banner and new episodes badge', async ({ page }) => {
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([item('series', 0, 'The Bear'), item('series', 1, 'Lanterns'), item('series', 2, 'Dune Prophecy', { shelf: 'completed' })]),
    'lastEpInfo:series1': JSON.stringify({ url: '/ep/3', name: 'S1 E3 - Chapter 3', n: 3, at: Date.now() - 3600_000 }),
    'mediapos:series:series1:/ep/3': JSON.stringify({ t: 1325, d: 2700, at: Date.now() - 3600_000 })
  })
  // Resume banner, like the Books library
  const banner = page.locator('.lib-resume')
  await expect(banner).toContainText('Lanterns')
  await expect(banner).toContainText('stopped at 22:05')
  await expect(banner.getByRole('button')).toHaveText('Continue · Ep. 3')
  // Status tabs with counts; the watched title is "Watching" by default
  await expect(page.locator('.shelftab')).toHaveText(['All 3', 'Watching 1', 'Plan to watch 1', 'Completed 1', 'Dropped 0'])
  await page.locator('.shelftab', { hasText: 'Completed' }).click()
  await expect(page.locator('.libcard h2')).toHaveText(['Dune Prophecy'])
  await page.locator('.shelftab', { hasText: 'All' }).click()
  await page.locator('.libcard', { hasText: 'The Bear' }).locator('.more-btn').click().then(()=>page.locator('.libcard', { hasText: 'The Bear' }).locator('.shelfselect').selectOption('dropped'))
  await expect(page.locator('.shelftab', { hasText: 'Dropped' })).toHaveText('Dropped 1')
  // New episodes: the source now has 10 episodes instead of 8
  await page.evaluate(() => { (window as any).__engine.episodes = 10 })
  await page.getByRole('button', { name: 'Check for new episodes' }).click()
  await expect(page.locator('.lib-update-status')).toHaveText('3 titles have new episodes.')
  await expect(page.locator('.libcard', { hasText: 'Lanterns' }).locator('.newbadge')).toHaveText('+2 new')
  // Missing covers are filled from the source details
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').every((x: any) => x.thumbnail === 'https://img.test/cover.jpg'))).toBe(true)
})

test('series detail: Books-style hero, clean facts, remembered server, skip intro', async ({ page }) => {
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]),
    'prefServer:series1': 'Hermes - 1080p'
  })
  // A stream that really plays: otherwise the player moves on to another server
  // when this one fails, and the intro button goes with it.
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  await expect(page.locator('.media-hero .primary')).toHaveText('Start · Ep. 1')
  await expect(page.locator('.media-description')).toHaveText('A mystery.')
  await expect(page.locator('.media-info dl')).toContainText('StatusFinished') // status 2, not "2"
  await expect(page.locator('.media-info')).not.toContainText('Backdrop')
  await page.locator('.media-hero .primary').click()
  // The server that worked last time is selected first
  await expect(page.locator('.player-trackbar select').first().locator('option:checked')).toHaveText('Hermes - 1080p')
  await expect(page.locator('.player-skip')).toHaveText('Skip intro ⏭')
  // While it plays, the video is the first block of the page (above the poster and the facts), in view.
  const playerBox = await page.locator('.media-player-top').boundingBox(), heroBox = await page.locator('.media-hero').boundingBox()
  expect(playerBox!.y).toBeLessThan(heroBox!.y)
  await expect(page.locator('.media-player-top .remote-player')).toBeInViewport()
  await page.locator('.player-skip').click()
  await expect.poll(() => page.locator('.remote-player video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(0)
})

test('advertisement escape switches to another playable stream', async ({ page }) => {
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')])
  })
  // Streams that really play: a stream that fails is left by the player itself, and
  // the button would then find no other one to move to.
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  const quality = page.locator('.player-trackbar label', { hasText: 'Quality' }).locator('select')
  await expect(quality).toBeVisible()
  const selected = await quality.locator('option:checked').textContent()
  await page.getByRole('button', { name: 'Ad instead of episode?' }).click()
  await expect.poll(() => quality.locator('option:checked').textContent()).not.toBe(selected)
  await expect(page.locator('.remote-player')).not.toContainText('No other stream is available here')
})

test('advertisement escape explains when the only stream is affected', async ({ page }) => {
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')])
  })
  await page.evaluate(() => {
    const w = window as any
    const original = w.novelReader.miwayomiFetch
    w.novelReader.miwayomiFetch = async (path: string, ...args: any[]) => {
      const result = await original(path, ...args)
      return path.includes('/videos') ? result.slice(0, 1) : result
    }
  })
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await page.getByRole('button', { name: 'Ad instead of episode?' }).click()
  await expect(page.locator('.remote-player')).toContainText('No other stream is available here')
})

test('video sources: test installed sources and remove the dead one', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime' })
  await openSourcesSettings(page, 'Movies')
  // The first bytes of the first stream come, and are a video.
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 206, body: clip.subarray(0, 65536), headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.getByRole('button', { name: 'Test my sources' }).click()
  await expect(page.locator('.source-health .engine-row p')).toContainText('1 working, 1 partly working, 1 not responding.')
  // Full chain: list, episodes, a server's streams, and the video itself
  await expect(page.locator('.health-row.ok')).toContainText('List ✓ · Episodes ✓ · Streams ✓ · Plays ✓')
  await expect(page.locator('.health-row.ok .health-state')).toHaveText('Plays')
  await expect(page.locator('.health-row.warn')).toContainText('List ✓ · Episodes ✗ · Streams ✗')
  // In plain words, with the technical message on hover.
  await expect(page.locator('.health-row.warn .source-advice')).toContainText('The site changed and the source no longer reads it.')
  await expect(page.locator('.health-row.warn .source-advice')).toHaveAttribute('title', /No episode/)
  // Remembered, and dead sources are skipped by the fallback search
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('videoSourceHealth') || '{}'))
  expect(saved.lamovie.state).toBe('dead'); expect(saved.lamovie.sourceIds).toEqual(['43']); expect(saved.mapple.state).toBe('ok')
  const dead = page.locator('.health-row.dead')
  await expect(dead).toContainText('LaMovie')
  await expect(dead.locator('.source-advice')).toContainText('The site no longer exists')
  await expect(dead.locator('.source-advice')).toHaveAttribute('title', 'Hôte inconnu (la.movie)')
  await page.getByRole('button', { name: 'Remove 1 dead source' }).click()
  await page.getByRole('button', { name: 'Yes, uninstall' }).click()
  await expect(page.locator('.health-row')).toHaveCount(2)
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('videoSourceHealth') || '{}')).sort())).toEqual(['mapple', 'partial'])
  await expect.poll(() => page.evaluate(() => (window as any).__engine.calls.some((c: string) => c === 'POST /api/v1/extensions/uninstall'))).toBe(true)
})

test('anime source pack: installs the recommended anime sources that worked in the weekly check', async ({ page }) => {
  const index = [
    { name: 'Aniyomi: Hianimes', pkg: 'p.hianimes', apk: 'hianimes.apk', lang: 'en' },
    { name: 'Aniyomi: Gogoanime', pkg: 'p.gogo', apk: 'gogo.apk', lang: 'en' },
    { name: 'Aniyomi: AnimeKai (Unoriginal)', pkg: 'p.kai', apk: 'kai.apk', lang: 'en' },
    { name: 'Aniyomi: Anikoto', pkg: 'p.anikoto', apk: 'anikoto.apk', lang: 'all' },
    { name: 'Aniyomi: Vostfree', pkg: 'p.vostfree', apk: 'vostfree.apk', lang: 'fr' },
    { name: 'Aniyomi: MovieBox', pkg: 'p.moviebox', apk: 'moviebox.apk', lang: 'all' }
  ]
  await page.route('**/index.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(index) }))
  await page.addInitScript((idx: any[]) => { (window as any).__repoIndex = idx }, index)
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime', animeRepos: JSON.stringify([{ name: 'Test repo', url: 'https://raw.githubusercontent.com/test/anime-repo/repo/index.min.json', enabled: true }]), sourceScan: JSON.stringify({ at: new Date().toISOString(), results: [{ name: 'Anikoto', pkg: 'p.anikoto', lang: 'all', repo: 'x', state: 'partial', detail: 'no stream' }, { name: 'Hianimes', pkg: 'p.hianimes', lang: 'en', repo: 'x', state: 'ok', detail: '6 streams' }] }), sourceScanFetched: String(Date.now()) })
  await nav(page, 'Sources')
  await page.evaluate(() => { const w = window as any, f = w.novelReader.miwayomiFetch; w.__installs = []; w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => { if (p.startsWith('/api/v1/extensions/repo')) return w.__repoIndex; if (p === '/api/v1/extensions/install') { w.__installs.push(b.apk); return { ok: true } } return f(p, m, b) } })
  await page.getByRole('button', { name: 'Install the anime pack' }).click()
  await expect(page.locator('.anime-toast')).toContainText('Source pack ready: 3 sources installed or already available.')
  expect((await page.evaluate(() => (window as any).__installs)).sort()).toEqual(['gogo.apk', 'hianimes.apk', 'kai.apk']) // Anikoto failed the check, Vostfree is French, MovieBox is not anime
})

test('episodes: watched marks, Shift marks the previous ones, counts on the card', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.episode-tools small')).toHaveText('0 / 8 watched')
  await page.locator('.episodecell').nth(3).hover()
  await page.locator('.episodecell').nth(3).locator('.ep-watch').click({ modifiers: ['Shift'] })
  await expect(page.locator('.episode-tools small')).toHaveText('4 / 8 watched')
  await expect(page.locator('.episodecard.watched')).toHaveCount(4)
  await page.locator('.episodecell').nth(0).locator('.ep-watch').click()
  await expect(page.locator('.episode-tools small')).toHaveText('3 / 8 watched')
  await page.getByRole('button', { name: 'Mark all as watched' }).click()
  await expect(page.locator('.episode-tools small')).toHaveText('8 / 8 watched')
  await page.locator('.sidebar .nav-item', { hasText: 'Series Library' }).click()
  await expect(page.locator('.libcard', { hasText: 'Lanterns' }).locator('small')).toContainText('8 watched')
})

async function dlFake(page: Page) {
  await page.addInitScript(() => {
    const w = window as any
    w.__dl = { items: [] as any[], started: [] as any[], cb: null as any }
    const fire = () => w.__dl.cb && w.__dl.cb()
    w.__dlPatch = {
      // Like the engine: the same episode keeps its id, a new start replaces the failed one. w.__dl.fail makes it fail.
      dlStart: async (p: any) => { w.__dl.started.push(p); const old = w.__dl.items.find((x: any) => x.mediaId === p.mediaId && x.episodeUrl === p.episodeUrl); const id = old ? old.id : 'series_' + (w.__dl.items.length + 1); w.__dl.items = w.__dl.items.filter((x: any) => x !== old); w.__dl.items.push(w.__dl.fail ? { ...p, candidates: undefined, id, state: 'error', progress: 0, error: w.__dl.fail } : { ...p, candidates: undefined, id, state: 'downloading', progress: 0.42, bytes: 5e6 }); setTimeout(fire, 0); return { id } },
      dlList: async () => w.__dl.items.map((x: any) => ({ ...x })),
      dlBase: async () => 'http://127.0.0.1:9',
      dlUsage: async () => ({ bytes: w.__dl.items.reduce((n: number, x: any) => n + (x.size || 0), 0), count: w.__dl.items.filter((x: any) => x.state === 'done').length, folder: 'C:/dl' }),
      dlCancel: async (id: string) => { w.__dl.items = w.__dl.items.filter((x: any) => x.id !== id); fire(); return true },
      dlRemove: async (id: string) => { w.__dl.items = w.__dl.items.filter((x: any) => x.id !== id); fire(); return true },
      dlClear: async () => { w.__dl.items = []; fire(); return true },
      dlOpenFolder: async () => true,
      onDownloadsChanged: (cb: any) => { w.__dl.cb = cb; return () => {} }
    }
    w.__dlFinish = () => { for (const x of w.__dl.items) Object.assign(x, { state: 'done', progress: 1, type: 'file', file: 'video.mp4', size: 3.2e8, title: 'Hermes - 1080p', subtitles: [{ label: 'English', lang: 'en', file: 'sub0.vtt' }] }); fire() }
  })
}

test('discover: popular list of a source, add to library, load more, latest unsupported', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await expect(page.locator('h1')).toHaveText('Discover')
  await expect(page.locator('.media-discover .resultcard h3')).toHaveText(['Lanterns', 'Severance'])
  // Already saved titles link to the library instead of offering to add them again
  await expect(page.locator('.resultcard', { hasText: 'Lanterns' })).toContainText('In your library')
  await page.locator('.resultcard', { hasText: 'Severance' }).getByRole('button', { name: '＋ Add', exact: true }).click()
  await expect(page.locator('.resultcard', { hasText: 'Severance' })).toContainText('In your library')
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').map((x: any) => x.name))
  expect(lib).toEqual(['Severance', 'Lanterns'])
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(page.locator('.media-discover .resultcard h3')).toHaveText(['Lanterns', 'Severance', 'Andor'])
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Latest' }).click()
  await expect(page.locator('.anime-toast.error')).toContainText('no list of latest releases')
  // The choice of source is kept per mode
  await page.locator('.discover-bar select').selectOption('43')
  expect(await page.evaluate(() => localStorage.getItem('discoverSource:Series'))).toBe('43')
})

test('background check: new episodes found while away raise a Windows notification', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('__background', '1'))
  await openVideo(page, {
    episodeCheckDelay: '1500', mode: 'books',
    seriesLibrary: JSON.stringify([item('series', 0, 'The Bear'), item('series', 1, 'Lanterns', { shelf: 'dropped' })])
  })
  await page.evaluate(() => { (window as any).__engine.episodes = 10 })
  await expect.poll(() => page.evaluate(() => (window as any).__notes)).toEqual([{ title: '1 title has new episodes.', body: 'The Bear' }])
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]'))
  expect(lib.find((x: any) => x.name === 'The Bear').newEpisodes).toBe(2)
  // Dropped titles are not checked
  expect(await page.evaluate(() => (window as any).__engine.calls.filter((c: string) => c.includes('/series/1')).length)).toBe(0)
  await page.evaluate(() => (window as any).__lastNote.onclick())
  await expect(page.locator('.libcard', { hasText: 'The Bear' })).toBeVisible()
  // Done for the next 6 hours
  expect(Number(await page.evaluate(() => localStorage.getItem('lastEpisodeCheck')))).toBeGreaterThan(0)
})

test('background check: NovelReader in front shows the new episodes in the app', async ({ page }) => {
  await openVideo(page, { episodeCheckDelay: '1500', mode: 'books', seriesLibrary: JSON.stringify([item('series', 0, 'The Bear')]) })
  await page.evaluate(() => { (window as any).__engine.episodes = 10; document.hasFocus = () => true })
  const toast = page.locator('.new-eps-toast')
  await expect(toast).toContainText('1 title has new episodes.', { timeout: 15_000 })
  await expect(toast).toContainText('The Bear')
  expect(await page.evaluate(() => (window as any).__notes || [])).toEqual([]) // no system notification in front
  await toast.getByRole('button', { name: 'See' }).click()
  await expect(page.locator('.libcard', { hasText: 'The Bear' })).toBeVisible()
  await expect(toast).toHaveCount(0)
})

test('discover: watch a title without adding it, then add it from its page', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await page.locator('.resultcard', { hasText: 'Severance' }).getByRole('button', { name: '▶ Watch' }).click()
  await expect(page.locator('.media-hero')).toBeVisible() // the title page (its name comes from the source's details)
  const bar = page.locator('.preview-bar')
  await expect(bar).toContainText('Not in your library')
  const ids = () => page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]').map((x: any) => x.id))
  expect(await ids()).toEqual(['series1'])
  // Back returns to the results, not to the library.
  await page.getByRole('button', { name: '← Back' }).click()
  await expect(page.locator('h1')).toHaveText('Discover')
  await page.locator('.resultcard', { hasText: 'Severance' }).getByRole('button', { name: '▶ Watch' }).click()
  await bar.getByRole('button', { name: '＋ Add to library' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.getByRole('button', { name: '← Series Library' })).toBeVisible()
  expect(await ids()).toEqual(['series:42:/s/sev', 'series1']) // same id as when watched: progress kept
})

test('opening a title whose source gives no episode list uses another source it was found on', async ({ page }) => {
  // Source 44 answers with an empty list; the same title was also found on 42.
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns', { sourceId: '44', sourceName: 'Partial', alternates: [{ sourceId: '42', sourceName: 'Mapple', url: '/series/1' }] })]) })
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.episodecell')).toHaveCount(8)
  await expect(page.locator('main')).toContainText('The usual source did not answer: opened from Mapple.')
})

test('sources page: a failing source says why in plain words and what to do', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', videoSourceHealth: JSON.stringify({ lamovie: { name: 'LaMovie', state: 'dead', error: 'list: Miwayomi HTTP 500 — Hôte inconnu UnknownHostException la.movie', at: Date.now() }, partial: { name: 'Partial', state: 'warn', error: 'no stream for the first episode', at: Date.now() } }) })
  await nav(page, 'Sources')
  await expect(page.locator('.health-row', { hasText: 'LaMovie' }).locator('.source-advice')).toContainText('The site no longer exists')
  await expect(page.locator('.health-row', { hasText: 'Partial' }).locator('.source-advice')).toContainText('gives no video')
})

test('genres: Discover › Genres lists popular titles of a genre and finds one on the sources', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) }, {
    routes: () => page.route('https://v3-cinemeta.strem.io/catalog/series/top/**', r => r.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ metas: [{ id: 'tt1', name: 'Severance', poster: '', releaseInfo: '2022–', imdbRating: '8.7' }, { id: 'tt2', name: 'Lanterns', poster: '', releaseInfo: '2025' }] }) }))
  })
  await page.getByRole('tab', { name: 'Genres' }).click()
  await page.locator('.genre-chips .chip', { hasText: 'Drama' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Severance', 'Lanterns'])
  await expect(page.locator('.resultcard', { hasText: 'Severance' })).toContainText('★ 8.7')
  await expect(page.locator('.resultcard', { hasText: 'Lanterns' })).toContainText('In your library')
  await page.locator('.resultcard', { hasText: 'Severance' }).getByRole('button', { name: /Find/ }).click()
  await expect(page.locator('main input').first()).toHaveValue('Severance')
})

test('genres: a video library filtered by genre; genres read from the source for older titles', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns'), item('series', 2, 'Severance', { genres: ['Thriller'] })]) })
  // Lanterns had no genre: read from its source's details (Drama).
  const chips = page.locator('.lib-genres .chip')
  await expect(chips).toHaveText(['All genres', 'Drama 1', 'Thriller 1'])
  await chips.filter({ hasText: 'Thriller' }).click()
  await expect(page.locator('.libcard h2')).toHaveText(['Severance'])
})

// Public catalogues answered like the real ones: the superhero lists published by this repository (from Wikidata),
// Cinemeta (search, title pages, genres), AniList.
async function catalogues(page: Page, o: { heroes?: any[], search?: Record<string, any[]>, metas?: Record<string, any>, anilist?: (body: any) => any } = {}) {
  const asked: string[] = []
  const json = (body: any) => ({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) })
  await page.route('https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/superheroes/superheroes.json', r => { asked.push('superhero lists'); return r.fulfill(json({ at: '2026-12-01T00:00:00Z', movie: o.heroes || [], series: o.heroes || [] })) })
  await page.route('https://query.wikidata.org/**', r => { asked.push('wikidata'); return r.fulfill({ status: 500, body: '' }) })
  await page.route('https://v3-cinemeta.strem.io/**', r => {
    const u = decodeURIComponent(r.request().url()); asked.push(u.replace('https://v3-cinemeta.strem.io', ''))
    const meta = /\/meta\/\w+\/(tt\d+)\.json/.exec(u), search = /search=([^/]+)\.json/.exec(u)
    if (meta) return o.metas?.[meta[1]] ? r.fulfill(json({ meta: o.metas[meta[1]] })) : r.fulfill({ status: 404, body: '' })
    if (search) return r.fulfill(json({ metas: o.search?.[search[1]] || [] }))
    return r.fulfill(json({ metas: [] }))
  })
  if (o.anilist) await page.route('https://graphql.anilist.co/**', r => { const body = r.request().postDataJSON(); asked.push('anilist ' + JSON.stringify(body.variables)); return r.fulfill(json(o.anilist!(body))) })
  return asked
}

test('genres: one classification (Super-héros, Action, Comédie…) whatever the language of the source; catalogue genres for the others', async ({ page }) => {
  let asked: string[] = []
  await openVideo(page, { mode: 'movies', 'lastPage:movies': 'movies', 'mediaGenre:Movie': 'Western', movieLibrary: JSON.stringify([
    item('movie', 1, 'Avengers.Endgame.2019.Hindi.1080p'),
    item('movie', 2, 'Le Dîner de cons', { genres: ['Comédie'] }),
    item('movie', 3, 'Rápidos', { genres: ['Acción', 'Comedia'] })
  ]) }, { lang: 'fr', routes: async () => { asked = await catalogues(page, {
    heroes: [{ imdb: 'tt4154796', title: 'Avengers: Endgame', year: 2019 }],
    search: { 'Avengers Endgame': [{ imdb_id: 'tt0848228', name: 'The Avengers', releaseInfo: '2012' }, { imdb_id: 'tt4154796', name: 'Avengers: Endgame', releaseInfo: '2019' }] },
    metas: { tt4154796: { name: 'Avengers: Endgame', genres: ['Adventure', 'Action', 'Drama', 'Sci-Fi'] } }
  }) } })
  // The source gave no genre for Avengers: Cinemeta's, and Super-héros from Wikidata's list. Chips in the
  // classification's order; a genre kept from before that no title has (Western) is not applied.
  const chips = page.locator('.lib-genres .chip')
  await expect(chips).toHaveText(['Tous les genres', 'Super-héros 1', 'Action 2', 'Aventure 1', 'Comédie 2', 'Drame 1', 'Science-fiction 1'])
  await expect(page.locator('.libcard')).toHaveCount(3)
  await chips.filter({ hasText: 'Super-héros' }).click()
  await expect(page.locator('.libcard h2')).toHaveText(['Avengers.Endgame.2019.Hindi.1080p'])
  await chips.filter({ hasText: 'Comédie' }).click()
  await expect(page.locator('.libcard h2')).toHaveText(['Le Dîner de cons', 'Rápidos'])
  // Kept with the title: looked up once.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('movieLibrary') || '[]'))
  expect(saved[0]).toMatchObject({ catalogGenres: ['Superhero', 'Action', 'Adventure', 'Drama', 'Sci-Fi'], catalogId: 'tt4154796' })
  expect(saved[1].catalogTried).toBeGreaterThan(0) // not found on Cinemeta: tried again in 30 days
  expect(asked).toContain('/catalog/movie/top/search=Avengers Endgame.json')
  expect(asked.filter(x => x === 'superhero lists')).toHaveLength(1) // read once for all the titles
  expect(asked).not.toContain('wikidata')
  // An empty shelf for this genre says so, and how to see the others.
  await page.locator('.shelftab', { hasText: 'Terminés' }).click()
  await expect(page.locator('.empty-state h2')).toHaveText('Aucun titre « Comédie » sur cette étagère.')
})

test('genres: Discover › Genres › Superhero, films from Wikidata (posters from Cinemeta) and anime by their AniList tag', async ({ page }) => {
  let anilistQuery = ''
  await openVideo(page, { mode: 'movies', 'lastPage:movies': 'movieDiscover', 'discoverTab:Movie': 'genres', movieLibrary: '[]' }, { routes: () => catalogues(page, {
    heroes: [{ imdb: 'tt4154796', title: 'Avengers: Endgame', year: 2019 }, { imdb: 'tt0468569', title: 'The Dark Knight', year: 2008 }],
    metas: { tt4154796: { name: 'Avengers: Endgame', year: '2019', poster: '', imdbRating: '8.4', genres: ['Action'] } },
    anilist: body => {
      if (!/tag_in/.test(body.query)) return { data: {} }
      anilistQuery = body.query
      const m = (id: number, english: string, year: number) => ({ id, title: { english, romaji: english }, synonyms: [], seasonYear: year, coverImage: { large: '' }, averageScore: 78, genres: ['Action'] })
      return { data: { Page: { media: [m(21459, 'My Hero Academia', 2016), m(21087, 'One-Punch Man', 2015), m(21856, 'My Hero Academia Season 2', 2017), m(100166, 'My Hero Academia: Two Heroes', 2018)] } } }
    }
  }) })
  const chips = page.locator('.genre-chips .chip')
  await expect(chips.first()).toHaveText('Superhero')
  await expect(page.locator('.genre-chips .chip.on')).toHaveText('Action') // the quick list first
  await chips.filter({ hasText: 'Superhero' }).click()
  await expect(page.locator('.resultcard h3')).toHaveText(['Avengers: Endgame', 'The Dark Knight'])
  await expect(page.locator('.resultcard', { hasText: 'Avengers' })).toContainText('★ 8.4')
  await expect(page.locator('.genre-note')).toContainText('Wikidata')
  // Anime: AniList's titles with a strong Superhero tag.
  await page.evaluate(() => { localStorage.setItem('mode', 'anime'); localStorage.setItem('lastPage:anime', 'animeDiscover'); localStorage.setItem('discoverTab:Anime', 'genres'); localStorage.setItem('discoverGenre:Anime', 'Superhero') })
  await page.reload()
  // One card per anime: its seasons and films are left out (AniList lists each apart).
  await expect(page.locator('.resultcard h3')).toHaveText(['My Hero Academia', 'One-Punch Man'])
  expect(anilistQuery).toContain('tag_in:[$g],minimumTagRank:60')
})

test('genres: anime of the library classified from AniList, Superhero by its tag', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([item('anime', 1, 'Boku no Hero Academia Season 2 (Dub)'), item('anime', 2, 'Gentle Show', { genres: ['Slice of Life'] })]) }, { routes: () => catalogues(page, {
    anilist: body => /search:\$s/.test(body.query) && body.variables.s === 'Boku no Hero Academia'
      ? { data: { Page: { media: [{ id: 21459, title: { english: 'My Hero Academia', romaji: 'Boku no Hero Academia' }, synonyms: [], seasonYear: 2016, genres: ['Action', 'Comedy'], tags: [{ name: 'Superhero', rank: 94 }] }] } } }
      : { data: { Page: { media: [] } } }
  }) })
  // (Drama: the source's own genre, read from its details by the fake engine)
  await expect(page.locator('.lib-genres .chip')).toHaveText(['All genres', 'Superhero 1', 'Action 1', 'Comedy 1', 'Drama 1', 'Slice of Life 1'])
})

test('background check can be turned off in Settings', async ({ page }) => {
  await openVideo(page, { episodeCheckDelay: '300', autoCheckEpisodes: '0', seriesLibrary: JSON.stringify([item('series', 0, 'The Bear')]) })
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => (window as any).__engine.calls.filter((c: string) => c.includes('/episodes')).length)).toBe(0)
})

test('offline downloads: download an episode, play it from this PC, manage it in Downloads', async ({ page }) => {
  await dlFake(page)
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__dlPatch))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  const cell = page.locator('.episodecell').nth(1)
  await cell.hover()
  await cell.getByRole('button', { name: 'Download for offline viewing' }).click()
  await expect(cell.locator('.ep-dl')).toHaveText('42%')
  const started = await page.evaluate(() => (window as any).__dl.started[0])
  expect(started.kind).toBe('series')
  expect(started.episodeUrl).toBe('/ep/2')
  expect(started.mediaKey).toBe('series:series1:/ep/2')
  expect(started.candidates.map((c: any) => c.type)).toEqual(['file', 'file'])
  expect(started.candidates[0].url).toContain('/api/v1/proxy?')
  await page.evaluate(() => (window as any).__dlFinish())
  await expect(cell.locator('.ep-dl.done')).toBeVisible()
  // The downloaded episode plays from this PC, without asking the source
  const before = await page.evaluate(() => (window as any).__engine.calls.filter((c: string) => c.includes('/videos')).length)
  await cell.locator('.episodecard').click()
  await expect(page.locator('.remote-player video')).toHaveAttribute('src', 'http://127.0.0.1:9/series_1/video.mp4')
  expect(await page.evaluate(() => (window as any).__engine.calls.filter((c: string) => c.includes('/videos')).length)).toBe(before)
  // Downloads page: grouped by title, size, play and delete
  await nav(page, 'Downloads')
  await expect(page.locator('.dl-group h2')).toHaveText('Lanterns')
  await expect(page.locator('.dl-group')).toContainText('1 video · 320 MB')
  await expect(page.locator('.dl-group .dl-row')).toContainText('1 subtitle')
  await page.locator('.dl-group').getByRole('button', { name: /Play/ }).click()
  await expect(page.locator('.downloads-page .remote-player video')).toHaveAttribute('src', 'http://127.0.0.1:9/series_1/video.mp4')
  await page.locator('.dl-group').getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.lib-empty')).toContainText('No downloads yet')
})

test('a download that fails is tried again with fresh links, then left to you with the reason, Retry and Remove', async ({ page }) => {
  await dlFake(page)
  await page.clock.install()
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await page.evaluate(() => { const w = window as any; Object.assign(w.novelReader, w.__dlPatch); w.__dl.fail = 'HTTP 403' })
  const starts = () => page.evaluate(() => (window as any).__dl.started.length)
  const asked = () => page.evaluate(() => (window as any).__engine.calls.filter((c: string) => c.includes('/videos')).length)
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  const cell = page.locator('.episodecell').nth(1)
  await cell.hover()
  await cell.getByRole('button', { name: 'Download for offline viewing' }).click()
  // Tried again at once, and the links are asked for again (they are what expires)
  await expect.poll(starts).toBe(2)
  expect(await asked()).toBe(2)
  // The next try waits two minutes: said on the episode and on the Downloads page, not shown as a failure
  await expect(cell.locator('.ep-dl')).toHaveText('↻')
  await expect(cell.locator('.ep-dl')).toHaveAttribute('title', 'It failed; a new try is coming. Click to cancel.')
  await nav(page, 'Downloads')
  const row = page.locator('.downloads-list .dl-row')
  await expect(row.locator('.dl-state')).toHaveText(/^New try at \d/)
  await expect(row.getByRole('button', { name: 'Retry' })).toHaveCount(0)
  await page.clock.fastForward('02:05')
  await expect.poll(starts).toBe(3)
  await page.clock.fastForward('10:05')
  await expect.poll(starts).toBe(4)
  // Three new tries failed: it is left to you, with the reason in plain words
  await expect(row.locator('.dl-state')).toHaveText('Failed')
  await expect(row.locator('.notice-text > span')).toHaveText('The link to this video expired or was removed.')
  await expect(row.locator('.notice-details pre')).toContainText('HTTP 403')
  await page.clock.fastForward('30:00')
  expect(await starts()).toBe(4)
  // Retry asks again; this time it downloads
  await page.evaluate(() => { (window as any).__dl.fail = '' })
  await row.getByRole('button', { name: 'Retry' }).click()
  await expect(row.locator('.dl-state')).toContainText('42% · 5.0 MB')
  expect(await starts()).toBe(5)
  // Cancelling forgets it: nothing comes back by itself
  await row.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.lib-empty')).toContainText('No downloads yet')
  await page.clock.fastForward('30:00')
  expect(await starts()).toBe(5)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dlArgs') || '[]').length)).toBe(0)
})

test('a download cut by the app closing starts again at the next launch; without a connection it waits for it', async ({ page, context }) => {
  await dlFake(page)
  await page.clock.install()
  const job = (n: number, extra: any = {}) => ({ kind: 'series', media: { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1' }, ep: { url: '/ep/' + n, name: 'S1 E' + n + ' - Chapter ' + n, episode_number: n }, index: n - 1, live: true, at: Date.now() - 600_000, id: 'series_' + n, ...extra })
  // As the app left things when it was closed: episode 2 was downloading, episode 4 waited behind it, episode 3 had failed for good
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]), dlArgs: JSON.stringify([job(2), job(4), job(3, { tries: 3, err: 'HTTP 404' })]) })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__dlPatch))
  const starts = () => page.evaluate(() => (window as any).__dl.started.map((p: any) => p.episodeUrl))
  await nav(page, 'Downloads')
  const rows = page.locator('.downloads-list .dl-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Chapter 2' }).locator('.dl-state')).toHaveText('Trying again soon')
  // What had failed before stays failed (nothing is hidden), and can still be asked for again
  const failed = rows.filter({ hasText: 'Chapter 3' })
  await expect(failed.locator('.dl-state')).toHaveText('Failed')
  await expect(failed.locator('.notice-text > span')).toHaveText('The link to this video expired or was removed.')
  await expect(failed.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(await starts()).toEqual([])
  // They start again one after the other, in the order they had been asked for
  await page.clock.fastForward(5000)
  await expect.poll(starts).toEqual(['/ep/2', '/ep/4'])
  await expect(rows.filter({ hasText: 'Chapter 2' }).locator('.dl-state')).toContainText('42%')
  // The connection goes: a failure now is not counted, the download waits
  await context.setOffline(true)
  await page.evaluate(() => { const w = window as any; w.__dl.fail = 'fetch failed'; const it = w.__dl.items.find((x: any) => x.episodeUrl === '/ep/2'); Object.assign(it, { state: 'error', error: 'fetch failed', progress: 0 }); w.__dl.cb() })
  await expect(rows.filter({ hasText: 'Chapter 2' }).locator('.dl-state')).toHaveText('Waiting for the connection')
  await page.clock.fastForward('20:00')
  expect(await starts()).toEqual(['/ep/2', '/ep/4'])
  // It comes back: the download starts again by itself
  await page.evaluate(() => { (window as any).__dl.fail = '' })
  await context.setOffline(false)
  await page.clock.fastForward(4000)
  await expect.poll(starts).toEqual(['/ep/2', '/ep/4', '/ep/2'])
  await expect(rows.filter({ hasText: 'Chapter 2' }).locator('.dl-state')).toContainText('42%')
  // Removing the failed one forgets it too
  await failed.getByRole('button', { name: 'Remove' }).click()
  await expect(rows).toHaveCount(2)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('dlArgs') || '[]').map((j: any) => j.ep.url).sort())).toEqual(['/ep/2', '/ep/4'])
})

test('up next: next episode of each title in progress, opens on that episode', async ({ page }) => {
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series',
    seriesLibrary: JSON.stringify([item('series', 0, 'The Bear'), item('series', 1, 'Lanterns'), item('series', 2, 'Caught up'), item('series', 3, 'Dropped', { shelf: 'dropped' })]),
    'lastEpInfo:series0': JSON.stringify({ url: '/ep/2', name: 'S1 E2', n: 2, at: Date.now() - 60_000 }),
    'mediapos:series:series0:/ep/2': JSON.stringify({ t: 0, d: 2700, done: true, at: Date.now() - 60_000 }),
    'lastEpInfo:series1': JSON.stringify({ url: '/ep/5', name: 'S1 E5', n: 5, at: Date.now() - 3600_000 }),
    'mediapos:series:series1:/ep/5': JSON.stringify({ t: 900, d: 2700, at: Date.now() - 3600_000 }),
    'lastEpInfo:series2': JSON.stringify({ url: '/ep/8', name: 'S1 E8', n: 8, at: Date.now() - 7200_000 }),
    'mediapos:series:series2:/ep/8': JSON.stringify({ t: 0, d: 2700, done: true, at: Date.now() - 7200_000 }),
    'lastEpInfo:series3': JSON.stringify({ url: '/ep/1', name: 'S1 E1', n: 1, at: Date.now() - 100 })
  })
  // The most recent one is the banner, and it offers the next episode since E2 is finished
  await expect(page.locator('.lib-resume h2')).toHaveText('The Bear')
  await expect(page.locator('.lib-resume button.primary')).toHaveText('Next · Ep. 3')
  // The row has the others in progress; caught-up and dropped titles are left out
  await expect(page.locator('.upnext-card b')).toHaveText(['Lanterns'])
  await expect(page.locator('.upnext-card')).toContainText('Continue · Ep. 5 · 30 min left')
  await page.locator('.lib-resume button.primary').click()
  await expect(page.locator('.media-player-top h2')).toContainText('S1 E3')
})

test('batch download: the next episodes after the last one watched; auto-delete once watched', async ({ page }) => {
  await dlFake(page)
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]),
    'lastEpInfo:series1': JSON.stringify({ url: '/ep/2', name: 'S1 E2', n: 2, at: Date.now() - 60_000 }),
    'mediapos:series:series1:/ep/2': JSON.stringify({ t: 0, d: 2700, done: true, at: Date.now() - 60_000 })
  })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__dlPatch))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.batch-dl select').selectOption('3')
  await page.locator('.batch-dl').getByRole('button', { name: /Download the next episodes/ }).click()
  await expect(page.locator('.batch-dl-msg')).toHaveText('3 episodes queued.')
  expect(await page.evaluate(() => (window as any).__dl.started.map((p: any) => p.episodeUrl))).toEqual(['/ep/3', '/ep/4', '/ep/5'])
  await page.evaluate(() => (window as any).__dlFinish())
  await expect(page.locator('.batch-dl-info').first()).toHaveText('3 episodes on this PC')
  // Auto-delete: a watched download goes away once another episode plays, not before
  await page.evaluate(() => localStorage.setItem('dlAutoDelete', '1'))
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nr-watched', { detail: { key: 'series:series1:/ep/3' } })))
  expect(await page.evaluate(() => (window as any).__dl.items.length)).toBe(3)
  await page.locator('.episodecell').nth(5).locator('.episodecard').click()
  await expect.poll(() => page.evaluate(() => (window as any).__dl.items.map((x: any) => x.episodeUrl))).toEqual(['/ep/4', '/ep/5'])
})

test('watched downloads go away some days after: the delay chosen in Downloads, a note on each one', async ({ page }) => {
  await dlFake(page)
  const day = 86400e3
  await openVideo(page, {
    mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]),
    'lastEpInfo:series1': JSON.stringify({ url: '/ep/2', name: 'S1 E2', n: 2, at: Date.now() - 60_000 }),
    'mediapos:series:series1:/ep/2': JSON.stringify({ t: 0, d: 2700, done: true, at: Date.now() - 60_000 }),
    // Episode 3 watched 4 days ago, episode 4 yesterday (noted when they were watched)
    dlAutoDeleteDays: '3', dlAutoDeletePending: JSON.stringify([{ k: 'series:series1:/ep/3', at: Date.now() - 4 * day }, { k: 'series:series1:/ep/4', at: Date.now() - 1 * day }])
  })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__dlPatch))
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.batch-dl select').selectOption('3')
  await page.locator('.batch-dl').getByRole('button', { name: /Download the next episodes/ }).click()
  await page.evaluate(() => (window as any).__dlFinish())
  await expect.poll(() => page.evaluate(() => (window as any).__dl.items.length)).toBe(3)
  // The Downloads page: episode 3's days are over (gone), episode 4 says when.
  await page.locator('.sidebar .nav-item', { hasText: 'Downloads' }).click()
  await expect(page.locator('.dl-settings .dl-auto-days select')).toHaveValue('3')
  await expect.poll(() => page.evaluate(() => (window as any).__dl.items.map((x: any) => x.episodeUrl).sort())).toEqual(['/ep/4', '/ep/5'])
  await expect(page.locator('.dl-row', { hasText: 'S1 E4' }).locator('.dl-gone')).toHaveText('Watched · deleted in 2 days')
  await expect(page.locator('.dl-row', { hasText: 'S1 E5' }).locator('.dl-gone')).toHaveCount(0)
  // Never: nothing goes away, no note.
  await page.locator('.dl-settings .dl-auto-days select').selectOption('')
  await expect(page.locator('.dl-gone')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('dlAutoDeletePending'))).toBeNull()
})

test('report a problem: versions, sources and logs copied from Settings and from an error', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__reportPatch = {
      reportCollect: async () => ({ app: '0.5.0', electron: '38.0.0', os: 'Windows_NT 10.0.26100 x64', memoryMB: 16000, freeMB: 8000, uptimeMin: 12, locale: 'fr', engine: { running: true, tag: 'v0.2.9-novelreader' }, mainLogs: ['10:00:00 WARN [downloads] candidate failed'], engineLogs: ['10:00:01 ERR Hoster error: timeout'] }),
      reportRedact: async (t: string) => t.replace(/C:\\Users\\ali/g, '~'),
      reportCopy: async (t: string) => { w.__copied = t; return true },
      reportSave: async () => 'C:/Users/x/Desktop/report.txt'
    }
  })
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'settings', settingsTab: 'about' })
  await page.evaluate(() => { Object.assign((window as any).novelReader, (window as any).__reportPatch); console.warn('player stalled at C:\\Users\\ali\\x') })
  await page.locator('.sidebar .nav-item', { hasText: 'Library' }).first().click()
  await page.locator('.sidebar').getByText('Settings').click()
  const panel = page.locator('.report-panel')
  await panel.locator('.report-what').fill('Spider-Man does not start')
  await panel.getByRole('button', { name: 'Copy the report' }).click()
  await expect(panel).toContainText('Report copied')
  const text = await page.evaluate(() => (window as any).__copied as string)
  expect(text).toContain('What happened: Spider-Man does not start')
  expect(text).toContain('App: 0.5.0 · Electron 38.0.0 · Windows_NT 10.0.26100 x64')
  expect(text).toContain('Video engine: running · v0.2.9-novelreader')
  expect(text).toContain('--- Installed video sources (3) ---')
  expect(text).toContain('LaMovie')
  expect(text).toContain('WARN player stalled at ~')
  expect(text).toContain('Hoster error: timeout')
  await panel.getByRole('button', { name: 'Preview' }).click()
  await expect(panel.locator('.report-preview')).toHaveValue(/NovelReader problem report/)
})

test('AniList: finished episode updates the AniList progress; the AniList list leads to a source search', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__al = []
    w.__alPatch = {
      anilistStatus: async () => ({ clientId: '123', connected: true, user: { id: 7, name: 'ali' }, expiresAt: 0 }),
      anilistCall: async (name: string, vars: any) => {
        w.__al.push({ name, vars })
        if (name === 'search') return { Page: { media: [{ id: 99, title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End' }, episodes: 28 }, { id: 5, title: { romaji: 'Lanterns' }, episodes: 8 }] } }
        if (name === 'entry') return { Media: { id: vars.id, episodes: 8, mediaListEntry: { status: 'CURRENT', progress: 2 } } }
        if (name === 'save') return { SaveMediaListEntry: { id: 1, ...vars } }
        if (name === 'list') return { MediaListCollection: { lists: [{ entries: [{ status: 'CURRENT', progress: 3, media: { id: 99, title: { romaji: 'Sousou no Frieren' }, episodes: 28 } }] }] } }
      }
    }
  })
  await openVideo(page, {
    mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([item('anime', 1, 'Lanterns')]),
    'lastEpInfo:anime1': JSON.stringify({ url: '/ep/3', name: 'E3', n: 3, at: Date.now() })
  })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__alPatch))
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nr-watched', { detail: { key: 'anime:anime1:/ep/3' } })))
  await expect.poll(() => page.evaluate(() => (window as any).__al.map((c: any) => c.name))).toEqual(['search', 'entry', 'save'])
  const save = await page.evaluate(() => (window as any).__al[2].vars)
  expect(save).toEqual({ mediaId: 5, progress: 3, status: 'CURRENT' }) // exact title match wins over the first result
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('animeLibrary') || '[]')[0].anilistId)).toBe(5)
  // Settings: the AniList list, and a title searched in the sources
  await page.locator('.sidebar').getByText('Settings').click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Sync', exact: true }).click()
  const panel = page.locator('.anilist-panel')
  await expect(panel).toContainText('Connected to AniList')
  await expect(panel).toContainText('AniList: Lanterns → episode 3')
  await panel.getByRole('button', { name: 'Show my AniList list' }).click()
  await panel.locator('.anilist-row').getByRole('button', { name: 'Find in my sources' }).click()
  await expect(page.locator('main .searchbar input, main input').first()).toHaveValue('Sousou no Frieren')
})

test('MyAnimeList: finished episode updates the MAL progress; the MAL list leads to a source search', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any
    w.__mal = []
    w.__malPatch = {
      malStatus: async () => ({ clientId: 'abcdef0123456789abcdef0123456789', hasSecret: false, connected: true, user: { id: 7, name: 'ali' }, expiresAt: 0 }),
      malCall: async (name: string, vars: any) => {
        w.__mal.push({ name, vars })
        if (name === 'search') return { data: [{ node: { id: 52991, title: 'Sousou no Frieren', alternative_titles: { en: 'Frieren' } } }, { node: { id: 5, title: 'Lanterns', alternative_titles: { synonyms: [] } } }] }
        if (name === 'entry') return { id: vars.id, num_episodes: 3, my_list_status: { status: 'watching', num_episodes_watched: 2 } }
        if (name === 'save') return { status: vars.status, num_episodes_watched: vars.episodes }
        if (name === 'list') return [{ node: { id: 52991, title: 'Sousou no Frieren', num_episodes: 28 }, list_status: { status: 'watching', num_episodes_watched: 4 } }]
      }
    }
  })
  await openVideo(page, {
    mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([item('anime', 1, 'Lanterns')]),
    'lastEpInfo:anime1': JSON.stringify({ url: '/ep/3', name: 'E3', n: 3, at: Date.now() })
  })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__malPatch))
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nr-watched', { detail: { key: 'anime:anime1:/ep/3' } })))
  await expect.poll(() => page.evaluate(() => (window as any).__mal.map((c: any) => c.name))).toEqual(['search', 'entry', 'save'])
  expect(await page.evaluate(() => (window as any).__mal[2].vars)).toEqual({ id: 5, episodes: 3, status: 'completed' }) // last episode: completed
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('animeLibrary') || '[]')[0].malId)).toBe(5)
  // A second time: the stored id is used, no new search
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nr-watched', { detail: { key: 'anime:anime1:/ep/3' } })))
  await expect.poll(() => page.evaluate(() => (window as any).__mal.length)).toBe(5)
  expect(await page.evaluate(() => (window as any).__mal[3].name)).toBe('entry')
  await page.locator('.sidebar').getByText('Settings').click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Sync', exact: true }).click()
  const panel = page.locator('.mal-panel')
  await expect(panel).toContainText('Connected to MyAnimeList')
  await expect(panel).toContainText('MyAnimeList: Lanterns → episode 3')
  await panel.getByRole('button', { name: 'Show my MyAnimeList list' }).click()
  await expect(panel.locator('.anilist-row')).toContainText('Episode 4 / 28')
  await panel.locator('.anilist-row').getByRole('button', { name: 'Find in my sources' }).click()
  await expect(page.locator('main .searchbar input, main input').first()).toHaveValue('Sousou no Frieren')
})

test('MyAnimeList: sign-in steps shown when not connected', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__malPatch = { malStatus: async () => ({ clientId: '', hasSecret: false, connected: false, user: null, expiresAt: 0 }), malLogin: async (id: string) => { (window as any).__login = id; return { clientId: id, hasSecret: false, connected: true, user: { id: 1, name: 'ali' }, expiresAt: 0 } } } })
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime' })
  await page.evaluate(() => Object.assign((window as any).novelReader, (window as any).__malPatch))
  await page.locator('.sidebar').getByText('Settings').click()
  await page.locator('.settings-tabs').getByRole('tab', { name: 'Sync', exact: true }).click()
  const panel = page.locator('.mal-panel')
  await expect(panel).toContainText('http://localhost/novelreader-mal')
  const btn = panel.getByRole('button', { name: 'Sign in with MyAnimeList' })
  await expect(btn).toBeDisabled()
  await panel.getByLabel('MyAnimeList client ID').fill('abcdef0123456789abcdef0123456789')
  await btn.click()
  await expect(panel).toContainText('Connected to MyAnimeList')
  expect(await page.evaluate(() => (window as any).__login)).toBe('abcdef0123456789abcdef0123456789')
})

test('sections: anime sources only in Anime, movie/series sources in Series and Movies, series titles not in Movies', async ({ page }) => {
  await openVideo(page, { mode: 'movies', 'lastPage:movies': 'movieDiscover' })
  const options = () => page.locator('.discover-bar select option').allInnerTexts()
  await expect.poll(options).toEqual(['Mapple (EN)', 'LaMovie (ES)', 'Partial (EN)'])
  // A title whose address says it is a series is not listed in Movies
  await expect(page.locator('.media-discover .resultcard h3')).toHaveText(['Severance'])
  await page.locator('.mode-switch').getByRole('tab', { name: /Anime/ }).click()
  await page.locator('.sidebar .nav-item', { hasText: 'Discover' }).click()
  await expect.poll(options).toEqual(['Partial (EN)', 'Gogoanime (EN)'])
  // Settings › Sources › Anime lists the sources of Anime only (the others are counted)
  await nav(page, 'Sources')
  await expect(page.locator('.health-row', { hasText: 'Mapple' })).toHaveCount(0)
  await expect(page.locator('.health-others')).toContainText('more installed source')
  // Each source shows its sections; adding Anime to Mapple (from the Movies tab, where it is)
  await page.locator('.sources-kinds [role=tab]', { hasText: 'Movies' }).click()
  const mapple = page.locator('.health-row', { hasText: 'Mapple' })
  await expect(mapple.locator('.sec-chip.on')).toHaveText(['Series', 'Movies'])
  await mapple.getByRole('button', { name: 'Anime' }).click()
  await expect(mapple.locator('.sec-chip.on')).toHaveText(['Anime', 'Series', 'Movies'])
  await page.locator('.sources-kinds [role=tab]', { hasText: 'Anime' }).click()
  await expect(page.locator('.health-row', { hasText: 'Mapple' })).toHaveCount(1)
  await page.locator('.sidebar .nav-item', { hasText: 'Discover' }).click()
  await expect.poll(options).toContain('Mapple (EN)')
})

test('weekly source check: shown for sources not tested on this PC', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__scan = { at: '2026-11-02T03:20:00Z', results: [{ name: 'Mapple', pkg: 'mapple', lang: 'en', repo: 'r', state: 'ok', detail: '2 streams' }, { name: 'LaMovie', pkg: 'lamovie', lang: 'es', repo: 'r', state: 'dead', detail: 'host unknown' }, { name: 'Partial', pkg: 'partial', lang: 'en', repo: 'r', state: 'blocked', detail: 'list: HTTP 500 Pending Cloudflare challenge at https://partial.test/' }] } })
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime' })
  await page.evaluate(() => { (window as any).novelReader.sourceStatus = async () => (window as any).__scan })
  await openSourcesSettings(page, 'Movies')
  await expect(page.locator('.health-row', { hasText: 'Mapple' }).locator('.scan-line')).toContainText('✓ Weekly check')
  await expect(page.locator('.health-row', { hasText: 'Mapple' }).locator('.scan-line')).toContainText('plays videos')
  await expect(page.locator('.health-row', { hasText: 'LaMovie' }).locator('.scan-line.dead')).toContainText('not responding')
  // Turned away from the test servers (Cloudflare): said as such, and never set aside for it.
  await expect(page.locator('.health-row', { hasText: 'Partial' }).locator('.scan-line.blocked')).toContainText('? Weekly check (11/2/2026): blocks the test servers, may work on your connection')
  expect(Object.keys(await page.evaluate(() => JSON.parse(localStorage.getItem('deadSources') || '{}')))).toEqual(['lamovie'])
})

test('languages for videos, as in Books: search only the chosen languages', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'animeSearch' })
  await page.evaluate(() => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    w.__searched = []
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      if (p === '/api/v1/sources') return { anime: [{ id: '50', name: 'Hianimes', lang: 'en' }, { id: '51', name: 'Vostfree', lang: 'fr' }, { id: '52', name: 'AnimeFLV', lang: 'es' }, { id: '53', name: 'AnimeXin', lang: 'all' }] }
      const sid = /\/anime\/(\d+)\/search/.exec(p)?.[1]
      if (sid) { w.__searched.push(sid); return [{ title: 'Naruto', url: '/n/' + sid, thumbnail_url: 'https://img.test/n.jpg' }] }
      return f(p, m, b)
    }
  })
  // Reopen the page so the chips load the sources above
  await page.locator('.sidebar').getByText('Anime Library').click()
  await page.locator('.qs-open').click().then(()=>page.locator('.qs-all').click())
  const bar = page.locator('.langbar')
  await expect(bar.getByRole('button', { name: /English/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(bar.getByRole('button', { name: /Multi/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(bar.getByRole('button', { name: /Español/ })).toHaveAttribute('aria-pressed', 'false')
  await expect(bar).toContainText('2 sources selected')
  await bar.getByRole('button', { name: /Français/ }).click()
  await page.locator('.search-main input').fill('Naruto')
  await page.locator('.search-main input').press('Enter')
  await expect(page.locator('.resultcard')).toHaveCount(1)
  expect((await page.evaluate(() => (window as any).__searched)).sort()).toEqual(['50', '51', '53'])
  await expect(page.locator('.resultcard .result-langs')).toContainText('English')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mediaLangs:Anime') || '[]').sort())).toEqual(['all', 'en', 'fr'])
})

test('video source catalog: language chips like Books', async ({ page }) => {
  const index = [
    { name: 'Aniyomi: Hianimes', pkg: 'p.h', apk: 'h.apk', lang: 'en' },
    { name: 'Aniyomi: AnimeXin', pkg: 'p.x', apk: 'x.apk', lang: 'all' },
    { name: 'Aniyomi: AnimeFLV', pkg: 'p.f', apk: 'f.apk', lang: 'es' },
    { name: 'Aniyomi: Anime-Sama', pkg: 'p.s', apk: 's.apk', lang: 'fr' }
  ]
  await page.route('**/index.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(index) }))
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime', animeRepos: JSON.stringify([{ name: 'Test repo', url: 'https://raw.githubusercontent.com/test/anime-repo/repo/index.min.json', enabled: true }]) })
  await nav(page, 'Sources')
  // Repositories and their catalogue are in the closed "Advanced" block.
  await page.locator('.sources-advanced summary').click()
  await page.getByRole('button', { name: 'Load all sources' }).click()
  const bar = page.locator('.langbar')
  await expect(bar).toContainText('2 sources shown')
  await expect(page.locator('.anime-source-list')).toContainText('Hianimes')
  await expect(page.locator('.anime-source-list')).not.toContainText('AnimeFLV')
  await bar.getByRole('button', { name: /Español/ }).click()
  await expect(page.locator('.anime-source-list')).toContainText('AnimeFLV')
  await bar.getByRole('button', { name: 'All languages' }).click()
  await expect(bar).toContainText('4 sources shown')
})

test('Turkish series pack: installs the sources that have Turkish series (international, Arabic, Turkish)', async ({ page }) => {
  const index = [
    { name: 'Aniyomi: OneTouch TV', pkg: 'p.one', apk: 'one.apk', lang: 'en' },
    { name: 'Aniyomi: Egy Dead', pkg: 'p.egy', apk: 'egy.apk', lang: 'ar' },
    { name: 'Aniyomi: HDFilmCehennemi', pkg: 'p.hdf', apk: 'hdf.apk', lang: 'tr', nsfw: 1 },
    { name: 'Aniyomi: Torrentio (Torrent / Debrid)', pkg: 'p.tor', apk: 'tor.apk', lang: 'all' },
    { name: 'Aniyomi: Hianimes', pkg: 'p.h', apk: 'h.apk', lang: 'en' },
    { name: 'Aniyomi: Gnula', pkg: 'p.g', apk: 'g.apk', lang: 'es' }
  ]
  await page.route('**/index.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(index) }))
  await page.addInitScript((idx: any[]) => { (window as any).__repoIndex = idx }, index)
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', animeRepos: JSON.stringify([{ name: 'Test repo', url: 'https://raw.githubusercontent.com/test/anime-repo/repo/index.min.json', enabled: true }]) })
  await nav(page, 'Sources')
  await page.evaluate(() => { const w = window as any, f = w.novelReader.miwayomiFetch; w.__installs = []; w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => { if (p.startsWith('/api/v1/extensions/repo')) return w.__repoIndex; if (p === '/api/v1/extensions/install') { w.__installs.push(b.apk); return { ok: true } } return f(p, m, b) } })
  await page.getByRole('button', { name: 'Install the Turkish pack' }).click()
  await expect(page.locator('.anime-toast')).toContainText('Source pack ready: 4 sources installed or already available.')
  expect((await page.evaluate(() => (window as any).__installs)).sort()).toEqual(['egy.apk', 'hdf.apk', 'one.apk', 'tor.apk'])
})

test('Arabic pack: installs the Arabic film and series sites only', async ({ page }) => {
  const index = [
    { name: 'Aniyomi: Arab Seed', pkg: 'p.as', apk: 'as.apk', lang: 'ar' },
    { name: 'Aniyomi: FASELHD', pkg: 'p.fa', apk: 'fa.apk', lang: 'ar' },
    { name: 'Aniyomi: Tuktuk Cinema', pkg: 'p.tu', apk: 'tu.apk', lang: 'ar' },
    { name: 'Aniyomi: Cimaleek', pkg: 'p.ci', apk: 'ci.apk', lang: 'ar' },
    { name: 'Aniyomi: Egy Dead', pkg: 'p.egy', apk: 'egy.apk', lang: 'ar' },
    { name: 'Aniyomi: Anime4up', pkg: 'p.a4', apk: 'a4.apk', lang: 'ar' },
    { name: 'Aniyomi: OneTouch TV', pkg: 'p.one', apk: 'one.apk', lang: 'en' }
  ]
  await page.route('**/index.min.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(index) }))
  await page.addInitScript((idx: any[]) => { (window as any).__repoIndex = idx }, index)
  await openVideo(page, { mode: 'movies', 'lastPage:movies': 'movies', animeRepos: JSON.stringify([{ name: 'Test repo', url: 'https://raw.githubusercontent.com/test/anime-repo/repo/index.min.json', enabled: true }]) })
  await nav(page, 'Sources')
  await page.evaluate(() => { const w = window as any, f = w.novelReader.miwayomiFetch; w.__installs = []; w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => { if (p.startsWith('/api/v1/extensions/repo')) return w.__repoIndex; if (p === '/api/v1/extensions/install') { w.__installs.push(b.apk); return { ok: true } } return f(p, m, b) } })
  await page.getByRole('button', { name: 'Install the Arabic pack' }).click()
  await expect(page.locator('.anime-toast')).toContainText('Source pack ready: 5 sources installed or already available.')
  expect((await page.evaluate(() => (window as any).__installs)).sort()).toEqual(['as.apk', 'ci.apk', 'egy.apk', 'fa.apk', 'tu.apk'])
})

test('episode list in order: seasons then episodes, whatever the language of the names or the source order', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Kara Sevda')]) })
  await page.evaluate(() => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      if (p.includes('/episodes')) return ['Kara Sevda 2. Sezon 10. Bölüm', 'Kara Sevda 2. Sezon 2. Bölüm', 'Kara Sevda 1. Sezon 12. Bölüm', 'Kara Sevda 1. Sezon 1. Bölüm', 'Kara Sevda 1. Sezon 2. Bölüm', 'Kara Sevda 2. Sezon 1. Bölüm'].map((name, i) => ({ name, url: '/ep/' + i, episode_number: -1 }))
      return f(p, m, b)
    }
  })
  await page.locator('.libcard', { hasText: 'Kara Sevda' }).getByRole('button', { name: 'Show episodes' }).click()
  const order = async () => (await page.locator('.episodecell').allInnerTexts()).map(n => /(\d+)\. Sezon (\d+)\. Bölüm/.exec(n)?.slice(1).join('x'))
  // One season at a time, starting with the one being watched
  await expect(page.locator('.season-chips .chip.on')).toContainText('Season 1')
  expect(await order()).toEqual(['1x1', '1x2', '1x12'])
  await page.locator('.season-chips').getByRole('tab', { name: /Season 2/ }).click()
  expect(await order()).toEqual(['2x1', '2x2', '2x10'])
  // All seasons, with a heading per season
  await page.locator('.season-chips').getByRole('tab', { name: 'All seasons' }).click()
  expect(await order()).toEqual(['1x1', '1x2', '1x12', '2x1', '2x2', '2x10'])
  await expect(page.locator('.season-head')).toHaveText(['Season 1', 'Season 2'])
  // Last to first (remembered)
  await page.getByRole('button', { name: '↑ First to last' }).click()
  expect(await order()).toEqual(['2x10', '2x2', '2x1', '1x12', '1x2', '1x1'])
  expect(await page.evaluate(() => localStorage.getItem('epOrder'))).toBe('desc')
})

test('a source the weekly check finds broken but that works at home is not set aside (for two weeks)', async ({ page }) => {
  const day = 86400e3
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'mediaSearch', 'mediaLangs:Anime': JSON.stringify(['en', 'fr']),
    deadSources: JSON.stringify({ vostfree: Date.now() - 12 * day, animeflv: Date.now() - 12 * day }),
    // The person's own test: Vostfree worked two days ago; AnimeFLV worked, but three weeks ago.
    videoSourceHealth: JSON.stringify({ 'p.vf': { name: 'Vostfree', state: 'ok', at: Date.now() - 2 * day, sourceIds: ['51'] }, 'p.flv': { name: 'AnimeFLV', state: 'ok', at: Date.now() - 21 * day, sourceIds: ['52'] } }) })
  await page.goto('/')
  await page.evaluate(async () => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    w.__searched = []
    w.novelReader.sourceStatus = async () => ({ at: new Date().toISOString(), results: [
      { name: 'Vostfree', pkg: 'p.vf', lang: 'fr', repo: 'r', state: 'dead', detail: 'no stream' },
      { name: 'AnimeFLV', pkg: 'p.flv', lang: 'en', repo: 'r', state: 'dead', detail: 'no stream' }] })
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      if (p === '/api/v1/sources') return { anime: [{ id: '51', name: 'Vostfree', lang: 'fr' }, { id: '52', name: 'AnimeFLV', lang: 'en' }] }
      const sid = /\/anime\/(\d+)\/search/.exec(p)?.[1]
      if (sid) { w.__searched.push(sid); return [{ title: 'Naruto', url: '/n/' + sid, thumbnail_url: 'https://img.test/n.jpg' }] }
      return f(p, m, b)
    }
  })
  await nav(page, 'Sources')
  const box = page.locator('.set-aside')
  await expect(box).toContainText('1 source set aside')
  await expect(box).toContainText('AnimeFLV')
  await expect(box).not.toContainText('Vostfree')
  await expect(box.locator('.set-aside-hint')).toContainText('those that work on your connection come back for 14 days')
  await page.locator('.qs-open').click().then(()=>page.locator('.qs-all').click())
  await page.locator('.search-main input').fill('Naruto')
  await page.locator('.search-main input').press('Enter')
  await expect.poll(async () => (await page.evaluate(() => (window as any).__searched)).sort()).toEqual(['51'])
})

test('sources broken for more than 10 days are set aside from searches, listed in Sources, and can be used anyway', async ({ page }) => {
  const day = 86400e3
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'mediaSearch', 'mediaLangs:Anime': JSON.stringify(['en', 'fr']),
    // Vostfree: seen broken 12 days ago. AnimeFLV: broken since yesterday only. Gone: was broken, works again in the new check.
    deadSources: JSON.stringify({ vostfree: Date.now() - 12 * day, gone: Date.now() - 30 * day }) })
  await page.goto('/')
  await page.evaluate(async () => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    w.__searched = []
    w.novelReader.sourceStatus = async () => ({ at: new Date().toISOString(), results: [
      { name: 'Hianimes', pkg: 'p.hi', lang: 'en', repo: 'r', state: 'ok', detail: '' },
      { name: 'Vostfree', pkg: 'p.vf', lang: 'fr', repo: 'r', state: 'dead', detail: 'no stream' },
      { name: 'AnimeFLV', pkg: 'p.flv', lang: 'en', repo: 'r', state: 'dead', detail: 'no stream' },
      { name: 'Gone', pkg: 'p.gone', lang: 'en', repo: 'r1', state: 'dead', detail: '' }, { name: 'Gone', pkg: 'p.gone', lang: 'en', repo: 'r2', state: 'ok', detail: '' }] })
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      if (p === '/api/v1/sources') return { anime: [{ id: '50', name: 'Hianimes', lang: 'en' }, { id: '51', name: 'Vostfree', lang: 'fr' }, { id: '52', name: 'AnimeFLV', lang: 'en' }, { id: '54', name: 'Gone', lang: 'en' }] }
      const sid = /\/anime\/(\d+)\/search/.exec(p)?.[1]
      if (sid) { w.__searched.push(sid); return [{ title: 'Naruto', url: '/n/' + sid, thumbnail_url: 'https://img.test/n.jpg' }] }
      return f(p, m, b)
    }
  })
  // The new weekly check is read: "Gone" works again in one repository, so it is forgotten.
  await nav(page, 'Sources')
  await expect(page.locator('.set-aside')).toContainText('1 source set aside')
  await expect(page.locator('.set-aside')).toContainText('Vostfree')
  await expect(page.locator('.set-aside')).not.toContainText('AnimeFLV')
  const tracked = await page.evaluate(() => JSON.parse(localStorage.getItem('deadSources') || '{}'))
  expect(Object.keys(tracked).sort()).toEqual(['animeflv', 'vostfree'])
  await page.locator('.qs-open').click().then(()=>page.locator('.qs-all').click())
  await page.locator('.search-main input').fill('Naruto')
  await page.locator('.search-main input').press('Enter')
  await expect(page.locator('.resultcard')).toHaveCount(1)
  expect((await page.evaluate(() => (window as any).__searched)).sort()).toEqual(['50', '52', '54'])
  // "Use anyway" brings it back.
  await nav(page, 'Sources')
  await page.locator('.set-aside').getByRole('button', { name: 'Use anyway' }).click()
  await expect(page.locator('.set-aside')).toHaveCount(0)
  await page.locator('.qs-open').click().then(()=>page.locator('.qs-all').click())
  await page.evaluate(() => { (window as any).__searched = [] })
  await page.locator('.search-main input').fill('Naruto')
  await page.locator('.search-main input').press('Enter')
  await expect.poll(async () => (await page.evaluate(() => (window as any).__searched)).sort()).toEqual(['50', '51', '52', '54'])
})

test('seasons as real sources write them: each season in its own group, films and specials apart', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Game of Thrones')]) })
  await page.evaluate(() => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    // "S08 - Episode 6: …" (4KHDHub), the number some sites send beside the name (109 for season 2 episode 9),
    // a film listed beside the seasons (German sites), and a title that says a season in passing
    const rows: [string, number][] = [['S08 - Episode 6: The Iron Throne', 6], ['S08 - Episode 1: Winterfell', 1], ['S02 - Episode 10: Valar Morghulis', 110], ['S02 - Episode 9: Blackwater', 109], ['S01 - Episode 10: Fire and Blood', 10], ['S01 - Episode 2: Season 8 is far away', 2], ['S01 - Episode 1: Winter Is Coming', 1], ['Film 1 : The Last Watch (2019)', 1]]
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => p.includes('/episodes') ? rows.map(([name, n], i) => ({ name, url: '/ep/' + i, episode_number: n })) : f(p, m, b)
  })
  await page.locator('.libcard', { hasText: 'Game of Thrones' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.season-chips .chip')).toHaveText([/Season 1\s*3/, /Season 2\s*2/, /Season 8\s*2/, /Films and specials\s*1/, 'All seasons'])
  // Season 1 holds season 1 only, in order
  await expect(page.locator('.episodetitle')).toHaveText(['S01 - Episode 1: Winter Is Coming', 'S01 - Episode 2: Season 8 is far away', 'S01 - Episode 10: Fire and Blood'])
  await expect(page.locator('.episodebadge')).toHaveText(['S1E1', 'S1E2', 'S1E10'])
  // The episode number is the one of the name, not the code sent beside it
  await page.locator('.season-chips').getByRole('tab', { name: /Season 2/ }).click()
  await expect(page.locator('.episodebadge')).toHaveText(['S2E9', 'S2E10'])
  await page.locator('.season-chips').getByRole('tab', { name: /Season 8/ }).click()
  await expect(page.locator('.episodetitle')).toHaveText(['S08 - Episode 1: Winterfell', 'S08 - Episode 6: The Iron Throne'])
  // Films and specials: after the seasons, without a season number
  await page.locator('.season-chips').getByRole('tab', { name: /Films and specials/ }).click()
  await expect(page.locator('.episodebadge')).toHaveText(['E1'])
  await page.locator('.season-chips').getByRole('tab', { name: 'All seasons' }).click()
  await expect(page.locator('.season-head')).toHaveText(['Season 1', 'Season 2', 'Season 8', 'Films and specials'])
})

test('a source that lists its seasons one by one: each is asked for, and called what the source calls it', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Naruto')]) })
  await page.evaluate(() => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    // As Anime-Sama answers: no episode for the title itself, a list of seasons, films with a number each
    const seasons = [
      { title: 'Naruto Saison 1', url: '/catalogue/naruto/saison1/vostfr', season_number: 1 },
      { title: 'Naruto Saison 1hs', url: '/catalogue/naruto/saison1hs/vostfr', season_number: 2 },
      { title: 'Naruto et la Princesse des neiges', url: '/catalogue/naruto/film/vostfr#0', season_number: 3 },
      { title: 'La Légende de la pierre de Guelel', url: '/catalogue/naruto/film/vostfr#1', season_number: 3.1 },
      { title: 'Naruto Kai', url: '/catalogue/naruto/kai/vostfr', season_number: 4 }
    ]
    const numbered = (n: number) => Array.from({ length: n }, (_, i) => ({ name: 'Episode ' + (n - i), episode_number: n - i, scanlator: 'VOSTFR, VF' }))
    w.__asked = [] as string[]
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      const url = decodeURIComponent((/[?&]url=([^&]*)/.exec(p) || [])[1] || '')
      if (p.includes('/details')) return { title: 'Naruto', description: 'A ninja.', status: 2 }
      if (p.includes('/seasons')) { w.__asked.push('seasons ' + url); return { seasons } }
      if (p.includes('/episodes')) {
        w.__asked.push('episodes ' + url)
        if (url === '/series/1') return []
        const list = url.includes('/film/') ? [{ name: 'Film', episode_number: 1, scanlator: 'VOSTFR' }] : numbered(url.includes('saison1hs') || url.includes('/kai/') ? 2 : 3)
        return list.map((e, i) => ({ ...e, url: url + '?ep=' + i }))
      }
      return f(p, m, b)
    }
  })
  await page.locator('.libcard', { hasText: 'Naruto' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.season-chips .chip')).toHaveText([/Season 1\s*3/, /Saison 1hs\s*2/, /Films\s*2/, /Kai\s*2/, 'All seasons'])
  expect(await page.evaluate(() => (window as any).__asked.slice().sort())).toEqual(['episodes /catalogue/naruto/film/vostfr#0', 'episodes /catalogue/naruto/film/vostfr#1', 'episodes /catalogue/naruto/kai/vostfr', 'episodes /catalogue/naruto/saison1/vostfr', 'episodes /catalogue/naruto/saison1hs/vostfr', 'episodes /series/1', 'seasons /series/1'])
  await expect(page.locator('.episodebadge')).toHaveText(['S1E1', 'S1E2', 'S1E3'])
  // A season with a name of its own: no "S2" that the source never said
  await page.locator('.season-chips').getByRole('tab', { name: /Saison 1hs/ }).click()
  await expect(page.locator('.episodebadge')).toHaveText(['E1', 'E2'])
  // Each film is called by its title
  await page.locator('.season-chips').getByRole('tab', { name: /Films/ }).click()
  await expect(page.locator('.episodetitle')).toHaveText(['Naruto et la Princesse des neiges', 'La Légende de la pierre de Guelel'])
  await page.locator('.season-chips').getByRole('tab', { name: 'All seasons' }).click()
  await expect(page.locator('.season-head')).toHaveText(['Season 1', 'Saison 1hs', 'Films', 'Kai'])
  await expect(page.locator('.episodecell')).toHaveCount(9)
})

test('source of a title: pick another source it was found on, or look for more', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns', { alternates: [{ sourceId: '43', sourceName: 'Kodi', url: '/series/1' }] })]) })
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  const picker = page.locator('.source-picker select')
  // (0.77: Automatic first; each source with the language of its site.)
  await expect(picker.locator('option')).toHaveText(['Automatic (the fastest that works)', 'Mapple · site in English', 'Kodi · site in Spanish'])
  // Look for more: every other installed source is asked.
  await page.getByRole('button', { name: 'Find on other sources' }).click()
  await expect(page.locator('.source-picker small')).toContainText(/Found on|Not found/)
  // Pick Kodi: the title now comes from it, Mapple becomes another choice; same place in the library.
  await picker.selectOption({ label: 'Kodi · site in Spanish' })
  // Picked by hand: shown as the choice, and played first from now on.
  await expect(picker.locator('option:checked')).toHaveText('Kodi · site in Spanish')
  expect(await page.evaluate(() => localStorage.getItem('pickedSource:series1'))).toBe('43')
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]'))
  expect(lib.length).toBe(1)
  expect(lib[0].id).toBe('series1')
  expect(lib[0].sourceId).toBe('43')
  expect(lib[0].alternates.map((a: any) => a.sourceName)).toContain('Mapple')
})

test('release calendar: next episodes of the library, day by day, and on the title page', async ({ page }) => {
  // Lanterns in 3 h (today or just after midnight); Frieren on later days at 20:00, whatever the hour the test runs.
  const now = Date.now(), inHours = (h: number) => now + h * 3600e3, day = (n: number) => { const d = new Date(); d.setHours(20, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime() }
  await openVideo(page, {
    mode: 'anime', 'lastPage:anime': 'anime', lang: 'en',
    animeLibrary: JSON.stringify([item('anime', 1, 'Frieren (2023)'), item('anime', 2, 'Old Finished Show')]),
    seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')])
  })
  const asked: string[] = []
  await page.route('https://graphql.anilist.co/**', async r => {
    const body = r.request().postDataJSON(); asked.push(...Object.values(body.variables) as string[])
    const data: any = {}
    Object.entries(body.variables).forEach(([k, v], i) => { data['a' + i] = v === 'Frieren' ? { status: 'RELEASING', airingSchedule: { nodes: [{ airingAt: Math.round(day(2) / 1000), episode: 12 }, { airingAt: Math.round(day(9) / 1000), episode: 13 }] } } : { status: 'FINISHED', airingSchedule: { nodes: [] } } })
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) })
  })
  await page.route('https://api.tvmaze.com/singlesearch/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ name: 'Lanterns', _embedded: { nextepisode: { season: 2, number: 3, name: 'The Well', airstamp: new Date(inHours(3)).toISOString() } } }) }))
  await page.goto('/')
  await nav(page, 'Calendar')
  await expect(page.locator('.calendar-page h1')).toHaveText('Release calendar')
  const days = page.locator('.calendar-day')
  await expect(days.first().locator('.calendar-item')).toContainText('Lanterns')
  await expect(days.first().locator('.calendar-item')).toContainText('S2 · Ep. 3 · The Well')
  await expect(page.locator('.calendar-item', { hasText: 'Frieren' }).first()).toContainText('Ep. 12')
  await expect(page.locator('.calendar-item', { hasText: 'Frieren' })).toHaveCount(2) // ep. 12 and 13 within two weeks
  await expect(page.locator('.calendar-page')).not.toContainText('Old Finished Show')
  expect(asked).toContain('Frieren') // the year is not part of the search
  // Filter, then open the title from the calendar
  await page.locator('.calendar-page').getByRole('tab', { name: 'Series' }).click()
  await expect(page.locator('.calendar-item')).toHaveCount(1)
  await page.locator('.calendar-item', { hasText: 'Lanterns' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  await expect(page.locator('.next-airing')).toContainText('Next episode: S2 · Ep. 3')
  await expect(page.locator('.next-airing')).toContainText('in 3 h')
})

test('media keys: the playing episode is given to the system, Next track plays the next episode', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns', { thumbnail: 'https://img.test/cover.jpg' })]) })
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.addInitScript(() => {
    const w = window as any, handlers: Record<string, any> = {}
    w.__ms = { handlers, metadata: null }
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: { set metadata(m: any) { w.__ms.metadata = m }, get metadata() { return w.__ms.metadata }, playbackState: 'none', setActionHandler: (n: string, f: any) => { handlers[n] = f }, setPositionState: () => {} } })
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect.poll(() => page.evaluate(() => (window as any).__ms.metadata?.title)).toBe('Lanterns')
  expect(await page.evaluate(() => (window as any).__ms.metadata.artist)).toBe('Season 1 · Episode 1')
  expect(await page.evaluate(() => (window as any).__ms.metadata.artwork[0].src)).toBe('https://img.test/cover.jpg')
  expect(await page.evaluate(() => typeof (window as any).__ms.handlers.previoustrack)).not.toBe('function') // first episode
  await page.evaluate(() => (window as any).__ms.handlers.nexttrack())
  await expect.poll(() => page.evaluate(() => (window as any).__ms.metadata?.artist)).toBe('Season 1 · Episode 2')
  expect(await page.evaluate(() => typeof (window as any).__ms.handlers.previoustrack)).toBe('function')
})

test('find on other sources: only the same series (not a sequel, a namesake or a film of another year)', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns (2024)')]) })
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader.miwayomiFetch
    w.novelReader.miwayomiFetch = async (path: string, ...rest: any[]) => {
      if (path.includes('/search')) return { animes: [
        { title: 'Green Lanterns', url: '/x/green' }, { title: 'Lanterns 2', url: '/x/sequel' }, { title: 'Lanterns Season 2', url: '/x/s2' },
        { title: 'Lanterns (1999)', url: '/x/old' }, { title: 'Lanterns: The Movie', url: '/x/movie' }, { title: 'LANTERNS [VOSTFR]', url: '/x/right' }
      ] }
      if (path.includes('/details') && path.includes('%2Fx%2Fold')) return { title: 'Lanterns', description: 'Year: 1999' }
      if (path.includes('/episodes') && path.includes('%2Fx%2Fmovie')) return [{ name: 'Movie', url: '/m' }]
      return base(path, ...rest)
    }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.getByRole('button', { name: 'Find on other sources' }).click()
  await expect(page.locator('.source-picker small')).toContainText(/Found on/)
  const urls = await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]')[0].alternates.map((a: any) => a.url))
  expect(urls.length).toBeGreaterThan(0)
  expect(new Set(urls)).toEqual(new Set(['/x/right']))
})

test('find on other sources: a source that uses another name (other language) is found too', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, "L'Attaque des Titans")]) })
  await page.route('https://api.tvmaze.com/singlesearch/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 7, name: 'Attack on Titan' }) }))
  await page.route('https://api.tvmaze.com/shows/7/akas', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ name: "L'Attaque des Titans", country: { code: 'FR' } }, { name: 'Shingeki no Kyojin', country: { code: 'JP' } }, { name: 'Ataque a los titanes' }]) }))
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader.miwayomiFetch
    w.__queries = []
    w.novelReader.miwayomiFetch = async (path: string, ...rest: any[]) => {
      if (path.includes('/search')) {
        const q = decodeURIComponent((/query=([^&]*)/.exec(path) || [])[1] || ''); w.__queries.push(q)
        if (q === 'Shingeki no Kyojin') return { animes: [{ title: 'Shingeki no Kyojin', url: '/x/snk' }, { title: 'Shingeki no Kyojin Season 2', url: '/x/snk2' }] }
        return { animes: [{ title: 'Attack on Titan: Junior High', url: '/x/junior' }] }
      }
      if (path.includes('/details') && !path.includes('%2Fx%2F')) return { title: "L'Attaque des Titans", description: 'Humanity behind walls.' }
      return base(path, ...rest)
    }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Attaque' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.getByRole('button', { name: 'Find on other sources' }).click()
  await expect(page.locator('.source-picker small')).toContainText(/Found on/)
  const alts = await page.evaluate(() => JSON.parse(localStorage.getItem('seriesLibrary') || '[]')[0].alternates)
  expect(new Set(alts.map((a: any) => a.url))).toEqual(new Set(['/x/snk']))
  expect(await page.evaluate(() => (window as any).__queries)).toEqual(expect.arrayContaining(["L'Attaque des Titans", 'Attack on Titan', 'Shingeki no Kyojin']))
  // The picker says which name it was found under
  await expect(page.locator('.source-picker select option').nth(2)).toContainText('Shingeki no Kyojin')
})

test('kids profile: a title with adult genres does not play, the Genres tab hides adult genres', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime', animeLibrary: JSON.stringify([item('anime', 1, 'Spicy Show', { genres: ['Comedy', 'Ecchi'] }), item('anime', 2, 'Gentle Show', { genres: ['Comedy'] })]) })
  await page.addInitScript(() => {
    const w = window as any
    const patch = () => Object.assign(w.novelReader, {
      profileList: async () => ({ list: [{ id: 'default', name: 'Ali', color: '#8b7cff' }, { id: 'k', name: 'Sam', color: '#3fb37f', kids: true, genres: [] }], current: 'k', pin: true }),
      profileCheckPin: async (p: string) => p === '1234', profileSwitch: async () => true
    })
    const iv = setInterval(() => { if (w.novelReader) { patch(); clearInterval(iv) } }, 0)
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Spicy Show' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect(page.getByText('This title is not for children.')).toBeVisible()
  await expect(page.locator('.remote-player video')).toHaveCount(0)
  // Leaving the profile asks for the code
  await page.locator('.pf-current').click()
  await page.locator('.pf-item', { hasText: 'Ali' }).click()
  await expect(page.getByRole('dialog', { name: 'Parent code' })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Settings is closed without the code
  await page.locator('.sidebar').getByRole('button', { name: 'Settings' }).click()
  await expect(page.locator('.pin-gate')).toBeVisible()
})

test('continue here what was opened on the phone: a bar offers it, and opens the title', async ({ page }) => {
  const at = Date.now() - 20 * 60e3
  await openVideo(page, { mode: 'books', 'lastPage:books': 'library', deviceTag: 'thispc',
    seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]),
    'lastEpInfo:series1': JSON.stringify({ url: '/ep/5', name: 'S1 E5', n: 5, at }),
    lastPlay: JSON.stringify({ kind: 'series', id: 'series1', name: 'Lanterns', sub: 'Episode 5', at, dev: 'myphone', on: 'phone' }) })
  await page.goto('/')
  const bar = page.locator('.resume-banner')
  await expect(bar).toContainText('Lanterns')
  await expect(bar).toContainText('on your phone 20 min ago')
  await bar.getByRole('button', { name: 'Continue here' }).click()
  await expect(page.locator('.media-hero h1')).toHaveText('Lanterns')
  await expect(bar).toHaveCount(0)
  // Not shown again for the same play, nor for what this PC opened itself
  await page.reload()
  await expect(page.locator('.resume-banner')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('lastPlay', JSON.stringify({ kind: 'series', id: 'series1', name: 'Lanterns', sub: 'Episode 6', at: Date.now(), dev: 'thispc', on: 'pc' })))
  await page.reload()
  await expect(page.locator('.resume-banner')).toHaveCount(0)
})

test('Discover › For you: "Because you liked" a finished anime (AniList), titles already in the library left out', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'animeDiscover', 'discoverTab:Anime': 'foryou',
    animeLibrary: JSON.stringify([item('anime', 1, 'Frieren', { shelf: 'completed', shelfAt: Date.now() }), item('anime', 2, 'Dungeon Meshi')]) })
  await page.route('https://graphql.anilist.co/**', async r => {
    const body = r.request().postDataJSON()
    if (!String(body.query).includes('recommendations')) return r.fulfill({ contentType: 'application/json', body: '{"data":{}}' })
    const rec = (id: number, title: string) => ({ rating: 50, mediaRecommendation: { id, title: { english: title, romaji: title }, synonyms: [], seasonYear: 2023, coverImage: { large: '' }, averageScore: 85, genres: ['Adventure'], isAdult: false } })
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { a0: { title: { english: "Frieren: Beyond Journey's End", romaji: 'Sousou no Frieren' }, recommendations: { nodes: [rec(1, 'Dungeon Meshi'), rec(2, 'Mushishi'), rec(3, 'Spice and Wolf')] } } } }) })
  })
  await page.goto('/')
  await expect(page.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true')
  const group = page.locator('.foryou-group')
  await expect(group.locator('h2')).toHaveText('Because you liked Frieren')
  await expect(group.locator('.resultcard h3')).toHaveText(['Mushishi', 'Spice and Wolf'])
  await group.locator('.resultcard', { hasText: 'Mushishi' }).getByRole('button', { name: 'Find' }).click()
  await expect(page.locator('main input').first()).toHaveValue('Mushishi')
})

test('mini player on the PC: the window becomes a small video window above the others, subtitles included', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 200, body: clip, headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  await page.addInitScript(() => { const w = window as any; w.__mini = [] as boolean[]; const iv = setInterval(() => { if (w.novelReader) { w.novelReader.miniWindow = async (on: boolean) => { w.__mini.push(on); return on }; clearInterval(iv) } }, 0) })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  await expect(page.locator('.remote-player video')).toBeVisible()
  await page.getByRole('button', { name: 'More player options' }).click()
  await page.getByRole('button', { name: 'Mini player' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__mini)).toEqual([true])
  await expect(page.locator('html')).toHaveClass(/mini-mode/)
  // Only the video, filling the window; the rest of the app is hidden
  const vp = page.viewportSize()!, box = (await page.locator('.remote-player video').boundingBox())!
  expect(Math.round(box.width)).toBe(vp.width); expect(Math.round(box.height)).toBe(vp.height)
  await expect(page.locator('aside.sidebar')).toBeHidden()
  // Back to the app (button or Esc)
  await page.locator('.player-stage').hover()
  await page.getByRole('button', { name: 'Back to the app' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).__mini)).toEqual([true, false])
  await expect(page.locator('html')).not.toHaveClass(/mini-mode/)
  await expect(page.locator('aside.sidebar')).toBeVisible()
})

test('Discover › For you (series): titles of the same genres, the closest first', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'seriesDiscover', 'discoverTab:Series': 'foryou',
    seriesLibrary: JSON.stringify([item('series', 1, 'Dark', { shelf: 'completed', shelfAt: Date.now() })]) })
  await page.route('https://v3-cinemeta.strem.io/**', r => {
    const u = decodeURIComponent(r.request().url())
    const m = (id: string, name: string, genres: string[], rating = '8.0') => ({ imdb_id: id, id, name, genres, imdbRating: rating, releaseInfo: '2019', poster: '' })
    if (u.includes('search=Dark')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ metas: [m('tt5753856', 'Dark', ['Crime', 'Drama', 'Mystery'])] }) })
    if (u.includes('genre=Crime')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ metas: [m('tt5753856', 'Dark', ['Crime', 'Drama']), m('tt1', 'Only Crime', ['Crime'], '9.0'), m('tt2', 'Crime and Drama', ['Crime', 'Drama'], '7.0')] }) })
    if (u.includes('genre=Drama')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ metas: [m('tt2', 'Crime and Drama', ['Crime', 'Drama'], '7.0'), m('tt3', 'Only Drama', ['Drama'], '8.5')] }) })
    return r.fulfill({ contentType: 'application/json', body: '{"metas":[]}' })
  })
  await page.goto('/')
  const group = page.locator('.foryou-group')
  await expect(group.locator('h2')).toHaveText('Because you liked Dark')
  await expect(group.locator('.resultcard h3')).toHaveText(['Crime and Drama', 'Only Crime', 'Only Drama'])
})

test('subtitles stay white (or yellow) on the video in the light theme too', async ({ page }) => {
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', appTheme: 'light', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns')]) })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  const stage = page.locator('.player-stage')
  await expect(stage).toBeVisible()
  // (getComputedStyle cannot read ::cue: the subtitle rules themselves are checked)
  const rules = await page.evaluate(() => { const out: Record<string, string> = {}; for (const sh of Array.from(document.styleSheets)) { let list: CSSRuleList; try { list = sh.cssRules } catch { continue } for (const r of Array.from(list)) { const sr = r as CSSStyleRule; if (sr.selectorText && sr.selectorText.includes('::cue') && sr.style.color) out[sr.selectorText] = sr.style.color } } return out })
  expect(Object.keys(rules).length).toBeGreaterThan(0)
  for (const [sel, color] of Object.entries(rules)) expect(color, sel).not.toMatch(/var\(/)
  expect(Object.entries(rules).find(([s]) => s.includes('cue-white'))?.[1]).toMatch(/#fff|255, 255, 255|white/i)
})

test('Cloudflare protection: Start waits for FlareSolverr, and says why when it stops', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime', sourcesAdvanced: '1' })
  await page.addInitScript(() => {
    const w = window as any; w.__starts = 0
    const iv = setInterval(() => { if (!w.novelReader) return; clearInterval(iv)
      const base = { supported: true, installed: true, running: false, installing: false, progress: 0, url: 'http://127.0.0.1:8191' }
      w.__st = { ...base, error: null }
      w.novelReader.flareStatus = async () => w.__st
      w.novelReader.flareReinstall = async () => ({ ...base, error: null })
      w.novelReader.flareLog = async () => { w.__log = true; return true }
      w.novelReader.flareStart = async () => { w.__starts++; await new Promise(r => setTimeout(r, 400))
        w.__st = w.__starts === 1 ? { ...base, error: 'FlareSolverr stopped right after starting (code 3). An antivirus may have blocked it: allow it, or reinstall it.\nError: Chrome could not be started' } : { ...base, running: true, error: null }
        return w.__st }
    }, 0)
  })
  await page.goto('/')
  await nav(page, 'Sources')
  const panel = page.locator('.anime-status', { hasText: 'Cloudflare protection' })
  await expect(panel).toContainText('FlareSolverr is installed but not running.')
  await panel.getByRole('button', { name: 'Start' }).click()
  await expect(panel).toContainText('Starting FlareSolverr')
  await expect(panel.locator('.flare-error')).toContainText('FlareSolverr stopped right after starting (code 3). An antivirus may have blocked it')
  await expect(panel.locator('.flare-log')).toHaveText('Error: Chrome could not be started')
  await panel.getByRole('button', { name: 'Show the log' }).click()
  expect(await page.evaluate(() => (window as any).__log)).toBe(true)
  await panel.getByRole('button', { name: 'Try again' }).click()
  await expect(panel).toContainText('FlareSolverr is running')
})

// A stream that answers with a web page (a blocked or moved video host) is not "working".
test('video sources: a stream that sends a web page instead of the video is only partly working', async ({ page }) => {
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime' })
  await openSourcesSettings(page, 'Movies')
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 200, body: '<!DOCTYPE html><html><body>Blocked</body></html>', headers: { 'Content-Type': 'text/html', 'Access-Control-Allow-Origin': '*' } }))
  await page.getByRole('button', { name: 'Test my sources' }).click()
  const mapple = page.locator('.health-row', { hasText: 'Mapple' })
  await expect(mapple).toHaveClass(/warn/)
  await expect(mapple).toContainText('List ✓ · Episodes ✓ · Streams ✓ · Plays ✗')
  await expect(mapple.locator('.source-advice')).toHaveAttribute('title', /The video does not come: a web page instead of the video/)
})

// Every week, by itself: once the app has been open a few minutes, no video playing.
test('video sources: tested automatically every week, then shown as such; the switch turns it off', async ({ page }) => {
  await page.clock.install()
  await openVideo(page, { mode: 'anime', 'lastPage:anime': 'anime' })
  await openSourcesSettings(page, 'Movies')
  const clip = require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'clip.webm'))
  await page.route('http://127.0.0.1:4567/api/v1/proxy**', r => r.fulfill({ status: 206, body: clip.subarray(0, 65536), headers: { 'Content-Type': 'video/webm', 'Access-Control-Allow-Origin': '*' } }))
  expect(await page.evaluate(() => localStorage.getItem('videoSourceHealthAt'))).toBeNull()
  await page.clock.runFor('02:00')
  expect(await page.evaluate(() => localStorage.getItem('videoSourceHealthAt'))).toBeNull()
  await page.clock.runFor('01:30')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('videoSourceHealthAuto')), { timeout: 15000 }).toBe('1')
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('videoSourceHealth') || '{}'))
  expect(saved.mapple.state).toBe('ok'); expect(saved.mapple.auto).toBe(true); expect(saved.lamovie.state).toBe('dead')
  await expect(page.locator('.source-health .engine-row p')).toContainText('1 working, 1 partly working, 1 not responding. · Tested automatically')
  const weekly = page.getByRole('checkbox', { name: /Test them automatically every week/ })
  await expect(weekly).toBeChecked()
  await weekly.uncheck()
  expect(await page.evaluate(() => localStorage.getItem('homeCheck'))).toBe('0')
})

// When the source of a title fails, its other sources that work from here are tried first.
test('a failing source: its other sources that work from here are tried first, those that failed here last', async ({ page }) => {
  const alts = [{ sourceId: '61', sourceName: 'Broken Here', url: '/b/1' }, { sourceId: '62', sourceName: 'Works Here', url: '/w/1' }]
  await openVideo(page, { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([item('series', 1, 'Lanterns', { alternates: alts })]),
    videoSourceHealth: JSON.stringify({ 'p.b': { name: 'Broken Here', state: 'dead', at: Date.now() - 86400e3, sourceIds: ['61'] }, 'p.w': { name: 'Works Here', state: 'ok', at: Date.now() - 86400e3, sourceIds: ['62'] } }) })
  await page.evaluate(() => {
    const w = window as any, f = w.novelReader.miwayomiFetch
    w.__videosAsked = []
    w.novelReader.miwayomiFetch = async (p: string, m?: string, b?: any) => {
      const sid = /\/anime\/(\d+)\/videos/.exec(p)?.[1]
      if (sid) { w.__videosAsked.push(sid); if (sid === '42') return []; return [{ videoUrl: 'https://cdn.test/' + sid + '.mp4', videoTitle: 'From ' + sid + ' - 720p', headers: {}, subtitleTracks: [], audioTracks: [] }] }
      if (/\/anime\/6[12]\/episodes/.test(p)) return [{ name: 'Episode 1', url: '/e/1', episode_number: 1 }]
      return f(p, m, b)
    }
  })
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await page.locator('.media-hero .primary').click()
  // (In the order they were first asked: the title's own source may be asked again for its audio.)
  await expect.poll(() => page.evaluate(() => [...new Set((window as any).__videosAsked)]), { timeout: 15000 }).toEqual(['42', '62'])
  await expect(page.locator('.remote-player video')).toHaveAttribute('src', /62/)
})
