// electron/media-stream.cjs: the PC's relay for online music (nrstream://audio/?u=<address>).
// Public hosts only, audio only, the Range goes on. A local server plays the online host: its name
// is "resolved" to a public address, and the relay's fetch is pointed at the local server.
const test = require('node:test')
const assert = require('node:assert')
const http = require('node:http')
const { createMediaStream, publicUrl, privateAddress } = require('../../electron/media-stream.cjs')

test('addresses that are not the public internet', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.0.8', '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '[::1]', 'not an ip'])
    assert.strictEqual(privateAddress(ip), true, ip)
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '93.184.216.34', '2001:4860:4860::8888', '2a00:1450:4007:80e::200e', '::ffff:8.8.8.8'])
    assert.strictEqual(privateAddress(ip), false, ip)
})

test('which addresses may be fetched', async () => {
  const lookup = async host => host === 'home.example' ? [{ address: '192.168.1.10' }] : host === 'both.example' ? [{ address: '8.8.8.8' }, { address: '10.0.0.2' }] : host === 'gone.example' ? Promise.reject(new Error('ENOTFOUND')) : [{ address: '93.184.216.34' }]
  assert.ok(await publicUrl('https://radio.example/live.mp3', lookup))
  assert.ok(await publicUrl('http://8.8.8.8:8000/stream', lookup))
  for (const u of ['file:///etc/passwd', 'ftp://radio.example/a.mp3', 'javascript:alert(1)', 'http://localhost:8080/', 'http://127.0.0.1/', 'http://[::1]/', 'http://10.0.0.1/x.mp3', 'http://printer/', 'http://nas.local/a.mp3', 'http://router.lan/', 'http://x.internal/', 'http://user:pw@radio.example/', 'http://home.example/', 'http://both.example/', 'http://gone.example/', 'not a url', ''])
    assert.strictEqual(await publicUrl(u, lookup), null, u)
})

function server(handler) {
  return new Promise(res => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => res(s)) })
}
const AUDIO = Buffer.alloc(10000, 7)
// The relay as main.cjs makes it, its fetch pointed at the local server for music.example.
function relay(port) {
  return createMediaStream({
    lookup: async () => [{ address: '93.184.216.34' }],
    fetch: (u, o) => fetch(u.replace(/^http:\/\/music\.example/, 'http://127.0.0.1:' + port), o)
  })
}
const ask = (handle, target, headers = {}) => handle(new Request('nrstream://audio/?u=' + encodeURIComponent(target), { headers }))

test('the relay: audio comes through, with its Range; the rest is refused', async t => {
  let seen = null
  const s = await server((req, res) => {
    seen = req.headers
    if (req.url === '/page.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>'); return }
    if (req.url === '/raw') { res.writeHead(200); res.end(AUDIO); return }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
    if (m) {
      const a = Number(m[1]), b = m[2] ? Number(m[2]) : AUDIO.length - 1
      res.writeHead(206, { 'content-type': 'audio/mpeg', 'content-range': `bytes ${a}-${b}/${AUDIO.length}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes', 'set-cookie': 'id=1' })
      res.end(AUDIO.subarray(a, b + 1)); return
    }
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': AUDIO.length, 'accept-ranges': 'bytes', 'set-cookie': 'id=1' })
    res.end(AUDIO)
  })
  t.after(() => s.close())
  const handle = relay(s.address().port)

  let r = await ask(handle, 'http://music.example/track.mp3')
  assert.strictEqual(r.status, 200)
  assert.strictEqual(r.headers.get('content-type'), 'audio/mpeg')
  assert.strictEqual(r.headers.get('accept-ranges'), 'bytes')
  assert.strictEqual(r.headers.get('set-cookie'), null, 'no cookie comes back')
  assert.strictEqual(Buffer.from(await r.arrayBuffer()).length, AUDIO.length)
  assert.match(seen['user-agent'], /NovelReader/)
  assert.strictEqual(seen.cookie, undefined)

  r = await ask(handle, 'http://music.example/track.mp3', { range: 'bytes=100-199' })
  assert.strictEqual(r.status, 206)
  assert.strictEqual(r.headers.get('content-range'), 'bytes 100-199/10000')
  assert.strictEqual((await r.arrayBuffer()).byteLength, 100)
  assert.strictEqual(seen.range, 'bytes=100-199')

  r = await ask(handle, 'http://music.example/track.mp3', { range: 'bytes=0-1, 5-6' })
  assert.strictEqual(seen.range, undefined, 'a Range of several parts is not passed on')
  await r.arrayBuffer()

  r = await ask(handle, 'http://music.example/raw')
  assert.strictEqual(r.status, 200)
  assert.strictEqual(r.headers.get('content-type'), 'audio/mpeg', 'no type: taken as audio')
  await r.arrayBuffer()

  r = await ask(handle, 'http://music.example/page.html')
  assert.strictEqual(r.status, 415, 'a web page is not audio')

  for (const u of ['http://127.0.0.1:' + s.address().port + '/track.mp3', 'http://localhost/', 'file:///etc/hosts', ''])
    assert.strictEqual((await ask(handle, u)).status, 403, u)
  // No address at all, or a request that is not the scheme's.
  assert.strictEqual((await handle(new Request('nrstream://audio/'))).status, 403)
})

test('the relay: a host that does not answer', async () => {
  const handle = createMediaStream({ lookup: async () => [{ address: '93.184.216.34' }], fetch: async () => { throw new Error('ECONNREFUSED') } })
  assert.strictEqual((await ask(handle, 'https://music.example/a.mp3')).status, 502)
})
