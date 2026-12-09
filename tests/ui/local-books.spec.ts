import { test, expect, Page } from '@playwright/test'
import JSZip from 'jszip'
import iconv from 'iconv-lite'
import crypto from 'crypto'
import { setup, novel, nav } from './helpers'

// Books from the person's own files: EPUB and TXT opened into the library, read like any
// novel, never asked from a source; and any novel exported as an EPUB file.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const xhtml = (title: string, body: string, dir = '') => `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"${dir ? ` dir="${dir}"` : ''}><head><title>${title}</title><link rel="stylesheet" href="../Styles/s.css"/></head><body>${body}</body></html>`
async function glassLibrary(o: { drm?: boolean, ncxOnly?: boolean } = {}) {
  const z = new JSZip()
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  if (o.drm) z.file('META-INF/encryption.xml', '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/Text/ch1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>')
  z.file('OEBPS/content.opf', `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:1</dc:identifier><dc:title>The Glass Library</dc:title><dc:creator>Mira Holt</dc:creator><dc:language>en-GB</dc:language><dc:description>&lt;p&gt;A library made of glass.&lt;/p&gt;</dc:description><meta name="cover" content="cover-img"/></metadata>
<manifest>${o.ncxOnly ? '' : '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'}<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="cover-img" href="Images/cover.png" media-type="image/png"/><item id="door" href="Images/door.png" media-type="image/png"/><item id="cover" href="Text/cover.xhtml" media-type="application/xhtml+xml"/><item id="title" href="Text/title.xhtml" media-type="application/xhtml+xml"/><item id="ch1" href="Text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="ch2" href="Text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="notes" href="Text/notes.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine toc="ncx"><itemref idref="cover"/><itemref idref="title"/><itemref idref="ch1"/><itemref idref="ch2"/><itemref idref="notes" linear="no"/></spine></package>`)
  z.file('OEBPS/nav.xhtml', xhtml('Contents', '<nav epub:type="toc"><ol><li><a href="Text/ch1.xhtml">Chapter One: The Door</a></li><li><a href="Text/ch2.xhtml">Chapter Two</a></li><li><a href="Text/ch2.xhtml#part2">Part Two</a></li></ol></nav>'))
  z.file('OEBPS/toc.ncx', '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap><navPoint id="a"><navLabel><text>Chapter One: The Door</text></navLabel><content src="Text/ch1.xhtml"/></navPoint><navPoint id="b"><navLabel><text>Chapter Two</text></navLabel><content src="Text/ch2.xhtml"/></navPoint><navPoint id="c"><navLabel><text>Part Two</text></navLabel><content src="Text/ch2.xhtml#part2"/></navPoint></navMap></ncx>')
  z.file('OEBPS/Images/cover.png', PNG); z.file('OEBPS/Images/door.png', PNG)
  z.file('OEBPS/Text/cover.xhtml', xhtml('Cover', '<div><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1 1"><image xlink:href="../Images/cover.png" width="1" height="1"/></svg></div>'))
  z.file('OEBPS/Text/title.xhtml', xhtml('The Glass Library', '<h1>The Glass Library</h1><p class="author">A novel by Mira Holt</p>'))
  z.file('OEBPS/Text/ch1.xhtml', xhtml('Chapter 1', '<h2>Chapter One: The Door</h2><p>The door of the glass library was never locked.</p><p><img src="../Images/door.png" alt="The door" onerror="window.__xss=1"/></p><script>window.__xss=2</script><p style="color:#000;background:url(javascript:alert(1))">Mira pushed it open &amp; went in.</p><p><a href="ch2.xhtml#part2">Later on</a> · <a href="https://example.com/about">outside</a> · <a href="javascript:alert(1)">bad</a></p><iframe src="https://example.com"></iframe>'))
  z.file('OEBPS/Text/ch2.xhtml', xhtml('Chapter 2', '<h2 id="c2">Chapter Two</h2><p>Snow fell on the glass roof.</p><h2 id="part2">Part Two</h2><p>Years later, she came back.</p>'))
  z.file('OEBPS/Text/notes.xhtml', xhtml('Notes', '<p>Hidden notes, not in the reading order.</p>'))
  return z.generateAsync({ type: 'nodebuffer' })
}
const key = (b: Buffer) => 'local:' + crypto.createHash('sha256').update(b).digest('hex').slice(0, 24)
const pick = (page: Page, name: string, buffer: Buffer, mimeType = 'application/octet-stream') => page.setInputFiles('input.book-file-input', { name, mimeType, buffer })
const saved = async (page: Page) => Buffer.from(await page.evaluate(() => (window as any).__saved.data))

