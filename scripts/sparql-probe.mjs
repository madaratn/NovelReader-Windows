// Temporary: which Wikidata query finds the superhero films and series people expect.
const UA = 'NovelReader-catalog/1.0 (https://github.com/madaratn/NovelReader-Windows)'
const ask = async (q) => { const s = Date.now(); const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA }, signal: AbortSignal.timeout(120000) }); if (!r.ok) return { error: r.status + ' ' + (await r.text()).slice(0, 300), s: (Date.now() - s) / 1000 }; const j = await r.json(); return { rows: j.results.bindings, s: (Date.now() - s) / 1000 } }
const SEL = 'SELECT ?imdb (SAMPLE(?l) AS ?label) (MIN(YEAR(?d)) AS ?year) (MAX(?sl) AS ?links) WHERE { '
const TAIL = (date) => ` wdt:P345 ?imdb; wikibase:sitelinks ?sl. OPTIONAL{?f wdt:${date} ?d} ?f rdfs:label ?l FILTER(LANG(?l)="en") } GROUP BY ?imdb ORDER BY DESC(?links) LIMIT 1200`
const FILMS = { 'The Dark Knight': 'tt0468569', 'Batman Begins': 'tt0372784', 'Logan': 'tt3315342', 'Unbreakable': 'tt0217869', 'Krrish': 'tt0432637', 'Hancock': 'tt0448157', 'The Incredibles': 'tt0317705', 'Watchmen': 'tt0409459', 'Kick-Ass': 'tt1250777', 'Chronicle': 'tt1706593', 'Megamind': 'tt1001526', 'Big Hero 6': 'tt2245084', 'Into the Spider-Verse': 'tt4633694', 'Endgame': 'tt4154796', 'Joker': 'tt7286456', 'The Batman': 'tt1877830', 'Superman 2025': 'tt5950044', 'Thunderbolts*': 'tt20969586', 'Fantastic Four 2025': 'tt10676052', 'Deadpool & Wolverine': 'tt6263850' }
const SERIES = { 'The Boys': 'tt1190634', 'Daredevil': 'tt3322312', 'Loki': 'tt9140554', 'Peacemaker': 'tt13146488', 'Invincible': 'tt6741278', 'Umbrella Academy': 'tt1312171', 'Smallville': 'tt0279600', 'Arrow': 'tt2193021', 'The Flash': 'tt3107288', 'Gotham': 'tt3749900', 'Lanterns': 'tt21064584', 'Gen V': 'tt13159924', 'WandaVision': 'tt9140560', 'Batman TAS': 'tt0103359', 'Heroes': 'tt0813715' }
const report = (name, res, want) => {
  if (res.error) return console.log(name.padEnd(28), 'ERROR', res.error, res.s + 's')
  const ids = new Set(res.rows.map(b => b.imdb.value))
  const missing = Object.entries(want).filter(([, id]) => !ids.has(id)).map(([n]) => n)
  console.log(name.padEnd(28), String(res.rows.length).padStart(5), 'titles', res.s.toFixed(1) + 's', 'missing:', missing.join(', ') || 'none')
}
const variants = {
  'films genre': SEL + '?f wdt:P31/wdt:P279* wd:Q11424; wdt:P136/wdt:P279* wd:Q1535153;' + TAIL('P577'),
  'films genre|characters': SEL + '{ ?f wdt:P136/wdt:P279* wd:Q1535153 } UNION { ?f wdt:P674 ?c. ?c wdt:P31 wd:Q188784 } ?f wdt:P31/wdt:P279* wd:Q11424;' + TAIL('P577'),
  'films genre|characters*': SEL + '{ ?f wdt:P136/wdt:P279* wd:Q1535153 } UNION { ?f wdt:P674 ?c. ?c wdt:P31/wdt:P279* wd:Q188784 } ?f wdt:P31/wdt:P279* wd:Q11424;' + TAIL('P577'),
  'films genre|based on hero': SEL + '{ ?f wdt:P136/wdt:P279* wd:Q1535153 } UNION { ?f wdt:P674 ?c. ?c wdt:P31 wd:Q188784 } UNION { ?f wdt:P144 ?w. ?w wdt:P31/wdt:P279* wd:Q1114461; wdt:P136 wd:Q1535153 } ?f wdt:P31/wdt:P279* wd:Q11424;' + TAIL('P577'),
}
const seriesVariants = {
  'series genre': SEL + 'VALUES ?genre { wd:Q141622854 wd:Q1535153 } ?f wdt:P31/wdt:P279* wd:Q5398426; wdt:P136 ?genre;' + TAIL('P580'),
  'series genre|characters': SEL + '{ VALUES ?genre { wd:Q141622854 wd:Q1535153 } ?f wdt:P136 ?genre } UNION { ?f wdt:P674 ?c. ?c wdt:P31 wd:Q188784 } ?f wdt:P31/wdt:P279* wd:Q5398426;' + TAIL('P580'),
  'series genre*|characters': SEL + '{ ?f wdt:P136/wdt:P279* wd:Q1535153 } UNION { ?f wdt:P136 wd:Q141622854 } UNION { ?f wdt:P674 ?c. ?c wdt:P31 wd:Q188784 } ?f wdt:P31/wdt:P279* wd:Q5398426;' + TAIL('P580'),
}
for (const [id, label] of [['Q2695156', 'Batman'], ['Q79015', 'Superman'], ['Q79037', 'Spider-Man']]) {
  const r = await ask(`SELECT ?t ?tl WHERE { wd:${id} wdt:P31 ?t. ?t rdfs:label ?tl FILTER(LANG(?tl)="en") }`)
  console.log(label, 'is a:', r.error || r.rows.map(b => b.tl.value).join(', '))
}
for (const [k, q] of Object.entries(variants)) report(k, await ask(q), FILMS)
for (const [k, q] of Object.entries(seriesVariants)) report(k, await ask(q), SERIES)
