import React, { useEffect, useRef, useState } from 'react'
import { t, plural, getLang } from '../i18n'
import { readableBlocks } from './reader'
import { lsGet, lsSet, timeAgo } from '../lib/util'
import { Icon } from '../ui/common'
import { TRANSLATE_LANGS, translateTarget, translationMessage } from './translate'

// ---- Bookmarks, highlights and notes -------------------------------------------------
// Stored in localStorage ('annotations'), so they are included in backups and
// folder sync. Highlights are anchored to a paragraph (index among readable
// blocks) and character offsets inside it, and painted with the CSS Custom
// Highlight API: the chapter HTML is never modified.

export type HighlightColor = 'yellow' | 'green' | 'pink'
export type Annotation = {
  id: string, novelId: string, novelName: string,
  chapterPath: string, chapterIndex: number, chapterTitle: string,
  kind: 'bookmark' | 'highlight', para: number, start?: number, end?: number,
  text: string, note?: string, color?: HighlightColor, at: number
}
export const HL_COLORS: HighlightColor[] = ['yellow', 'green', 'pink']
const EVENT = 'nr-annotations'

export function readAnnotations(): Annotation[] { try { const x = JSON.parse(lsGet('annotations') || '[]'); return Array.isArray(x) ? x : [] } catch { return [] } }
function write(list: Annotation[]) { lsSet('annotations', JSON.stringify(list)); window.dispatchEvent(new Event(EVENT)) }
export function addAnnotation(a: Omit<Annotation, 'id' | 'at'>): Annotation {
  const full: Annotation = { ...a, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), at: Date.now() }
  write([...readAnnotations(), full]); return full
}
export function updateAnnotation(id: string, patch: Partial<Annotation>) { write(readAnnotations().map(a => a.id === id ? { ...a, ...patch, at: Date.now() } : a)) }
export function removeAnnotation(id: string) {
  write(readAnnotations().filter(a => a.id !== id))
  // Tombstone so folder sync does not bring it back from another PC.
  let gone: Record<string, number> = {}; try { gone = JSON.parse(lsGet('annotationsRemoved') || '{}') || {} } catch {}
  gone[id] = Date.now(); lsSet('annotationsRemoved', JSON.stringify(gone))
}
// A novel moved to another source: its notes go with it (each to its chapter there).
export function moveAnnotations(fromId: string, toId: string, toName: string, place: (path: string, index: number) => { path: string, index: number } | null) {
  const list = readAnnotations(); let changed = false
  const next = list.map(a => { if (a.novelId !== fromId) return a; changed = true; const m = place(a.chapterPath, a.chapterIndex); return { ...a, novelId: toId, novelName: toName, ...(m ? { chapterPath: m.path, chapterIndex: m.index } : {}), at: Date.now() } })
  if (changed) write(next)
}
/** Notes as they were (undoing a move): each one by its id. */
export function putAnnotations(items: Annotation[]) {
  if (!items.length) return
  const byId = new Map(items.map(a => [a.id, { ...a, at: Date.now() }]))
  write(readAnnotations().map(a => byId.get(a.id) || a))
}
export function useAnnotations(): Annotation[] {
  const [list, setList] = useState<Annotation[]>(readAnnotations)
  useEffect(() => { const on = () => setList(readAnnotations()); window.addEventListener(EVENT, on); window.addEventListener('storage', on); return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on) } }, [])
  return list
}

// Character offsets of a range inside a paragraph.
function anchorFromSelection(root: HTMLElement): { para: number, start: number, end: number, text: string } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const r = sel.getRangeAt(0)
  if (!root.contains(r.commonAncestorContainer)) return null
  const blocks = readableBlocks(root)
  const para = blocks.findIndex(b => b.contains(r.startContainer))
  if (para < 0) return null
  const block = blocks[para]
  const pre = document.createRange(); pre.selectNodeContents(block); pre.setEnd(r.startContainer, r.startOffset)
  const start = pre.toString().length
  const full = block.textContent || ''
  const end = Math.min(full.length, start + r.toString().length) // a selection spanning paragraphs is clipped to the first one
  const text = full.slice(start, end)
  return text.trim() ? { para, start, end, text } : null
}

export function rangeFromAnchor(root: HTMLElement, a: { para: number, start?: number, end?: number, text: string }): Range | null {
  const blocks = readableBlocks(root)
  let block = blocks[a.para], start = a.start ?? 0, end = a.end ?? 0
  // If the source changed the chapter a little, find the quote again.
  if (!block || (block.textContent || '').slice(start, end) !== a.text) {
    const found = blocks.findIndex(b => (b.textContent || '').includes(a.text))
    if (found < 0) return null
    block = blocks[found]; start = (block.textContent || '').indexOf(a.text); end = start + a.text.length
  }
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let pos = 0, node: Node | null, range = document.createRange(), started = false
  while ((node = walker.nextNode())) {
    const len = (node.textContent || '').length
    if (!started && start <= pos + len) { range.setStart(node, start - pos); started = true }
    if (started && end <= pos + len) { range.setEnd(node, end - pos); return range }
    pos += len
  }
  return null
}

