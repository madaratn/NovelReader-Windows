// Books from the person's own files (src/lib/book-file.ts), the plain-text half (the EPUB half
// needs a browser: tests/ui/local-books.spec.ts): encodings, chapters found from their headings
// in several languages, a table of contents, parts when there are no headings, paragraphs,
// right-to-left texts, and the key that makes the same file the same book on every device.
const test = require('node:test')
const assert = require('node:assert')
const path = require('path'), crypto = require('crypto')
const esbuild = require('esbuild')
const iconv = require('iconv-lite')
const code = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/lib/book-file.ts')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' }).outputFiles[0].text
const m = { exports: {} }; new Function('module', 'exports', 'require', code)(m, m.exports, require)
const { decodeText, txtChapters, readTxt, readBookFile, isHeadingLine, guessLanguage, resolvePath, sha256, fileKey, BookFileError } = m.exports
const bytes = (s, enc = 'utf8') => new Uint8Array(enc === 'utf8' ? Buffer.from(s) : iconv.encode(s, enc))

test('the encoding of a text file is recognised (UTF-8/16 with or without a mark, and the old ones)', () => {
  const fr = 'Chapitre 1\nL\'été était là, et Hélène marchait près de la rivière, où les péniches dormaient. Ça sentait le foin.\n'
  const ar = 'الفصل الأول\nكان الليل طويلا، والريح تعصف بالنوافذ القديمة في البيت الكبير.\n'
  const zh = '第一章 开始\n他走进了那座古老的城市，街道两旁是高大的树木。人们在市场上买卖东西，孩子们在奔跑。\n'
  const ja = '第一話 はじまり\n彼はその古い町に入った。通りの両側には大きな木が並んでいた。\n'
  const ko = '제 1 화\n그는 오래된 도시로 들어갔다. 거리 양쪽에는 큰 나무들이 있었다. 사람들은 시장에서 물건을 사고팔았다.\n'
  assert.equal(decodeText(bytes(fr)), fr)
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(fr)])), fr)
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, ...iconv.encode(fr, 'utf16le')])), fr)
  assert.equal(decodeText(new Uint8Array(iconv.encode(fr, 'utf16le'))), fr)            // (no mark)
  assert.equal(decodeText(bytes(fr, 'windows-1252')), fr)
  assert.equal(decodeText(bytes(ar, 'windows-1256')), ar)
  assert.equal(decodeText(bytes(zh, 'gbk')), zh)
  assert.equal(decodeText(bytes(ja, 'shift_jis')), ja)
  assert.equal(decodeText(bytes(ko, 'euc-kr')), ko)
  assert.deepEqual([fr, ar, zh, ja, ko].map(guessLanguage), ['fr', 'ar', 'zh', 'ja', 'ko'])
  assert.equal(guessLanguage('It was the best of times, it was the worst of times, and the city was full of noise.'), 'en')
})

test('chapter headings in several languages, and lines that only look like one', () => {
  for (const h of ['Chapter 12', 'CHAPTER XII: The Gate', 'Chapter Twenty-Three', 'Ch. 4', 'Chapitre premier', 'Chapitre 3 — Le retour', 'Capítulo 7', 'Kapitel 2', 'Prologue', 'Épilogue', 'الفصل الأول', 'الفصل 12: العودة', 'الخاتمة', '第十二章 回家', '第3話', '番外 一', '제 3 화', '序章'])
    assert.ok(isHeadingLine(h), h)
  for (const l of ['Chapter is a word that appears in sentences sometimes.', 'The chapter ended.', 'Il relut le chapitre 3 avant de dormir, puis éteignit la lampe et resta longtemps éveillé.', '', 'Chapter'])
    assert.ok(!isHeadingLine(l), l)
})

