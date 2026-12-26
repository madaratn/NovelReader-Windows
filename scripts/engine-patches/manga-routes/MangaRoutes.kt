package miwayomi.api

import android.compat.CompatRuntime
import eu.kanade.tachiyomi.network.HttpException
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.application.Application
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import miwayomi.source.MangaSourceManager
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import java.io.File

// (NovelReader) The manga routes, written for Mihon's current source API (the engine's own were for
// the API of 2024; scripts/engine-patches/manga_api.py puts this file in their place). What the app
// asks: a source's lists and search, a title and its chapters by the title's address, a chapter's
// pages by the chapter's address, and a page's picture.
//
// The app only keeps addresses. A source may need more than that to open a title or a chapter
// again: what it noted on it when it listed it (Mihon's "memo": an id, a slug, a key). Those notes
// are kept here (Memos) and put back on what the app asks for. When the engine no longer has them
// (another device, its files cleared), the title is found again by its name, or the chapter among
// its title's chapters, and asked once more.

fun Application.registerMangaApi() {
    val mangaSources = Injekt.get<MangaSourceManager>()

    routing {
        get("/api/v1/manga/{sourceId}/popular") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val page = call.request.queryParameters["page"]?.toIntOrNull() ?: 1
            val res = source.getPopularManga(page)
            call.respond(MangasPageDto(res.hasNextPage, res.mangas.map { Memos.note(source.id, it); it.toDto() }))
        }

        get("/api/v1/manga/{sourceId}/latest") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val page = call.request.queryParameters["page"]?.toIntOrNull() ?: 1
            val res = source.getLatestUpdates(page)
            call.respond(MangasPageDto(res.hasNextPage, res.mangas.map { Memos.note(source.id, it); it.toDto() }))
        }

        get("/api/v1/manga/{sourceId}/search") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val query = call.request.queryParameters["query"].orEmpty()
            val page = call.request.queryParameters["page"]?.toIntOrNull() ?: 1
            val res = source.getSearchManga(page, query, source.filters())
            call.respond(MangasPageDto(res.hasNextPage, res.mangas.map { Memos.note(source.id, it); it.toDto() }))
        }

        // A title, and its chapters: two routes for the app, one question to the source (Titles).
        get("/api/v1/manga/{sourceId}/details") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val url = call.requiredUrl() ?: return@get call.respondMissingUrl()
            call.respond(Titles.of(source, url, call.request.queryParameters["title"].orEmpty()).manga.toDto())
        }

        get("/api/v1/manga/{sourceId}/chapters") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val url = call.requiredUrl() ?: return@get call.respondMissingUrl()
            call.respond(ChaptersDto(Titles.of(source, url, call.request.queryParameters["title"].orEmpty()).chapters.map { it.toDto() }))
        }

        // `url`: the chapter's address; `name`: its name; `manga` and `title`: its title's address
        // and name (to find the chapter again among its title's chapters when the source wants more
        // than its address).
        get("/api/v1/manga/{sourceId}/pages") {
            val source = call.sourceId().manga(mangaSources) ?: return@get call.respondNotFound()
            val url = call.requiredUrl() ?: return@get call.respondMissingUrl()
            val chapter = SChapter.create().also {
                it.url = url
                it.name = call.request.queryParameters["name"].orEmpty()
                Memos.back(source.id, it)
            }
            val pages = try {
                source.getPageList(chapter)
            } catch (e: Throwable) {
                val of = call.request.queryParameters["manga"]?.takeIf { it.isNotBlank() }
                if (of == null || e.isTheSitesOwn()) throw e
                val listed = runCatching {
                    Titles.of(source, of, call.request.queryParameters["title"].orEmpty(), afresh = true).chapters
                }.getOrNull() ?: throw e
                val again = listed.firstOrNull { runCatching { it.url }.getOrNull() == url } ?: throw e
                source.getPageList(again)
            }
            val httpSource = source as? HttpSource
            pages.forEach { p ->
                if (p.imageUrl == null && httpSource != null) {
                    runCatching { p.imageUrl = httpSource.getImageUrl(p) }
                }
            }
            // (A page's place is its place in the list: with Mihon's current API a page carries no index.)
            call.respond(PagesDto(pages.mapIndexed { i, p -> p.toDto(i) }))
        }

        // A page's picture as Mihon asks for it: through the source's own request (its headers for
        // that picture, its checks) and its own way of putting a scrambled picture back together.
        // `url`: the picture's address; `page`: the page's own, when the list gave one (some sources
        // work the picture out from it); `index`: its place in the chapter.
        get("/api/v1/manga/{sourceId}/image") {
            val source = call.sourceId().manga(mangaSources) as? HttpSource ?: return@get call.respondNotFound()
            val url = call.requiredUrl() ?: return@get call.respondMissingUrl()
            // (With its place in the chapter, as the extensions built before Mihon's change expect.)
            val page = Page(call.request.queryParameters["index"]?.toIntOrNull() ?: 0, call.request.queryParameters["page"].orEmpty(), url, musicKey = null)
            val response = source.getImage(page)
            val said = response.header("Content-Type")
            val bytes = response.use { r -> withContext(Dispatchers.IO) { r.body.bytes() } }
            val type = pictureType(bytes) ?: said?.substringBefore(';')?.trim()?.takeIf { it.startsWith("image/") } ?: "application/octet-stream"
            call.response.headers.append(HttpHeaders.CacheControl, "private, max-age=86400")
            call.respondBytes(bytes, ContentType.parse(type))
        }
    }
}

