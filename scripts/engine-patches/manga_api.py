"""Manga and manhwa sources in the engine: Mihon's current source API, for Keiyoushi's extensions.

The engine (Miwayomi v0.2.9) runs video extensions; its manga side still had the API of 2024.
Keiyoushi's extensions (the manga sources Mihon uses, hundreds of sites) are now built against
"tachiyomix 1.7": SManga with a content rating, SMangaUpdate, Source.getMangaUpdate, pages
without an index... and against kotlinx.coroutines 1.11. This puts Mihon's own source API in
place of the engine's old one (mihon-source-api/, copied unchanged from mihonapp/mihon, Apache
License 2.0: see its README), and adapts what the engine does with it:

  - the routes ask a title and its chapters through getMangaUpdate, and number the pages
    themselves;
  - AppInfo (what an extension asks the app about itself);
  - the picture download helper takes "what is already downloaded", as Mihon's HttpSource
    calls it;
  - kotlinx.coroutines 1.11 (it keeps everything 1.10 had: the video extensions are not
    affected);
  - PC: an extension given by its full address also gets the JAR its repository publishes next
    to the APK, and a published JAR is used as it is when the Java machine accepts it (the
    repair meant for converted APKs broke Keiyoushi's, which are compiled code and signed).

Run on the engine's tree, after v16_compat.py, by the PC build
(.github/workflows/build-patched-miwayomi.yml) and by the phone's (scripts/android-engine.py):
    python3 manga_api.py <path to the miwayomi tree>
"""
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
root = Path(sys.argv[1] if len(sys.argv) > 1 else "miwayomi")
api = root / "source-api/src/main/kotlin/eu/kanade/tachiyomi"
common = root / "core-common/src/main/kotlin/eu/kanade/tachiyomi"
server = root / "server/src/main/kotlin/miwayomi"


def edit(path: Path, old: str, new: str, what: str, count: int = 1):
    s = path.read_text()
    if s.count(old) < 1:
        sys.exit(f"manga_api: {what}: anchor not found in {path}")
    path.write_text(s.replace(old, new, count))


# ---- 1. Mihon's source API in place of the engine's --------------------------------------------
for gone in ("source/MangaSource.kt", "source/online/ResolvableSource.kt"):
    (api / gone).unlink()
vendored = HERE / "mihon-source-api" / "eu" / "kanade" / "tachiyomi"
copied = 0
for f in vendored.rglob("*.kt"):
    d = api / f.relative_to(vendored)
    d.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(f, d)
    copied += 1
if copied != 19:
    sys.exit(f"manga_api: {copied} files of Mihon's source API found, 19 expected")

(api / "source/MangaSource.kt").write_text('''package eu.kanade.tachiyomi.source

// (NovelReader) The engine's own name for a manga source: Mihon's Source, whose API is used as
// it is (scripts/engine-patches/manga_api.py).
typealias MangaSource = Source
''')

(api / "AppInfo.kt").write_text('''package eu.kanade.tachiyomi

// (NovelReader) What an extension asks the app about itself (Mihon's AppInfo): its version, for
// the name it gives to the sites, and the kinds of pictures it shows.
@Suppress("UNUSED")
object AppInfo {
    fun getVersionCode(): Int = 29
    fun getVersionName(): String = "0.2.9-novelreader"
    fun getSupportedImageMimeTypes(): List<String> =
        listOf("image/avif", "image/gif", "image/heif", "image/jpeg", "image/jxl", "image/png", "image/webp")
}
''')

