// What the app's code expects of a page, for scripts/manga-check.ts (loaded before it).
const store = new Map<string, string>()
const g: any = globalThis
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, String(v)) }, removeItem: (k: string) => { store.delete(k) } }
g.sessionStorage = g.localStorage
g.window = g; g.window.dispatchEvent = () => true; g.window.addEventListener = () => {}; g.window.removeEventListener = () => {}
g.document = { documentElement: { lang: 'en', classList: { toggle() {}, contains: () => false, add() {}, remove() {} }, style: { setProperty() {} } }, addEventListener() {} }
g.navigator = g.navigator || { onLine: true, language: 'en' }
export {}
