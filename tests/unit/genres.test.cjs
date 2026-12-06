// src/lib/genres.ts (one genre classification for films, series and anime) and
// src/lib/genre-enrich.ts (genres of library titles from public catalogues).
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const load = (file) => {
  const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/', file)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
  const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports
}
const { canonicalGenres, titleGenres, CANON_GENRES, isCanonGenre } = load('genres.ts')
const { cleanTitle, bestMatch, catalogGenresOf, needsCatalogGenres, CatalogBusy, RETRY_AFTER } = load('genre-enrich.ts')

test('genres in any language or spelling become the same names', () => {
  assert.deepStrictEqual(canonicalGenres(['Acción', 'Comedia', 'Ciencia ficción']), ['Action', 'Comedy', 'Sci-Fi'])
  assert.deepStrictEqual(canonicalGenres(['Comédie', 'Super-héros', 'Aventure']), ['Superhero', 'Adventure', 'Comedy'])
  assert.deepStrictEqual(canonicalGenres(['أكشن', 'كوميدي', 'رعب']), ['Action', 'Comedy', 'Horror'])
  assert.deepStrictEqual(canonicalGenres(['Боевик', 'Комедия']), ['Action', 'Comedy'])
  assert.deepStrictEqual(canonicalGenres(['Marvel', 'MCU']), ['Superhero'])
  assert.deepStrictEqual(canonicalGenres(['Sports', 'Science Fiction']), ['Sci-Fi', 'Sport'])
  assert.deepStrictEqual(canonicalGenres('Action, Drama; Thriller'), ['Action', 'Drama', 'Thriller'])
})

test('combined genres are split, not genres are dropped, unknown ones kept after the known', () => {
  assert.deepStrictEqual(canonicalGenres(['Action & Adventure', 'Sci-Fi & Fantasy']), ['Action', 'Adventure', 'Sci-Fi', 'Fantasy'])
  assert.deepStrictEqual(canonicalGenres(['Ação e Aventura', 'Acción y Aventura']), ['Action', 'Adventure'])
  assert.deepStrictEqual(canonicalGenres(['Hindi', 'Dual Audio', '1080p', 'Netflix', 'Movies', 'Drama']), ['Drama'])
  assert.deepStrictEqual(canonicalGenres(['soap', 'Drama', 'Soap']), ['Drama', 'Soap'])
  assert.deepStrictEqual(canonicalGenres([]), [])
  assert.deepStrictEqual(canonicalGenres(undefined), [])
})

test("a title's genres: its source's and the catalogue's, once each, Superhero first", () => {
  assert.deepStrictEqual(titleGenres({ genres: ['Acción'], catalogGenres: ['Superhero', 'Action', 'Sci-Fi'] }), ['Superhero', 'Action', 'Sci-Fi'])
  assert.deepStrictEqual(titleGenres({}), [])
  assert.strictEqual(CANON_GENRES[0], 'Superhero')
  assert.ok(isCanonGenre('Comedy') && !isCanonGenre('Soap'))
})

test('a source title as a catalogue search knows it', () => {
  assert.deepStrictEqual(cleanTitle('Avengers.Endgame.2019.Hindi.Dubbed.1080p'), { title: 'Avengers Endgame', year: 2019, full: 'Avengers Endgame 2019' })
  assert.deepStrictEqual(cleanTitle('Avengers: Endgame (2019) [Dual Audio]'), { title: 'Avengers: Endgame', year: 2019, full: 'Avengers: Endgame' })
  assert.deepStrictEqual(cleanTitle('Boku no Hero Academia Season 2 (Dub)'), { title: 'Boku no Hero Academia', full: 'Boku no Hero Academia' })
  assert.deepStrictEqual(cleanTitle('Daredevil S02 VOSTFR'), { title: 'Daredevil', full: 'Daredevil' })
  assert.strictEqual(cleanTitle('Dune: Part Two').title, 'Dune: Part Two') // a part is another film
  assert.deepStrictEqual(cleanTitle('1917'), { title: '1917', full: '1917' }) // a film called by a year
  assert.deepStrictEqual(cleanTitle('Blade Runner 2049'), { title: 'Blade Runner 2049', full: 'Blade Runner 2049' }) // not a year yet
})

