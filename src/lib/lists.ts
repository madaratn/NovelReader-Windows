// Your own lists ("Marvel", "To watch with my cousin"): films, series, anime and novels together.
// They are kept per profile (localStorage userLists; the deleted ones in userListsRemoved), go to
// your other devices with the sync (lib/syncMerge.ts uses mergeLists below), and travel to a
// friend inside a link: the list itself is written after the "#" of the address, a part a browser
// never sends to any server. docs/list/index.html shows it and opens it in the app
// (novelreader://list?d=…), where it can be added to the friend's lists.
// No DOM here beyond localStorage and a window event, so the rules can be tested on their own.

export type ListKind = 'book' | 'anime' | 'series' | 'movie'
export const LIST_KINDS: ListKind[] = ['movie', 'series', 'anime', 'book']
export type ListItem = {
  kind: ListKind
  /** As the library knows it (book: plugin:path; videos: as their library), or cat:… for a catalogue title. */
  id: string
  name: string
  cover?: string
  year?: number
  /** The video source, or the novel's source (plugin id). */
  sourceId?: string
  sourceName?: string
  /** The title's address on its source (a video's url, a novel's path). */
  url?: string
  author?: string
  genres?: string[]
  /** In the list since (a removal before it does not count). */
  at: number
  /** Its place in the list (the order it was added in; kept when a removal is undone). */
  pos: number
}
export type UserList = { id: string, name: string, at: number, nameAt: number, items: ListItem[], gone: Record<string, number> }

export const LISTS_KEY = 'userLists', REMOVED_KEY = 'userListsRemoved'
export const MAX_LISTS = 200, MAX_ITEMS = 500, NAME_MAX = 80
const GONE_MAX = 1000, REMOVED_MAX = 500

// ---- Clean values (from this device, another one, or a friend's link) --------------------------
const clip = (v: any, n: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)
const httpsUrl = (v: any) => { const s = String(v ?? '').trim(); return s.length <= 600 && /^https:\/\/[^\s"'<>\\]+$/i.test(s) ? s : '' }
const stamp = (v: any, fallback: number, now: number) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), now + 86400e3) : fallback }
export const cleanName = (v: any) => clip(v, NAME_MAX)
export const itemKey = (x: { kind: string, id: string }) => x.kind + ':' + x.id

export function cleanItem(x: any, now = Date.now()): ListItem | null {
  if (!x || typeof x !== 'object') return null
  const kind = (LIST_KINDS as string[]).includes(x.kind) ? x.kind as ListKind : null
  const id = clip(x.id, 700), name = clip(x.name, 200)
  if (!kind || !id || !name) return null
  const at = stamp(x.at, now, now)
  const out: ListItem = { kind, id, name, at, pos: Number.isFinite(Number(x.pos)) ? Number(x.pos) : at }
  const cover = httpsUrl(x.cover); if (cover) out.cover = cover
  const year = Math.round(Number(x.year)); if (year >= 1870 && year <= 2100) out.year = year
  const sourceId = clip(x.sourceId, 80); if (sourceId) out.sourceId = sourceId
  const sourceName = clip(x.sourceName, 80); if (sourceName) out.sourceName = sourceName
  const url = clip(x.url, 600); if (url) out.url = url
  const author = clip(x.author, 120); if (author) out.author = author
  if (Array.isArray(x.genres)) { const g = x.genres.map((v: any) => clip(v, 30)).filter(Boolean).slice(0, 6); if (g.length) out.genres = g }
  return out
}

function cleanGone(g: any): Record<string, number> {
  const out: Record<string, number> = {}
  if (!g || typeof g !== 'object') return out
  const rows = Object.entries(g).filter(([k, v]) => k.length <= 720 && Number(v) > 0).map(([k, v]) => [k, Number(v)] as [string, number])
  for (const [k, v] of rows.sort((a, b) => b[1] - a[1]).slice(0, GONE_MAX)) out[k] = v
  return out
}

