// The engine's manga routes (scripts/engine-patches/manga-routes/MangaRoutes.kt) with a source that
// needs what it noted on its titles and chapters (tests/NotesSource.kt, compiled as a source JAR
// and loaded by the engine): lists, a title and its chapters by their address, a chapter's pages,
// a picture, and the notes found again when the engine has lost them.
// The source's "site" is served from here (the engine is started with -Dnrtest.site=<SITE>). Its
// pictures under /pic/ are scrambled, their halves swapped (red left, blue right in the files): the
// source puts them back with Android's picture classes in its own request step (blue left).
//   node manga-routes.test.mjs            (an engine on http://127.0.0.1:4567 with the source)
//   node manga-routes.test.mjs --lost     (the same engine restarted with its notes file removed)
//   node manga-routes.test.mjs --box      (the engine in the PC's permission box: the same, and the box holds)
import http from 'node:http'
import zlib from 'node:zlib'
const BASE = process.env.ENGINE || 'http://127.0.0.1:4567', S = '/api/v1/manga/4242/', SITE = process.env.SITE || 'http://127.0.0.1:4599'
let fails = 0
const check = (ok, what, got) => { if (ok) console.log('ok   ' + what); else { fails++; console.log('FAIL ' + what + (got === undefined ? '' : ' — ' + JSON.stringify(got).slice(0, 400))) } }
const get = async path => { const r = await fetch(BASE + path), bytes = Buffer.from(await r.arrayBuffer()), text = bytes.toString('utf8'); let data; try { data = JSON.parse(text) } catch { data = text } return { status: r.status, data, bytes, type: r.headers.get('content-type') || '' } }
const q = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')

// 64 x 32, the left half red (208, 0, 0), the right half blue (0, 0, 208).
const PICS = {
  'a.png': ['image/png', 'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAASElEQVR4Xu3RQREAIAwEMUAR/lUgCRWdfDYG2pvdb826a/bCmX1/XgO0CmgV0CqgVUCrgFYBrQJaBbQKaBXQKqBVQKuAVgHtA3ViAhC79xhCAAAAAElFTkSuQmCC'],
  'a.jpg': ['image/jpeg', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAgAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5Pooor8iP9FQooooA8aooor/XI/y9CiiigD2Wiiiv8jT/AFCCiiigDxqiiiv9cj/L0KKKKAP/2Q=='],
  'a.webp': ['image/webp', 'UklGRmgAAABXRUJQVlA4IFwAAADQBACdASpAACAAPjEYiUMiIaEWDVQAIAMEsYBoRqC/APxA0wH4gfqqAQ1EOt2yIAD++ldMbmIwpMYf30J+2KXimf9pkX92wIJeVvuA/+1IcERls+V0Ausfv4AAAA=='],
  'lossless.webp': ['image/webp', 'UklGRigAAABXRUJQVlA4TBsAAAAvP8AHAA8QA30Y6PkPB2LBZP7SIfRG9D+q4BsA'],
}
const site = http.createServer((req, res) => {
  const pic = PICS[decodeURIComponent(new URL(req.url, SITE).pathname.replace(/^\/pic\//, ''))]
  if (pic && req.url.startsWith('/pic/')) { res.writeHead(200, { 'Content-Type': pic[0] }); return res.end(Buffer.from(pic[1], 'base64')) }
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ status: 'ok', asked: req.url }))
})
await new Promise((ok, no) => site.once('error', no).listen(Number(new URL(SITE).port), '127.0.0.1', ok))
/** A PNG's size and pixels (8 bits a channel, not interlaced: what Java writes). */
function png(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null
  let p = 8, w = 0, h = 0, depth = 0, kind = 0
  const data = []
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p), name = buf.toString('latin1', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len)
    if (name === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; kind = body[9] }
    if (name === 'IDAT') data.push(body)
    p += 12 + len
  }
  const n = kind === 6 ? 4 : kind === 2 ? 3 : 0
  if (!n || depth !== 8) return { w, h, at: () => [] }
  const raw = zlib.inflateSync(Buffer.concat(data)), line = w * n, px = Buffer.alloc(line * h)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (line + 1)]
    for (let x = 0; x < line; x++) {
      const a = x >= n ? px[y * line + x - n] : 0, b = y ? px[(y - 1) * line + x] : 0, c = x >= n && y ? px[(y - 1) * line + x - n] : 0
      let v = raw[y * (line + 1) + 1 + x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      px[y * line + x] = v & 255
    }
  }
  return { w, h, at: (x, y) => [...px.subarray(y * line + x * n, y * line + x * n + 3)] }
}
const near = (got, want) => got.length === 3 && got.every((v, i) => Math.abs(v - want[i]) <= 24)

