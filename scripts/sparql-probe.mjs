// Temporary: Cinemeta pages of a few titles.
for (const [kind, id] of [['series', 'tt6741278'], ['series', 'tt3322312'], ['movie', 'tt8579674']]) {
  const r = await fetch(`https://v3-cinemeta.strem.io/meta/${kind}/${id}.json`); const t = await r.text()
  let m = {}; try { m = JSON.parse(t).meta || {} } catch {}
  console.log('meta', kind, id, r.status, JSON.stringify({ name: m.name, year: m.year || m.releaseInfo, genres: m.genres, rating: m.imdbRating }), t.slice(0, 120))
}
for (const q of ['Daredevil', 'Invincible']) { const r = await fetch(`https://v3-cinemeta.strem.io/catalog/series/top/search=${q}.json`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) NovelReader/0.66.1 Chrome/134.0.6998.205 Electron/35.7.5 Safari/537.36', Accept: 'application/json' } }); const j = await r.json(); console.log('search with the app UA', q, JSON.stringify((j.metas || []).slice(0, 5).map(m => [m.imdb_id || m.id, m.name, m.releaseInfo]))) }
