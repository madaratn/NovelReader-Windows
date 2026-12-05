// Online music for the page (src/lib/music-online.ts: radios, Audius, concerts). The page's content
// policy plays only local media, so its online audio comes through the private nrstream:// scheme:
//  - http(s) addresses of public hosts only (no localhost, no home network: the page cannot reach
//    a router or a local service through it);
//  - audio answers only (an HTML or JSON page is refused);
//  - the Range of the request goes on (seeking in a track), and the answer is streamed as it
//    comes (a radio never ends);
//  - no cookies; the page's fetch() cannot use the scheme (media elements only, see main.cjs).
const dns = require('node:dns')
const net = require('node:net')

// IPv4 blocks that are not the public internet: this host, private networks, shared and link-local
// addresses, multicast and reserved.
const BLOCKS_V4 = [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]
const v4 = ip => ip.split('.').reduce((a, x) => ((a << 8) >>> 0) + Number(x), 0) >>> 0
function privateAddress(ip) {
  const a = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (net.isIPv4(a)) { const n = v4(a); return BLOCKS_V4.some(([b, bits]) => ((n ^ v4(b)) >>> (32 - bits)) === 0) }
  if (!net.isIPv6(a)) return true
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a)
  if (mapped) return privateAddress(mapped[1])
  return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || /^ff/.test(a)
}

/** The address, when it may be fetched for the page (public http(s) host), else null. */
async function publicUrl(raw, lookup = dns.promises.lookup) {
  let u
  try { u = new URL(String(raw || '')) } catch { return null }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return null
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === 'localhost' || /\.(localhost|local|internal|lan|home|arpa)$/.test(host) || !host.includes('.') && !net.isIP(host)) return null
  let addrs = []
  if (net.isIP(host)) addrs = [{ address: host }]
  else { try { addrs = await lookup(host, { all: true }) } catch { return null } }
  if (!addrs.length || addrs.some(a => privateAddress(a.address))) return null
  return u
}

const AUDIO = /^(audio\/|application\/ogg|application\/octet-stream|video\/(ogg|webm|mp4))/i
const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag', 'cache-control']

/** protocol.handle('nrstream', createMediaStream({ fetch: net.fetch })): nrstream://audio/?u=<address>. */
function createMediaStream({ fetch, lookup, agent = 'NovelReader (+https://github.com/madaratn/NovelReader-Windows)' }) {
  return async function handle(req) {
    let target = ''
    try { target = new URL(req.url).searchParams.get('u') || '' } catch {}
    const u = await publicUrl(target, lookup)
    if (!u) return new Response('Not allowed', { status: 403 })
    const headers = { 'User-Agent': agent, Accept: 'audio/*,application/ogg;q=0.9,*/*;q=0.5' }
    const range = req.headers.get('range')
    if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range
    let r
    try { r = await fetch(u.href, { headers, credentials: 'omit', redirect: 'follow' }) } catch { return new Response('Unreachable', { status: 502 }) }
    const type = (r.headers.get('content-type') || '').trim()
    if (type && !AUDIO.test(type)) { try { await r.body?.cancel() } catch {} return new Response('Not audio', { status: 415 }) }
    const out = {}
    for (const k of PASS) { const v = r.headers.get(k); if (v) out[k] = v }
    if (!type) out['content-type'] = 'audio/mpeg'
    return new Response(r.body, { status: r.status, headers: out })
  }
}

module.exports = { createMediaStream, publicUrl, privateAddress }
