// Kol Novel (ملوك الروايات), rewritten for the site's new pages (November 2026): the official
// source (KolNovel 1.1.23, LightNovel WP template) no longer finds anything on them. Lists,
// search, a novel with its chapters page by page (oldest first), chapters.
// Used in place of the official code for that version only (../book-fixes.ts).
const cheerio = require('cheerio')
const { fetchApi } = require('@libs/fetch')
const { NovelStatus } = require('@libs/novelStatus')
const site = 'https://kolnovel.com/'
const abs = u => { try { return new URL(u, site).href } catch { return String(u) } }
const pathOf = u => abs(u).replace(/^https?:\/\/[^/]+\//, '')
async function load(url) {
  const r = await fetchApi(url)
  if (!r.ok) throw new Error('Kol Novel: HTTP ' + r.status)
  return cheerio.load(await r.text())
}
function cards($, item, link) {
  const out = []
  $(item).each((_, el) => {
    const a = $(el).find(link).first(), img = a.find('img').first(), href = a.attr('href')
    if (!href) return
    const name = (img.attr('alt') || String(a.attr('aria-label') || '').split('،')[0] || '').trim()
    if (name) out.push({ name, path: pathOf(href), cover: img.attr('src') || img.attr('data-src') || undefined })
  })
  return out
}
const STATUS = { 'مستمرة': NovelStatus.Ongoing, 'مكتملة': NovelStatus.Completed, 'متوقفة': NovelStatus.OnHiatus }
class KolNovel {
  constructor() { this.id = 'kolnovel'; this.name = 'Kol Novel'; this.version = '1.1.23-nr1'; this.site = site; this.icon = ''; this.filters = {} }
  async popularNovels(page) {
    return cards(await load(site + 'series/' + (page > 1 ? '?paged=' + page : '')), 'article.kol-series-archive__item', 'a.kol-series-archive__cover')
  }
  async searchNovels(query, page = 1) {
    return cards(await load(site + (page > 1 ? 'page/' + page + '/' : '') + '?s=' + encodeURIComponent(query)), 'article.kol-search__item', 'a.kol-search__cover')
  }
  async parseNovel(path) {
    const $ = await load(abs(path))
    const pages = parseInt($('details[data-kol-chapter-volume="__kol_all__"]').first().attr('data-kol-volume-pages') || '1', 10) || 1
    return {
      path,
      name: $('h1.kol-series-editorial__title').first().text().trim() || 'Untitled',
      cover: $('.kol-series-editorial__cover img').first().attr('src') || undefined,
      author: $('.kol-series-editorial__byline a').first().text().trim() || undefined,
      summary: $('[itemprop="description"]').first().text().trim() || undefined,
      genres: $('.kol-series-editorial__genres a').map((_, a) => $(a).text().trim()).get().filter(Boolean).join(','),
      status: STATUS[$('.kol-series-editorial__quick-fact--status dd').first().text().trim()] || NovelStatus.Unknown,
      // The chapters come page by page (parsePage), oldest first.
      chapters: [],
      totalPages: pages
    }
  }
  async parsePage(path, page) {
    const $ = await load(abs(path) + '?chapter_volume=__kol_all__&chapter_search=&chapter_order=oldest&chapter_page=' + (parseInt(page, 10) || 1))
    const chapters = []
    $('li.kol-series-chapter a.kol-series-chapter__link').each((_, a) => {
      const href = $(a).attr('href')
      if (!href) return
      const n = parseInt($(a).find('[data-kol-chapter-number]').attr('data-kol-chapter-number') || '', 10)
      const title = $(a).find('[data-kol-chapter-title]').first().text().trim()
      const name = [n ? 'الفصل ' + n : '', title].filter(Boolean).join(' - ') || $(a).text().replace(/\s+/g, ' ').trim()
      chapters.push({ name, path: pathOf(href), chapterNumber: n || undefined, releaseTime: $(a).find('time[datetime]').attr('datetime') || undefined })
    })
    return { chapters }
  }
  async parseChapter(path) {
    const $ = await load(abs(path))
    // (Decoy paragraphs hidden by the page's own style rules are taken out, as the official source did.)
    const hidden = $('article > style').text().match(/\.[\w-]+(?=\s*[,{])/g) || []
    for (const c of hidden) $('p' + c).remove()
    const box = $('#kol_content, .epcontent').first()
    if (!box.length) throw new Error('Kol Novel: no chapter text on the page')
    box.find('script, style, noscript, .code-block, .kol-app-banner, .kol-progress-banner').remove()
    box.find('img').each((_, el) => { const img = $(el); const src = img.attr('data-lazy-src') || img.attr('data-src') || img.attr('src'); if (src && !src.startsWith('data:')) img.attr('src', abs(src)) })
    return box.html() || ''
  }
}
exports.default = new KolNovel()
