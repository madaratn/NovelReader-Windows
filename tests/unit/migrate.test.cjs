// src/lib/migrate.ts: a novel moved to another source: which chapter is which, and where the reader lands.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path')
const esbuild = require('esbuild')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/migrate.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { chapterNo, landing, sameChapters } = m.exports

test('chapter numbers in the names sources give (several languages and forms)', () => {
  const cases = [
    ['Chapter 12: The Road', 12], ['Ch.13', 13], ['Ch. 14 - Night', 14], ['chapter 1203 - 5 years later', 1203],
    ['الفصل ١٥', 15], ['الفصل 16 - العودة', 16], ['第17章 归来', 17], ['第18話', 18], ['Chapitre 19', 19], ['Capítulo 20', 20],
    ['Глава 21', 21], ['Episode 22', 22], ['Vol. 3 Chapter 23', 23], ['Volume 2 - Chapter 24.5', 24.5], ['25 - Return', 25], ['26', 26], ['120화', 120],
    ['Prologue', null], ['Peach 27', null], ['Side story: the inn', null], ['', null]]
  for (const [name, want] of cases) assert.strictEqual(chapterNo({ name }), want, name)
  // The source's own number wins.
  assert.strictEqual(chapterNo({ name: 'The beginning', chapterNumber: 7 }), 7)
})

const list = (n, name = i => 'Chapter ' + i, from = 1, path = i => 'c-' + i) => Array.from({ length: n }, (_, k) => ({ name: name(from + k), path: path(from + k) }))

test('the reader lands on the chapter with the same number, wherever it is in the list', () => {
  const old = list(30)
  const withPrologue = [{ name: 'Prologue', path: 'p' }, ...list(40, i => 'Ch. ' + i + ' - x', 1, i => 'b-' + i)]
  assert.deepStrictEqual(landing(old, 19, withPrologue), { index: 20, how: 'number' })
  // A list that starts later (only the recent chapters) or with announcements in between.
  assert.deepStrictEqual(landing(old, 19, list(20, undefined, 11)), { index: 9, how: 'number' })
  const noisy = [...list(10), { name: 'Announcement: break', path: 'a' }, ...list(20, undefined, 11)]
  assert.deepStrictEqual(landing(old, 19, noisy), { index: 20, how: 'number' })
})

test('a number the new list does not have: the closest one before it; no numbers at all: the same place', () => {
  const old = list(30)
  const gap = [...list(18), ...list(5, undefined, 25)] // 19 to 24 missing
  assert.deepStrictEqual(landing(old, 19, gap), { index: 17, how: 'nearest' }) // chapter 18
  assert.deepStrictEqual(landing(old, 29, list(20)), { index: 19, how: 'nearest' }) // the new source stops at 20
  const plain = n => Array.from({ length: n }, (_, k) => ({ name: 'Part ' + String.fromCharCode(65 + (k % 26)) + k, path: 'x' + k }))
  assert.deepStrictEqual(landing(plain(30), 10, plain(31)), { index: 10, how: 'position' }) // about the same length
  assert.deepStrictEqual(landing(plain(30), 29, plain(60)), { index: 59, how: 'position' }) // twice as long: the same share
  assert.deepStrictEqual(landing(plain(30), 5, []), { index: 0, how: 'position' })
})

test('each old chapter and its match, by number only (for notes and downloads)', () => {
  const old = list(5)
  const next = [{ name: 'Prologue', path: 'p' }, ...list(3, i => 'Ch. ' + i, 1, i => 'b-' + i)]
  assert.deepStrictEqual([...sameChapters(old, next)], [['c-1', { index: 1, path: 'b-1' }], ['c-2', { index: 2, path: 'b-2' }], ['c-3', { index: 3, path: 'b-3' }]])
})