export function cleanList(l: any, now = Date.now()): UserList | null {
  if (!l || typeof l !== 'object') return null
  const id = String(l.id ?? '')
  if (!/^[\w-]{4,40}$/.test(id)) return null
  const at = stamp(l.at, now, now), nameAt = stamp(l.nameAt, at, now)
  const gone = cleanGone(l.gone)
  const seen = new Set<string>(), items: ListItem[] = []
  for (const x of Array.isArray(l.items) ? l.items : []) {
    const it = cleanItem(x, now)
    if (!it || seen.has(itemKey(it)) || gone[itemKey(it)] >= it.at) continue
    seen.add(itemKey(it)); items.push(it)
    if (items.length >= MAX_ITEMS) break
  }
  return { id, name: cleanName(l.name) || 'List', at, nameAt, items: sortItems(items), gone }
}

const sortItems = (items: ListItem[]) => items.sort((a, b) => a.pos - b.pos || a.name.localeCompare(b.name))
/** The last change of a list (its creation, its name, an item added or taken out). */
export const touchedAt = (l: UserList) => Math.max(l.at, l.nameAt, ...l.items.map(i => i.at), ...Object.values(l.gone))

// ---- Two copies of the lists (this device and another one) become one -------------------------
// A list deleted on one device goes away everywhere, unless it was changed after the deletion
// (then it stays: nothing is lost without a trace). In a list: every title of both copies, except
// the ones taken out after they were added; the most recent name wins.
function mergeOne(a: UserList, b: UserList): UserList {
  const gone: Record<string, number> = { ...a.gone }
  for (const [k, v] of Object.entries(b.gone)) gone[k] = Math.max(gone[k] || 0, v)
  const byKey = new Map<string, ListItem>()
  for (const it of [...a.items, ...b.items]) {
    const k = itemKey(it), cur = byKey.get(k)
    // The copy added last gives its place and time; the other one fills what it lacks (a cover).
    byKey.set(k, !cur ? it : it.at > cur.at ? { ...cur, ...it } : { ...it, ...cur })
  }
  const items = sortItems([...byKey.values()].filter(it => !(gone[itemKey(it)] >= it.at))).slice(0, MAX_ITEMS)
  const named = b.nameAt > a.nameAt || (b.nameAt === a.nameAt && b.name > a.name) ? b : a
  return { id: a.id, name: named.name, nameAt: named.nameAt, at: Math.min(a.at, b.at), items, gone: cleanGone(gone) }
}

export function mergeRemoved(a: any, b: any): Record<string, number> {
  const out: Record<string, number> = {}
  for (const src of [a, b]) if (src && typeof src === 'object') for (const [k, v] of Object.entries(src)) { const n = Number(v); if (n > 0 && /^[\w-]{4,40}$/.test(k)) out[k] = Math.max(out[k] || 0, n) }
  const rows = Object.entries(out).sort((x, y) => y[1] - x[1]).slice(0, REMOVED_MAX)
  return Object.fromEntries(rows)
}

export function mergeLists(local: any, remote: any, localRemoved: any, remoteRemoved: any, now = Date.now()): { lists: UserList[], removed: Record<string, number> } {
  const removed = mergeRemoved(localRemoved, remoteRemoved)
  const byId = new Map<string, UserList>(), order: string[] = []
  for (const raw of [...(Array.isArray(local) ? local : []), ...(Array.isArray(remote) ? remote : [])]) {
    const l = cleanList(raw, now)
    if (!l) continue
    const cur = byId.get(l.id)
    if (!cur) order.push(l.id)
    byId.set(l.id, cur ? mergeOne(cur, l) : l)
  }
  const lists = order.map(id => byId.get(id)!).filter(l => !(removed[l.id] >= touchedAt(l))).slice(0, MAX_LISTS)
  return { lists, removed }
}

// ---- This device's lists ----------------------------------------------------------------------
const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const set = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch {} }
const parse = (s: string | null, d: any) => { try { return s ? JSON.parse(s) ?? d : d } catch { return d } }
let cache: { raw: string | null, lists: UserList[] } | null = null

/** The lists, oldest first (the same array as long as nothing changed: for React). */
export function readLists(): UserList[] {
  const raw = get(LISTS_KEY)
  if (cache && cache.raw === raw) return cache.lists
  const arr = parse(raw, [])
  const lists = (Array.isArray(arr) ? arr : []).map(l => cleanList(l)).filter(Boolean) as UserList[]
  cache = { raw, lists }
  return lists
}
export const LISTS_EVENT = 'nr-lists'
function write(lists: UserList[]) {
  const raw = JSON.stringify(lists)
  set(LISTS_KEY, raw)
  cache = { raw, lists }
  try { window.dispatchEvent(new Event(LISTS_EVENT)) } catch {}
}
const update = (id: string, f: (l: UserList) => UserList) => { let out: UserList | null = null; write(readLists().map(l => l.id === id ? (out = f(l)) : l)); return out as UserList | null }