async function start(page: Page, library: any[] = [novel('n1', 'The Lantern Road', 3)]) {
  await setup(page, { library })
  await page.goto('/')
  await expect(page.locator('aside.sidebar')).toBeVisible()
}

test('an EPUB opens into the library: title, author, cover, chapters from its table of contents, pictures inside, nothing unsafe', async ({ page }) => {
  await start(page)
  const file = await glassLibrary()
  await page.getByRole('button', { name: 'Open a file' }).waitFor()
  await pick(page, 'The Glass Library.epub', file, 'application/epub+zip')
  const toast = page.locator('.book-import')
  await expect(toast).toContainText('“The Glass Library” is in your library.')
  // In the library, first, with its author and where it comes from.
  const card = page.locator('.libcard').first()
  await expect(card.locator('.libtitle')).toHaveText('The Glass Library')
  await expect(card).toContainText('Mira Holt · EPUB')
  await toast.getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novelhead h1')).toHaveText('The Glass Library')
  await expect(page.locator('.local-origin')).toContainText('From your file “The Glass Library.epub” (EPUB) · kept on this device')
  await expect(page.locator('.offlinebar')).toHaveCount(0)                    // (nothing to download)
  await expect(page.getByRole('button', { name: 'Change source' })).toHaveCount(0)
  expect(await page.locator('.novelhead-cover img').getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/)
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Beginning', 'Chapter One: The Door', 'Chapter Two', 'Part Two'])
  // Reading: the chapter, its picture inside it, and nothing that could run or reach out.
  await page.locator('.chapterrow', { hasText: 'Chapter One: The Door' }).click()
  const art = page.locator('.readercontent')
  await expect(art.locator('h1,h2,h3')).toHaveText(['Chapter One: The Door'])
  await expect(art).toContainText('The door of the glass library was never locked.')
  await expect(art).toContainText('Mira pushed it open & went in.')
  expect(await art.locator('img').getAttribute('src')).toMatch(/^data:image\/png;base64,/)
  expect(await art.evaluate(el => [el.querySelectorAll('script,iframe,[style],[onerror]').length, (window as any).__xss ?? 0])).toEqual([0, 0])
  await expect(art.getByText('Later on')).not.toHaveAttribute('href', /./)
  await expect(art.getByText('outside')).toHaveAttribute('href', 'https://example.com/about')
  await expect(art.getByText('bad')).not.toHaveAttribute('href', /./)
  // The next chapter (a page cut at its anchor): only its own part.
  await page.locator('.readernext').click()
  await expect(page.locator('.readerbar-title small')).toHaveText('Chapter Two')
  await expect(art).toContainText('Snow fell on the glass roof.')
  await expect(art).not.toContainText('Years later')
  await page.locator('.readernext').click()
  await expect(art).toContainText('Years later, she came back.')
  await expect(art).not.toContainText('Snow fell')
  // The same file again: already there, not twice.
  await page.locator('.backbtn').click()
  await page.locator('.backbtn').click()
  await pick(page, 'copy.epub', file)
  await expect(toast).toContainText('“The Glass Library” is already in your library.')
  await expect(page.locator('.libcard', { hasText: 'The Glass Library' })).toHaveCount(1)
})

test('an EPUB 2 (table of contents in NCX) and a protected one', async ({ page }) => {
  await start(page)
  await pick(page, 'old.epub', await glassLibrary({ ncxOnly: true }))
  await expect(page.locator('.book-import')).toContainText('is in your library.')
  await page.locator('.libcard', { hasText: 'The Glass Library' }).locator('.libtitle').click()
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Beginning', 'Chapter One: The Door', 'Chapter Two', 'Part Two'])
  await page.locator('.backbtn').click()
  await pick(page, 'locked.epub', await glassLibrary({ drm: true }))
  await expect(page.locator('.book-import')).toContainText('This EPUB is protected against copying (DRM)')
  await pick(page, 'broken.epub', Buffer.from('PK\u0003\u0004 not really a zip'))
  await expect(page.locator('.book-import')).toContainText('This file is neither an EPUB nor a text file.')
  await pick(page, 'photo.jpg', PNG)
  await expect(page.locator('.book-import')).toContainText('Only EPUB and TXT files can be opened.')
})

