package nrtest

import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.model.SMangaUpdate
import eu.kanade.tachiyomi.source.online.HttpSource
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Rect
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.io.ByteArrayOutputStream
import java.io.IOException

// A source for the engine's own test (scripts/engine-patches/tests/manga-routes.test.mjs), written
// against Mihon's source API like Keiyoushi's: it notes a slug on the titles it lists and an id on
// their chapters, and refuses to open either without it, in the words real sources use. Its
// "site" is served by the test (-Dnrtest.site=http://127.0.0.1:<port>; any bytes will do for a
// page's picture). The pictures under /pic/ are "scrambled", their two halves swapped: the source
// puts them back in its own request step with Android's picture classes, as Keiyoushi's sources
// do for the sites that cut their pages up.
class NotesSource : HttpSource() {
    override val name = "Notes"
    override val baseUrl = System.getProperty("nrtest.site") ?: "http://127.0.0.1:4567"
    override val lang = "en"
    override val supportsLatest = true
    override val id = 4242L

    override val client: OkHttpClient = network.client.newBuilder().addInterceptor(::unscramble).build()

    private fun unscramble(chain: Interceptor.Chain): Response {
        val response = chain.proceed(chain.request())
        val url = chain.request().url
        if (!url.encodedPath.startsWith("/pic/")) return response
        val bitmap = response.body.byteStream().use { BitmapFactory.decodeStream(it) } ?: throw IOException("the picture could not be read")
        val w = bitmap.width
        val h = bitmap.height
        val half = w / 2
        val result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(result)
        canvas.drawBitmap(bitmap, Rect(half, 0, w, h), Rect(0, 0, half, h), null)
        canvas.drawBitmap(bitmap, Rect(0, 0, half, h), Rect(half, 0, w, h), null)
        val format = when (url.queryParameter("as")) {
            "jpeg" -> Bitmap.CompressFormat.JPEG
            "webp" -> Bitmap.CompressFormat.WEBP
            else -> Bitmap.CompressFormat.PNG
        }
        val out = ByteArrayOutputStream()
        if (!result.compress(format, 90, out)) throw IOException("the picture could not be written")
        return response.newBuilder().body(out.toByteArray().toResponseBody("image/*".toMediaType())).build()
    }

    // Whether the source runs in the PC's permission box (scripts/engine-sandbox.policy): a source
    // has no business in the person's folder, and the box refuses it.
    private fun boxed() = try {
        java.io.File(System.getProperty("user.home")).list()
        false
    } catch (_: SecurityException) {
        true
    }

    private fun note(key: String, value: String) = JsonObject(mapOf(key to JsonPrimitive(value)))

    private fun title(n: Int) = SManga.create().apply {
        url = "/t/$n"
        title = "Title $n"
        thumbnail_url = "$baseUrl/api/v1/health?cover=$n"
        memo = note("slug", "s$n")
    }

    override suspend fun getPopularManga(page: Int) = MangasPage(listOf(title(1), title(2)), page < 2)

    override suspend fun getLatestUpdates(page: Int) = MangasPage(listOf(title(2)), false)

    override suspend fun getSearchManga(page: Int, query: String, filters: FilterList) = when (query) {
        "box?" -> MangasPage(listOf(title(1).apply { title = if (boxed()) "boxed" else "open" }), false)
        // (How many times a title was asked for, for the test.)
        "asked?" -> MangasPage(listOf(title(1).apply { title = asked.get().toString() }), false)
        else -> MangasPage(listOf(title(1), title(2)).filter { it.title.contains(query, ignoreCase = true) }, false)
    }

    private val asking = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val asked = java.util.concurrent.atomic.AtomicInteger()

    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate {
        // As Keiyoushi's sources: a title is not asked for twice at once (in their words).
        check(asking.add(manga.url)) { "getMangaUpdate must not be called concurrently for same manga" }
        try {
            asked.incrementAndGet()
            kotlinx.coroutines.delay(200)
            return update(manga, chapters, fetchDetails, fetchChapters)
        } finally {
            asking.remove(manga.url)
        }
    }

    private fun update(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate {
        // (As real sources do: java.util.NoSuchElementException, "Key slug is missing in the map.")
        val slug = manga.memo.getValue("slug").jsonPrimitive.content
        val n = slug.removePrefix("s").toInt()
        val details = title(n).apply {
            author = "An Author"
            description = "The story of title $n, asked as \"${manga.title}\"."
            genres = listOf("Action", "Fantasy")
            status = SManga.ONGOING
            originalLanguage = "ko"
            readingMode = SManga.ReadingMode.LongStrip
            contentRating = SManga.ContentRating.Teen
            initialized = true
        }
        // The newest first, as sources list them; the newest is not open yet.
        val list = (3 downTo 1).map { c ->
            SChapter.create().apply {
                url = "/t/$n/c/$c"
                name = "Chapter $c"
                number = c.toString()
                date_upload = 1767225600000L + c
                scanlators = listOf("The Team")
                memo = note("cid", "$n-$c")
                if (c == 3) contentAccess = SChapter.ContentAccess.Locked
            }
        }
        return SMangaUpdate(if (fetchDetails) details else manga, if (fetchChapters) list else chapters)
    }

    override suspend fun getPageList(chapter: SChapter): List<Page> {
        val cid = chapter.memo["cid"]?.jsonPrimitive?.content ?: throw Exception("Refresh the chapter list.")
        // A page with its picture's address, and one whose picture is worked out from the page's own.
        return listOf(Page("", "$baseUrl/api/v1/health?picture=$cid-1"), Page("$baseUrl/read/$cid/2", null))
    }

    override suspend fun getImageUrl(page: Page): String = "$baseUrl/api/v1/health?picture=" + page.url.substringAfter("/read/").replace('/', '-')
}
