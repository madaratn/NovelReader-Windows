// src/lib/party-net.ts: how the devices of a watch party reach each other (direct or
// through a relay), the test of the connection, and the relay typed in the options.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/party-net.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { validRelay, iceConfig, relayLabel, linkFromStats, linkLevel, readCandidates, netVerdict, STUN } = m.exports

const stats = list => ({ forEach: f => list.forEach(f) })

test('the path of a connection: direct, or through a relay on either side, with its round trip', () => {
  const pair = (l, r, extra = {}) => stats([
    { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
    { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R', state: 'succeeded', currentRoundTripTime: 0.0426, ...extra },
    { id: 'L', type: 'local-candidate', candidateType: l },
    { id: 'R', type: 'remote-candidate', candidateType: r },
  ])
  assert.deepEqual(linkFromStats(pair('host', 'srflx')), { via: 'direct', rtt: 43 })
  assert.deepEqual(linkFromStats(pair('relay', 'srflx')), { via: 'relay', rtt: 43 })
  assert.deepEqual(linkFromStats(pair('prflx', 'relay')), { via: 'relay', rtt: 43 })
  // No round trip measured yet
  assert.deepEqual(linkFromStats(pair('host', 'host', { currentRoundTripTime: undefined })), { via: 'direct', rtt: null })
  // Without a transport entry (some browsers): the pair that succeeded and was chosen
  assert.deepEqual(linkFromStats(stats([
    { id: 'P1', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R', state: 'failed', nominated: true },
    { id: 'P2', type: 'candidate-pair', localCandidateId: 'L2', remoteCandidateId: 'R', state: 'succeeded', nominated: true, currentRoundTripTime: 0.3 },
    { id: 'L', type: 'local-candidate', candidateType: 'host' },
    { id: 'L2', type: 'local-candidate', candidateType: 'relay' },
    { id: 'R', type: 'remote-candidate', candidateType: 'srflx' },
  ])), { via: 'relay', rtt: 300 })
  // Not connected
  assert.equal(linkFromStats(stats([{ id: 'T', type: 'transport' }])), null)
})

test('how good a round trip is', () => {
  assert.equal(linkLevel(null), '')
  assert.equal(linkLevel(undefined), '')
  assert.equal(linkLevel(40), 'good')
  assert.equal(linkLevel(199), 'good')
  assert.equal(linkLevel(200), 'ok')
  assert.equal(linkLevel(449), 'ok')
  assert.equal(linkLevel(450), 'weak')
})

test('a relay typed in the options: turn or turns addresses, a user and a password', () => {
  assert.deepEqual(validRelay({ urls: ' turn:relay.example.com:3478 ,turns:relay.example.com:443?transport=tcp ', username: ' ali ', credential: 'pw' }),
    { urls: 'turn:relay.example.com:3478 turns:relay.example.com:443?transport=tcp', username: 'ali', credential: 'pw' })
  assert.equal(validRelay({ urls: 'stun:stun.example.com', username: 'a', credential: 'b' }), null)
  assert.equal(validRelay({ urls: 'https://relay.example.com', username: 'a', credential: 'b' }), null)
  assert.equal(validRelay({ urls: 'turn:relay.example.com:3478', username: '', credential: 'b' }), null)
  assert.equal(validRelay({ urls: 'turn:relay.example.com:3478', username: 'a', credential: '' }), null)
  assert.equal(validRelay({ urls: 'turn:relay example.com', username: 'a', credential: 'b' }), null)
  assert.equal(validRelay(null), null)
  assert.equal(validRelay('turn:x'), null)
})

test('the configuration: the STUN servers, then each relay once; the password never in a label', () => {
  const r = { urls: 'turn:relay.example.com:3478 turns:relay.example.com:443?transport=tcp', username: 'ali', credential: 'secret' }
  const c = iceConfig([r, null, { ...r }], 'relay')
  assert.equal(c.iceTransportPolicy, 'relay')
  assert.equal(c.iceServers.length, STUN.length + 1)
  assert.deepEqual(c.iceServers[STUN.length], { urls: ['turn:relay.example.com:3478', 'turns:relay.example.com:443?transport=tcp'], username: 'ali', credential: 'secret' })
  assert.equal(iceConfig([]).iceTransportPolicy, 'all')
  const label = relayLabel(r)
  assert.ok(label.includes('relay.example.com'))
  assert.ok(!label.includes('secret') && !label.includes('ali'))
})

test('test of the connection: public address, an address that changes for every contact, the relay', () => {
  const host = 'candidate:1 1 udp 2122260223 192.168.1.20 52000 typ host generation 0'
  const sx = (port, base = 52000) => `candidate:2 1 udp 1686052607 81.2.69.160 ${port} typ srflx raddr 192.168.1.20 rport ${base} generation 0`
  const relay = 'candidate:3 1 udp 41885439 203.0.113.7 61000 typ relay raddr 81.2.69.160 rport 52000 generation 0'
  // Home network: one public address, the same for both STUN servers
  assert.deepEqual(readCandidates([host, sx(52000)], false), { public: true, changing: false, relay: { set: false, udp: false, tcp: false, tls: false } })
  // 4G: a new port for each server, from the same socket
  assert.equal(readCandidates([host, sx(40001), sx(40007)], false).changing, true)
  // A STUN server did not answer: unknown
  assert.equal(readCandidates([host, sx(40001)], false, [], true).changing, null)
  // UDP blocked: no public address
  assert.equal(readCandidates([host], false).public, false)
  // The relay answered over UDP, and over TLS (seen in the statistics only)
  const r = readCandidates([host, sx(52000), relay], true, [{ type: 'local-candidate', candidateType: 'relay', relayProtocol: 'tls' }])
  assert.deepEqual(r.relay, { set: true, udp: true, tcp: false, tls: true })
})

test('what the test means', () => {
  const n = (o = {}) => ({ public: true, changing: false, relay: { set: false, udp: false, tcp: false, tls: false }, ms: 100, errors: [], ...o })
  assert.equal(netVerdict(n()), 'good')
  assert.equal(netVerdict(n({ changing: true })), 'relay-needed')
  assert.equal(netVerdict(n({ public: false, changing: null })), 'blocked')
  assert.equal(netVerdict(n({ relay: { set: true, udp: false, tcp: false, tls: false } })), 'relay-broken')
  assert.equal(netVerdict(n({ changing: true, relay: { set: true, udp: false, tcp: true, tls: false } })), 'good-relay')
  assert.equal(netVerdict(n({ public: false, relay: { set: true, udp: false, tcp: false, tls: true } })), 'good-relay')
})