# ---- 2. The picture download helper, as Mihon's HttpSource calls it -----------------------------
edit(common / "network/OkHttpExtensions.kt",
     '''fun OkHttpClient.newCachelessCallWithProgress(request: Request, listener: ProgressListener): Call {
    val progressClient = newBuilder()
        .cache(null)
        .callTimeout(30, java.util.concurrent.TimeUnit.HOURS)
        .addNetworkInterceptor { chain ->
            val originalResponse = chain.proceed(chain.request())
''',
     '''fun OkHttpClient.newCachelessCallWithProgress(request: Request, listener: ProgressListener): Call =
    newCachelessCallWithProgress(request, listener, 0L)

// (NovelReader) As Mihon's source API calls it: `existingSize` is what a download already has.
fun OkHttpClient.newCachelessCallWithProgress(request: Request, listener: ProgressListener, existingSize: Long): Call {
    val progressClient = newBuilder()
        .cache(null)
        .callTimeout(30, java.util.concurrent.TimeUnit.HOURS)
        .addNetworkInterceptor { chain ->
            val asked = chain.request().newBuilder().apply {
                if (existingSize > 0 && request.header("Range") == null) header("Range", "bytes=$existingSize-")
            }.build()
            val originalResponse = chain.proceed(asked)
''', "progress helper")

# ---- 3. The routes ------------------------------------------------------------------------------
routes = server / "api/MangaRoutes.kt"
edit(routes, "            val res = source.getMangaDetails(manga)\n",
     "            val res = source.getMangaUpdate(manga, emptyList(), fetchDetails = true, fetchChapters = false).manga()\n", "title route")
edit(routes, "            val chapters = source.getChapterList(manga)\n",
     "            val chapters = source.getMangaUpdate(manga, emptyList(), fetchDetails = false, fetchChapters = true).chapters()\n", "chapters route")
# A chapter or a title made from its address alone has no name: Mihon's models refuse to be read
# without one ("lateinit property name has not been initialized", from the extensions' own
# copies). They get the one the app knows (or none), as the engine already does for videos.
edit(routes, "            val chapter = SChapter.create().also { it.url = url }\n",
     "            val chapter = SChapter.create().also { it.url = url; it.name = call.request.queryParameters[\"name\"].orEmpty() }\n", "chapter name")
edit(routes, "            val manga = SManga.create().also { it.url = url }\n",
     "            val manga = SManga.create().also { it.url = url; it.title = call.request.queryParameters[\"title\"].orEmpty() }\n", "title name", count=2)
edit(routes, "            call.respond(PagesDto(pages.map { it.toDto() }))",
     "            call.respond(PagesDto(pages.mapIndexed { i, p -> p.toDto(i) }))", "pages route")
# A page's picture, as Mihon asks for it: through the source's own request (its headers, its
# checks) and its own way of putting a scrambled picture back together. The engine's general
# relay (/api/v1/proxy) only knows the source's usual headers.
edit(routes, "import io.ktor.server.response.respond\n",
     "import io.ktor.server.response.respond\nimport io.ktor.server.response.respondBytes\n", "picture route imports")
edit(routes, """            call.respond(PagesDto(pages.mapIndexed { i, p -> p.toDto(i) }))
        }
""", """            call.respond(PagesDto(pages.mapIndexed { i, p -> p.toDto(i) }))
        }

        // (NovelReader) `url`: the picture's address; `page`: the page's own, when the list gave
        // one (some sources work the picture out from it); `index`: its place in the chapter.
        get("/api/v1/manga/{sourceId}/image") {
            val source = call.sourceId().manga(mangaSources) as? HttpSource ?: return@get call.respondNotFound()
            val url = call.requiredUrl() ?: return@get call.respondMissingUrl()
            // (With its place in the chapter, as the extensions built before Mihon's change expect.)
            val page = eu.kanade.tachiyomi.source.model.Page(call.request.queryParameters["index"]?.toIntOrNull() ?: 0, call.request.queryParameters["page"].orEmpty(), url, musicKey = null)
            val response = source.getImage(page)
            val said = response.header("Content-Type")
            val bytes = response.use { r -> kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { r.body.bytes() } }
            val type = pictureType(bytes) ?: said?.substringBefore(';')?.trim()?.takeIf { it.startsWith("image/") } ?: "application/octet-stream"
            call.response.headers.append(io.ktor.http.HttpHeaders.CacheControl, "private, max-age=86400")
            call.respondBytes(bytes, io.ktor.http.ContentType.parse(type))
        }
""", "picture route")
s_routes = routes.read_text()
routes.write_text(s_routes + """
// (NovelReader) What a picture is, by its first bytes (a source that rebuilt it may name it wrongly).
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
""")
edit(server / "api/Mappers.kt",
     '''fun Page.toDto(): PageDto = PageDto(
    index = index,
    number = number,
''',
     '''// (NovelReader) A page's place is its place in the list: with Mihon's current source API a page
// no longer carries an index.
fun Page.toDto(at: Int): PageDto = PageDto(
    index = at,
    number = at + 1,
''', "page mapper")