test('the catalogue entry that is this title, never a namesake or a sequel', () => {
  const list = [{ id: 'a', names: ['Dune: Part Two'], year: 2024 }, { id: 'b', names: ['Dune'], year: 2021 }, { id: 'c', names: ['Dune'], year: 1984 }]
  assert.strictEqual(bestMatch(list, 'Dune', 2021).id, 'b')
  assert.strictEqual(bestMatch(list, 'Dune', 1984).id, 'c')
  assert.strictEqual(bestMatch(list, 'Dune: Part Two').id, 'a')
  assert.strictEqual(bestMatch(list, 'Dune', 2000), null)
  assert.strictEqual(bestMatch([{ id: 'x', names: ['The Avengers'], year: 2012 }], 'Avengers').id, 'x')
  assert.strictEqual(bestMatch([{ id: 'x', names: ['Fast and Furious'] }], 'Fast & Furious').id, 'x')
  // A subtitle more on one side: only the catalogue's first answer.
  assert.strictEqual(bestMatch([{ id: 'f', names: ["Frieren: Beyond Journey's End", 'Sousou no Frieren'] }], 'Frieren').id, 'f')
  assert.strictEqual(bestMatch([{ id: 'x', names: ['Star Wars'] }, { id: 'y', names: ['Star Wars: The Clone Wars'] }], 'Star Wars').id, 'x')
  assert.strictEqual(bestMatch([{ id: 'x', names: ['Other'] }, { id: 'y', names: ['Spider-Man: No Way Home'] }], 'Spider-Man'), null)
})

test('a library title is looked up once; again after 30 days when nothing matched', () => {
  const now = Date.now()
  assert.strictEqual(needsCatalogGenres({ name: 'Dune' }, now), true)
  assert.strictEqual(needsCatalogGenres({ name: 'Dune', catalogGenres: [] }, now), false)
  assert.strictEqual(needsCatalogGenres({ name: 'Dune', catalogTried: now - 86400e3 }, now), false)
  assert.strictEqual(needsCatalogGenres({ name: 'Dune', catalogTried: now - RETRY_AFTER - 1 }, now), true)
  assert.strictEqual(needsCatalogGenres({}, now), false)
})

