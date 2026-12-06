// Temporary: kinds of "superhero film" on Wikidata, The Matrix's genres, some Cinemeta searches.
const UA = 'NovelReader-catalog/1.0 (https://github.com/madaratn/NovelReader-Windows)'
const ask = async (q) => { const s = Date.now(); const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(120000) }); if (!r.ok) return { error: r.status + ' ' + (await r.text()).slice(0, 200), s: (Date.now() - s) / 1000 }; const j = await r.json(); return { rows: j.results.bindings, s: (Date.now() - s) / 1000 } }
const show = (label, r) => console.log(label, r.error ? 'ERROR ' + r.error : JSON.stringify(r.rows.map(b => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.replace('http://www.wikidata.org/entity/', '')])))).slice(0, 4000), r.s + 's')
show('kinds of superhero film', await ask(`SELECT ?g ?gl (COUNT(DISTINCT ?f) AS ?n) WHERE { ?g wdt:P279* wd:Q1535153. OPTIONAL { ?g rdfs:label ?gl FILTER(LANG(?gl)="en") } OPTIONAL { ?f wdt:P136 ?g; wdt:P345 ?i } } GROUP BY ?g ?gl ORDER BY DESC(?n)`))
show('kinds of superhero series genre', await ask(`SELECT ?g ?gl WHERE { ?g wdt:P279* wd:Q141622854. OPTIONAL { ?g rdfs:label ?gl FILTER(LANG(?gl)="en") } }`))
show('The Matrix genres', await ask(`SELECT ?g ?gl WHERE { ?f wdt:P345 "tt0133093"; wdt:P136 ?g. ?g rdfs:label ?gl FILTER(LANG(?gl)="en") }`))
show('Matrix label', await ask(`SELECT ?l WHERE { ?f wdt:P345 "tt0133093"; rdfs:label ?l FILTER(LANG(?l)="en") }`))
for (const [kind, q] of [['series', 'Invincible'], ['series', 'Daredevil'], ['movie', '1917'], ['movie', 'Le Diner de cons']]) {
  const r = await fetch(`https://v3-cinemeta.strem.io/catalog/${kind}/top/search=${encodeURIComponent(q)}.json`); const j = await r.json()
  console.log('cinemeta', kind, q, JSON.stringify((j.metas || []).slice(0, 8).map(m => [m.imdb_id || m.id, m.name, m.releaseInfo])))
}
for (const id of ['tt43693953', 'tt3322312']) { const r = await fetch(`https://v3-cinemeta.strem.io/meta/series/${id}.json`); const j = await r.json(); const m = j.meta || {}; console.log('meta', id, JSON.stringify({ name: m.name, year: m.year || m.releaseInfo, genres: m.genres, rating: m.imdbRating, votes: m.imdb_votes || m.votes, pop: m.popularity, keys: Object.keys(m).join(',') })) }
