package miwayomi.api

import eu.kanade.tachiyomi.network.CloudflareChallengeException
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.plugins.statuspages.StatusPages
import io.ktor.server.request.httpMethod
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondText
import io.ktor.server.request.receiveText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.http.ContentType
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.Json
import miwayomi.extension.ExtensionManager
import nr.engine.cast.registerCastApi
import nr.engine.dl.registerDownloadApi
import miwayomi.source.AnimeSourceManager
import miwayomi.source.MangaSourceManager
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

/** Android: the PC engine's routes (miwayomi/api/ApiRoutes.kt) without the web UI,
 * the self-update and the source settings pages, which the app does not use. */
fun Application.registerApi() {
    val mangaSources = Injekt.get<MangaSourceManager>()
    val animeSources = Injekt.get<AnimeSourceManager>()

    install(ContentNegotiation) {
        json(Json { ignoreUnknownKeys = true; explicitNulls = false })
    }
    intercept(ApplicationCallPipeline.Plugins) {
        call.response.header("Access-Control-Allow-Origin", "*")
        call.response.header("Access-Control-Allow-Headers", "*")
        call.response.header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges")
        // The interface asks the streams directly (byte ranges): answer the browser's permission check.
        if (call.request.httpMethod == io.ktor.http.HttpMethod.Options) {
            call.response.header("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
            call.respondText("", status = HttpStatusCode.NoContent)
            finish()
        }
    }
    install(StatusPages) {
        exception<CloudflareChallengeException> { call, cause ->
            println("[miwayomi] Cloudflare challenge at ${cause.url}")
            call.respond(
                HttpStatusCode.InternalServerError,
                ErrorDto(cause.message ?: "Cloudflare challenge", challengeUrl = cause.url, challengeUserAgent = cause.userAgent),
            )
        }
        exception<Throwable> { call, cause ->
            val root = generateSequence(cause) { it.cause }.lastOrNull() ?: cause
            println("[miwayomi] error: ${root.javaClass.simpleName}: ${root.message}")
            call.respond(HttpStatusCode.InternalServerError, ErrorDto(cause.message ?: cause::class.simpleName ?: "error"))
        }
    }

    routing {
        get("/") { call.respondText("miwayomi (NovelReader Android)") }
        // A Cloudflare check under way (nr/engine/cf): the app waits longer for its answer meanwhile.
        get("/api/v1/sitecheck") {
            val s = runCatching { nr.engine.cf.FlareSolverrServer.solver }.getOrNull()
            val host = s?.busyHost
            call.respondText("{\"busy\":${host != null},\"shown\":${s?.shown == true},\"host\":${JsonPrimitive(host ?: "")}}", ContentType.Application.Json)
        }
        // The words of the check page, in the app's language.
        post("/api/v1/sitecheck/texts") {
            val o = runCatching { Json.parseToJsonElement(call.receiveText()).jsonObject }.getOrNull()
            val s = runCatching { nr.engine.cf.FlareSolverrServer.solver }.getOrNull()
            val title = o?.get("title")?.jsonPrimitive?.contentOrNull
            val hint = o?.get("hint")?.jsonPrimitive?.contentOrNull
            val cancel = o?.get("cancel")?.jsonPrimitive?.contentOrNull
            if (s != null && !title.isNullOrBlank() && !hint.isNullOrBlank() && !cancel.isNullOrBlank()) s.texts = nr.engine.cf.WebViewSolver.Texts(title.take(200), hint.take(400), cancel.take(60))
            // ("show": false - no one is there to tap: the app's automatic checks.)
            o?.get("show")?.jsonPrimitive?.contentOrNull?.toBooleanStrictOrNull()?.let { if (s != null) s.interactive = it }
            call.respondText("{\"ok\":${s != null}}", ContentType.Application.Json)
        }
        get("/api/v1/health") {
            call.respond(HealthDto("ok", "miwayomi", mangaSources.all().size, animeSources.all().size))
        }
        get("/api/v1/sources") {
            val extensionManager = Injekt.get<ExtensionManager>()
            call.respond(
                SourcesListDto(
                    manga = mangaSources.all().map { it.toDto(extensionManager.pkgOf(it.id)) },
                    anime = animeSources.all().map { it.toDto(extensionManager.pkgOf(it.id)) },
                ),
            )
        }
    }

    registerMangaApi()
    registerAnimeApi()
    registerStreamingApi()
    registerExtensionApi()
    registerSourcePrefsApi()
    registerFavoritesApi()
    registerWatchApi()
    registerCastApi()
    registerDownloadApi()
}
