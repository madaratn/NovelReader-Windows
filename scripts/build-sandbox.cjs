// Builds the book sources' sandbox script (src/sandbox/plugin-sandbox.ts) as one file:
// /plugin-sandbox.js in the app (vite.config.ts), or on the spot for checks run from the
// sources (electron/plugin-sandbox.cjs). Repaired sources (src/sandbox/fixes/*.js) are
// included as text ("?raw").
const path = require('path')
const fs = require('fs')
const raw = { name: 'raw', setup(b) {
  b.onResolve({ filter: /\?raw$/ }, a => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }))
  b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' }))
} }
async function buildSandbox(mode = '') {
  const { build } = require('esbuild')
  const r = await build({ entryPoints: [path.join(__dirname, '..', 'src', 'sandbox', 'plugin-sandbox.ts')], bundle: true, format: 'iife', minify: true, write: false, platform: 'browser', target: mode === 'android' ? ['es2019', 'chrome79'] : ['es2020'], legalComments: 'none', logLevel: 'silent', plugins: [raw] })
  return r.outputFiles[0].text
}
module.exports = { buildSandbox }
