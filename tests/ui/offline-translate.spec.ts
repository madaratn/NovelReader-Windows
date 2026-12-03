// The offline translator in the reader (src/lib/offline-translate.ts): the release's files are
// answered by the test, and a stand-in replaces Firefox's engine (window.__nrOfflineEngine); the
// real engine runs in tests/ui/offline-engine-real.spec.ts. What is checked here: the download
// (progress, SHA-256), what is kept, the choice in the menu, and Google refusing.
import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { open, novel } from './helpers'

const MIRROR = 'https://github.com/madaratn/NovelReader-Windows/releases/download/offline-translator/'
const cors = { 'Access-Control-Allow-Origin': '*' }
const bytes = (seed: number, size: number) => Buffer.from(Array.from({ length: size }, (_, i) => (i * 31 + seed) & 255))
const FILES: Record<string, Buffer> = {
  'w/engine.zst': bytes(1, 120_000),
  'm/model.enfr.zst': bytes(2, 600_000),
  'm/lex.enfr.zst': bytes(3, 90_000),
  'm/vocab.enfr.zst': bytes(4, 40_000),
}
const att = (loc: string) => ({ hash: createHash('sha256').update(FILES[loc]).digest('hex'), size: FILES[loc].length, location: loc, mimetype: 'application/zstd' })
const WASM = [{ id: 'w1', name: 'bergamot-translator', version: '4.0', attachment: att('w/engine.zst'), filter_expression: '' }]
const MODELS = [
  { id: 'm1', name: 'model.enfr.intgemm.alphas.bin', fileType: 'model', version: '3.0', architecture: 'base-memory', sourceLanguage: 'en', targetLanguage: 'fr', attachment: att('m/model.enfr.zst'), filter_expression: '' },
  { id: 'm2', name: 'lex.50.50.enfr.s2t.bin', fileType: 'lex', version: '3.0', architecture: 'base-memory', sourceLanguage: 'en', targetLanguage: 'fr', attachment: att('m/lex.enfr.zst'), filter_expression: '' },
  { id: 'm3', name: 'vocab.enfr.spm', fileType: 'vocab', version: '3.0', architecture: 'base-memory', sourceLanguage: 'en', targetLanguage: 'fr', attachment: att('m/vocab.enfr.zst'), filter_expression: '' },
]

// The release's files (index.json and the files it names), counted; "slow" holds the model file
// back a moment (to see progress), "damaged" sends other bytes than announced. Called after
// open(): the last route registered wins over the helpers' (which answer 503).
const asset = (loc: string) => loc.replace('/', '-')
async function mirror(page: Page, o: { slow?: boolean, damaged?: boolean } = {}) {
  const hits = { records: 0, files: [] as string[] }
  const named = (list: any[]) => list.map(r => ({ ...r, attachment: { ...r.attachment, location: asset(r.attachment.location) } }))
  await page.route(MIRROR + '**', async r => {
    const name = r.request().url().slice(MIRROR.length)
    if (name === 'index.json') { hits.records++; return r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ wasm: named(WASM), models: named(MODELS) }) }) }
    const loc = Object.keys(FILES).find(k => asset(k) === name)!
    hits.files.push(loc)
    if (o.slow && loc.startsWith('m/model')) await new Promise(res => setTimeout(res, 1200))
    const body = o.damaged && loc.startsWith('m/model') ? bytes(9, FILES[loc].length) : FILES[loc]
    return r.fulfill({ contentType: 'application/octet-stream', headers: cors, body })
  })
  return hits
}
// The stand-in engine: answers like the worker, translates to "[offline en>fr] TEXT".
async function standIn(page: Page) {
  await page.addInitScript(() => {
    const w = window as any
    w.__offline = { inits: 0, loads: 0, translated: 0 }
    w.__nrOfflineEngine = () => {
      const loaded = new Set<string>()
      const port: any = {
        onmessage: null,
        terminate() {},
        postMessage(m: any) {
          const reply = (d: any) => setTimeout(() => port.onmessage && port.onmessage({ data: { id: m.id, ...d } }), 5)
          if (m.type === 'init') { w.__offline.inits++; return reply({ ok: m.wasm instanceof ArrayBuffer && m.wasm.byteLength > 0 }) }
          if (m.type === 'load') {
            const key = m.from + '>' + m.to
            if (loaded.has(key)) return reply({ ok: true })
            if (!m.files) return reply({ error: 'need-files' })
            if (!m.files.model || !m.files.vocab) return reply({ error: 'files missing' })
            w.__offline.loads++; loaded.add(key); return reply({ ok: true })
          }
          if (m.type === 'translate') {
            w.__offline.translated += m.texts.length
            const tag = m.pairs.map((p: string[]) => p.join('>')).join('+')
            return reply({ ok: true, texts: m.texts.map((t: string) => '[offline ' + tag + '] ' + t.toUpperCase()) })
          }
        },
      }
      return port
    }
  })
}
const googleRefuses = (page: Page) => page.evaluate(() => {
  const w = window as any
  w.__google = 0
  w.novelReader.translate = async () => { w.__google++; throw new Error("Error invoking remote method 'translate:batch': Error: rate-limited — translate.googleapis.com 429 · translate.google.com 429 · clients5.google.com 429") }
})

