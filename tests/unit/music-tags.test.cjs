// src/lib/music-tags.ts: what an audio file says about itself (Music section).
const test = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/music-tags.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { readTags, latin } = m.exports
const dir = path.join(__dirname, '../ui/fixtures/music')
const file = name => new Blob([fs.readFileSync(path.join(dir, name))])

test('MP3 (ID3 v2.3): title, artist, album, number, year and the cover', async () => {
  const t = await readTags(file('01 first.mp3'))
  assert.strictEqual(t.title, 'First Light')
  assert.strictEqual(t.artist, 'The Testers')
  assert.strictEqual(t.album, 'Test Album')
  assert.strictEqual(t.track, 1)
  assert.strictEqual(t.year, 2021)
  assert.ok(t.picture && t.picture.mime === 'image/png' && t.picture.data.length > 100, 'cover')
})

test('MP3 (ID3 v2.4, UTF-8): a long title, read whole', async () => {
  const t = await readTags(file('02 second.mp3'))
  assert.strictEqual(t.title, 'Second Wind, a title long enough to be cut on a phone screen')
  assert.strictEqual(t.track, 2)
})

test('Arabic saved as Windows-1256 but marked Latin-1 is read in Arabic', async () => {
  const t = await readTags(file('arabic.mp3'))
  assert.strictEqual(t.title, 'تملي معاك')
  assert.strictEqual(t.artist, 'عمرو دياب')
  // Real Latin-1 stays Latin-1, and UTF-8 bytes in a Latin-1 field are read as UTF-8.
  assert.strictEqual(latin(new Uint8Array([0x43, 0x61, 0x66, 0xe9])), 'Café')
  assert.strictEqual(latin(new TextEncoder().encode('Été à Tunis')), 'Été à Tunis')
})

test('M4A (MP4 atoms): Arabic in UTF-8, and the cover', async () => {
  const t = await readTags(file('song.m4a'))
  assert.strictEqual(t.title, 'كيفك إنت')
  assert.strictEqual(t.artist, 'فيروز')
  assert.strictEqual(t.album, 'كيفك إنت')
  assert.ok(t.picture && t.picture.data.length > 100, 'cover')
})

test('FLAC and OGG: Vorbis comments', async () => {
  const f = await readTags(file('tune.flac'))
  assert.deepStrictEqual([f.title, f.artist, f.album, f.track], ['Flac Tune', 'Lossless Band', 'Pure', 3])
  const o = await readTags(file('tune.ogg'))
  assert.deepStrictEqual([o.title, o.artist], ['Ogg Tune', 'Open Band'])
})

test('no tags, or not audio at all: an empty answer, never an error', async () => {
  assert.deepStrictEqual(await readTags(file('Nina Simone - Sinnerman.wav')), {})
  assert.deepStrictEqual(await readTags(file('not-audio.mp3')), {})
  assert.deepStrictEqual(await readTags(new Blob([new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f])])), {})
})