# What Mihon's models say that the app uses: who a title is for and how it is read (a manhwa as
# one long strip, a manga from right to left), and the chapters that are not free to read.
edit(server / "api/Dtos.kt", """    val thumbnail_url: String?,
    val initialized: Boolean,
)

@Serializable
data class ChapterDto(
    val url: String,
    val name: String,
    val date_upload: Long,
    val chapter_number: Float,
    val scanlator: String?,
)""", """    val thumbnail_url: String?,
    val initialized: Boolean,
    // (NovelReader) "Everyone", "Teen", "Mature", "Adults"; "RightToLeft", "LeftToRight", "LongStrip"; when the source says.
    val contentRating: String? = null,
    val readingMode: String? = null,
    val originalLanguage: String? = null,
)

@Serializable
data class ChapterDto(
    val url: String,
    val name: String,
    val date_upload: Long,
    val chapter_number: Float,
    val scanlator: String?,
    // (NovelReader) A chapter the site sells or has not opened yet: listed, not readable.
    val locked: Boolean = false,
)""", "title and chapter fields")
edit(server / "api/Mappers.kt", """    thumbnail_url = thumbnail_url,
    initialized = initialized,
)

fun SChapter.toDto(): ChapterDto = ChapterDto(
    url = url,
    name = name,
    date_upload = date_upload,
    chapter_number = chapter_number,
    scanlator = scanlator,
)""", """    thumbnail_url = thumbnail_url,
    initialized = initialized,
    contentRating = contentRating?.name,
    readingMode = readingMode?.name,
    originalLanguage = originalLanguage,
)

fun SChapter.toDto(): ChapterDto = ChapterDto(
    url = url,
    name = name,
    date_upload = date_upload,
    chapter_number = chapter_number,
    scanlator = scanlator,
    locked = contentAccess is SChapter.ContentAccess.Locked || contentAccess is SChapter.ContentAccess.Scheduled,
)""", "title and chapter mappers")

# A repository's list (Keiyoushi's index), with what the app needs to offer its sources: who an
# extension is for (3: adults only, never offered), its published JAR, its icon, and each
# source's own number and site.
proto = server / "api/KeiIndexProto.kt"
edit(proto, """    @ProtoNumber(6) val versionName: String? = null,
""", """    @ProtoNumber(6) val versionName: String? = null,
    @ProtoNumber(7) val contentRating: Int = 0,
""", "index: content rating")
edit(proto, """        val sources = e.sources.map { RepoSourceDto(it.name.orEmpty(), it.lang.orEmpty()) }
""", """        val sources = e.sources.map { RepoSourceDto(it.name.orEmpty(), it.lang.orEmpty(), it.id.toString(), it.baseUrl.orEmpty()) }
""", "index: sources")
edit(proto, """            nsfw = false,
            apk = apkUrl,
""", """            nsfw = e.contentRating >= 3,
            rating = e.contentRating,
            jar = e.apk?.jarUrl.orEmpty(),
            icon = e.apk?.icon.orEmpty(),
            apk = apkUrl,
""", "index: rating, jar, icon")
# ---- 4. The engine's own little sources (PC) ----------------------------------------------------
demo = server / "builtin/DemoSource.kt"
edit(demo, '''    override suspend fun getMangaDetails(manga: SManga): SManga = manga.apply { initialized = true }

    override suspend fun getChapterList(manga: SManga): List<SChapter> = emptyList()
''',
     '''    override suspend fun getMangaUpdate(manga: SManga, chapters: List<SChapter>, fetchDetails: Boolean, fetchChapters: Boolean): SMangaUpdate =
        SMangaUpdate(manga.apply { initialized = true }, emptyList())
''', "demo source")
edit(demo, "    override fun chapterPageParse(response: Response): SChapter = throw UnsupportedOperationException()\n\n", "", "demo source page parse")
edit(demo, "import eu.kanade.tachiyomi.source.model.SManga\n",
     "import eu.kanade.tachiyomi.source.model.SManga\nimport eu.kanade.tachiyomi.source.model.SMangaUpdate\n", "demo source import")
