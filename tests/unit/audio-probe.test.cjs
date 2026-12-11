// What a stream says of its audio language, read before it plays (src/lib/audio-probe.ts), on small
// videos made with ffmpeg (tests/unit/fixtures/audio): MPEG-TS, fMP4, MP4, Matroska, HLS playlists
// (also encrypted with AES-128), DASH.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs'), path = require('path'), crypto = require('crypto'), esbuild = require('esbuild')

const load = file => { const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/' + file)], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require); return m.exports }
const P = load('audio-probe.ts')
const F = name => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/audio', name)))

test('MPEG-TS: the language of each audio stream, from the PMT', () => {
  assert.deepEqual(P.tsAudioLangs(F('hin.ts')), ['hin'])
  assert.deepEqual(P.tsAudioLangs(F('eng-hin.ts')), ['eng', 'hin'])
  assert.deepEqual(P.tsAudioLangs(F('nolang.ts')), [])
  assert.deepEqual(P.tsAudioLangs(F('hin.ts').subarray(5)), ['hin']) // not starting on a packet
})

test('MP4 and fMP4: the sound tracks\' language (mdhd); null when the moov is not there', () => {
  assert.deepEqual(P.mp4AudioLangs(F('jpn-faststart.mp4')), ['jpn'])
  assert.deepEqual(P.mp4AudioLangs(F('fmp4/init.mp4')), ['eng'])
  assert.deepEqual(P.mp4AudioLangs(F('fre.mp4')), ['fre'])
  assert.equal(P.mp4AudioLangs(moovAtEnd().subarray(0, 900)), null)
  // The video track of the player's test stream is not a sound track ('und').
  assert.deepEqual(P.mp4AudioLangs(new Uint8Array(fs.readFileSync(path.join(__dirname, '../ui/fixtures/hls/init.mp4')))), [])
})

test('Matroska: the audio tracks, with their language', () => {
  assert.deepEqual(P.mkvAudioLangs(F('hin-eng.mkv')), ['hin', 'eng'])
  assert.deepEqual(P.mkvAudioLangs(F('hin.ts')), [])
})

test('HLS master playlists and DASH: the audio renditions, the default one first', () => {
  const master = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="eng",DEFAULT=NO,URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Hindi",LANGUAGE="hin",DEFAULT=YES\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="French",LANGUAGE="fre",URI="fr.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nv.m3u8\n'
  assert.deepEqual(P.hlsAudio(master), { tags: ['eng', 'hin'], first: 'hin' })
  assert.equal(P.hlsAudio('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n'), null)
  assert.deepEqual(P.hlsAudio('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Tamil"'), { tags: ['Tamil'], first: 'Tamil' })
  const mpd = '<MPD><Period><AdaptationSet contentType="video"/><AdaptationSet mimeType="audio/mp4" lang="hi"></AdaptationSet><AdaptationSet contentType="audio" lang="en"/></Period></MPD>'
  assert.deepEqual(P.dashAudioLangs(mpd), ['hi', 'en'])
})

test('an AES-128 segment: its start is decrypted on its own', async () => {
  const plain = Buffer.from(F('hin.ts')), key = crypto.randomBytes(16), iv = crypto.randomBytes(16)
  const c = crypto.createCipheriv('aes-128-cbc', key, iv), enc = Buffer.concat([c.update(plain), c.final()])
  const start = await P.decryptStart(new Uint8Array(enc.subarray(0, 4100)), new Uint8Array(key), new Uint8Array(iv))
  assert.equal(start.length, 4096)
  assert.deepEqual(Buffer.from(start), plain.subarray(0, 4096))
  assert.deepEqual(P.tsAudioLangs(start), ['hin'])
})

// Streams through the engine: a fake fetch answers as the engine would.
function engine(files) {
  const asked = []
  global.fetch = async (url, o = {}) => {
    const u = String(url), range = o.headers?.Range || ''
    asked.push(u + (range ? ' ' + range : ''))
    const body = files[u.replace(/^http:\/\/127\.0\.0\.1:4567/, '')]
    if (body === undefined) return new Response('', { status: 404 })
    if (typeof body === 'string') return new Response(body)
    let b = Buffer.from(body), m = /bytes=(\d*)-(\d*)/.exec(range)
    if (m) { if (m[1] === '' && m[2]) b = b.subarray(Math.max(0, b.length - Number(m[2]))); else b = b.subarray(Number(m[1]), m[2] ? Number(m[2]) + 1 : undefined); return new Response(b, { status: 206 }) }
    return new Response(b)
  }
  return asked
}
const E = p => 'http://127.0.0.1:4567' + p

test('probe: an HLS master without audio names → its variant → the first segment, decrypted', async () => {
  const key = crypto.randomBytes(16), plain = Buffer.from(F('eng-hin.ts'))
  const iv = Buffer.alloc(16); iv.writeUInt32BE(7, 12) // the media sequence number
  const c = crypto.createCipheriv('aes-128-cbc', key, iv), enc = Buffer.concat([c.update(plain), c.final()])
  const asked = engine({
    '/api/v1/hls?u=master': '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/api/v1/hls?u=variant\n',
    '/api/v1/hls?u=variant': '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n#EXT-X-KEY:METHOD=AES-128,URI="/api/v1/proxy?u=key"\n#EXTINF:2,\n/api/v1/proxy?u=seg0\n#EXT-X-ENDLIST\n',
    '/api/v1/proxy?u=key': key,
    '/api/v1/proxy?u=seg0': enc,
  })
  assert.deepEqual(await P.probeAudio(E('/api/v1/hls?u=master')), { tags: ['eng', 'hin'], first: 'eng', from: 'stream' })
  assert.ok(asked.some(a => a.endsWith('seg0 bytes=0-65535')), 'only the start of the segment')
  // Asked once: the second time comes from what was kept.
  const n = asked.length
  assert.equal(P.probedAudio(E('/api/v1/hls?u=master')).tags.length, 2)
  await P.probeAudio(E('/api/v1/hls?u=master'))
  assert.equal(asked.length, n)
})

// An MP4 whose moov comes after 300 kB of video: ftyp, a big mdat, then the moov.
function moovAtEnd() {
  const b = Buffer.from(F('fre.mp4')), ftyp = b.subarray(0, b.readUInt32BE(0))
  const at = b.indexOf('moov') - 4, moov = b.subarray(at, at + b.readUInt32BE(at))
  const mdat = Buffer.alloc(300008); mdat.writeUInt32BE(300008, 0); mdat.write('mdat', 4)
  return Buffer.concat([ftyp, mdat, moov])
}
test('probe: fMP4 (init segment), a Matroska file, an MP4 whose moov is at the end, nothing to say', async () => {
  engine({
    '/api/v1/hls?u=f': '#EXTM3U\n#EXT-X-MAP:URI="/api/v1/proxy?u=init"\n#EXTINF:2,\n/api/v1/proxy?u=s\n',
    '/api/v1/proxy?u=init': F('fmp4/init.mp4'),
    '/api/v1/proxy?u=mkv': F('hin-eng.mkv'),
    '/api/v1/proxy?u=end': moovAtEnd(),
    '/api/v1/proxy?u=none': F('nolang.ts'),
  })
  assert.deepEqual((await P.probeAudio(E('/api/v1/hls?u=f'))).tags, ['eng'])
  assert.deepEqual(await P.probeAudio(E('/api/v1/proxy?u=mkv')), { tags: ['hin', 'eng'], first: 'hin', from: 'file' })
  assert.deepEqual((await P.probeAudio(E('/api/v1/proxy?u=end'))).tags, ['fre'])
  assert.equal(await P.probeAudio(E('/api/v1/proxy?u=none')), null)
  assert.equal(await P.probeAudio(E('/api/v1/proxy?u=missing')), null)
})
