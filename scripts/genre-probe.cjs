// Temporary: the genre classification of claude/genres against the real catalogues.
const path = require('path')
const { buildSync } = require('esbuild')
const root = process.argv[2]
const store = new Map()
globalThis.localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }
const load = f => { const code = buildSync({ entryPoints: [path.join(root, 'src/lib', f)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1) + 's'
// Browsers send their own User-Agent (Node's is refused by Wikidata): the app's, on the PC and on Android.
const UA = { pc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) NovelReader/0.66.1 Chrome/134.0.6998.205 Electron/35.7.5 Safari/537.36', android: 'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36' }
const nodeFetch = globalThis.fetch
let ua = UA.pc
const fs = require('fs'), heroFile = process.argv[3]
// The lists the weekly job publishes (made just before by app/scripts/superhero-catalog.mjs), as the app reads them.
globalThis.fetch = (url, init = {}) => String(url).includes('/catalog/superheroes/superheroes.json') && heroFile
  ? Promise.resolve(new Response(fs.readFileSync(heroFile), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  : nodeFetch(url, { ...init, headers: { 'User-Agent': ua, ...(init.headers || {}) } })
const cat = load('genre-catalog.ts'), enr = load('genre-enrich.ts'), rec = load('recommend.ts')
const show = (label, x) => console.log(label.padEnd(48), JSON.stringify(x))
;(async () => {
  for (const [k, v] of Object.entries(UA)) {
    const q = encodeURIComponent('SELECT ?f WHERE { ?f wdt:P345 "tt4154796" } LIMIT 1')
    const s = Date.now(), r = await nodeFetch('https://query.wikidata.org/sparql?format=json&query=' + q, { headers: { Accept: 'application/sparql-results+json', 'User-Agent': v, Origin: 'https://app.test' } })
    show('wikidata with the ' + k + ' user agent', { status: r.status, acao: r.headers.get('access-control-allow-origin'), ms: Date.now() - s })
  }
  for (const kind of ['movie', 'series']) {
    const s = Date.now()
    try { const l = await cat.superheroTitles(kind); show(`heroes ${kind} (${((Date.now() - s) / 1000).toFixed(1)}s)`, { n: l.length, first: l.slice(0, 15).map(x => x.title + ' ' + (x.year || '')), endgame: l.some(x => x.imdb === 'tt4154796'), krrish3: l.some(x => x.imdb === 'tt1300854') }) } catch (e) { show('heroes ' + kind + ' FAILED', String(e)) }
  }
  for (const q of ['Daredevil', 'Invincible']) {
    const r = await fetch(`https://v3-cinemeta.strem.io/catalog/series/top/search=${encodeURIComponent(q)}.json`, { headers: { Accept: 'application/json' } }); const j = await r.json()
    const list = (j.metas || []).map(m => ({ id: String(m.imdb_id || m.id || ''), names: [String(m.name || '')], year: parseInt(String(m.releaseInfo || m.year || ''), 10) || undefined }))
    show('debug search ' + q, list.slice(0, 12).map(x => x.id + ' ' + x.names[0] + ' ' + x.year))
    show('debug ranked ' + q, enr.rankMatches(list.filter(m => /^tt\d+$/.test(m.id)), q).map(x => x.c.id + ' ' + x.score))
  }
  const tries = [
    ['Movie', 'Avengers.Endgame.2019.Hindi.Dubbed.1080p'], ['Movie', 'The Dark Knight (2008)'], ['Movie', 'Spider-Man: No Way Home'], ['Movie', 'Inception'], ['Movie', 'Joker'],
    ['Movie', 'Deadpool & Wolverine'], ['Movie', 'Black Panther: Wakanda Forever'], ['Movie', 'Le Dîner de cons'], ['Movie', 'Krrish 3'], ['Movie', '1917'], ['Movie', 'Dune Part Two'],
    ['Movie', 'Guardians of the Galaxy Vol. 3'], ['Movie', 'Superman (2025)'], ['Movie', 'Thunderbolts*'],
    ['Series', 'Daredevil Season 2'], ['Series', 'The Boys'], ['Series', 'Breaking Bad'], ['Series', 'Loki S02'], ['Series', 'Peacemaker'], ['Series', 'Lanterns'], ['Series', 'Invincible'], ['Series', 'Stranger Things'], ['Series', 'Daredevil: Born Again'],
    ['Anime', 'Boku no Hero Academia Season 2 (Dub)'], ['Anime', 'One Punch Man'], ['Anime', 'Frieren'], ['Anime', 'Naruto Shippuden'], ['Anime', 'Jujutsu Kaisen'], ['Anime', 'Mob Psycho 100'], ['Anime', 'Solo Leveling'], ['Anime', 'Kaiju No. 8'], ['Anime', 'Spy x Family'], ['Anime', 'Sakamoto Days'],
  ]
  for (const [kind, name] of tries) {
    const s = Date.now()
    try { show(`${kind} ${name} (${((Date.now() - s) / 1000).toFixed(1)}s)`, await enr.catalogGenresOf(kind, { name })) } catch (e) { show(`${kind} ${name} FAILED`, String(e)) }
  }
  for (const kind of ['Movie', 'Series', 'Anime']) {
    const s = Date.now()
    try { const l = await cat.catalogByGenre(kind, 'Superhero', 1); show(`Discover ${kind} Superhero (${((Date.now() - s) / 1000).toFixed(1)}s)`, { n: l.length, covers: l.filter(x => x.cover).length, first: l.slice(0, 12).map(x => x.title + ' ' + (x.year || '')) }) } catch (e) { show('Discover ' + kind + ' FAILED', String(e)) }
  }
  try { const r = await fetch('https://v3-cinemeta.strem.io/catalog/series/top/search=Dark.json'); const j = await r.json(); show('Cinemeta search keys', Object.keys((j.metas || [])[0] || {})) } catch (e) { show('Cinemeta search FAILED', String(e)) }
  try { const g = await rec.forYou('Series', [{ name: 'Dark', shelf: 'completed', shelfAt: 1 }]); show('For you series (Dark)', g.map(x => ({ because: x.because, n: x.items.length, first: x.items.slice(0, 5).map(i => i.title) }))) } catch (e) { show('For you FAILED', String(e)) }
  try { const g = await rec.forYou('Movie', [{ name: 'Avengers: Endgame', shelf: 'completed', shelfAt: 1 }]); show('For you movie (Endgame)', g.map(x => ({ because: x.because, n: x.items.length, first: x.items.slice(0, 5).map(i => i.title) }))) } catch (e) { show('For you FAILED', String(e)) }
  console.log('done in', at())
})()