export function newListId(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789', bytes = new Uint8Array(12)
  try { crypto.getRandomValues(bytes) } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256) }
  return Array.from(bytes, b => abc[b % abc.length]).join('')
}
export const listById = (id: string) => readLists().find(l => l.id === id) || null

export function createList(name: string, first?: ListItem | null): UserList {
  const now = Date.now(), lists = readLists()
  const l: UserList = { id: newListId(), name: cleanName(name) || 'List', at: now, nameAt: now, items: first ? [{ ...first, at: now, pos: now }] : [], gone: {} }
  write([...lists, l].slice(-MAX_LISTS))
  return l
}
export function renameList(id: string, name: string) {
  const n = cleanName(name); if (!n) return null
  return update(id, l => ({ ...l, name: n, nameAt: Date.now() }))
}
/** Deletes a list (it goes away on the other devices too); returns it, for "Undo". */
export function deleteList(id: string): UserList | null {
  const l = listById(id); if (!l) return null
  set(REMOVED_KEY, JSON.stringify(mergeRemoved(parse(get(REMOVED_KEY), {}), { [id]: Date.now() })))
  write(readLists().filter(x => x.id !== id))
  return l
}
/** "Undo" after a deletion: the list comes back, newer than the deletion. */
export function restoreList(l: UserList) {
  const removed = parse(get(REMOVED_KEY), {}); delete removed[l.id]; set(REMOVED_KEY, JSON.stringify(removed))
  write([...readLists().filter(x => x.id !== l.id), { ...l, nameAt: Math.max(l.nameAt, Date.now()) }])
}
export const inList = (l: UserList, key: string) => l.items.some(i => itemKey(i) === key)
export const listsWith = (key: string) => readLists().filter(l => inList(l, key))

export function addToList(id: string, item: ListItem): boolean {
  const l = listById(id); if (!l || inList(l, itemKey(item))) return false
  if (l.items.length >= MAX_ITEMS) return false
  const now = Date.now(), last = l.items.length ? l.items[l.items.length - 1].pos : 0
  update(id, x => ({ ...x, items: [...x.items, { ...item, at: now, pos: Math.max(now, last + 1) }] }))
  return true
}
/** Takes a title out of a list; returns it, for "Undo" (putTitleBack). */
export function removeFromList(id: string, key: string): ListItem | null {
  const l = listById(id), it = l?.items.find(i => itemKey(i) === key)
  if (!l || !it) return null
  update(id, x => ({ ...x, items: x.items.filter(i => itemKey(i) !== key), gone: { ...x.gone, [key]: Date.now() } }))
  return it
}
/** "Undo" after a removal: the title comes back at its place (and newer than the removal). */
export function putTitleBack(id: string, it: ListItem) {
  const key = itemKey(it)
  update(id, x => { const gone = { ...x.gone }; delete gone[key]; return inList(x, key) ? x : { ...x, gone, items: sortItems([...x.items, { ...it, at: Math.max(Date.now(), it.at) }]) } })
}

// ---- A title as a list keeps it ---------------------------------------------------------------
const firstYear = (...xs: any[]) => { for (const x of xs) { if (typeof x === 'number' && x > 1870 && x < 2100) return x; const m = /\b(18[7-9]\d|19\d\d|20\d\d)\b/.exec(String(x ?? '')); if (m && x != null && typeof x !== 'object' && String(x).length <= 40) return Number(m[1]) } return undefined }
const genresOf = (g: any): string[] => (Array.isArray(g) ? g : typeof g === 'string' ? g.split(/[,;|/]+/) : []).map((x: any) => clip(x, 30)).filter(Boolean).slice(0, 6)
// (The same fields as lib/media.ts mediaCover; only https pictures are kept.)
const coverOf = (a: any) => httpsUrl(a?.thumbnailUrl || a?.thumbnail_url || a?.thumbnail || a?.coverUrl || a?.cover_url || a?.cover || a?.posterUrl || a?.poster_url || a?.poster || a?.imageUrl || a?.image_url || a?.image || '')