// Like Tachiyomi, a plain text search does not need the source's filter list. Some extensions'
// getFilterList() throws (e.g. InstantiationError on minified builds), which would make every
// search return HTTP 500: an empty filter list then.
private fun CatalogueSource.filters(): FilterList = runCatching { getFilterList() }.getOrElse {
    println("[miwayomi] getFilterList() failed for $name, using empty filter list: $it")
    FilterList()
}

/** The site's own answer (it is down, it refuses, the request was given up): nothing the engine's notes would change. */
private fun Throwable.isTheSitesOwn(): Boolean = this is java.io.IOException || this is HttpException || this is CancellationException

/**
 * A title asked by its address: with its name and what the source noted on it. When the source
 * cannot open it without notes the engine no longer has, the title is found again by its name in
 * the source's search, and asked once more.
 */
private suspend fun <T> CatalogueSource.withTitle(url: String, title: String, ask: suspend (SManga) -> T): T {
    val manga = SManga.create().also {
        it.url = url
        it.title = title
        Memos.back(id, it)
    }
    return try {
        ask(manga)
    } catch (e: Throwable) {
        if (title.isBlank() || manga.memo.isNotEmpty() || e.isTheSitesOwn()) throw e
        val found = runCatching {
            getSearchManga(1, title, filters()).mangas.firstOrNull { runCatching { it.url }.getOrNull() == url }
        }.getOrNull() ?: throw e
        if (found.memo.isEmpty()) throw e
        Memos.note(id, found)
        ask(found)
    }
}

/**
 * A title and its chapters, asked of the source in one question and one at a time, as Mihon asks
 * when a title is opened. The app asks for them through two routes at the same moment, which
 * sources written for Mihon do not expect: Keiyoushi's refuse the second ("getMangaUpdate must not
 * be called concurrently for same manga"). The route that comes first asks the source for both;
 * the answer is kept a minute for the other, and for a title opened again at once.
 */
private object Titles {
    class Kept(val at: Long, val manga: SManga, val chapters: List<SChapter>)

    private const val FRESH = 60_000L
    private val kept = java.util.concurrent.ConcurrentHashMap<String, Kept>()
    // (A fixed set of locks, a title always on the same one: nothing to clear, and two titles that
    // share one only wait for each other.)
    private val locks = Array(64) { Mutex() }