edit(server / "builtin/MockCfSource.kt", "    override fun chapterPageParse(response: Response): SChapter = SChapter.create()\n", "", "mock source page parse")

# ---- 5. The build (PC; the phone's is android/engine/build.gradle) ------------------------------
edit(root / "build.gradle.kts", '            freeCompilerArgs.add("-opt-in=kotlin.RequiresOptIn")\n',
     '            freeCompilerArgs.add("-opt-in=kotlin.RequiresOptIn")\n            freeCompilerArgs.add("-opt-in=kotlin.time.ExperimentalTime")\n', "opt-in for Mihon's models")
edit(root / "gradle/libs.versions.toml", 'coroutines = "1.10.1"', 'coroutines = "1.11.0"', "coroutines 1.11")

# ---- 6. PC: the JAR a repository publishes next to its APK, used as it is -----------------------
ext_routes = server / "api/ExtensionRoutes.kt"
edit(ext_routes, "data class RepoSourceDto(val name: String, val lang: String)",
     "data class RepoSourceDto(val name: String, val lang: String, val id: String = \"\", val baseUrl: String = \"\")", "repository source")
edit(ext_routes, """    val installed: Boolean,
    val sources: List<RepoSourceDto> = emptyList(),
)""", """    val installed: Boolean,
    val sources: List<RepoSourceDto> = emptyList(),
    // (NovelReader) From Keiyoushi's index: 1 everyone, 2 not for children, 3 adults only.
    val rating: Int = 0,
    val jar: String = "",
    val icon: String = "",
)""", "repository entry")
edit(ext_routes, '''data class InstallRequestDto(
    val repoUrl: String = "",
    val apk: String,
)''', '''data class InstallRequestDto(
    val repoUrl: String = "",
    val apk: String,
    // (NovelReader) The address of the JAR the repository publishes for this extension, when its
    // index gives one (Keiyoushi's does).
    val jar: String? = null,
)''', "install request")
edit(ext_routes, '''            if (repoBase != null) {
                val jarName = destName.substringBeforeLast('.').plus(".jar")
                val jarUrl = "$repoBase/jar/$jarName"
                val jarResponse = try {''', '''            // (NovelReader) An extension given by its full address has its JAR next to it (Keiyoushi's
            // releases), or where the request says.
            val jarAddress = when {
                repoBase != null -> "$repoBase/jar/" + destName.substringBeforeLast('.').plus(".jar")
                req.jar != null && req.jar.startsWith("https://") && req.jar.endsWith(".jar", ignoreCase = true) -> req.jar
                url.startsWith("https://") -> url.dropLast(4) + ".jar"
                else -> null
            }
            if (jarAddress != null) {
                val jarName = destName.substringBeforeLast('.').plus(".jar")
                val jarUrl = jarAddress
                File(extensionsDir, "$jarName.published").delete()
                val jarResponse = try {''', "published jar address")
edit(ext_routes, '''                        println("[miwayomi] downloaded desktop jar $jarName for $destName")''',
     '''                        // (NovelReader) Marked as the repository's own: ExtensionManager uses it as it is.
                        runCatching { File(extensionsDir, "$jarName.published").writeText("") }
                        println("[miwayomi] downloaded desktop jar $jarName for $destName")''', "published jar mark")