test('a text cut at its headings; its table of contents at the top makes a chapter of its own', () => {
  const txt = 'The Long Road\nby Somebody\n\nContents\nChapter 1\nChapter 2\nChapter 3\n\nChapter 1\nIt was a dark night.\n\nThe rain fell on the roofs.\n\n***\n\nMorning came.\n\nChapter 2\nShe left at dawn.\n\nChapter 3\nThe end of the road.\n'
  const ch = txtChapters(txt, 'The Long Road')
  assert.deepEqual(ch.map(c => c.title), ['Beginning', 'Chapter 1', 'Chapter 2', 'Chapter 3'])
  assert.match(ch[0].html, /Contents/)
  assert.equal(ch[1].html, '<p>It was a dark night.</p><p>The rain fell on the roofs.</p><hr><p>Morning came.</p>')   // (the title is shown by the reader)
  // A short opening (title, author) goes with the first chapter instead.
  assert.deepEqual(txtChapters('My Book\n\nChapter 1\nOne.\n\nChapter 2\nTwo.\n').map(c => c.title), ['Chapter 1', 'Chapter 2'])
  // Hard-wrapped paragraphs (blank lines between them): their lines joined; one paragraph a line otherwise.
  assert.match(txtChapters('Chapter 1\nThe first line\nof a paragraph.\n\nAnother one.\n\nChapter 2\nx\n')[0].html, /<p>The first line of a paragraph\.<\/p><p>Another one\.<\/p>/)
  assert.match(txtChapters('Chapter 1\nLine one.\nLine two.\nChapter 2\nThree.\n')[0].html, /<p>Line one\.<\/p><p>Line two\.<\/p>/)
  // Characters that mean something in HTML stay text.
  assert.match(txtChapters('Chapter 1\n<script>alert(1)</script> & "quotes"\nChapter 2\nx')[0].html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;quotes&quot;/)
})

test('no headings: parts of about the same length, cut between paragraphs; a short text is one chapter', () => {
  const para = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore. '.repeat(30) + '\n\n'
  const ch = txtChapters(para.repeat(30), 'Essay')
  assert.ok(ch.length >= 2 && ch.length <= 4, String(ch.length))
  assert.deepEqual(ch.map(c => c.title), ch.map((_, i) => 'Part ' + (i + 1)))
  for (const c of ch) assert.match(c.html, /<\/p>$/)
  assert.deepEqual(txtChapters('Just a few words.\n', 'Note').map(c => c.title), ['Note'])
})

test('Arabic and Chinese texts: right to left for Arabic, lines joined without spaces in Chinese', () => {
  const ar = 'الفصل الأول\nكان الليل طويلا.\n\nالفصل الثاني\nفي الصباح خرج الجميع.\n'
  const a = readTxt(bytes(ar, 'windows-1256'), 'رواية_الليل.txt')
  assert.equal(a.title, 'رواية الليل'); assert.equal(a.language, 'ar'); assert.equal(a.rtl, true)
  assert.deepEqual(a.chapters.map(c => c.title), ['الفصل الأول', 'الفصل الثاني'])
  assert.match(a.chapters[0].html, /^<div dir="rtl"><p>كان الليل طويلا\.<\/p><\/div>$/)
  const zh = txtChapters('第一章 开始\n他走进了\n那座城市。\n\n人们在奔跑。\n\n第二章 夜晚\n夜晚来临。\n')
  assert.equal(zh[0].html, '<p>他走进了那座城市。</p><p>人们在奔跑。</p>')
})

test('files that are not books are refused clearly', async () => {
  await assert.rejects(readBookFile('empty.txt', bytes('   \n\n ')), e => e instanceof BookFileError && e.code === 'empty')
  await assert.rejects(readBookFile('book.epub', bytes('not a zip at all')), e => e.code === 'not-a-book')
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
  await assert.rejects(readBookFile('picture.txt', new Uint8Array([...png, ...new Uint8Array(200)])), e => e.code === 'not-a-book')
  await assert.rejects(readBookFile('huge.txt', { length: 300 * 1024 * 1024 }), e => e.code === 'too-large')
})

test('the same file is the same book everywhere: its key is SHA-256 (written out when the browser has none)', async () => {
  for (const n of [0, 3, 55, 56, 64, 1000, 70000]) {
    const b = crypto.randomBytes(n)
    assert.equal(Buffer.from(sha256(new Uint8Array(b))).toString('hex'), crypto.createHash('sha256').update(b).digest('hex'))
  }
  const b = new Uint8Array(crypto.randomBytes(5000))
  assert.equal(await fileKey(b), crypto.createHash('sha256').update(b).digest('hex').slice(0, 24))
})

test('paths inside an EPUB, from the links in its pages', () => {
  assert.equal(resolvePath('OEBPS/content.opf', 'Text/ch1.xhtml'), 'OEBPS/Text/ch1.xhtml')
  assert.equal(resolvePath('OEBPS/Text/ch1.xhtml', '../Images/a%20b.jpg'), 'OEBPS/Images/a b.jpg')
  assert.equal(resolvePath('OEBPS/Text/ch1.xhtml', 'ch2.xhtml#part2'), 'OEBPS/Text/ch2.xhtml')
  assert.equal(resolvePath('content.opf', './ch1.xhtml'), 'ch1.xhtml')
  assert.equal(resolvePath('OEBPS/a.xhtml', 'https://example.com/x.jpg'), '')
  assert.equal(resolvePath('OEBPS/a.xhtml', '/root.xhtml'), 'root.xhtml')
})