// fetch answered like the catalogues (Wikidata, Cinemeta, AniList)
function fakeFetch(answers) {
  const asked = []
  global.fetch = async (url, init) => {
    asked.push({ url: String(url), body: init && init.body ? JSON.parse(init.body) : null })
    for (const [test, answer] of answers) if (test(String(url), init)) {
      const a = typeof answer === 'function' ? answer(String(url), init) : answer
      return { ok: (a.status || 200) < 400, status: a.status || 200, json: async () => a.json }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  }
  return asked
}

test('films: Cinemeta genres of the title found by name and year, Superhero from Wikidata', async () => {
  const asked = fakeFetch([
    [u => u.startsWith('https://query.wikidata.org/'), { json: { results: { bindings: [{ imdb: { value: 'tt4154796' }, label: { value: 'Avengers: Endgame' }, year: { value: '2019' } }] } } }],
    [u => u.includes('/catalog/movie/top/search='), { json: { metas: [{ imdb_id: 'tt0848228', name: 'The Avengers', releaseInfo: '2012' }, { imdb_id: 'tt4154796', name: 'Avengers: Endgame', releaseInfo: '2019' }] } }],
    [u => u.includes('/meta/movie/tt4154796.json'), { json: { meta: { name: 'Avengers: Endgame', genres: ['Adventure', 'Action', 'Drama', 'Sci-Fi'] } } }],
  ])
  const r = await catalogGenresOf('Movie', { name: 'Avengers.Endgame.2019.Hindi.1080p' })
  assert.deepStrictEqual(r, { catalogGenres: ['Superhero', 'Action', 'Adventure', 'Drama', 'Sci-Fi'], catalogId: 'tt4154796' })
  assert.ok(asked.some(a => a.url.includes('search=Avengers%20Endgame.json')), 'searched without the year and tags')
  // Not found: null (the title is not classified rather than wrongly).
  fakeFetch([[u => u.startsWith('https://query.wikidata.org/'), { json: { results: { bindings: [] } } }], [u => u.includes('search='), { json: { metas: [{ imdb_id: 'tt1', name: 'Something Else' }] } }]])
  assert.strictEqual(await catalogGenresOf('Movie', { name: 'Unknown Film' }), null)
})

test('films and series: of several titles with the same name, the best known one', async () => {
  fakeFetch([
    [u => u.includes('/catalog/superheroes/'), { json: { movie: [], series: [{ imdb: 'tt3322312', title: 'Daredevil', year: 2015 }] } }],
    // (as Cinemeta answers: the famous one first with its year, namesakes after, some without a year or a page)
    [u => u.includes('/catalog/series/top/search=Daredevil.json'), { json: { metas: [{ imdb_id: 'tt3322312', name: 'Daredevil', releaseInfo: '2015–2018' }, { imdb_id: 'tt18923754', name: 'Daredevil: Born Again', releaseInfo: '2025' }, { imdb_id: 'tt43693953', name: 'The Daredevil' }, { imdb_id: 'tt9', name: 'Daredevil', releaseInfo: '2024' }] } }],
    [u => u.includes('/meta/series/tt43693953.json'), { json: { meta: { id: 'tt43693953', status: 'Upcoming' } } }],
    [u => u.includes('/meta/series/tt9.json'), { json: { meta: { name: 'Daredevil', genres: ['Documentary'] } } }],
    [u => u.includes('/meta/series/tt3322312.json'), { json: { meta: { name: 'Daredevil', genres: ['Action', 'Crime', 'Drama'], imdbRating: '8.6' } } }],
  ])
  const { catalogGenresOf: of } = load('genre-enrich.ts')
  assert.deepStrictEqual(await of('Series', { name: 'Daredevil Season 2' }), { catalogGenres: ['Superhero', 'Action', 'Drama', 'Crime'], catalogId: 'tt3322312' })
})

test('anime: AniList genres, Superhero from its tag; a catalogue that asks to wait stops the lookups', async () => {
  const asked = fakeFetch([[u => u === 'https://graphql.anilist.co', { json: { data: { Page: { media: [
    { id: 1, title: { english: 'Naruto', romaji: 'Naruto' }, synonyms: [], seasonYear: 2002, genres: ['Action'], tags: [] },
    { id: 21459, title: { english: 'My Hero Academia', romaji: 'Boku no Hero Academia' }, synonyms: [], seasonYear: 2016, genres: ['Action', 'Comedy'], tags: [{ name: 'Superhero', rank: 94 }, { name: 'School', rank: 80 }] }
  ] } } } }]])
  const r = await catalogGenresOf('Anime', { name: 'Boku no Hero Academia Season 2 (Dub)' })
  assert.deepStrictEqual(r, { catalogGenres: ['Superhero', 'Action', 'Comedy'], catalogId: 'al:21459' })
  assert.strictEqual(asked[0].body.variables.s, 'Boku no Hero Academia')
  fakeFetch([[u => u === 'https://graphql.anilist.co', { status: 429, json: {} }]])
  await assert.rejects(catalogGenresOf('Anime', { name: 'Naruto' }), e => e instanceof CatalogBusy)
})

test("superhero lists: the ones this repository publishes; Wikidata's own when they cannot be read", async () => {
  const one = { imdb: 'tt4154796', title: 'Avengers: Endgame', year: 2019 }
  let asked = fakeFetch([[u => u.includes('/catalog/superheroes/superheroes.json'), { json: { at: '2026-12-01', movie: [one, { imdb: 'bad' }], series: [] } }]])
  global.localStorage = new Map(); localStorage.getItem = k => localStorage.get(k) ?? null; localStorage.setItem = (k, v) => localStorage.set(k, v)
  let cat = load('genre-catalog.ts')
  assert.deepStrictEqual(await cat.superheroTitles('movie'), [one])
  assert.ok(!asked.some(a => a.url.includes('wikidata')), 'Wikidata not asked')
  assert.deepStrictEqual(JSON.parse(localStorage.getItem('superheroList:movie')).items, [one]) // kept a week
  // Not published yet (or GitHub unreachable): Wikidata, the same query as the weekly job.
  delete global.localStorage
  asked = fakeFetch([[u => u.startsWith('https://query.wikidata.org/'), { json: { results: { bindings: [{ imdb: { value: 'tt0468569' }, label: { value: 'The Dark Knight' }, year: { value: '2008' } }] } } }]])
  cat = load('genre-catalog.ts')
  assert.deepStrictEqual(await cat.superheroTitles('movie'), [{ imdb: 'tt0468569', title: 'The Dark Knight', year: 2008 }])
  const queries = require('../../src/lib/superhero-queries.json')
  assert.ok(asked.some(a => decodeURIComponent(a.url).includes(queries.movie)), 'the query of superhero-queries.json')
})
