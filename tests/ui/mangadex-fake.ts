import type { Page } from '@playwright/test'

// A stand-in for MangaDex (api.mangadex.org, its covers and its MangaDex@Home servers), for the
// tests of Books › Manga & manhwa (src/lib/manga.ts). Three titles; the first one has chapters from
// two groups (one chapter twice), a chapter that is only a link elsewhere, and a one-shot.
export const TITLES = [
  { id: '11111111-1111-4111-8111-111111111111', title: { en: 'Solo Lantern' }, alt: [{ fr: 'La Lanterne solitaire' }], lang: 'ko', rating: 'safe', tags: ['Action', 'Long Strip'] },
  { id: '22222222-2222-4222-8222-222222222222', title: { 'ja-ro': 'Sumi no Ken' }, alt: [{ en: 'Ink Blade' }], lang: 'ja', rating: 'suggestive', tags: ['Adventure'] },
  { id: '33333333-3333-4333-8333-333333333333', title: { en: 'Paper Moon' }, alt: [], lang: 'zh', rating: 'safe', tags: ['Romance'] },
]
const svg = (label: string, h = 1200) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${h}" viewBox="0 0 800 ${h}"><rect width="800" height="${h}" fill="hsl(${label.length * 37 % 360} 55% 42%)"/><text x="400" y="${h / 2}" font-size="90" text-anchor="middle" fill="#fff">${label}</text></svg>`
const manga = (m: any) => ({
  id: m.id, type: 'manga',
  attributes: { title: m.title, altTitles: m.alt, description: { en: 'The story of ' + Object.values(m.title)[0] + '.', fr: 'L’histoire de ' + Object.values(m.title)[0] + '.' }, originalLanguage: m.lang, contentRating: m.rating, status: 'ongoing', tags: m.tags.map((n: string) => ({ attributes: { name: { en: n } } })) },
  relationships: [{ type: 'cover_art', attributes: { fileName: 'c' + m.id.slice(0, 4) + '.png' } }, { type: 'author', attributes: { name: 'Han Jae' } }, { type: 'artist', attributes: { name: 'Han Jae' } }],
})
const ch = (id: string, n: string | null, group: string, extra: any = {}) => ({ id, type: 'chapter', attributes: { chapter: n, title: n === '1' ? 'The first light' : '', pages: 4, readableAt: '2026-0' + (n ? Math.min(9, Number(n)) : 1) + '-01T00:00:00+00:00', ...extra }, relationships: [{ type: 'scanlation_group', attributes: { name: group } }] })
export const FEED = [
  ch('c0000001-0000-4000-8000-000000000001', '1', 'Lantern Team'),
  ch('c0000002-0000-4000-8000-000000000002', '2', 'Lantern Team'),
  ch('c0000003-0000-4000-8000-000000000003', '2', 'Other Group'),
  ch('c0000004-0000-4000-8000-000000000004', '3', 'Lantern Team'),
  ch('c0000005-0000-4000-8000-000000000005', '4', 'Official', { externalUrl: 'https://mangaplus.test/4', pages: 0 }),
  ch('c0000006-0000-4000-8000-000000000006', null, 'Lantern Team'),
]

export async function fakeMangaDex(page: Page, opts: { busy?: boolean } = {}) {
  const asked: URL[] = []
  await page.route('https://api.mangadex.org/**', r => {
    const u = new URL(r.request().url()); asked.push(u)
    const json = (body: any, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) })
    if (opts.busy) return json({ result: 'error', errors: [{ title: 'Too many requests' }] }, 429)
    const ratings = u.searchParams.getAll('contentRating[]')
    if (u.pathname === '/manga') {
      const q = (u.searchParams.get('title') || '').toLowerCase()
      let list = TITLES.filter(m => ratings.includes(m.rating))
      if (q) list = list.filter(m => JSON.stringify([m.title, m.alt]).toLowerCase().includes(q))
      if (u.searchParams.has('order[latestUploadedChapter]')) list = [...list].reverse()
      if (Number(u.searchParams.get('offset')) > 0) list = []
      return json({ result: 'ok', data: list.map(manga), total: list.length })
    }
    let m = /^\/manga\/([\w-]+)$/.exec(u.pathname)
    if (m) { const t = TITLES.find(x => x.id === m![1]); return t ? json({ result: 'ok', data: manga(t) }) : json({ result: 'error', errors: [{ title: 'Not found' }] }, 404) }
    m = /^\/manga\/([\w-]+)\/feed$/.exec(u.pathname)
    if (m) return json({ result: 'ok', data: m[1] === TITLES[0].id ? FEED : FEED.slice(0, 1), total: m[1] === TITLES[0].id ? FEED.length : 1 })
    m = /^\/at-home\/server\/([\w-]+)$/.exec(u.pathname)
    if (m) return json({ result: 'ok', baseUrl: 'https://md.test/token', chapter: { hash: 'h' + m[1].slice(0, 8), data: ['1.svg', '2.svg', '3.svg', '4.svg'], dataSaver: ['1s.svg', '2s.svg', '3s.svg', '4s.svg'] } })
    return json({ result: 'error', errors: [{ title: 'unknown' }] }, 404)
  })
  await page.route('https://uploads.mangadex.org/**', r => r.fulfill({ contentType: 'image/svg+xml', body: svg('cover', 1100) }))
  await page.route('https://md.test/**', r => { const u = new URL(r.request().url()); asked.push(u); return r.fulfill({ contentType: 'image/svg+xml', body: svg(u.pathname.split('/').slice(-2).join(' ')) }) })
  return { asked }
}