manager = server / "extension/ExtensionManager.kt"
edit(manager, '''        if (!jar.exists() || jar.lastModified() < apk.lastModified()) {
            println("[miwayomi] converting ${apk.name} (dex -> jar)...")
            PackageTools.dex2jar(apk, jar)
        }
''', '''        // (NovelReader) A JAR its repository published (marked by the install route) is compiled
        // code, often signed: the repair below, made for converted APKs, rewrote valid code into
        // code the Java machine refuses (VerifyError in Keiyoushi's extensions). It is used as it
        // is when every class of it is accepted; only otherwise is it repaired like a conversion.
        val published = File(apk.parentFile, jar.name + ".published")
        if (!jar.exists() || jar.lastModified() < apk.lastModified()) {
            published.delete()
            println("[miwayomi] converting ${apk.name} (dex -> jar)...")
            PackageTools.dex2jar(apk, jar)
        }
        val asPublished = published.exists() && !JarFixer.isFixed(jar) &&
            (published.readText() == "accepted" || acceptedAsItIs(jar).also { ok -> if (ok) runCatching { published.writeText("accepted") } else published.delete() })
''', "published jar kept")
edit(manager, '''        if (!JarFixer.isFixed(jar)) {
            println("[miwayomi] fixing bytecode of ${jar.name}...")''', '''        if (!asPublished && !JarFixer.isFixed(jar)) {
            println("[miwayomi] fixing bytecode of ${jar.name}...")''', "no repair of a published jar")
edit(manager, '''    fun load(apk: File): LoadedExtension = asEngine { loadAsEngine(apk) }
''', '''    fun load(apk: File): LoadedExtension = asEngine { loadAsEngine(apk) }

    /** (NovelReader) Whether the Java machine accepts every class of this JAR (they are linked, not run). */
    private fun acceptedAsItIs(jar: File): Boolean {
        val names = try {
            JarFile(jar).use { jf -> jf.entries().asSequence().map { it.name }.filter { it.endsWith(".class") && !it.startsWith("META-INF/") }.map { it.removeSuffix(".class").replace('/', '.') }.toList() }
        } catch (e: Throwable) {
            return false
        }
        val loader = ChildFirstURLClassLoader(arrayOf(jar.toURI().toURL()), ExtensionManager::class.java.classLoader)
        try {
            for (name in names) {
                try {
                    Class.forName(name, false, loader).declaredMethods
                } catch (e: VerifyError) {
                    println("[miwayomi] ${jar.name}: $name is not accepted as published (${e.message?.lineSequence()?.firstOrNull()}), repairing the JAR")
                    return false
                } catch (_: Throwable) {
                    // A class this engine does not have, for a part of the extension it may never use.
                }
            }
            return true
        } finally {
            runCatching { loader.close() }
        }
    }
''', "published jar check")

