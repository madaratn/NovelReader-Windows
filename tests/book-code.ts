// Book sources' code in the tests: the app runs a source's code only when the list of checked
// versions approves it (src/lib/book-pins.ts). These helpers serve a source's code together with a
// list that approves it.
import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'

export const BOOK_PINS_URL = 'https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/book-pins/pins.json'
export const BOOK_COPY_BASE = 'https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/book-pins/code/'
export const BOOK_CODE_BASE = 'https://raw.githubusercontent.com/lnreader/lnreader-plugins/plugins/v3.0.0/.js/src/plugins/'
export const codeHash = (code: string) => createHash('sha256').update(code, 'utf8').digest('hex')
const CORS = { 'Access-Control-Allow-Origin': '*' }

// A list approving these sources' code ({url: code}); wait: {path: {h, since, until, why?}}.
export function bookPins(code: Record<string, string>, wait: Record<string, any> = {}, extra: Record<string, string[]> = {}) {
  const ok: Record<string, string[]> = { ...extra }
  for (const [url, c] of Object.entries(code)) ok[url.slice(BOOK_CODE_BASE.length)] = [codeHash(c)]
  return { v: 1, at: new Date().toISOString(), hold: { normal: 72, flagged: 168 }, ok, wait }
}
export const routeBookPins = (page: Page, list: any) =>
  page.route(BOOK_PINS_URL, r => r.fulfill({ contentType: 'application/json', headers: CORS, body: JSON.stringify(list) }))

const served = new WeakMap<Page, Record<string, string>>()
// Serves a book source's code and approves it in the list of checked versions.
export async function serveBookCode(page: Page, url: string, code: string) {
  let all = served.get(page)
  if (!all) {
    const mine: Record<string, string> = {}
    all = mine; served.set(page, mine)
    await page.route(BOOK_PINS_URL, r => r.fulfill({ contentType: 'application/json', headers: CORS, body: JSON.stringify(bookPins(mine)) }))
  }
  all[url] = code
  await page.route(url, r => r.fulfill({ contentType: 'text/javascript', headers: CORS, body: code }))
}