if (process.argv.includes('--lost')) {
  // A title of the library opened on a device whose engine never listed it (or lost its notes).
  let r = await get(S + 'details?' + q({ url: '/t/2' }))
  check(r.status === 500 && /slug is missing/.test(JSON.stringify(r.data)), 'without its name the title cannot be found again: the source\'s own words', r)
  r = await get(S + 'pages?' + q({ url: '/t/1/c/1', name: 'Chapter 1' }))
  check(r.status === 500 && /Refresh the chapter list/.test(JSON.stringify(r.data)), 'nor a chapter without its title\'s address', r)
  r = await get(S + 'pages?' + q({ url: '/t/1/c/2', name: 'Chapter 2', manga: '/t/1', title: 'Title 1' }))
  check(r.status === 200 && r.data.pages?.length === 2, 'a chapter with its title\'s address and name: the title is found again, then the chapter among its chapters', r)
  r = await get(S + 'details?' + q({ url: '/t/2', title: 'Title 2' }))
  check(r.status === 200 && r.data.title === 'Title 2' && /asked as "Title 2"/.test(r.data.description), 'with its name, the title is found again by the source\'s search and opened', r)
  r = await get(S + 'details?' + q({ url: '/t/2' }))
  check(r.status === 200, 'and then by its address alone (its note is kept again)', r)
  r = await get(S + 'pages?' + q({ url: '/t/2/c/1', name: 'Chapter 1', manga: '/t/2' }))
  check(r.status === 200 && r.data.pages?.length === 2, 'a chapter is found again among its title\'s chapters', r)
  r = await get(S + 'pages?' + q({ url: '/t/2/c/2' }))
  check(r.status === 200, 'and its title\'s other chapters open by their address alone', r)
} else {
  const src = (await get('/api/v1/sources')).data.manga?.find(s => s.id === '4242')
  check(!!src && src.name === 'Notes' && src.lang === 'en', 'the source is in the engine', src)
  let r = await get(S + 'popular?page=1')
  check(r.status === 200 && r.data.hasNextPage === true && r.data.mangas?.map(m => m.title + ' ' + m.url).join() === 'Title 1 /t/1,Title 2 /t/2', 'popular list', r)
  check((await get(S + 'latest?page=1')).data.mangas?.length === 1 && (await get(S + 'search?' + q({ query: 'title 2', page: 1 }))).data.mangas?.[0]?.url === '/t/2', 'latest list and search')
  r = await get(S + 'details?' + q({ url: '/t/1', title: 'Title 1' }))
  const d = r.data
  check(r.status === 200 && d.title === 'Title 1' && d.url === '/t/1' && d.author === 'An Author' && d.genre === 'Action, Fantasy' && d.status === 1 && d.initialized === true, 'a title by its address: its note was put back', r)
  check(d.contentRating === 'Teen' && d.readingMode === 'LongStrip' && d.originalLanguage === 'ko', 'who it is for and how it is read', d)
  r = await get(S + 'chapters?' + q({ url: '/t/1', title: 'Title 1' }))
  const ch = r.data.chapters || []
  check(r.status === 200 && ch.map(c => c.url + ' ' + c.chapter_number + ' ' + !!c.locked).join() === '/t/1/c/3 3 true,/t/1/c/2 2 false,/t/1/c/1 1 false' && ch[1].name === 'Chapter 2' && ch[1].scanlator === 'The Team' && ch[1].date_upload === 1767225600002, 'its chapters, the locked one marked', r)
  // The app asks for a title and for its chapters at the same moment: the source is asked once, for both.
  const asked = async () => Number((await get(S + 'search?' + q({ query: 'asked?', page: 1 }))).data.mangas?.[0]?.title)
  const before = await asked()
  const [both1, both2] = await Promise.all([get(S + 'details?' + q({ url: '/t/2', title: 'Title 2' })), get(S + 'chapters?' + q({ url: '/t/2', title: 'Title 2' }))])
  check(both1.status === 200 && both2.status === 200 && both1.data.title === 'Title 2' && both2.data.chapters?.length === 3 && await asked() - before === 1, 'a title and its chapters asked together: both answered, the source asked once for both', { details: both1.status, chapters: both2.status, said: both1.status !== 200 ? both1.data : both2.data.error, asked: await asked() - before })
  check(before === 1, 'a title asked for, then its chapters: one question to the source too', before)
  r = await get(S + 'pages?' + q({ url: '/t/1/c/1', name: 'Chapter 1', manga: '/t/1' }))
  const pages = r.data.pages || []
  check(r.status === 200 && pages.length === 2 && pages[0].index === 0 && pages[1].index === 1 && pages[1].number === 2, 'a chapter by its address: its note was put back; pages numbered by their place', r)
  check(pages[0].imageUrl === SITE + '/api/v1/health?picture=1-1-1' && pages[1].imageUrl === SITE + '/api/v1/health?picture=1-1-2' && pages[1].url === SITE + '/read/1-1/2', 'each page\'s picture, worked out by the source when the list gave only the page', pages)
  r = await get(S + 'image?' + q({ index: 1, page: pages[1]?.url || '', url: pages[1]?.imageUrl || '' }))
  check(r.status === 200 && r.data?.status === 'ok' && r.data.asked === '/api/v1/health?picture=1-1-2', 'a picture through the source\'s own request', r.data)
  // Scrambled pictures put back by the source (Bitmap, Canvas), whatever they come as; WebP needs
  // the reader the engine is built with (NO_WEBP=1: an engine run from classes, without it).
  for (const name of Object.keys(PICS).filter(n => !(process.env.NO_WEBP && /webp/.test(n)))) {
    r = await get(S + 'image?' + q({ index: 0, page: '', url: SITE + '/pic/' + name }))
    const pic = r.status === 200 ? png(r.bytes) : null
    check(!!pic && r.type === 'image/png' && pic.w === 64 && pic.h === 32 && near(pic.at(2, 2), [0, 0, 208]) && near(pic.at(61, 29), [208, 0, 0]), name + ': read, its halves put back, written as PNG', pic ? { type: r.type, w: pic.w, h: pic.h, left: pic.at(2, 2), right: pic.at(61, 29) } : { status: r.status, type: r.type, said: r.bytes.toString('latin1', 0, 200) })
  }
  for (const as of ['jpeg', 'webp']) {
    r = await get(S + 'image?' + q({ index: 0, page: '', url: SITE + '/pic/a.png?as=' + as }))
    // (Java writes no WebP: a picture asked as WebP comes out as JPEG, and is called what it is.)
    check(r.status === 200 && r.type === 'image/jpeg' && r.bytes[0] === 0xff && r.bytes[1] === 0xd8 && r.bytes.length > 300, 'a picture the source writes as ' + as.toUpperCase() + ' comes out as a JPEG', { status: r.status, type: r.type, bytes: r.bytes.length })
  }
  r = await get(S + 'search?' + q({ query: 'box?', page: 1 }))
  const boxed = process.argv.includes('--box')
  check(r.data.mangas?.[0]?.title === (boxed ? 'boxed' : 'open'), boxed ? 'in the permission box: the source is refused the person\'s folder' : 'without the box, the source is not held', r.data)
  r = await get(S + 'pages?' + q({ url: '/t/9/c/9' }))
  check(r.status === 500 && /Refresh the chapter list/.test(JSON.stringify(r.data)), 'a chapter the source never listed: its own words', r)
  check((await get('/api/v1/manga/1/popular')).status === 404, 'an unknown source: not found')
  const repo = (await get('/api/v1/extensions/repo?url=' + encodeURIComponent('https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb'))).data
  const some = repo.extensions?.find(e => e.name === 'MangaDex')
  check(repo.extensions?.length > 1000 && some?.rating === 2 && /\.jar$/.test(some?.jar || '') && /^\d+$/.test(some?.sources?.[0]?.id || '') && /^https:/.test(some?.sources?.[0]?.baseUrl || '') && repo.extensions.filter(e => e.rating === 3).every(e => e.nsfw) && repo.extensions.some(e => e.rating === 3), 'the catalogue says who each extension is for, with its JAR and its sources', some)
}
site.close()
console.log(fails ? fails + ' FAILED' : 'ALL OK')
process.exit(fails ? 1 : 0)