/** Paints the highlights of the current chapter. */
export function ChapterHighlights({ rootRef, novelId, chapterPath, contentKey }: { rootRef: React.RefObject<HTMLElement | null>, novelId: string, chapterPath: string, contentKey: string }) {
  const list = useAnnotations()
  useEffect(() => {
    const hl = (window as any).CSS?.highlights, Highlight = (window as any).Highlight
    const root = rootRef.current
    if (!hl || !Highlight || !root) return
    const mine = list.filter(a => a.kind === 'highlight' && a.novelId === novelId && a.chapterPath === chapterPath)
    for (const c of HL_COLORS) {
      const ranges = mine.filter(a => (a.color || 'yellow') === c).map(a => rangeFromAnchor(root, a)).filter(Boolean) as Range[]
      if (ranges.length) hl.set('nr-hl-' + c, new Highlight(...ranges)); else hl.delete('nr-hl-' + c)
    }
    return () => { for (const c of HL_COLORS) hl.delete('nr-hl-' + c) }
  }, [list, novelId, chapterPath, contentKey])
  return null
}

/** Floating bar shown over a text selection in the chapter. */
// A word or a sentence selected: highlighted, noted, or translated in place (with, for a single word,
// its page in the dictionary). On a phone the selection is made by a long press: the bar comes
// with it, under the words (the phone's own Copy / Share menu is above them).
export function SelectionToolbar({ rootRef, ctx }: { rootRef: React.RefObject<HTMLElement | null>, ctx: { novelId: string, novelName: string, chapterPath: string, chapterIndex: number, chapterTitle: string } }) {
  const [pos, setPos] = useState<{ x: number, y: number, below: boolean } | null>(null), [noting, setNoting] = useState(false), [note, setNote] = useState(''), [saved, setSaved] = useState('')
  const [tr, setTr] = useState<null | { text: string, lang: string, busy: boolean, out?: string, err?: string }>(null)
  const anchor = useRef<ReturnType<typeof anchorFromSelection>>(null), bar = useRef<HTMLDivElement>(null), selText = useRef(''), barTouched = useRef(0)
  useEffect(() => {
    const root = rootRef.current; if (!root) return
    const check = () => setTimeout(() => {
      const a = anchorFromSelection(root)
      // (A tap on the bar itself may drop the selection on some phones: the bar stays for that tap.)
      if (!a) { if (!bar.current?.contains(document.activeElement) && Date.now() - barTouched.current > 800) { setPos(null); setNoting(false) } return }
      const whole = (window.getSelection()?.toString() || a.text).replace(/\s+/g, ' ').trim() // (to translate: all of it, even over several paragraphs)
      if (selText.current !== whole) setTr(null)
      anchor.current = a; selText.current = whole
      const r = window.getSelection()!.getRangeAt(0).getBoundingClientRect(), touch = matchMedia('(pointer: coarse)').matches
      setPos({ x: Math.min(window.innerWidth - 170, Math.max(170, r.left + r.width / 2)), y: touch ? Math.min(window.innerHeight - 90, r.bottom) : Math.max(70, r.top), below: touch })
    }, 10)
    const hide = () => { if (!noting) setPos(null) }
    // (A selection made by touch, or its handles moved, sends no mouseup: followed as it changes.
    // With a mouse, not while the button is still held: the bar comes when it is let go.)
    let idle: any = null, mouseHeld = false
    const changed = () => { if (mouseHeld) return; const sel = window.getSelection(); if (!sel || !sel.rangeCount || !root.contains(sel.anchorNode)) { if (!sel?.toString()) check(); return } clearTimeout(idle); idle = setTimeout(check, 250) }
    const down = (e: PointerEvent) => { if (e.pointerType === 'mouse') mouseHeld = true }
    const up = () => { if (mouseHeld) { mouseHeld = false; changed() } }
    root.addEventListener('mouseup', check); root.addEventListener('keyup', check); root.addEventListener('touchend', check); root.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up, true)
    document.addEventListener('selectionchange', changed)
    window.addEventListener('scroll', hide, { passive: true })
    return () => { root.removeEventListener('mouseup', check); root.removeEventListener('keyup', check); root.removeEventListener('touchend', check); root.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up, true); document.removeEventListener('selectionchange', changed); window.removeEventListener('scroll', hide); clearTimeout(idle) }
  }, [rootRef, noting])
  const translate = async (lang: string) => {
    const text = selText.current.slice(0, 1500); if (!text) return
    setTr({ text, lang, busy: true })
    // (The translation service reads HTML: the text goes in escaped and comes back as plain text.)
    const html = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    try { const out = await (window as any).novelReader.translate({ texts: [html], to: lang }); const plain = new DOMParser().parseFromString(String(out?.[0] ?? ''), 'text/html').body.textContent || ''; setTr(cur => cur && cur.text === text ? { text, lang, busy: false, out: plain } : cur) }
    catch (e: any) { setTr(cur => cur && cur.text === text ? { text, lang, busy: false, err: translationMessage(e) } : cur) }
  }
  const word = selText.current, single = !!word && word.length <= 40 && !/\s/.test(word)
  const canTranslate = typeof (window as any).novelReader?.translate === 'function' && word.length > 0
  useEffect(() => { if (!saved) return; const tm = setTimeout(() => setSaved(''), 1800); return () => clearTimeout(tm) }, [saved])
  const save = (color: HighlightColor, withNote?: string) => {
    const a = anchor.current; if (!a) return
    addAnnotation({ ...ctx, kind: 'highlight', para: a.para, start: a.start, end: a.end, text: a.text.slice(0, 1000), color, note: withNote?.trim() || undefined })
    window.getSelection()?.removeAllRanges(); setPos(null); setNoting(false); setNote(''); setTr(null); setSaved(withNote ? t('Note saved') : t('Highlighted'))
  }
  return <>
    {pos && <div className={'selbar' + (pos.below ? ' below' : '') + (tr ? ' with-tr' : '')} ref={bar} style={{ left: tr ? (() => { const h = Math.min(195, window.innerWidth / 2 - 12); return Math.min(window.innerWidth - h, Math.max(h, pos.x)) })() : pos.x, top: pos.y }} role="toolbar" aria-label={t('Highlight')} onPointerDown={() => { barTouched.current = Date.now() }} onMouseDown={e => { if (!(e.target as HTMLElement).closest('textarea,select')) e.preventDefault() }}>
      {!noting ? <>
        {HL_COLORS.map(c => <button key={c} className={'selcolor c-' + c} aria-label={t('Highlight') + ' (' + t(c) + ')'} title={t('Highlight')} onClick={() => save(c)} />)}
        <button className="seltext" onClick={() => setNoting(true)}>{t('Add a note…')}</button>
        {canTranslate && <button className="seltr-btn" aria-expanded={!!tr} onClick={() => tr ? setTr(null) : translate(translateTarget())}>{t('Translate')}</button>}
        {tr && <div className="seltr" role="status" aria-live="polite">
          {tr.busy ? <span className="seltr-busy"><span className="spinner" aria-hidden="true" />{t('Translating…')}</span>
            : tr.err ? <span className="seltr-err" title={tr.err.split(' — ').slice(1).join(' — ') || undefined}>{tr.err.split(' — ')[0]}</span>
            : <p className="seltr-out" lang={tr.lang} dir="auto">{tr.out}</p>}
          <div className="seltr-tools">
            <label><span>{t('Into')}</span><select value={tr.lang} onChange={e => { lsSet('translateTo', e.target.value); translate(e.target.value) }}>{TRANSLATE_LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            {single && <a href={'https://' + (getLang() === 'fr' ? 'fr' : 'en') + '.wiktionary.org/wiki/' + encodeURIComponent(word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))} target="_blank" rel="noreferrer">{t('In the dictionary')}</a>}
          </div>
        </div>}
      </> : <div className="selnote">
        <textarea autoFocus value={note} placeholder={t('Your note')} onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save('yellow', note); if (e.key === 'Escape') { setNoting(false); setPos(null) } }} />
        <div><button onClick={() => { setNoting(false) }}>{t('Cancel')}</button><button className="primary" onClick={() => save('yellow', note)}>{t('Save')}</button></div>
      </div>}
    </div>}
    {saved && <div className="selsaved" role="status">{saved}</div>}
  </>
}

