// A title's page (0.75): the rating, year, length and cast from the catalogue, the trailer played
// in the app, and each episode with its summary and picture (translated on request).
import { test, expect, type Page } from '@playwright/test'
import { setup } from './helpers'

const SERIES = { id: 'series1', name: 'Lanterns', sourceId: '42', sourceName: 'Mapple', url: '/series/1', thumbnail: '', episodes: 3, addedAt: Date.now() }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const META = {
  meta: {
    name: 'Lanterns', imdbRating: '8.4', year: '2024–', runtime: '52 min', cast: ['Ann Example', 'Bo Sample', 'Cy Third', 'Di Fourth', 'Ed Fifth'], director: ['Fay Director'],
    trailers: [{ source: 'abcdefghijk', type: 'Trailer' }],
    videos: [1, 2, 3].map(n => ({ season: 1, episode: n, name: ['Pilot', 'The Fog', 'Lights Out'][n - 1], overview: 'Episode ' + n + ' & its mystery: two detectives look again.', thumbnail: 'https://img.test/' + n + '.png', released: '2024-03-0' + n + 'T00:00:00.000Z' }))
  }
}

async function open(page: Page, lang = 'en') {
  await setup(page, { lang, storage: { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([SERIES]) } })
  await page.route('https://v3-cinemeta.strem.io/**', r => {
    const u = r.request().url()
    if (u.includes('/catalog/series/top/search=')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ metas: [{ imdb_id: 'tt7654321', name: 'Lanterns', releaseInfo: '2024' }] }) })
    if (u.includes('/meta/series/tt7654321.json')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(META) })
    return r.fulfill({ status: 404, body: '' })
  })
  await page.route('https://img.test/**', r => r.fulfill({ contentType: 'image/png', body: PNG }))
  await page.route('https://www.youtube-nocookie.com/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>YouTube</title>' }))
  await page.route('https://translate.googleapis.com/**', r => {
    const qs = new URLSearchParams(r.request().postData() || '').getAll('q')
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(qs.map(q => 'FR ' + q)) })
  })
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    w.novelReader = { ...base, miwayomiStatus: async () => ({ online: true }),
      miwayomiFetch: async (p: string) => {
        if (p.includes('/details')) return { title: 'Lanterns' }
        if (p.includes('/episodes')) return [3, 2, 1].map(n => ({ name: 'Episode ' + n, url: '/ep/' + n, episode_number: n }))
        return []
      } }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: lang === 'fr' ? 'Voir les épisodes' : 'Show episodes' }).click()
}

test('a series page: rating, year, length and cast; the trailer plays in the app', async ({ page }) => {
  await open(page)
  const extras = page.locator('.title-extras')
  await expect(extras.locator('.te-rating')).toContainText('8.4')
  await expect(extras.locator('.te-rating')).toContainText('/ 10 · IMDb')
  await expect(extras).toContainText('2024')
  await expect(extras).toContainText('52 min per episode')
  await expect(extras.locator('.te-people')).toHaveText('With Ann Example, Bo Sample, Cy Third, Di Fourth · By Fay Director')
  await extras.getByRole('button', { name: 'Trailer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Trailer: Lanterns' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?autoplay=1/)
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(extras.getByRole('button', { name: 'Trailer' })).toBeFocused()
})

test('the episodes with their title, summary and picture; the compact list on request', async ({ page }) => {
  await open(page)
  const first = page.locator('.episodegrid.rich .episodecard').first()
  await expect(first.locator('.episodetitle')).toHaveText('Pilot')
  await expect(first.locator('.ep-overview')).toHaveText('Episode 1 & its mystery: two detectives look again.')
  await expect(first.locator('.ep-thumb')).toHaveAttribute('src', 'https://img.test/1.png')
  // English: nothing to translate.
  await expect(page.locator('.ep-tr')).toHaveCount(0)
  const sw = page.locator('.episode-tools').getByRole('button', { name: 'Summaries' })
  await expect(sw).toHaveAttribute('aria-pressed', 'true')
  await sw.click()
  await expect(page.locator('.episodegrid')).not.toHaveClass(/rich/)
  await expect(page.locator('.episodecard').first().locator('.episodetitle')).toHaveText('Episode 1')
  await page.reload()
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.episode-tools').getByRole('button', { name: 'Summaries' })).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.episodegrid')).not.toHaveClass(/rich/)
})

test('in French: the summaries come in English, translated when asked, then by themselves', async ({ page }) => {
  await open(page, 'fr')
  const tr = page.locator('.ep-tr')
  await expect(tr).toContainText('Résumés en anglais.')
  await tr.getByRole('button', { name: 'Les traduire' }).click()
  await expect(page.locator('.episodecard').first().locator('.ep-overview')).toHaveText('FR Episode 1 & its mystery: two detectives look again.')
  await expect(tr).toHaveCount(0)
  // Another visit: translated without asking (and kept: no new request needed).
  await page.reload()
  await page.locator('.libcard', { hasText: 'Lanterns' }).getByRole('button', { name: 'Voir les épisodes' }).click()
  await expect(page.locator('.episodecard').first().locator('.ep-overview')).toHaveText('FR Episode 1 & its mystery: two detectives look again.')
  await expect(page.locator('.title-extras')).toContainText('52 min par épisode')
  await expect(page.locator('.title-extras .te-rating')).toContainText('8,4')
})

test('a title no catalogue knows: the page stays as it was', async ({ page }) => {
  await setup(page, { storage: { mode: 'series', 'lastPage:series': 'series', seriesLibrary: JSON.stringify([{ ...SERIES, name: 'Zzqx Unknown' }]) } })
  await page.route('https://v3-cinemeta.strem.io/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ metas: [] }) }))
  await page.addInitScript(() => {
    const w = window as any, base = w.novelReader
    w.novelReader = { ...base, miwayomiStatus: async () => ({ online: true }), miwayomiFetch: async (p: string) => p.includes('/episodes') ? [{ name: 'Episode 1', url: '/ep/1', episode_number: 1 }] : p.includes('/details') ? { title: 'Zzqx Unknown' } : [] }
  })
  await page.goto('/')
  await page.locator('.libcard', { hasText: 'Zzqx Unknown' }).getByRole('button', { name: 'Show episodes' }).click()
  await expect(page.locator('.episodecard')).toHaveCount(1)
  await page.waitForTimeout(800)
  await expect(page.locator('.title-extras')).toHaveCount(0)
  await expect(page.locator('.episodegrid.rich')).toHaveCount(0)
  await expect(page.locator('.episode-tools').getByRole('button', { name: 'Summaries' })).toHaveCount(0)
})
