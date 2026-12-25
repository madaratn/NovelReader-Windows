// The engine's manga routes (scripts/engine-patches/manga-routes/MangaRoutes.kt) with a source that
// needs what it noted on its titles and chapters (tests/NotesSource.kt, compiled as a source JAR
// and loaded by the engine): lists, a title and its chapters by their address, a chapter's pages,
// a picture, and the notes found again when the engine has lost them.
//   node manga-routes.test.mjs            (an engine on http://127.0.0.1:4567 with the source)
//   node manga-routes.test.mjs --lost     (the same engine restarted with its notes file removed)
const BASE = process.env.ENGINE || 'http://127.0.0.1:4567', S = '/api/v1/manga/4242/'
let fails = 0
const check = (ok, what, got) => { if (ok) console.log('ok   ' + what); else { fails++; console.log('FAIL ' + what + (got === undefined ? '' : ' — ' + JSON.stringify(got).slice(0, 400))) } }
const get = async path => { const r = await fetch(BASE + path), text = await r.text(); let data; try { data = JSON.parse(text) } catch { data = text } return { status: r.status, data, type: r.headers.get('content-type') || '' } }
const q = o => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')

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
  r = await get(S + 'pages?' + q({ url: '/t/1/c/1', name: 'Chapter 1', manga: '/t/1' }))
  const pages = r.data.pages || []
  check(r.status === 200 && pages.length === 2 && pages[0].index === 0 && pages[1].index === 1 && pages[1].number === 2, 'a chapter by its address: its note was put back; pages numbered by their place', r)
  check(pages[0].imageUrl === BASE + '/api/v1/health?picture=1-1-1' && pages[1].imageUrl === BASE + '/api/v1/health?picture=1-1-2' && pages[1].url === BASE + '/read/1-1/2', 'each page\'s picture, worked out by the source when the list gave only the page', pages)
  r = await get(S + 'image?' + q({ index: 1, page: pages[1]?.url || '', url: pages[1]?.imageUrl || '' }))
  check(r.status === 200 && r.data?.status === 'ok', 'a picture through the source\'s own request', r)
  r = await get(S + 'pages?' + q({ url: '/t/9/c/9' }))
  check(r.status === 500 && /Refresh the chapter list/.test(JSON.stringify(r.data)), 'a chapter the source never listed: its own words', r)
  check((await get('/api/v1/manga/1/popular')).status === 404, 'an unknown source: not found')
  const repo = (await get('/api/v1/extensions/repo?url=' + encodeURIComponent('https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb'))).data
  const some = repo.extensions?.find(e => e.name === 'MangaDex')
  check(repo.extensions?.length > 1000 && some?.rating === 2 && /\.jar$/.test(some?.jar || '') && /^\d+$/.test(some?.sources?.[0]?.id || '') && /^https:/.test(some?.sources?.[0]?.baseUrl || '') && repo.extensions.filter(e => e.rating === 3).every(e => e.nsfw) && repo.extensions.some(e => e.rating === 3), 'the catalogue says who each extension is for, with its JAR and its sources', some)
}
console.log(fails ? fails + ' FAILED' : 'ALL OK')
process.exit(fails ? 1 : 0)
