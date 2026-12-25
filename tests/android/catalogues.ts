import type { Page } from '@playwright/test'

// Public catalogues the app asks in the background (genres of library titles, src/lib/genre-enrich.ts;
// release dates): answered here, nothing found, so that no test depends on the real ones.
// A test can route them again afterwards (the last route wins).
export async function quietCatalogues(page: Page) {
  // No list of checked book source code unless a test serves one (tests/book-code.ts).
  await page.route('https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/book-pins/**', r => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  const json = (body: string) => ({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body })
  await page.route('https://raw.githubusercontent.com/madaratn/NovelReader-Windows/catalog/superheroes/**', r => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }))
  await page.route('https://query.wikidata.org/**', r => r.fulfill(json('{"results":{"bindings":[]}}')))
  await page.route('https://v3-cinemeta.strem.io/**', r => r.fulfill(json(r.request().url().includes('/meta/') ? '{"meta":null}' : '{"metas":[]}')))
  await page.route('https://graphql.anilist.co/**', r => r.fulfill(json('{"data":{}}')))
  // MangaDex (Books › Manga & manhwa, and the book search): nothing, unless a test says otherwise (tests/ui/mangadex-fake.ts).
  await page.route('https://api.mangadex.org/**', r => r.fulfill(json('{"result":"ok","data":[],"total":0}')))
}
