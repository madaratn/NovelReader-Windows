package nrtest

import eu.kanade.tachiyomi.source.model.FilterList
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.model.SMangaUpdate
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive

// A source for the engine's own test (scripts/engine-patches/tests/manga-routes.test.mjs), written
// against Mihon's source API like Keiyoushi's: it notes a slug on the titles it lists and an id on
// their chapters, and refuses to open either without it, in the words real sources use. Its
// "site" is the engine itself (pictures: the engine's health answer, any bytes will do).
class NotesSource : HttpSource() {
    override val name = "Notes"
    override val baseUrl = "http://127.0.0.1:4567"
    override val lang = "en"
    override val supportsLatest = true
    override val id = 4242L

    private fun note(key: String, value: String) = JsonObject(mapOf(key to JsonPrimitive(value)))

    private fun title(n: Int) = SManga.create().apply {
        url = "/t/$n"
        title = "Title $n"
        thumbnail_url = "$baseUrl/api/v1/health?cover=$n"
        memo = note("slug", "s$n")
    }

    override suspend fun getPopularManga(page: Int) = MangasPage(listOf(title(1), title(2)), page < 2)

    override suspend fun getLatestUpdates(page: Int) = MangasPage(listOf(title(2)), false)

    override suspend fun getSearchManga(page: Int, query: String, filters: FilterList) =
        MangasPage(listOf(title(1), title(2)).filter { it.title.contains(query, ignoreCase = true) }, false)

    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate {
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
