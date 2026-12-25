// MangaDex for real, read by the app's own code (src/lib/manga.ts), as Books › Manga & manhwa
// reads it: popular and new lists, a search, a title and its chapters, a chapter's pictures, one
// picture and one cover. In English, French and Arabic. Run in CI (.github/workflows/manga-check.yml):
//   npx esbuild scripts/manga-check.ts --bundle --platform=node --outfile=/tmp/manga-check.cjs && node /tmp/manga-check.cjs
import './manga-check-env'
import { mangaPlugin, mangaPopular, mangaSearch, mangaDetails, mangaChapter } from '../src/lib/manga'
import { comicPages } from '../src/lib/comic'

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function picture(url: string) {
  const r = await fetch(url), b = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || ''
  if (!r.ok || b.length < 1500 || !/^image\//.test(type)) throw new Error('picture ' + r.status + ' ' + type + ' ' + b.length + ' B ' + url)
  return b.length
}
async function check(code: string, query: string) {
  const p = mangaPlugin(code), out: any = { code }
  const popular = await mangaPopular(p, 1); out.popular = popular.length
  // (Of the 24 the site lists; the others have nothing to read here.)
  if (popular.length < 6) throw new Error(code + ': popular list too short (' + popular.length + ')')
  await sleep(400)
  const latest = await mangaPopular(p, 1, true); out.latest = latest.length
  if (!latest.length) throw new Error(code + ': no latest list')
  await sleep(400)
  const found = await mangaSearch(p, query); out.search = found.length
  if (!found.length) throw new Error(code + ': nothing found for ' + query)
  out.cover = await picture(popular[0].cover)
  // The first popular titles until one has chapters in this language. (The lists leave out what
  // MangaDex only links to the publisher's site for: the first one should do, the second at worst.)
  let empty = 0
  for (const m of popular.slice(0, 6)) {
    await sleep(400)
    const d = await mangaDetails(p, m.path)
    if (!d.chapters.length) { if (++empty > 1) throw new Error(code + ': the popular list starts with titles that cannot be read (' + (d as any).notice + ')'); continue }
    out.empty = empty
    out.title = d.name; out.chapters = d.chapters.length; out.genres = d.genres.split(', ').slice(0, 3).join(', ')
    if (d.chapters.some((c: any, i: number, all: any[]) => i && c.chapterNumber != null && all[i - 1].chapterNumber != null && c.chapterNumber < all[i - 1].chapterNumber)) throw new Error(code + ': chapters out of order in ' + d.name)
    const html = await mangaChapter(p, d.chapters[0].path), pics = comicPages(html) || []
    out.pictures = pics.length
    if (!pics.length) throw new Error(code + ': no pictures in ' + d.name + ' / ' + d.chapters[0].name)
    out.picture = await picture(pics[0])
    return out
  }
  throw new Error(code + ': none of the first titles has chapters')
}
;(async () => {
  const rows = [], bad: string[] = []
  for (const [code, q] of [['en', 'one piece'], ['fr', 'solo leveling'], ['ar', 'naruto']] as const) {
    try { rows.push(await check(code, q)) } catch (e: any) { bad.push(String(e?.message || e)) }
    await sleep(1000)
  }
  for (const r of rows) console.log('✓', JSON.stringify(r))
  for (const b of bad) console.log('✗', b)
  if (bad.length) process.exit(1)
})()
