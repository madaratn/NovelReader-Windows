// Links that open the app (novelreader://…): a watch party invitation (party/CODE), a novel a friend
// shared (novel?s=…). The link the app was opened with is taken once, here, and each feature hears
// the links of its own kind; the ones opened while the app runs come the same way.
export type AppLinkHandler = (url: string) => boolean | void

const handlers = new Set<AppLinkHandler>()
let first = '', started = false

function deliver(url: string) {
  for (const h of handlers) { try { if (h(url) === true) { if (first === url) first = ''; return } } catch {} }
}
function start() {
  if (started) return
  started = true
  const nr: any = (window as any).novelReader
  nr?.takeDeepLink?.().then((u: string) => { if (!u) return; first = String(u); deliver(first) }).catch(() => {})
  nr?.onDeepLink?.((u: string) => deliver(String(u || '')))
}
/** [handler] returns true when the link was its own (then no one else gets it). */
export function onAppLink(handler: AppLinkHandler): () => void {
  start()
  handlers.add(handler)
  // (The link the app was opened with, for a feature that came after it.)
  if (first) { try { if (handler(first) === true) first = '' } catch {} }
  return () => { handlers.delete(handler) }
}

// ---- A novel shared with a friend ------------------------------------------------------------
// The web page (docs/novel/index.html) opens the app with novelreader://novel?…; without the app,
// it says what the novel is and where to get NovelReader.
export const NOVEL_PAGE = 'https://madaratn.github.io/NovelReader-Windows/novel/#'
// (sourceName is only shown on the web page; the app goes by the source's id.)
export type SharedNovel = { source: string, sourceName?: string, path: string, name: string, author?: string, cover?: string }
const clip = (s: any, n: number) => String(s ?? '').slice(0, n)
export function novelShareLink(n: SharedNovel): string {
  const q = new URLSearchParams({ s: clip(n.source, 80) })
  if (n.sourceName) q.set('sn', clip(n.sourceName, 80))
  q.set('p', clip(n.path, 600)); q.set('n', clip(n.name, 200))
  if (n.author) q.set('a', clip(n.author, 120))
  if (n.cover && /^https:\/\//i.test(n.cover)) q.set('c', clip(n.cover, 600))
  return NOVEL_PAGE + q.toString()
}
/** A novel from a novelreader://novel?… link, or null (anything else, or not complete). */
export function parseNovelLink(url: string): SharedNovel | null {
  const m = /^novelreader:\/\/novel\/?\?(.*)$/i.exec(String(url || ''))
  if (!m) return null
  const q = new URLSearchParams(m[1])
  const source = clip(q.get('s'), 80), path = clip(q.get('p'), 600), name = clip(q.get('n'), 200)
  if (!/^[\w.-]{1,80}$/.test(source) || !path || !name) return null
  const cover = clip(q.get('c'), 600)
  return { source, sourceName: clip(q.get('sn'), 80) || undefined, path, name, author: clip(q.get('a'), 120) || undefined, cover: /^https:\/\//i.test(cover) ? cover : undefined }
}
