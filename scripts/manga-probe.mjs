// A throwaway probe: what MangaDex answers to the same request sent with different headers
// (the app's on PC, a phone WebView's, a plain program's): its API and its cover pictures.
const sleep = ms => new Promise(r => setTimeout(r, ms))
const NR = 'NovelReader/0.85.0 (+https://github.com/madaratn/NovelReader-Windows)'
const WV = 'Mozilla/5.0 (Linux; Android 14; sdk_gphone64_x86_64 Build/UE1A.230829.036; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36'
const EL = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) NovelReader/0.85.0 Chrome/132.0.6834.210 Electron/34.5.8 Safari/537.36'
const CH = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
const DV = 'Dalvik/2.1.0 (Linux; U; Android 14; Pixel 7 Build/UQ1A.240205.002)'
const IMG = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image', accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8' }
const CHUA = { 'sec-ch-ua': '"Chromium";v="131", "Android WebView";v="131", "Not_A Brand";v="24"', 'sec-ch-ua-mobile': '?1', 'sec-ch-ua-platform': '"Android"' }
async function ask(label, url, headers) {
  try {
    const r = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(20000) })
    const b = Buffer.from(await r.arrayBuffer()), type = r.headers.get('content-type') || ''
    const text = /json|text|html/.test(type) ? b.toString('utf8').replace(/\s+/g, ' ').slice(0, 110) : b.subarray(0, 6).toString('hex')
    console.log((r.status + '').padEnd(4), type.split(';')[0].padEnd(18), String(b.length).padStart(7), 'B |', label.padEnd(46), '|', text)
  } catch (e) { console.log('ERR ', ''.padEnd(18), ''.padStart(9), '|', label.padEnd(46), '|', String(e?.cause?.code || e?.message || e)) }
  await sleep(350)
}
const api = 'https://api.mangadex.org/manga?limit=1&includes[]=cover_art&contentRating[]=safe&order[followedCount]=desc'
const j = await (await fetch(api, { headers: { 'User-Agent': NR } })).json()
const m = j.data[0], file = m.relationships.find(r => r.type === 'cover_art').attributes.fileName
const cover = 'https://uploads.mangadex.org/covers/' + m.id + '/' + file + '.256.jpg'
console.log('node', process.version, process.platform, '\ncover:', cover, '\n')
console.log('--- API')
await ask('node default', api, {})
await ask('NovelReader UA', api, { 'User-Agent': NR })
await ask('NovelReader UA + Accept json', api, { 'User-Agent': NR, Accept: 'application/json' })
await ask('WebView UA', api, { 'User-Agent': WV })
await ask('WebView UA + Accept json', api, { 'User-Agent': WV, Accept: 'application/json' })
await ask('WebView UA + Referer localhost', api, { 'User-Agent': WV, Accept: 'application/json', Referer: 'https://localhost/' })
await ask('WebView UA + Referer + Origin', api, { 'User-Agent': WV, Accept: 'application/json', Referer: 'https://localhost/', Origin: 'https://localhost' })
await ask('WebView UA + Referer + X-Requested-With', api, { 'User-Agent': WV, Accept: 'application/json', Referer: 'https://localhost/', 'X-Requested-With': 'io.github.madaratn.novelreader' })
await ask('WebView UA + Referer + sec-ch-ua', api, { 'User-Agent': WV, Accept: 'application/json', Referer: 'https://localhost/', ...CHUA })
await ask('WebView UA + all + sec-fetch same-origin', api, { 'User-Agent': WV, Accept: 'application/json', Referer: 'https://localhost/', ...CHUA, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', 'X-Requested-With': 'io.github.madaratn.novelreader' })
await ask('NovelReader UA + Referer localhost', api, { 'User-Agent': NR, Accept: 'application/json', Referer: 'https://localhost/' })
await ask('NovelReader UA + Origin localhost', api, { 'User-Agent': NR, Accept: 'application/json', Origin: 'https://localhost' })
await ask('NovelReader UA + sec-ch-ua + sec-fetch', api, { 'User-Agent': NR, Accept: 'application/json', ...CHUA, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' })
await ask('Dalvik UA', api, { 'User-Agent': DV, Accept: 'application/json' })
await ask('Electron UA', api, { 'User-Agent': EL })
await ask('Chrome UA', api, { 'User-Agent': CH })
console.log('--- cover')
await ask('node default', cover, {})
await ask('NovelReader UA', cover, { 'User-Agent': NR })
await ask('NovelReader UA + image sec-fetch', cover, { 'User-Agent': NR, ...IMG })
await ask('Electron UA', cover, { 'User-Agent': EL })
await ask('Electron UA + image sec-fetch', cover, { 'User-Agent': EL, ...IMG })
await ask('Electron UA + sec-fetch + Referer mangadex', cover, { 'User-Agent': EL, ...IMG, Referer: 'https://mangadex.org/' })
await ask('Chrome UA', cover, { 'User-Agent': CH })
await ask('Chrome UA + image sec-fetch', cover, { 'User-Agent': CH, ...IMG })
await ask('Chrome UA + sec-fetch same-site + Referer md', cover, { 'User-Agent': CH, ...IMG, 'sec-fetch-site': 'same-site', Referer: 'https://mangadex.org/' })
await ask('WebView UA', cover, { 'User-Agent': WV })
await ask('WebView UA + image sec-fetch', cover, { 'User-Agent': WV, ...IMG, ...CHUA })
await ask('WebView UA + sec-fetch + Referer localhost', cover, { 'User-Agent': WV, ...IMG, ...CHUA, Referer: 'https://localhost/' })
await ask('WebView UA + X-Requested-With', cover, { 'User-Agent': WV, ...IMG, 'X-Requested-With': 'io.github.madaratn.novelreader' })
await ask('Dalvik UA', cover, { 'User-Agent': DV })
await ask('no UA at all', cover, { 'User-Agent': '' })
