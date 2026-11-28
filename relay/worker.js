// NovelReader's automatic relay (Cloudflare Worker).
// When two connections cannot reach each other (4G, strict routers, school or company
// networks), the calls of Watch together and the link between the PC and the phone go
// through a relay (a TURN server). This Worker hands the app short-lived access to
// Cloudflare's TURN service:
//  - the TURN key stays here, in the Worker's secrets (TURN_KEY_ID, TURN_KEY_API_TOKEN),
//    never in the app or in the repository;
//  - an access is valid for a day (TTL), and each address may ask a few times a minute;
//  - GET /ice -> { iceServers: [...], ttl, expires }   GET /health -> "ok".
// Deployed by .github/workflows/deploy-relay.yml (relay/deploy.cjs).
const TTL = 24 * 3600

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Cache-Control': 'no-store' }
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (url.pathname === '/health') return new Response('ok', { headers: CORS })
    if (url.pathname !== '/ice' || req.method !== 'GET') return json({ error: 'Not found' }, 404)
    // A few requests a minute per address: plenty for a party, not for a scraper.
    if (env.LIMIT) {
      const { success } = await env.LIMIT.limit({ key: req.headers.get('CF-Connecting-IP') || 'unknown' })
      if (!success) return json({ error: 'Too many requests, try again in a minute.' }, 429)
    }
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return json({ error: 'The relay is not set up yet.' }, 503)
    let r
    try {
      r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST', headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: TTL })
      })
    } catch (e) { return json({ error: 'The relay does not answer.' }, 502) }
    if (!r.ok) return json({ error: `The relay refused (${r.status}).` }, 502)
    const data = await r.json().catch(() => ({}))
    // Port 53 is blocked by browsers: a TURN address on it only times out.
    const servers = [].concat(data.iceServers || [])
      .map(s => ({ ...s, urls: [].concat(s.urls || []).filter(u => typeof u === 'string' && !/:53(\?|$)/.test(u)) }))
      .filter(s => s.urls.length)
    if (!servers.some(s => s.urls.some(u => /^turns?:/.test(u)))) return json({ error: 'The relay gave no address.' }, 502)
    return json({ iceServers: servers, ttl: TTL, expires: Date.now() + TTL * 1000 })
  }
}