test('TXT files: chapters found from their headings (an old Arabic encoding too), right to left, a dropped file', async ({ page }) => {
  await start(page)
  const en = 'The Long Road\n\nContents\nChapter 1\nChapter 2\n\nChapter 1\nIt was a dark night, and the road was long.\n\n***\n\nMorning came.\n\nChapter 2\nShe left at dawn, with bread and a lamp.\n'
  await pick(page, 'the_long_road.txt', Buffer.from(en), 'text/plain')
  await expect(page.locator('.book-import')).toContainText('“the long road” is in your library.')
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.novelhead')).toContainText('TXT')
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Beginning', 'Chapter 1', 'Chapter 2'])
  await page.locator('.chapterrow', { hasText: 'Chapter 1' }).click()
  await expect(page.locator('.readercontent h1')).toHaveText('Chapter 1')         // (once: the reader's title, not the text's)
  await expect(page.locator('.readercontent hr')).toHaveCount(1)
  await page.locator('.backbtn').click(); await page.locator('.backbtn').click()
  // Arabic, saved in the old Windows encoding: read right, right to left.
  const ar = 'الفصل الأول\nكان الليل طويلا، والريح تعصف بالنوافذ القديمة.\n\nالفصل الثاني\nفي الصباح خرج الجميع إلى الحقول.\n'
  await pick(page, 'الليل.txt', iconv.encode(ar, 'windows-1256'), 'text/plain')
  await expect(page.locator('.book-import')).toContainText('is in your library.')
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['الفصل الأول', 'الفصل الثاني'])
  await page.locator('.chapterrow').first().click()
  await expect(page.locator('.readercontent [dir="rtl"] p')).toHaveText('كان الليل طويلا، والريح تعصف بالنوافذ القديمة.')
  await page.locator('.backbtn').click(); await page.locator('.backbtn').click()
  // Dropped on the window: the overlay while it is held, then the book.
  await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['Chapter 1\nOne.\n\nChapter 2\nTwo.\n'], 'dropped.txt', { type: 'text/plain' })); (window as any).__dt = dt
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true })) })
  await expect(page.locator('.book-drop')).toBeVisible()
  const prevented = await page.evaluate(() => { const ev = new DragEvent('drop', { dataTransfer: (window as any).__dt, bubbles: true, cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented })
  expect(prevented).toBe(true)                                                // (the file is not opened by the system)
  await expect(page.locator('.book-drop')).toHaveCount(0)
  await expect(page.locator('.book-import')).toContainText('“dropped” is in your library.')
})

test('a book whose text is on another device: it says so, and the same file opened here brings the text', async ({ page }) => {
  const txt = Buffer.from('Chapter 1\nThe first notes.\n\nChapter 2\nThe second notes.\n')
  await start(page, [{ id: key(txt), name: 'Notes', author: '', cover: '', source: { id: 'local', name: 'TXT', local: true }, chapters: [{ name: 'Chapter 1', path: 'c1' }, { name: 'Chapter 2', path: 'c2' }], chapterCount: 2, local: { file: 'notes.txt', format: 'txt' }, addedAt: 1 }])
  await page.locator('.libcard', { hasText: 'Notes' }).locator('.libtitle').click()
  const bar = page.locator('.local-missing')
  await expect(bar).toContainText('The text of this book is not on this device')
  // Opening a chapter says the same (no source is asked).
  await page.getByRole('button', { name: 'Start reading' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Open the same file here to read it: your place will follow.' })).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await bar.getByRole('button', { name: 'Open the file' }).click()
  await (await chooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: txt })
  await expect(bar).toHaveCount(0)
  await expect(page.locator('.local-origin')).toContainText('notes.txt')
  await page.locator('.chapterrow', { hasText: 'Chapter 2' }).click()
  await expect(page.locator('.readercontent')).toContainText('The second notes.')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('library')!).length)).toBe(1)
})

test('"clear the downloads" keeps the books opened from files', async ({ page }) => {
  await start(page)
  await page.evaluate(() => sessionStorage.setItem('__offline', JSON.stringify({ n1: { 'ch-1': '<p>Downloaded</p>' } })))
  await pick(page, 'keep.txt', Buffer.from('Chapter 1\nKept.\n\nChapter 2\nKept too.\n'), 'text/plain')
  await expect(page.locator('.book-import')).toContainText('is in your library.')
  await nav(page, 'Settings')
  await page.getByRole('tab', { name: 'Backup & storage' }).click()
  await page.getByRole('button', { name: 'Delete all downloaded chapters' }).click()
  await page.getByRole('button', { name: 'Confirm: delete all downloads' }).click()
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('__offline') || '{}')))).toEqual([expect.stringMatching(/^local:/)])
})

