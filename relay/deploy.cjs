// Deploys NovelReader's automatic relay (relay/worker.js) on the Cloudflare account given by the
// repository secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (.github/workflows/deploy-relay.yml):
//  1. a workers.dev address for the account (made if it has none);
//  2. the Worker itself (wrangler);
//  3. its TURN key, made once and kept in the Worker's secrets (never printed, never in the repository);
//  4. a check that the relay hands out an access, then the address for the app ($GITHUB_OUTPUT url=...).
const { spawnSync } = require('child_process')
const fs = require('fs')
const crypto = require('crypto')

const TOKEN = process.env.CLOUDFLARE_API_TOKEN || '', ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || ''
const NAME = 'novelreader-relay'
const fail = msg => { console.log('::error::' + msg); process.exit(1) }
if (!TOKEN || !ACCOUNT) fail('Add the repository secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (Settings › Secrets and variables › Actions).')
if (!/^[0-9a-f]{32}$/.test(ACCOUNT)) fail('CLOUDFLARE_ACCOUNT_ID does not look like an account ID (32 letters and digits, from the address dash.cloudflare.com/<ID>).')

async function cf(method, path, body) {
  const r = await fetch('https://api.cloudflare.com/client/v4' + path, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!j.success) { const e = new Error((j.errors || []).map(x => x.code + ' ' + x.message).join('; ') || 'HTTP ' + r.status); e.status = r.status; e.codes = (j.errors || []).map(x => x.code); throw e }
  return j.result
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

;(async () => {
  // 1. The account's workers.dev address.
  let sub = ''
  try { sub = (await cf('GET', `/accounts/${ACCOUNT}/workers/subdomain`))?.subdomain || '' } catch (e) { if (e.status === 401 || e.status === 403) fail('The API token is refused: create it from the "Edit Cloudflare Workers" template, with Account › Cloudflare Realtime › Edit added. (' + e.message + ')') }
  if (!sub) {
    const want = 'novelreader-' + crypto.randomBytes(3).toString('hex')
    sub = (await cf('PUT', `/accounts/${ACCOUNT}/workers/subdomain`, { subdomain: want }))?.subdomain || want
    console.log('workers.dev address made: ' + sub + '.workers.dev')
  }
  // 2. The Worker.
  const run = spawnSync('npx', ['--yes', 'wrangler@4', 'deploy'], { cwd: __dirname, stdio: 'inherit', env: process.env })
  if (run.status !== 0) fail('wrangler deploy failed (see above).')
  // 3. Its TURN key, once.
  let names = []
  try { names = ((await cf('GET', `/accounts/${ACCOUNT}/workers/scripts/${NAME}/secrets`)) || []).map(s => s.name) } catch (e) { console.log('Secrets not listed: ' + e.message) }
  if (!names.includes('TURN_KEY_ID') || !names.includes('TURN_KEY_API_TOKEN')) {
    let key
    try { key = await cf('POST', `/accounts/${ACCOUNT}/calls/turn_keys`, { name: NAME }) } catch (e) { fail('The TURN key could not be made: the API token needs Account › Cloudflare Realtime › Edit. (' + e.message + ')') }
    if (!key?.uid || !key?.key) fail('Cloudflare gave no TURN key.')
    console.log('::add-mask::' + key.key)
    await cf('PUT', `/accounts/${ACCOUNT}/workers/scripts/${NAME}/secrets`, { name: 'TURN_KEY_ID', text: key.uid, type: 'secret_text' })
    await cf('PUT', `/accounts/${ACCOUNT}/workers/scripts/${NAME}/secrets`, { name: 'TURN_KEY_API_TOKEN', text: key.key, type: 'secret_text' })
    console.log('TURN key made and kept in the Worker\'s secrets.')
  } else console.log('TURN key already set.')
  // 4. The relay answers (a new workers.dev address takes a moment to be known).
  const url = `https://${NAME}.${sub}.workers.dev`
  let last = ''
  for (let i = 0; i < 24; i++) {
    try {
      const r = await fetch(url + '/ice', { headers: { 'Cache-Control': 'no-store' } })
      const j = await r.json().catch(() => ({}))
      if (r.ok && Array.isArray(j.iceServers) && j.iceServers.some(s => [].concat(s.urls).some(u => /^turns?:/.test(u)))) {
        const urls = j.iceServers.flatMap(s => [].concat(s.urls))
        console.log('The relay answers: ' + urls.length + ' addresses (' + urls.filter(u => /^turn/.test(u)).map(u => u.replace(/\?.*/, '')).filter((u, k, a) => a.indexOf(u) === k).join(', ') + '), valid ' + Math.round((j.ttl || 0) / 3600) + ' h.')
        if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'url=' + url + '\n')
        console.log('Relay address: ' + url)
        return
      }
      last = r.status + ' ' + (j.error || '')
    } catch (e) { last = String(e.message || e) }
    await sleep(5000)
  }
  fail('The relay was deployed but does not hand out an access yet (' + last + '). Try the workflow again in a few minutes.')
})().catch(e => fail(String(e && e.message || e)))