# ---- 7. PC: what these extensions ask of Android that the engine's stand-ins lacked -------------
# (Found by running the 536 English, French, Arabic and multi-language extensions in the engine.
# The phone has the real Android: nothing of this is copied there.)
compat = root / "android-compat/src/main/kotlin"
if compat.exists():
    # A log call with no error, or no text, to go with it is allowed on Android.
    log = compat / "android/util/Log.kt"
    s = log.read_text()
    if "tr: Throwable)" not in s or "msg: String)" not in s:
        sys.exit(f"manga_api: Log shim: not as expected in {log}")
    s = s.replace("tr: Throwable)", "tr: Throwable?)").replace("${tr.stackTraceToString()}", "${tr?.stackTraceToString().orEmpty()}")
    s = s.replace("= tr.stackTraceToString()", "= tr?.stackTraceToString().orEmpty()")
    s = s.replace("tag: String,", "tag: String?,").replace("msg: String)", "msg: String?)").replace("msg: String,", "msg: String?,")
    s = s.replace("        return msg.length\n", "        return msg?.length ?: 0\n")
    log.write_text(s)

    edit(compat / "android/os/Build.kt", '    const val FINGERPRINT: String = "miwayomi/generic"\n',
         '''    const val FINGERPRINT: String = "miwayomi/generic"
    // (NovelReader) Asked by some manga extensions for the name they give to their sites.
    const val ID: String = "TQ3A.230805.001"
    const val DISPLAY: String = "TQ3A.230805.001"
    const val TYPE: String = "user"
    const val TAGS: String = "release-keys"
    const val BOARD: String = "miwayomi"
    const val HOST: String = "miwayomi"
    const val USER: String = "miwayomi"
    const val TIME: Long = 1691193600000L
''', "Build.ID")

    # Android's package and application records are plain fields, read as such by compiled code.
    pm = compat / "android/content/pm/PackageManager.kt"
    s = pm.read_text()
    head, sep, tail = s.partition("class PackageInfo {")
    if not sep or "\n    var " not in tail:
        sys.exit(f"manga_api: package records: not as expected in {pm}")
    pm.write_text(head + sep + tail.replace("\n    var ", "\n    @JvmField var "))

    edit(compat / "android/content/SharedPreferences.kt", "    fun all(): Map<String, *>\n",
         "    fun all(): Map<String, *>\n    // (NovelReader) Its name on Android.\n    fun getAll(): Map<String, *> = all()\n", "SharedPreferences.getAll")

    (compat / "app/cash/quickjs/QuickJsException.kt").write_text('''package app.cash.quickjs

// (NovelReader) What QuickJS throws on Android when a script fails: extensions catch it by name.
class QuickJsException(message: String?, cause: Throwable? = null) : RuntimeException(message, cause)
''')
    edit(compat / "app/cash/quickjs/QuickJs.kt", '        val value = context.eval("js", script)\n',
         '''        val value = try {
            context.eval("js", script)
        } catch (e: org.graalvm.polyglot.PolyglotException) {
            throw QuickJsException(e.message, e)
        }
''', "QuickJsException thrown")

    edit(compat / "android/view/View.kt", "    companion object {\n        const val VISIBLE = 0\n",
         '''    // (NovelReader) Listener types some extensions' own classes are declared with.
    interface OnClickListener { fun onClick(v: View?) }
    interface OnLongClickListener { fun onLongClick(v: View?): Boolean }
    interface OnCreateContextMenuListener { fun onCreateContextMenu(menu: Any?, v: View?, menuInfo: Any?) }

    companion object {
        const val VISIBLE = 0
''', "View listeners")

    # Pictures that work (android-graphics/): the sites that scramble their pages are read by
    # extensions that put them back together with Android's Bitmap and Canvas, which here only
    # existed as empty shells. WebP is read with the TwelveMonkeys reader (BSD licence).
    graphics = compat / "android/graphics"
    for gone in ("Bitmap.kt", "BitmapFactory.kt"):
        (graphics / gone).unlink()
    own = HERE / "android-graphics" / "android" / "graphics"
    for f in own.rglob("*.kt"):
        d = graphics / f.relative_to(own)
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(f, d)
    edit(root / "android-compat/build.gradle.kts", '    api("org.json:json:20240303")\n',
         '    api("org.json:json:20240303")\n    implementation("com.twelvemonkeys.imageio:imageio-webp:3.12.0")\n', "WebP reader")

    # On Android this is always set (the system's own name for its HTTP client); a few extensions
    # give it to their sites and take it for granted.
    edit(compat / "android/compat/CompatRuntime.kt", "        baseDir = dataDir\n",
         '''        baseDir = dataDir
        if (System.getProperty("http.agent").isNullOrEmpty()) {
            System.setProperty("http.agent", "Dalvik/2.1.0 (Linux; U; Android 13; Pixel 7 Build/TQ3A.230805.001)")
        }
''', "http.agent")

print(f"manga_api: Mihon's source API in place ({copied} files), routes and build adapted")
