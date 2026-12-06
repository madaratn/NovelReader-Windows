// Temporary: how Wikidata describes well-known superhero films, and which query finds them.
const UA = 'NovelReader-catalog/1.0 (https://github.com/madaratn/NovelReader-Windows)'
const ask = async (q) => { const s = Date.now(); const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(120000) }); if (!r.ok) return { error: r.status + ' ' + (await r.text()).slice(0, 300), s: (Date.now() - s) / 1000 }; const j = await r.json(); return { rows: j.results.bindings, s: (Date.now() - s) / 1000 } }
const FILMS = { 'The Dark Knight': 'tt0468569', 'Batman Begins': 'tt0372784', 'Logan': 'tt3315342', 'Unbreakable': 'tt0217869', 'Krrish': 'tt0432637', 'Hancock': 'tt0448157', 'The Incredibles': 'tt0317705', 'Watchmen': 'tt0409459', 'Kick-Ass': 'tt1250777', 'Chronicle': 'tt1706593', 'Megamind': 'tt1001526', 'Big Hero 6': 'tt2245084', 'Into the Spider-Verse': 'tt4633694', 'Endgame': 'tt4154796', 'The Batman': 'tt1877830', 'Iron Man': 'tt0371746', 'Wonder Woman': 'tt0451279', 'Man of Steel': 'tt0770828', 'Spider-Man 2002': 'tt0145487', 'X-Men 2000': 'tt0120903' }
// What Wikidata says of some of them
for (const [name, id] of Object.entries(FILMS).slice(0, 13)) {
  const r = await ask(`SELECT ?p ?vl WHERE { ?f wdt:P345 "${id}". VALUES ?p { wdt:P136 wdt:P179 wdt:P144 wdt:P921 wdt:P674 wdt:P31 } ?f ?p ?v. ?v rdfs:label ?vl FILTER(LANG(?vl)="en") }`)
  if (r.error) { console.log(name, 'ERROR', r.error); continue }
  const by = {}; for (const b of r.rows) (by[b.p.value.split('/').pop()] ||= []).push(b.vl.value)
  console.log(name.padEnd(22), JSON.stringify(by).slice(0, 700))
}
const c = await ask(`SELECT ?c ?cl ?p ?vl WHERE { VALUES ?c { wd:Q2695156 wd:Q79037 wd:Q79015 wd:Q186422 } VALUES ?p { wdt:P106 wdt:P1080 wdt:P31 } ?c ?p ?v. ?v rdfs:label ?vl FILTER(LANG(?vl)="en") ?c rdfs:label ?cl FILTER(LANG(?cl)="en") }`)
const byc = {}; for (const b of c.rows || []) ((byc[b.cl.value] ||= {})[b.p.value.split('/').pop()] ||= []).push(b.vl.value)
console.log('characters', JSON.stringify(byc).slice(0, 1500))
const SEL = 'SELECT ?imdb (SAMPLE(?l) AS ?label) (MAX(?sl) AS ?links) WHERE { '
const TAIL = ` ?f wdt:P31/wdt:P279* wd:Q11424; wdt:P345 ?imdb; wikibase:sitelinks ?sl. ?f rdfs:label ?l FILTER(LANG(?l)="en") } GROUP BY ?imdb ORDER BY DESC(?links) LIMIT 2000`
const report = (name, res, want) => {
  if (res.error) return console.log(name.padEnd(30), 'ERROR', res.error, res.s + 's')
  const ids = new Set(res.rows.map(b => b.imdb.value))
  const missing = Object.entries(want).filter(([, id]) => !ids.has(id)).map(([n]) => n)
  console.log(name.padEnd(30), String(res.rows.length).padStart(5), 'titles', res.s.toFixed(1) + 's', 'missing:', missing.join(', ') || 'none', '| top:', res.rows.slice(0, 8).map(b => b.label.value).join(' / '))
}
const variants = {
  'A characters occupation hero': '{ ?f wdt:P674 ?c. ?c wdt:P106 wd:Q188784 }',
  'B characters Marvel/DC': '{ ?f wdt:P674 ?c. ?c wdt:P1080 ?u. ?u rdfs:label ?ul FILTER(LANG(?ul)="en" && (CONTAINS(?ul, "Marvel") || CONTAINS(?ul, "DC "))) }',
  'C main subject hero': '{ ?f wdt:P921 wd:Q188784 }',
  'D series with hero genre': '{ ?f wdt:P179 ?s. ?s wdt:P136/wdt:P279* wd:Q1535153 }',
  'E genre (now)': '{ ?f wdt:P136/wdt:P279* wd:Q1535153 }',
}
for (const [k, q] of Object.entries(variants)) report(k, await ask(SEL + q + TAIL), FILMS)
report('E|A|C|D', await ask(SEL + Object.values(variants).filter((_, i) => i !== 1).join(' UNION ') + TAIL), FILMS)