test('choosing the offline translator: the language downloads once (with progress), then the chapter is translated on the device', async ({ page }) => {
  await standIn(page)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)] })
  const hits = await mirror(page, { slow: true })
  await page.locator('.libcard .primary').click()
  const first = (await page.locator('.readercontent p').first().innerText()).trim()
  await page.locator('.translate-more').click()
  await page.locator('.translate-menu select[name=to]').selectOption('fr')
  await page.locator('.translate-menu select[name=engine]').selectOption('offline')
  await expect(page.locator('.translate-menu small').first()).toContainText('about 25 MB per language, once')
  await page.locator('.translate-more').click()
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.translate-progress')).toContainText('Downloading the offline translator…')
  await expect(page.locator('.readercontent p').first()).toHaveText('[offline en>fr] ' + first.toUpperCase())
  await expect(page.locator('.translate-progress')).toHaveCount(0)
  expect(hits.files.sort()).toEqual(['m/lex.enfr.zst', 'm/model.enfr.zst', 'm/vocab.enfr.zst', 'w/engine.zst'])
  // The menu says what is kept on the device.
  await page.locator('.translate-more').click()
  await expect(page.locator('.translate-kept')).toContainText('Offline translator on this device: 1 MB')
  await page.locator('.translate-more').click()
  // Next chapter: nothing downloaded again, the model is already in the engine.
  await page.keyboard.press('ArrowRight')
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  expect(hits.files.length).toBe(4)
  expect(await page.evaluate(() => (window as any).__offline)).toMatchObject({ inits: 1, loads: 1 })
  // After a restart: the files come from the device, the list of languages too.
  await page.reload()
  await page.locator('.lib-resume .primary').click()
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  expect(hits.files.length).toBe(4)
  expect(hits.records).toBe(1)
})

test('Google refuses: the reader offers the offline translator with its size, then takes it by itself', async ({ page }) => {
  await standIn(page)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr' } })
  await mirror(page)
  await page.locator('.libcard .primary').click()
  await googleRefuses(page)
  await page.locator('.translate-toggle').click()
  const toast = page.locator('.search-toast.error')
  await expect(toast).toContainText('Google is limiting translations from your connection for now.')
  const offer = toast.getByRole('button', { name: 'Translate offline (downloads 1 MB, once)' })
  await offer.click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  await expect(toast).toHaveCount(0)
  // Next chapter: Google refuses again, the offline translator takes over by itself, and says so once.
  await page.keyboard.press('ArrowRight')
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  await expect(page.locator('.translate-note')).toContainText('Google refused, so this chapter was translated by the offline translator on this device.')
  await expect(page.locator('.search-toast.error')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).__google)).toBe(2)
})

test('a file that arrives damaged is not kept (SHA-256), and the message says so', async ({ page }) => {
  await standIn(page)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr', translateEngine: 'offline' } })
  const hits = await mirror(page, { damaged: true })
  await page.locator('.libcard .primary').click()
  await page.locator('.translate-toggle').click()
  const toast = page.locator('.search-toast.error')
  await expect(toast.locator('.notice-text > span')).toHaveText('The offline translator could not be downloaded. Check your internet connection, then try again.')
  await expect(toast.locator('.notice-details pre')).toContainText('model.enfr.intgemm.alphas.bin arrived damaged (SHA-256 differs)')
  expect(await page.evaluate(() => (window as any).__offline.translated)).toBe(0)
  // Nothing damaged was kept: the next try downloads the model again.
  const before = hits.files.filter(f => f.startsWith('m/model')).length
  await page.unroute(MIRROR + '**')
  await mirror(page)
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  expect(before).toBe(1)
})

test('the kept files can be deleted from the menu', async ({ page }) => {
  await standIn(page)
  await open(page, { library: [novel('n1', 'The Lantern Road', 3)], storage: { translateTo: 'fr', translateEngine: 'offline' } })
  const hits = await mirror(page)
  await page.locator('.libcard .primary').click()
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  await page.locator('.translate-more').click()
  await page.locator('.translate-kept').getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.translate-kept')).toHaveCount(0)
  // A chapter not translated yet downloads them again.
  await page.locator('.translate-more').click()
  await page.keyboard.press('ArrowRight')
  await page.locator('.translate-toggle').click()
  await expect(page.locator('.readercontent p').first()).toContainText('[offline en>fr] ')
  expect(hits.files.length).toBe(8)
})
