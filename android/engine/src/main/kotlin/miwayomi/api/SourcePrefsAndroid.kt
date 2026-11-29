package miwayomi.api

// Settings of a source (its extension's own screen: language, quality, server, site address…)
// for the app: the same routes and answers as the PC engine (SourcePrefsRoutes.kt there), built
// on Android's androidx.preference. The screen is bound to the source's own preferences file
// ("source_<id>"), as Aniyomi does, so what it shows and changes is what the source uses.
import android.app.Application as AndroidApp
import android.content.Context
import android.content.SharedPreferences
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.Preference
import androidx.preference.PreferenceGroup
import androidx.preference.PreferenceManager
import androidx.preference.TwoStatePreference
import eu.kanade.tachiyomi.animesource.ConfigurableAnimeSource
import eu.kanade.tachiyomi.source.ConfigurableSource
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import miwayomi.source.AnimeSourceManager
import miwayomi.source.MangaSourceManager
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get

@Serializable
data class SourcePrefDto(
    val key: String?,
    val title: String?,
    val summary: String?,
    val type: String,
    val value: String? = null,
    val values: List<String>? = null,
    val labels: List<String>? = null,
)

@Serializable
data class SourcePrefsListDto(
    val sourceId: String,
    val name: String,
    val configurable: Boolean,
    val prefs: List<SourcePrefDto> = emptyList(),
    val error: String? = null,
)

@Serializable
data class SourcePrefsSetDto(val ok: Boolean, val error: String? = null)

fun Application.registerSourcePrefsApi() {
    val mangaManager = Injekt.get<MangaSourceManager>()
    val animeManager = Injekt.get<AnimeSourceManager>()
    val app = Injekt.get<AndroidApp>()

    routing {
        get("/api/v1/sources/{sourceId}/prefs") {
            val id = call.parameters["sourceId"]?.toLongOrNull()
            val source: Any? = id?.let { mangaManager.get(it) ?: animeManager.get(it) }
            if (id == null || source == null) {
                return@get call.respond(HttpStatusCode.NotFound, ErrorDto("Source not found"))
            }
            call.respond(prefsOf(source, id, app))
        }

        post("/api/v1/sources/{sourceId}/prefs") {
            val id = call.parameters["sourceId"]?.toLongOrNull()
            val source: Any? = id?.let { mangaManager.get(it) ?: animeManager.get(it) }
            if (id == null || (source !is ConfigurableSource && source !is ConfigurableAnimeSource)) {
                return@post call.respond(HttpStatusCode.NotFound, SourcePrefsSetDto(ok = false, error = "source not configurable or not found"))
            }
            val body = runCatching { call.receive<Map<String, JsonPrimitive>>() }.getOrNull()
                ?: return@post call.respond(HttpStatusCode.BadRequest, SourcePrefsSetDto(ok = false, error = "invalid JSON body"))
            try {
                val editor = app.getSharedPreferences("source_$id", Context.MODE_PRIVATE).edit()
                for ((k, v) in body) {
                    // (A text sent as "true" stays a text: only a JSON true / false is a switch.)
                    val bool = if (v.isString) null else v.booleanOrNull
                    if (bool != null) editor.putBoolean(k, bool) else editor.putString(k, v.content)
                }
                editor.apply()
                call.respond(SourcePrefsSetDto(ok = true))
            } catch (e: Throwable) {
                call.respond(HttpStatusCode.InternalServerError, SourcePrefsSetDto(ok = false, error = e.message ?: "error saving"))
            }
        }
    }
}

private fun prefsOf(source: Any, id: Long, app: AndroidApp): SourcePrefsListDto {
    val name = when (source) {
        is eu.kanade.tachiyomi.source.MangaSource -> source.name
        is eu.kanade.tachiyomi.animesource.AnimeSource -> source.name
        else -> ""
    }
    if (source !is ConfigurableSource && source !is ConfigurableAnimeSource) {
        return SourcePrefsListDto(sourceId = id.toString(), name = name, configurable = false)
    }
    return try {
        // Preferences added to this screen read (and keep) their values in the source's own file.
        val manager = PreferenceManager(app)
        manager.sharedPreferencesName = "source_$id"
        val screen = manager.createPreferenceScreen(app)
        when (source) {
            is ConfigurableSource -> source.setupPreferenceScreen(screen)
            is ConfigurableAnimeSource -> source.setupPreferenceScreen(screen)
        }
        val prefs = app.getSharedPreferences("source_$id", Context.MODE_PRIVATE)
        SourcePrefsListDto(
            sourceId = id.toString(),
            name = name,
            configurable = true,
            prefs = flatten(screen).map { it.toPrefDto(prefs) },
        )
    } catch (e: Throwable) {
        val root = generateSequence(e) { it.cause }.lastOrNull() ?: e
        println("[miwayomi] prefs for $id unavailable: ${root.javaClass.simpleName}: ${root.message}")
        SourcePrefsListDto(sourceId = id.toString(), name = name, configurable = true, error = root.message ?: "could not load preferences")
    }
}

private fun flatten(group: PreferenceGroup): List<Preference> {
    val out = mutableListOf<Preference>()
    for (i in 0 until group.preferenceCount) {
        val p = group.getPreference(i)
        if (p is PreferenceGroup) out.addAll(flatten(p)) else out.add(p)
    }
    return out
}

private fun Preference.toPrefDto(prefs: SharedPreferences): SourcePrefDto {
    val type = when (this) {
        is TwoStatePreference -> "switch"
        is EditTextPreference -> "text"
        is ListPreference -> "list"
        is MultiSelectListPreference -> "multi"
        else -> "unknown"
    }
    val k = key
    val current: String? = when (this) {
        is TwoStatePreference -> isChecked.toString()
        is EditTextPreference -> text
        is ListPreference -> value
        is MultiSelectListPreference -> values.sorted().joinToString(",")
        else -> k?.let { prefs.all[it]?.toString() }
    }
    return SourcePrefDto(
        key = k,
        title = title?.toString(),
        summary = runCatching { summary?.toString() }.getOrNull(),
        type = type,
        value = current,
        values = (this as? ListPreference)?.entryValues?.map { it.toString() },
        labels = (this as? ListPreference)?.entries?.map { it.toString() },
    )
}
