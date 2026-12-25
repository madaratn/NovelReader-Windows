// The headers some sites need on the requests the pages make themselves (pictures, players).
// Electron keeps one listener of this kind per session: everything is here.
//  - YouTube's embedded player refuses to play without a referring site (error 153), and the
//    interface is loaded from a file: its requests are given one (youtube-embed.cjs).
//  - MangaDex refuses whatever calls itself a browser ("Bot challenge not passed", HTTP 403):
//    its pictures (the covers, and the pages when it gives no MangaDex@Home node) are asked for
//    in the app's own name, like its API (manga-fetch.cjs), and without a referring site (it
//    gives another picture to the pages of other sites).
const { REFERER, URLS: YOUTUBE } = require('./youtube-embed.cjs')
const { PICTURES, isMangaPicture, userAgent } = require('./manga-fetch.cjs')

const URLS = [...YOUTUBE, ...PICTURES]

/** The headers a page's request leaves with. `agent` is the app's own name (manga-fetch.cjs). */
function pageHeaders(url, headers, agent) {
  const h = { ...(headers || {}) }
  const drop = name => { for (const k of Object.keys(h)) if (k.toLowerCase() === name) delete h[k] }
  if (isMangaPicture(url)) {
    drop('user-agent'); drop('referer')
    // (What only a browser sends would give the app away as one.)
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k]
    h['User-Agent'] = agent
  } else if (!h.Referer && !h.referer) h.Referer = REFERER
  return h
}

function installPageHeaders(ses, app) {
  const agent = userAgent(app)
  ses.webRequest.onBeforeSendHeaders({ urls: URLS }, (details, callback) => callback({ requestHeaders: pageHeaders(details.url, details.requestHeaders, agent) }))
}

module.exports = { installPageHeaders, pageHeaders, URLS }