test('export as EPUB: a valid book (cover, table of contents, pictures), opened again it is the same book', async ({ page }) => {
  await start(page)
  await pick(page, 'The Glass Library.epub', await glassLibrary())
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await page.getByRole('button', { name: 'Export as EPUB' }).click()
  const panel = page.locator('.epub-export')
  await expect(panel).toContainText('Saved: The Glass Library.epub')
  await panel.getByRole('button', { name: 'Show in the folder' }).click()
  expect(await page.evaluate(() => (window as any).__revealed)).toBe('C:/Users/test/Documents/The Glass Library.epub')
  const buf = await saved(page)
  // The first file is "mimetype", stored as it is (what every reader checks first).
  expect([buf.readUInt32LE(0), buf.readUInt16LE(8), buf.toString('latin1', 30, 38), buf.readUInt16LE(28), buf.toString('latin1', 38, 58)]).toEqual([0x04034b50, 0, 'mimetype', 0, 'application/epub+zip'])
  const z = await JSZip.loadAsync(buf)
  const opf = await z.file('OEBPS/content.opf')!.async('string')
  expect(opf).toContain('<dc:title>The Glass Library</dc:title>')
  expect(opf).toContain('<dc:creator>Mira Holt</dc:creator>')
  expect(opf).toContain('<dc:language>en</dc:language>')
  expect(opf).toMatch(/properties="cover-image"/)
  expect(opf.match(/<itemref /g)!.length).toBe(5)                              // (the cover, then the 4 chapters)
  const nav = await z.file('OEBPS/nav.xhtml')!.async('string')
  expect([...nav.matchAll(/<a href="[^"]+">([^<]+)<\/a>/g)].map(m => m[1])).toEqual(['Beginning', 'Chapter One: The Door', 'Chapter Two', 'Part Two'])
  const pages = await Promise.all(Object.keys(z.files).filter(n => n.endsWith('.xhtml') || n.endsWith('.opf') || n.endsWith('.ncx')).map(async n => [n, await z.file(n)!.async('string')] as [string, string]))
  // Every page is well-formed XML, with nothing unsafe.
  const errors = await page.evaluate(ps => ps.filter(([, s]) => new DOMParser().parseFromString(s, 'application/xml').getElementsByTagName('parsererror').length).map(([n]) => n), pages)
  expect(errors).toEqual([])
  const ch1 = pages.find(([n]) => n === 'OEBPS/text/c0002.xhtml')![1]
  expect(ch1).toContain('Chapter One: The Door')
  expect(ch1).toMatch(/<img src="\.\.\/images\/i0001\.png" alt="The door" ?\/>/)
  expect(ch1).not.toMatch(/script|onerror|style=|iframe|javascript:/)
  expect(Object.keys(z.files).filter(n => n.startsWith('OEBPS/images/'))).toEqual(expect.arrayContaining(['OEBPS/images/i0001.png', 'OEBPS/images/cover.jpg']))
  // Opened again (a new file): the same chapters, the same words.
  await page.locator('.backbtn').click()
  await pick(page, 'exported.epub', buf)
  await expect(page.locator('.book-import')).toContainText('“The Glass Library” is in your library.')
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Beginning', 'Chapter One: The Door', 'Chapter Two', 'Part Two'])
  await page.locator('.chapterrow', { hasText: 'Part Two' }).click()
  await expect(page.locator('.readercontent')).toContainText('Years later, she came back.')
})

test('export a novel from a source: the missing chapters are downloaded first (and stay downloaded)', async ({ page }) => {
  await start(page)
  await page.locator('.libcard', { hasText: 'The Lantern Road' }).locator('.libtitle').click()
  await expect(page.locator('.chapterrow .offline-mark')).toHaveCount(0)
  await page.getByRole('button', { name: 'Export as EPUB' }).click()
  const panel = page.locator('.epub-export')
  await expect(panel).toContainText('The chapters are downloaded first, then put in the book.')
  await panel.getByRole('button', { name: 'Download the 3 chapters and export' }).click()
  await expect(panel).toContainText('Saved: The Lantern Road.epub')
  await expect(page.locator('.chapterrow .offline-mark')).toHaveCount(3)
  const z = await JSZip.loadAsync(await saved(page))
  expect(Object.keys(z.files).filter(n => /^OEBPS\/text\/c\d+\.xhtml$/.test(n))).toHaveLength(3)
  const c1 = await z.file('OEBPS/text/c0001.xhtml')!.async('string')
  expect(c1).toMatch(/<h1>Chapter 1: The Road<\/h1>/)
  // Some downloaded, some not: the choice of exporting only those.
  await page.evaluate(() => { const o = JSON.parse(sessionStorage.getItem('__offline')!); delete o.n1['ch-3']; sessionStorage.setItem('__offline', JSON.stringify(o)) })
  await page.reload(); await page.locator('.libcard', { hasText: 'The Lantern Road' }).locator('.libtitle').click()
  await page.getByRole('button', { name: 'Export as EPUB' }).click()
  await expect(panel).toContainText('1 chapter is not downloaded yet.')
  await panel.getByRole('button', { name: 'Export the 2 downloaded chapters' }).click()
  await expect(panel).toContainText('Saved: The Lantern Road.epub · 1 chapter not included (not downloaded).')
})

test('a book opened with the app from elsewhere (Windows "Open with", a file shared on the phone) is added and shown', async ({ page }) => {
  const first = Buffer.from('Chapter 1\nOpened from outside.\n\nChapter 2\nStill here.\n'), second = Buffer.from('Chapter 1\nThe second one.\n\nChapter 2\nAnd its end.\n')
  await setup(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { mode: 'anime' } })
  await page.addInitScript(([a, b]) => { const w = window as any; const queue = [{ name: 'outside.txt', data: a }]
    w.novelReader.takeOpenedBook = async () => { const x = queue.shift(); return x ? { name: x.name, data: new Uint8Array(x.data) } : null }
    w.novelReader.onOpenedBook = (cb: () => void) => { w.__openAnother = () => { queue.push({ name: 'another.txt', data: b }); cb() }; return () => {} } }, [Array.from(first), Array.from(second)])
  await page.goto('/')
  // Started with a book: it is in the library, and its page is open (in Books, whatever the app was on).
  await expect(page.locator('.novelhead h1')).toHaveText('outside')
  await expect(page.locator('.chapterrow .chaptername')).toHaveText(['Chapter 1', 'Chapter 2'])
  await expect(page.locator('.sidebar .mode-switch [role="tab"][aria-selected="true"]')).toHaveText('Books')
  // Another one while the app runs.
  await page.evaluate(() => (window as any).__openAnother())
  await expect(page.locator('.novelhead h1')).toHaveText('another')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('library')!).map((n: any) => n.name))).toEqual(['another', 'outside', 'The Lantern Road'])
})

