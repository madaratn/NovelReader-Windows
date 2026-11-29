// Searching words the way a person means them (src/lib/text-search.ts): capitals, accents,
// Arabic vowels and letter forms, quotes and spaces set aside; matches point back at the original.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/text-search.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { foldText, foldQuery, findAll, snippet } = m.exports
const find = (text, q) => findAll(foldText(text), foldQuery(q)).map(([a, b]) => text.slice(a, b))

test('capitals and accents do not matter; the original words come back', () => {
  assert.deepEqual(find('Élodie regarda Elodie, puis ÉLODIE.', 'elodie'), ['Élodie', 'Elodie', 'ÉLODIE'])
  assert.deepEqual(find('Le garçon et la Garçonne', 'GARCON'), ['garçon', 'Garçon'])
  // An accent written as its own mark after the letter stays with its letter.
  assert.deepEqual(find('Café noir', 'cafe'), ['Café'])
})

test('Arabic: short vowels, hamza forms, alef maqsura, ta marbuta and the stretching mark set aside', () => {
  assert.deepEqual(find('قَالَ أَحْمَدُ: إِنَّهُ هُنَا', 'احمد'), ['أَحْمَدُ'])
  assert.deepEqual(find('ذهب إلى المدرسة', 'الي'), ['إلى'])
  assert.deepEqual(find('مدرسة جميلة', 'مدرسه'), ['مدرسة'])
  assert.deepEqual(find('جمـــيل جدا', 'جميل'), ['جمـــيل'])
  assert.deepEqual(find('ٱلْحَمْدُ', 'الحمد'), ['ٱلْحَمْدُ'])
})

test('quotes and spaces: curly or straight, one space or a line break', () => {
  assert.deepEqual(find('It’s the dark\n  night.', "it's the dark night"), ['It’s the dark\n  night'])
  assert.deepEqual(find('“Hello,” he said.', '"hello,"'), ['“Hello,”'])
  assert.deepEqual(find('nothing here', 'missing'), [])
  assert.deepEqual(find('aaaa', 'aa'), ['aa', 'aa'])                    // (one after the other, not overlapping)
})

test('a few words around a match, cut at spaces', () => {
  const t = 'The lantern light trembled across the old stone corridor as the travellers paused to listen to the wind.'
  const [a, b] = findAll(foldText(t), foldQuery('stone'))[0]
  const [before, hit, after] = snippet(t, a, b, 20)
  assert.equal(hit, 'stone'); assert.ok(before.startsWith('…') && before.endsWith('old ')); assert.ok(after.startsWith(' corridor') && after.endsWith('…'))
})