/** Bookmark the paragraph at the top of the screen. */
export function addBookmarkHere(root: HTMLElement | null, ctx: { novelId: string, novelName: string, chapterPath: string, chapterIndex: number, chapterTitle: string }) {
  const blocks = readableBlocks(root)
  let para = blocks.findIndex(b => b.getBoundingClientRect().bottom > 120)
  if (para < 0) para = 0
  const text = (blocks[para]?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  return addAnnotation({ ...ctx, kind: 'bookmark', para, text })
}

/** All bookmarks, highlights and notes, grouped by novel. */
export function NotesPage({ onOpen, inLibrary, initialNovel }: { onOpen: (a: Annotation) => void, inLibrary: (novelId: string) => boolean, initialNovel?: string }) {
  const list = useAnnotations()
  const [q, setQ] = useState(''), [kind, setKind] = useState<'all' | 'bookmark' | 'highlight'>('all'), [editing, setEditing] = useState<string | null>(null), [draft, setDraft] = useState('')
  const [novel, setNovel] = useState(initialNovel || '')
  const needle = q.trim().toLowerCase()
  const shown = list.filter(a => (kind === 'all' || a.kind === kind) && (!novel || a.novelId === novel) && (!needle || (a.text + ' ' + (a.note || '') + ' ' + a.novelName + ' ' + a.chapterTitle).toLowerCase().includes(needle)))
  const groups = new Map<string, Annotation[]>()
  for (const a of shown) { if (!groups.has(a.novelId)) groups.set(a.novelId, []); groups.get(a.novelId)!.push(a) }
  for (const g of groups.values()) g.sort((x, y) => x.chapterIndex - y.chapterIndex || x.para - y.para)
  const novelName = novel ? list.find(a => a.novelId === novel)?.novelName : ''
  return <>
    <header><div><h1>{t('Bookmarks & notes')}</h1><p>{plural(list.length, '{n} saved passage', '{n} saved passages')}</p></div></header>
    {list.length === 0 ? <section className="panel lib-empty"><h2>{t('Nothing saved yet')}</h2><p>{t('While reading, select text to highlight it or add a note, or press the bookmark button to remember a place. Everything appears here.')}</p></section> : <>
      <div className="lib-toolbar"><div className="searchbar"><input placeholder={t('Search your notes…')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('Search your notes…')} /></div></div>
      <div className="shelftabs" role="tablist">{([['all', t('All')], ['highlight', t('Highlights & notes')], ['bookmark', t('Bookmarks')]] as [any, string][]).map(([id, label]) => <button key={id} role="tab" aria-selected={kind === id} className={'shelftab' + (kind === id ? ' on' : '')} onClick={() => setKind(id)}>{label} <small>{list.filter(a => id === 'all' || a.kind === id).length}</small></button>)}
        {novel && <button className="chip on notes-filter" onClick={() => setNovel('')}>{novelName} ×</button>}</div>
      {shown.length === 0 ? <section className="panel"><p>{t('No saved passage matches.')}</p></section> : [...groups.entries()].map(([id, items]) => <section className="panel notesgroup" key={id}>
        <h2>{items[0].novelName} <small>{items.length}</small></h2>
        <ul className="noteslist">{items.map(a => <li key={a.id} className={'noteitem ' + a.kind}>
          <div className="notemeta"><span className={a.kind === 'bookmark' ? 'notekind bm' : 'notekind c-' + (a.color || 'yellow')} aria-hidden="true">{a.kind === 'bookmark' ? <Icon name="bookmark" inline /> : ''}</span><small>{a.chapterTitle} · {timeAgo(a.at)}</small></div>
          <blockquote>{a.text}</blockquote>
          {editing === a.id ? <div className="selnote inline"><textarea autoFocus value={draft} onChange={e => setDraft(e.target.value)} placeholder={t('Your note')} /><div><button onClick={() => setEditing(null)}>{t('Cancel')}</button><button className="primary" onClick={() => { updateAnnotation(a.id, { note: draft.trim() || undefined }); setEditing(null) }}>{t('Save')}</button></div></div>
            : a.note ? <p className="notetext">{a.note}</p> : null}
          <div className="noteactions">
            <button className="primary" disabled={!inLibrary(a.novelId)} title={inLibrary(a.novelId) ? undefined : t('This novel is no longer in your library')} onClick={() => onOpen(a)}>{t('Open')}</button>
            {a.kind === 'highlight' && editing !== a.id && <button onClick={() => { setEditing(a.id); setDraft(a.note || '') }}>{a.note ? t('Edit note') : t('Add a note…')}</button>}
            <button className="removebtn" onClick={() => removeAnnotation(a.id)}>{t('Delete')}</button>
          </div>
        </li>)}</ul>
      </section>)}
    </>}
  </>
}

/** Reader toolbar button: bookmark the current place. */
export function BookmarkButton({ rootRef, ctx }: { rootRef: React.RefObject<HTMLElement | null>, ctx: { novelId: string, novelName: string, chapterPath: string, chapterIndex: number, chapterTitle: string } }) {
  const list = useAnnotations(), [flash, setFlash] = useState(false)
  const has = list.some(a => a.kind === 'bookmark' && a.novelId === ctx.novelId && a.chapterPath === ctx.chapterPath)
  useEffect(() => { if (!flash) return; const tm = setTimeout(() => setFlash(false), 1600); return () => clearTimeout(tm) }, [flash])
  return <>
    <button className={'themebtn bm-toggle' + (has ? ' on' : '')} title={t('Bookmark this place')} aria-label={t('Bookmark this place')} onClick={() => { addBookmarkHere(rootRef.current, ctx); setFlash(true) }}><Icon name="bookmark" /></button>
    {flash && <div className="selsaved" role="status">{t('Bookmark added')}</div>}
  </>
}