/** A film, series or anime: from the library, a title page or a source's result. */
export function itemFromMedia(kind: 'anime' | 'series' | 'movie', m: any): ListItem | null {
  if (!m) return null
  const url = String(m.url || m.path || ''), sid = String(m.sourceId ?? m.source?.id ?? '')
  const id = String(m.id || (kind === 'anime' ? url : sid && url ? kind + ':' + sid + ':' + url : ''))
  return cleanItem({ kind, id, name: m.name || m.title, cover: coverOf(m), year: firstYear(m.year, m.releaseDate, m.release_date, m.aired), sourceId: sid, sourceName: m.sourceName || m.source?.name || (typeof m.source === 'string' ? m.source : ''), url, genres: genresOf(m.genres ?? m.genre) })
}
/** A novel of the library or of a source. */
export function itemFromNovel(n: any): ListItem | null {
  if (!n) return null
  const sid = String(n.source?.id || n.pluginId || ''), path = String(n.path || '')
  return cleanItem({ kind: 'book', id: n.id || (sid && path ? sid + ':' + path : ''), name: n.name, cover: n.cover, sourceId: sid, sourceName: n.source?.name, url: path, author: n.author, genres: genresOf(n.genres) })
}
/** A title of Discover's catalogues (no source yet: opening it looks for it on your sources). */
export function itemFromCatalog(kind: 'anime' | 'series' | 'movie', x: any): ListItem | null {
  if (!x?.id) return null
  return cleanItem({ kind, id: 'cat:' + String(x.id), name: x.title || x.name, cover: x.cover, year: x.year, genres: x.genres })
}

// ---- A list in a link -------------------------------------------------------------------------
// The list, as short JSON ({v,i,n,x:[[kind,id,name,cover,year,sourceId,sourceName,url,author,genres]]}),
// deflated (zlib) and written in base64url after "z." (or as it is after "j." where the browser
// cannot deflate). The web page and the app read both.
export const LIST_PAGE = 'https://madaratn.github.io/NovelReader-Windows/list/#'
export type SharedList = { id: string, name: string, items: ListItem[] }
const CODE: Record<ListKind, string> = { movie: 'm', series: 's', anime: 'a', book: 'b' }
const KIND_OF: Record<string, ListKind> = { m: 'movie', s: 'series', a: 'anime', b: 'book' }
export const MAX_LINK = 60000

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function unb64url(s: string): Uint8Array | null {
  if (!/^[\w-]*$/.test(s)) return null
  try { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out } catch { return null }
}
async function through(bytes: Uint8Array, stream: any, max: number): Promise<Uint8Array | null> {
  try {
    const reader = (new Blob([bytes as any]).stream() as any).pipeThrough(stream).getReader()
    const parts: Uint8Array[] = []; let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      // (A link that would unpack into something huge is not read to the end.)
      if (size > max) { try { await reader.cancel() } catch {} return null }
      parts.push(value)
    }
    const out = new Uint8Array(size); let o = 0
    for (const p of parts) { out.set(p, o); o += p.length }
    return out
  } catch { return null }
}
// ("deflate": every browser that can compress knows it, the older Android WebViews too.)
const deflate = (b: Uint8Array) => { const CS = (globalThis as any).CompressionStream; try { return CS ? through(b, new CS('deflate'), 4 << 20) : Promise.resolve(null) } catch { return Promise.resolve(null) } }
const inflate = (b: Uint8Array) => { const DS = (globalThis as any).DecompressionStream; try { return DS ? through(b, new DS('deflate'), 1 << 20) : Promise.resolve(null) } catch { return Promise.resolve(null) } }
/** Can this browser open a deflated link ("z.")? (Android System WebView older than 80: no.) */
export const canInflate = () => typeof (globalThis as any).DecompressionStream === 'function'

const row = (x: ListItem) => { const r: any[] = [CODE[x.kind], x.id, x.name, x.cover || '', x.year || 0, x.sourceId || '', x.sourceName || '', x.url || '', x.author || '', x.genres || []]; while (r.length > 3 && (r[r.length - 1] === '' || r[r.length - 1] === 0 || (Array.isArray(r[r.length - 1]) && !r[r.length - 1].length))) r.pop(); return r }
function payload(l: UserList, covers: boolean) { return JSON.stringify({ v: 1, i: l.id, n: l.name, x: l.items.map(x => row(covers ? x : { ...x, cover: undefined })) }) }