test('a book from a file removed from the library: its text stays while it can be undone, then goes', async ({ page }) => {
  await page.clock.install()
  await start(page, [])
  const offline = () => page.evaluate(() => Object.keys(JSON.parse(sessionStorage.getItem('__offline') || '{}')))
  await pick(page, 'short.txt', Buffer.from('Chapter 1\nOne.\n\nChapter 2\nTwo.\n'), 'text/plain')
  await expect(page.locator('.book-import')).toContainText('is in your library.')
  // (Both notices at once: one above the other, nothing hidden.)
  const remove = async () => { const card = page.locator('.libcard', { hasText: 'short' }); await card.getByRole('button', { name: 'More actions' }).click(); await card.getByRole('button', { name: 'Remove from the library' }).click() }
  // Removed, then put back: the text is still there long after.
  await remove()
  const [a, b] = [await page.locator('.lib-undo').boundingBox(), await page.locator('.book-import').boundingBox()]
  expect(a!.y >= b!.y + b!.height || b!.y >= a!.y + a!.height).toBe(true)
  await page.locator('.lib-undo').getByRole('button', { name: 'Undo' }).click()
  await page.clock.fastForward(30_000)
  expect(await offline()).toEqual([expect.stringMatching(/^local:/)])
  // Removed for good: gone once the moment to undo has passed.
  await remove()
  await page.clock.fastForward(10_000)
  expect(await offline()).toHaveLength(1)
  await page.clock.fastForward(15_000)
  await expect.poll(offline).toEqual([])
})

test('a book dropped while in Anime: added, "Read" goes to Books; other files dropped are just not taken', async ({ page }) => {
  await setup(page, { library: [], storage: { mode: 'anime' } })
  await page.goto('/')
  const drop = (name: string, text: string) => page.evaluate(([name, text]) => { const dt = new DataTransfer(); dt.items.add(new File([text], name)); const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented }, [name, text])
  expect(await drop('dropped.txt', 'Chapter 1\nOne.\n\nChapter 2\nTwo.\n')).toBe(true)
  await expect(page.locator('.book-import')).toContainText('“dropped” is in your library.')
  await page.locator('.book-import').getByRole('button', { name: 'Read' }).click()
  await expect(page.locator('.sidebar .mode-switch [role="tab"][aria-selected="true"]')).toHaveText('Books')
  await expect(page.locator('.novelhead h1')).toHaveText('dropped')
  // A file that is not a book: not opened by the system either, and no notice.
  expect(await drop('episode.srt', '1\n00:00:01,000 --> 00:00:02,000\nHi\n')).toBe(true)
  await page.waitForTimeout(300)
  await expect(page.locator('.book-import')).toHaveCount(0)
})
