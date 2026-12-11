import { defineConfig, type Plugin } from 'vite'
import fs from 'fs'
// @ts-ignore - plain CommonJS helper
import { buildSandbox } from './scripts/build-sandbox.cjs'
import react from '@vitejs/plugin-react'
// @ts-ignore - plain CommonJS helper
import { lightTheme } from './scripts/light-theme.cjs'

// Content Security Policy for the packaged app (not added in dev, where Vite
// needs inline scripts for hot reload). Chapters are third-party HTML: no
// script may run except the app bundle, and nothing can be framed or posted.
// 'wasm-unsafe-eval' lets the page compile WebAssembly (the offline translator,
// src/workers/offline-translate.worker.ts) without allowing eval for scripts.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' blob: nrlocal: nrstream: http://127.0.0.1:* http://localhost:*",
  "connect-src 'self' https: wss://0.peerjs.com http://127.0.0.1:* http://localhost:*",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')


// Light theme generated from style.css (see scripts/light-theme.cjs).
const light = (): Plugin => ({
  name: 'novelreader-light-theme',
  enforce: 'pre',
  transform(code, id) { if (/[\\/]src[\\/]style\.css(\?|$)/.test(id)) return { code: code + lightTheme(code), map: null } }
})

// The Android app (Capacitor) runs book sources in the page: they are evaluated
// with new Function, and requests go through the native layer.
const ANDROID_CSP = CSP.replace("script-src 'self' 'wasm-unsafe-eval'", "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'").replace(/connect-src [^;]+/, 'connect-src * data: blob:').replace(/media-src [^;]+/, 'media-src * blob: data:')
const cspFor = (mode: string): Plugin => ({
  name: 'novelreader-csp',
  apply: 'build',
  transformIndexHtml: html => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${mode === 'android' ? ANDROID_CSP : CSP}" />`)
})
// The book-source sandbox (src/sandbox/plugin-sandbox.ts) as one script of its own,
// /plugin-sandbox.js: loaded by the sandboxed frame on the phone (platform/plugin-runtime.ts)
// and by the hidden window on the PC (electron/plugin-sandbox.cjs). scripts/build-sandbox.cjs.
const sandbox = (mode: string): Plugin => ({
  name: 'novelreader-plugin-sandbox',
  async generateBundle() { this.emitFile({ type: 'asset', fileName: 'plugin-sandbox.js', source: await buildSandbox(mode) }) },
  configureServer(server) { server.middlewares.use('/plugin-sandbox.js', (_req, res) => { buildSandbox(mode).then(code => { res.setHeader('Content-Type', 'text/javascript'); res.end(code) }, e => { res.statusCode = 500; res.end(String(e)) }) }) }
})
// "What's new" shows the newest version only (src/features/whats-new.tsx): the notes of the
// earlier versions, kept below it in the file, stay out of the app.
const latestNotes = (): Plugin => ({
  name: 'novelreader-latest-notes',
  enforce: 'pre',
  load(id) { if (/[\\/]build[\\/]release-notes\.md\?raw$/.test(id)) { const md = fs.readFileSync(id.replace(/\?raw$/, ''), 'utf8'); return 'export default ' + JSON.stringify(md.split(/\r?\n---\s*(?:\r?\n|$)/)[0]) } }
})
// onnxruntime-web (the audio language listener, src/workers/listen.worker.ts) points its loader at its
// WebAssembly file; the app hands it the file it downloaded instead (ort.env.wasm.wasmBinary,
// src/lib/listen.ts), so that 15 MB file must not be copied into the build.
const ortNoWasmFile = (): Plugin => ({
  name: 'novelreader-ort-no-wasm-file',
  enforce: 'pre',
  transform(code, id) { if (/onnxruntime-web[\\/]dist[\\/]/.test(id)) return { code: code.replace(/new URL\((["'])(ort-wasm[\w.-]*\.wasm)\1\s*,\s*import\.meta\.url\)/g, 'new URL("$2","file:///unused/")'), map: null } }
})
// @ts-ignore - JSON import of the version
import pkg from './package.json'

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [latestNotes(), light(), react(), cspFor(mode), sandbox(mode), ortNoWasmFile()],
  worker: { plugins: () => [ortNoWasmFile()] },
  base: './',
  // Android: also runs on phones whose WebView was not updated for a while.
  build: { outDir: 'dist', ...(mode === 'android' ? { target: ['es2019', 'chrome79'] } : {}) }
}))