/** What follows "#" in the link of [l] (with the covers, unless the link would be too long). */
export async function encodeList(l: UserList): Promise<string> {
  for (const covers of [true, false]) {
    const json = new TextEncoder().encode(payload(l, covers)), z = await deflate(json)
    const out = z ? 'z.' + b64url(z) : 'j.' + b64url(json)
    if (out.length <= MAX_LINK || !covers) return out
  }
  return ''
}
export async function listShareLink(l: UserList) { const d = await encodeList(l); return d.length > MAX_LINK ? '' : LIST_PAGE + d }

/** The list in a link's data, or null (damaged, too big, or not a list). */
export async function decodeList(data: string, now = Date.now()): Promise<SharedList | null> {
  const m = /^([zj])\.([\w-]{1,200000})$/.exec(String(data || '').trim())
  if (!m) return null
  const raw = unb64url(m[2]); if (!raw) return null
  const bytes = m[1] === 'z' ? await inflate(raw) : raw.length <= 1 << 20 ? raw : null
  if (!bytes) return null
  let o: any = null
  try { o = JSON.parse(new TextDecoder().decode(bytes)) } catch { return null }
  if (!o || o.v !== 1 || !/^[\w-]{4,40}$/.test(String(o.i || '')) || !Array.isArray(o.x)) return null
  const seen = new Set<string>(), items: ListItem[] = []
  for (let i = 0; i < o.x.length && items.length < MAX_ITEMS; i++) {
    const r = o.x[i]; if (!Array.isArray(r)) continue
    const it = cleanItem({ kind: KIND_OF[String(r[0])], id: r[1], name: r[2], cover: r[3], year: r[4], sourceId: r[5], sourceName: r[6], url: r[7], author: r[8], genres: Array.isArray(r[9]) ? r[9] : [], at: now, pos: i }, now)
    if (it && !seen.has(itemKey(it))) { seen.add(itemKey(it)); items.push(it) }
  }
  return { id: String(o.i), name: cleanName(o.n) || 'List', items }
}

/** The data of a list link: novelreader://list?d=… (from the web page) or the web page's own address (pasted). */
export function listLinkData(url: string): string {
  const s = String(url || '').trim()
  const app = /^novelreader:\/\/list\/?\?(?:.*&)?d=([^&#\s]+)/i.exec(s)
  if (app) return app[1]
  const page = /^https:\/\/madaratn\.github\.io\/NovelReader-Windows\/list\/?(?:index\.html)?#([zj]\.[\w-]+)\s*$/i.exec(s)
  return page ? page[1] : ''
}

/** A friend's list joins yours: a new list, or, when you already have it (shared before, or your
 *  own), the titles you do not have yet (not the ones you took out). */
export function importList(s: SharedList): { list: UserList, added: number, isNew: boolean } {
  const now = Date.now(), lists = readLists(), mine = lists.find(l => l.id === s.id)
  if (!mine) {
    // (Deleted here before: coming back by a link is a choice, so the deletion is forgotten.)
    const removed = parse(get(REMOVED_KEY), {}); if (removed[s.id]) { delete removed[s.id]; set(REMOVED_KEY, JSON.stringify(removed)) }
    const list: UserList = { id: s.id, name: s.name, at: now, nameAt: now, items: s.items.map((x, i) => ({ ...x, at: now, pos: now + i })), gone: {} }
    write([...lists, list].slice(-MAX_LISTS))
    return { list, added: list.items.length, isNew: true }
  }
  const have = new Set(mine.items.map(itemKey)), last = mine.items.length ? mine.items[mine.items.length - 1].pos : now
  const fresh = s.items.filter(x => !have.has(itemKey(x)) && !mine.gone[itemKey(x)]).slice(0, Math.max(0, MAX_ITEMS - mine.items.length))
  if (!fresh.length) return { list: mine, added: 0, isNew: false }
  const list = update(mine.id, l => ({ ...l, items: [...l.items, ...fresh.map((x, i) => ({ ...x, at: now, pos: Math.max(now, last + 1) + i }))] }))!
  return { list, added: fresh.length, isNew: false }
}
