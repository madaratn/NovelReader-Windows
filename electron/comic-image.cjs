// A picture of a chapter made of pictures (manhwa, manga, webtoons), asked for the way the
// source's own page would (src/features/comic.tsx falls back to this when the site refuses
// the picture to the app): through the book sources' session (its cookies, a plain browser
// identity), saying it comes from the source's site. Only web sites (not this PC or the home
// network), only pictures, 25 MB at most.
const MAX = 25 * 1024 * 1024

// What the bytes are, when the site does not say (or says something else).
function sniff(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length > 6 && b.toString('ascii', 0, 3) === 'GIF') return 'image/gif'
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (b.length > 12 && b.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]$/.test(b.toString('ascii', 8, 12))) return 'image/avif'
  return ''
}

// `agentFor(url)`: the name to ask under, for the sites that refuse a browser's (MangaDex:
// manga-fetch.cjs); nothing for the others.
async function comicImage(web, url, referer, agentFor = () => '') {
  if (!web) throw new Error('The sources are not ready yet.')
  url = String(url || '')
  if (!/^https?:\/\//i.test(url) || !web.allowed(url)) throw new Error('This address is not allowed.')
  const headers = { Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' }
  // (Chromium does not let a request say where it comes from: the header travels under another
  // name and is put back just before the request leaves, see electron/book-web.cjs.)
  const agent = String(agentFor(url) || '')
  if (agent) headers['x-nr-h-User-Agent'] = agent
  else if (/^https?:\/\/[^\s]+$/i.test(String(referer || ''))) headers['x-nr-h-Referer'] = String(referer)
  const r = await web.fetch(url, { headers })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  const data = Buffer.from(await r.arrayBuffer())
  if (data.length > MAX) throw new Error('This picture is too large.')
  const said = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const type = /^image\/[\w.+-]+$/.test(said) && said !== 'image/svg+xml' ? said : sniff(data)
  if (!type) throw new Error('This is not a picture.')
  return { type, data }
}

module.exports = { comicImage, sniff }