    suspend fun of(source: CatalogueSource, url: String, title: String, afresh: Boolean = false): Kept {
        val key = "${source.id}|$url"
        return locks[(key.hashCode() and Int.MAX_VALUE) % locks.size].withLock {
            val now = System.currentTimeMillis()
            if (kept.size > 200) kept.entries.removeIf { now - it.value.at > FRESH }
            kept[key]?.takeIf { !afresh && now - it.at < FRESH }?.let { return@withLock it }
            val answer = source.withTitle(url, title) { manga ->
                val update = source.getMangaUpdate(manga, emptyList(), fetchDetails = true, fetchChapters = true)
                Kept(now, update.manga(), update.chapters())
            }
            if (runCatching { answer.manga.url }.getOrNull().isNullOrBlank()) answer.manga.url = url
            Memos.note(source.id, answer.manga)
            answer.chapters.forEach { Memos.note(source.id, it) }
            kept[key] = answer
            answer
        }
    }
}

/**
 * What the sources noted on the titles and chapters they listed, by source and address: in memory,
 * and in a file of the engine so that a title of the library opens again after a restart. The
 * most recently used are kept.
 */
private object Memos {
    private const val MAX = 12000
    private const val MAX_NOTE = 4000
    private val map = object : LinkedHashMap<String, String>(256, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > MAX
    }
    private var loaded = false
    private var dirty = false
    private var timer: java.util.Timer? = null

    private fun file(): File = File(CompatRuntime.cacheDir, "manga-memos.json")

    private fun load() {
        if (loaded) return
        loaded = true
        runCatching {
            val saved = Json.parseToJsonElement(file().readText()).jsonObject
            for ((k, v) in saved) map[k] = v.jsonPrimitive.content
        }
    }

    @Synchronized
    private fun save() {
        if (!dirty) return
        dirty = false
        runCatching {
            val text = JsonObject(map.mapValues { JsonPrimitive(it.value) }).toString()
            val tmp = File(file().path + ".part")
            tmp.parentFile?.mkdirs()
            tmp.writeText(text)
            if (!tmp.renameTo(file())) {
                file().writeText(text)
                tmp.delete()
            }
        }
    }

    private fun put(key: String, memo: JsonObject) {
        if (memo.isEmpty()) return
        val note = memo.toString()
        if (note.length > MAX_NOTE) return
        load()
        if (map.put(key, note) == note) return
        dirty = true
        // (Written a little later, once for all that was noted meanwhile.)
        if (timer == null) {
            timer = java.util.Timer("manga-memos", true).also { it.schedule(object : java.util.TimerTask() { override fun run() = save() }, 20_000L, 20_000L) }
        }
    }

    private fun get(key: String): JsonObject? {
        load()
        return map[key]?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
    }

    @Synchronized
    fun note(source: Long, manga: SManga) {
        val url = runCatching { manga.url }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return
        put("m$source|$url", manga.memo)
    }

    @Synchronized
    fun note(source: Long, chapter: SChapter) {
        val url = runCatching { chapter.url }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return
        put("c$source|$url", chapter.memo)
    }

    @Synchronized
    fun back(source: Long, manga: SManga) {
        get("m$source|${manga.url}")?.let { manga.memo = it }
    }

    @Synchronized
    fun back(source: Long, chapter: SChapter) {
        get("c$source|${chapter.url}")?.let { chapter.memo = it }
    }
}

/** What a picture is, by its first bytes (a source that rebuilt it may name it wrongly). */
private fun pictureType(b: ByteArray): String? {
    fun at(i: Int) = if (i < b.size) b[i].toInt() and 0xff else -1
    fun text(from: Int, to: Int) = if (b.size >= to) String(b, from, to - from, Charsets.ISO_8859_1) else ""
    return when {
        at(0) == 0xff && at(1) == 0xd8 && at(2) == 0xff -> "image/jpeg"
        at(0) == 0x89 && text(1, 4) == "PNG" -> "image/png"
        text(0, 3) == "GIF" -> "image/gif"
        text(0, 4) == "RIFF" && text(8, 12) == "WEBP" -> "image/webp"
        text(4, 8) == "ftyp" && text(8, 12).startsWith("avi") -> "image/avif"
        text(4, 8) == "ftyp" && (text(8, 12) == "heic" || text(8, 12) == "mif1") -> "image/heif"
        at(0) == 0xff && at(1) == 0x0a -> "image/jxl"
        else -> null
    }
}
