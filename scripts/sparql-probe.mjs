// Temporary: why famous superhero films are missing from the list (query shape).
const UA = 'NovelReader-catalog/1.0 (https://github.com/madaratn/NovelReader-Windows)'
const ask = async (q) => { const s = Date.now(); const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(120000) }); if (!r.ok) return { error: r.status + ' ' + (await r.text()).slice(0, 200), s: (Date.now() - s) / 1000 }; const j = await r.json(); return { rows: j.results.bindings, s: (Date.now() - s) / 1000 } }
const FILMS = { 'The Dark Knight': 'tt0468569', 'Batman Begins': 'tt0372784', 'Logan': 'tt3315342', 'Hancock': 'tt0448157', 'The Incredibles': 'tt0317705', 'Kick-Ass': 'tt1250777', 'Into the Spider-Verse': 'tt4633694', 'The Batman': 'tt1877830', 'Iron Man': 'tt0371746', 'Wonder Woman': 'tt0451279', 'Man of Steel': 'tt0770828', 'X-Men 2000': 'tt0120903', 'Endgame': 'tt4154796', 'Krrish': 'tt0432637', 'Minnal Murali': 'tt10370710', 'Deadpool & Wolverine': 'tt6263850', 'Superman 2025': 'tt5950044' }
const SERIES = { 'The Boys': 'tt1190634', 'Daredevil': 'tt3322312', 'Loki': 'tt9140554', 'Peacemaker': 'tt13146488', 'Invincible': 'tt6741278', 'Umbrella Academy': 'tt1312171', 'Smallville': 'tt0279600', 'Arrow': 'tt2193021', 'The Flash': 'tt3107288', 'Gotham': 'tt3749900', 'WandaVision': 'tt9140560', 'Heroes': 'tt0813715', 'Moon Knight': 'tt10234724', 'Ms. Marvel': 'tt10857164' }
const report = (name, res, want) => {
  if (res.error) return console.log(name.padEnd(34), 'ERROR', res.error, res.s + 's')
  const ids = new Set(res.rows.map(b => b.imdb.value))
  const missing = Object.entries(want).filter(([, id]) => !ids.has(id)).map(([n]) => n)
  console.log(name.padEnd(34), String(res.rows.length).padStart(5), 'titles', res.s.toFixed(1) + 's', 'missing:', missing.join(', ') || 'none')
}
const G = 'SELECT ?imdb (SAMPLE(?l) AS ?label) (MIN(YEAR(?d)) AS ?year) (MAX(?sl) AS ?links) WHERE { '
const END = (date) => ` ?f wdt:P345 ?imdb; wikibase:sitelinks ?sl. OPTIONAL{?f wdt:${date} ?d} OPTIONAL{?f rdfs:label ?l FILTER(LANG(?l)="en")} } GROUP BY ?imdb ORDER BY DESC(?links) LIMIT 3000`
const films = {
  'direct genre, film path': G + '?f wdt:P136 wd:Q1535153; wdt:P31/wdt:P279* wd:Q11424.' + END('P577'),
  'genre ?g P279*, film path': G + '?g wdt:P279* wd:Q1535153. ?f wdt:P136 ?g; wdt:P31/wdt:P279* wd:Q11424.' + END('P577'),
  'genre ?g P279*, ?t P279* film': G + '?g wdt:P279* wd:Q1535153. ?f wdt:P136 ?g; wdt:P31 ?t. ?t wdt:P279* wd:Q11424.' + END('P577'),
  'genre ?g P279*, film types list': G + '?g wdt:P279* wd:Q1535153. ?f wdt:P136 ?g; wdt:P31 ?t. VALUES ?t { wd:Q11424 wd:Q202866 wd:Q24862 wd:Q506240 wd:Q29168811 wd:Q17517379 wd:Q93204 }' + END('P577'),
  'genre ?g P279*, no type': G + '?g wdt:P279* wd:Q1535153. ?f wdt:P136 ?g.' + END('P577'),
}
for (const [k, q] of Object.entries(films)) report(k, await ask(q), FILMS)
const series = {
  'series genres, ?t P279* series': G + 'VALUES ?root { wd:Q1535153 wd:Q141622854 } ?g wdt:P279* ?root. ?f wdt:P136 ?g; wdt:P31 ?t. ?t wdt:P279* wd:Q5398426.' + END('P580'),
  'series genres, types list': G + 'VALUES ?root { wd:Q1535153 wd:Q141622854 } ?g wdt:P279* ?root. ?f wdt:P136 ?g; wdt:P31 ?t. VALUES ?t { wd:Q5398426 wd:Q581714 wd:Q1259759 wd:Q117467246 wd:Q63952888 wd:Q526877 }' + END('P580'),
}
for (const [k, q] of Object.entries(series)) report(k, await ask(q), SERIES)
const t = await ask('SELECT ?t ?tl (COUNT(?f) AS ?n) WHERE { VALUES ?root { wd:Q1535153 wd:Q141622854 } ?g wdt:P279* ?root. ?f wdt:P136 ?g; wdt:P31 ?t; wdt:P345 ?imdb. ?t rdfs:label ?tl FILTER(LANG(?tl)="en") } GROUP BY ?t ?tl ORDER BY DESC(?n) LIMIT 25')
console.log('types of titles with a superhero genre:', t.error || t.rows.map(b => b.tl.value + ' ' + b.t.value.split('/').pop() + ' ' + b.n.value).join(' | '))
