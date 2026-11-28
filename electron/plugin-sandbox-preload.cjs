// Preload of the book sources' hidden window (plugin-sandbox.cjs). The only way out of the
// page is one message port to the main process, given once, to the first one who asks: the
// page's own script, before any source runs (src/sandbox/plugin-sandbox.ts). Nothing is put
// on the page itself.
const { ipcRenderer } = require('electron')
const CHANNEL = 'nr-book-sandbox'
let given = false
window.addEventListener('message', e => {
  if (given || e.source !== window || !e.data || e.data.nrWant !== 'book-sandbox') return
  given = true
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = ev => ipcRenderer.send(CHANNEL, ev.data)
  ipcRenderer.on(CHANNEL, (_e, m) => port1.postMessage(m))
  window.postMessage({ nrPort: 'book-sandbox' }, '*', [port2])
})
