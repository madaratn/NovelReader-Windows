// The superhero films and series of the app's "Superhero" genre (src/lib/genre-catalog.ts),
// asked to Wikidata here once a week (.github/workflows/superhero-catalog.yml) and published on
// the branch catalog/superheroes, which the app reads from raw.githubusercontent.com: instant for
// everyone, and one request a week for Wikidata instead of one per device.
// Run: node scripts/superhero-catalog.mjs <out dir>
import fs from 'fs'
import path from 'path'

const out = process.argv[2] || 'superheroes'
const QUERIES = JSON.parse(fs.readFileSync(new URL('../src/lib/superhero-queries.json', import.meta.url), 'utf8'))
// Wikidata refuses requests without a User-Agent that says who asks (its policy).
const UA = 'NovelReader-catalog/1.0 (https://github.com/madaratn/NovelReader-Windows)'

async function ask(kind) {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now()
    const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(QUERIES[kind]), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) }).catch(e => ({ ok: false, status: String(e?.message || e) }))
    if (r.ok) {
      const j = await r.json()
      const list = j.results.bindings.map(b => ({ imdb: String(b.imdb?.value || ''), title: String(b.label?.value || ''), year: parseInt(b.year?.value || '', 10) || undefined })).filter(x => /^tt\d+$/.test(x.imdb))
      console.log(`${kind}: ${list.length} titles in ${((Date.now() - started) / 1000).toFixed(1)} s`)
      return list
    }
    console.log(`${kind}: Wikidata ${r.status} (attempt ${attempt})`)
    if (attempt >= 4) throw Error(`${kind}: Wikidata did not answer (${r.status})`)
    await new Promise(res => setTimeout(res, 30_000 * attempt))
  }
}

const movie = await ask('movie'), series = await ask('series')
// Not published when a list looks cut short: the app keeps the last good one.
const expect = (ok, what) => { if (!ok) throw Error('Not published: ' + what) }
expect(movie.length >= 300, `only ${movie.length} films`)
expect(series.length >= 100, `only ${series.length} series`)
for (const [id, name] of [['tt4154796', 'Avengers: Endgame'], ['tt0468569', 'The Dark Knight'], ['tt0371746', 'Iron Man'], ['tt0451279', 'Wonder Woman']]) expect(movie.some(x => x.imdb === id), name + ' missing')
for (const [id, name] of [['tt1190634', 'The Boys'], ['tt3322312', 'Daredevil'], ['tt9140554', 'Loki']]) expect(series.some(x => x.imdb === id), name + ' missing')
const named = (l) => l.slice(0, 12).map(x => `${x.title || x.imdb} (${x.year || '?'})`).join(', ')
console.log('films, the best known first:', named(movie), `(${movie.filter(x => !x.title).length} without an English name)`)
console.log('series, the best known first:', named(series), `(${series.filter(x => !x.title).length} without an English name)`)
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'superheroes.json'), JSON.stringify({ at: new Date().toISOString(), movie, series }))
fs.writeFileSync(path.join(out, 'README.md'), '# Superhero films and series\n\nFrom Wikidata, for the "Superhero" genre of NovelReader (src/lib/genre-catalog.ts). Published each week by .github/workflows/superhero-catalog.yml.\n')
console.log('written', path.join(out, 'superheroes.json'))
