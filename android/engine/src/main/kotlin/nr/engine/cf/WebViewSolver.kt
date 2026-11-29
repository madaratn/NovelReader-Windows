package nr.engine.cf

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Application
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonPrimitive
import java.lang.ref.WeakReference
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** The app's screen in front, if any (a Cloudflare check can show itself there). */
object Foreground {
    @Volatile private var activity: WeakReference<Activity>? = null
    @Volatile private var watching = false
    val current: Activity? get() = activity?.get()?.takeIf { !it.isFinishing && !it.isDestroyed }

    /** Called when the engine starts, before the screen is shown (Engine.start). */
    @Synchronized
    fun watch(app: Application) {
        if (watching) return
        watching = true
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(a: Activity) { activity = WeakReference(a) }
            override fun onActivityPaused(a: Activity) { if (activity?.get() === a) activity = null }
            override fun onActivityDestroyed(a: Activity) { if (activity?.get() === a) activity = null }
            override fun onActivityCreated(a: Activity, b: Bundle?) {}
            override fun onActivityStarted(a: Activity) {}
            override fun onActivityStopped(a: Activity) {}
            override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
        })
    }
}

/**
 * Gets through Cloudflare's browser check the way the book sources do on the phone
 * (SiteCheckPlugin): the page is opened in a WebView (a real browser) placed in the app's
 * screen, tiny and see-through, so that it runs like a page being looked at (a WebView
 * that is not on screen did not pass the check: French Anime). If the check still shows
 * after a few seconds, it probably wants a tap: the page is shown full screen, with the
 * site's name, a word on what to do and a Cancel button, and closes by itself once
 * passed. Its cookies (cf_clearance), browser identity and HTML are then handed to the
 * engine. With the app in the background, the page stays hidden. One check at a time.
 */
class WebViewSolver(private val app: Application) {
    data class Result(val url: String, val html: String, val cookies: List<Triple<String, String, String>>, val userAgent: String, val contentType: String = "text/html; charset=utf-8")
    data class Texts(val title: String, val hint: String, val cancel: String)

    /** The words of the shown page, in the app's language (POST /api/v1/sitecheck/texts). */
    @Volatile var texts = Texts(
        "Site check: {site}",
        "This site checks that you are not a robot. Tick the box if one appears; this window closes by itself afterwards.",
        "Cancel",
    )

    /** The site being checked now: the app waits longer for an answer meanwhile (GET /api/v1/sitecheck). */
    @Volatile var busyHost: String? = null
        private set

    /** False when no one is there to tap (the automatic checks of the app): never shown. */
    @Volatile var interactive: Boolean = true

    /** Whether the page is shown to the person now. */
    @Volatile var shown: Boolean = false
        private set

    private val main = Handler(Looper.getMainLooper())
    @Volatile var userAgent: String = ""
        private set

    private class Page(val web: WebView, val box: ViewGroup?, val head: View?, val root: ViewGroup?)
    // A check the person cancelled (or left unanswered on screen) is not shown again at once for
    // that site: its requests fail straight away for a while instead.
    private val restUntil = java.util.concurrent.ConcurrentHashMap<String, Long>()
    @Volatile private var page: Page? = null
    @Volatile private var cancelled = false

    @SuppressLint("SetJavaScriptEnabled")
    private fun newWebView(ctx: android.content.Context): WebView = WebView(ctx).also { wv ->
        wv.settings.javaScriptEnabled = true
        wv.settings.domStorageEnabled = true
        wv.settings.databaseEnabled = true
        wv.settings.cacheMode = WebSettings.LOAD_DEFAULT
        wv.settings.allowFileAccess = false
        wv.settings.allowContentAccess = false
        wv.settings.javaScriptCanOpenWindowsAutomatically = false
        wv.settings.setSupportMultipleWindows(false)
        // As a normal phone browser: without the "; wv" WebView mark.
        wv.settings.userAgentString = wv.settings.userAgentString.replace("; wv)", ")")
        userAgent = wv.settings.userAgentString
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)
        wv.webViewClient = object : WebViewClient() {
            // Only web pages: no other app, no file, no intent link.
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val scheme = r.url.scheme
                return !(scheme == "https" || scheme == "http")
            }
            // The process that draws pages is shared by the whole app: when Android takes it
            // away, every page must say it copes, or the app is closed. The check ends.
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                cancelled = true
                return true
            }
        }
    }

    private fun dp(ctx: android.content.Context, v: Int) = (v * ctx.resources.displayMetrics.density).toInt()

    /** The page, placed in the app's screen when there is one (main thread). */
    private fun open(): Page {
        val act = Foreground.current
        val root = act?.findViewById<ViewGroup>(android.R.id.content)
        if (act == null || root == null) return Page(newWebView(app), null, null, null)
        val web = newWebView(act)
        val box = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(Color.parseColor("#0b0c10")) }
        val pad = dp(act, 16)
        val head = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad + dp(act, 24), pad, dp(act, 8))
            visibility = View.GONE
        }
        val t = texts
        val site = runCatching { URI(web.url ?: "").host }.getOrNull()
        head.addView(TextView(act).apply { tag = "title"; text = t.title.replace("{site}", site ?: ""); setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f) })
        head.addView(TextView(act).apply { text = t.hint; setTextColor(Color.parseColor("#b9bdcc")); setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f) })
        head.addView(Button(act).apply { text = t.cancel; setOnClickListener { cancelled = true } })
        box.addView(head, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        box.addView(web, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        // Invisible at first: a tiny, see-through view on screen still runs the page like a visible one.
        box.alpha = 0.01f
        root.addView(box, FrameLayout.LayoutParams(dp(act, 2), dp(act, 2), Gravity.TOP or Gravity.START))
        return Page(web, box, head, root)
    }

    /** Shown full screen, for a tap (main thread). */
    private fun show(p: Page, site: String) {
        val box = p.box ?: return
        (p.head as? ViewGroup)?.findViewWithTag<TextView>("title")?.text = texts.title.replace("{site}", site)
        p.head?.visibility = View.VISIBLE
        box.alpha = 1f
        box.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        box.bringToFront()
        shown = true
    }

    private fun close(p: Page) {
        try { p.root?.removeView(p.box) } catch (e: Exception) {}
        try { p.web.stopLoading(); p.web.destroy() } catch (e: Exception) {}
        shown = false
    }

    private fun <T> onMain(timeoutMs: Long = 10000, f: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return f()
        val latch = CountDownLatch(1)
        var r: kotlin.Result<T>? = null
        main.post { r = runCatching(f); latch.countDown() }
        if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) throw IllegalStateException("WebView busy")
        return r!!.getOrThrow()
    }

    private fun js(script: String): String {
        val p = page ?: return "null"
        val latch = CountDownLatch(1)
        var out = "null"
        main.post { try { p.web.evaluateJavascript(script) { v -> out = v ?: "null"; latch.countDown() } } catch (e: Exception) { latch.countDown() } }
        latch.await(10, TimeUnit.SECONDS)
        // evaluateJavascript gives a JSON value: a string comes back quoted.
        return runCatching { Json.parseToJsonElement(out).jsonPrimitive.content }.getOrDefault(out)
    }

    fun isChallenge(title: String, head: String): Boolean {
        val t = (title + " " + head).lowercase()
        return t.contains("just a moment") || t.contains("checking your browser") || t.contains("attention required") ||
            t.contains("cf-chl") || t.contains("challenge-platform") || t.contains("un instant") || t.contains("veuillez patienter")
    }

    @Synchronized
    fun solve(url: String, method: String, postData: String?, headers: Map<String, String>, maxMs: Long): Result {
        // In the log: which site asked for the check, whether it had to be shown, how long it took.
        val t0 = System.currentTimeMillis()
        val site = runCatching { URI(url).host }.getOrNull() ?: url
        restUntil[site]?.let { until -> if (System.currentTimeMillis() < until) throw IllegalStateException("Cloudflare check of $site cancelled a moment ago: try again in a few minutes") }
        println("[miwayomi] Cloudflare check: $site")
        busyHost = site
        try {
            return solveNow(url, method, postData, headers, site, maxMs).also {
                println("[miwayomi] Cloudflare check passed for $site in ${System.currentTimeMillis() - t0} ms" + (if (it.second) " (shown)" else ""))
            }.first
        } catch (e: Exception) {
            println("[miwayomi] Cloudflare check failed for $site after ${System.currentTimeMillis() - t0} ms: ${e.message}")
            throw e
        } finally {
            busyHost = null
            page?.let { p -> page = null; runCatching { onMain { close(p) } } }
        }
    }

    // How long: hidden, the check gets [HIDDEN_MS]; shown to the person, up to [maxMs] in all.
    private fun solveNow(url: String, method: String, postData: String?, headers: Map<String, String>, site: String, maxMs: Long): Pair<Result, Boolean> {
        cancelled = false
        val p = onMain { open() }
        page = p
        onMain {
            val extra = headers.filterKeys { !it.equals("User-Agent", true) && !it.equals("Cookie", true) }
            if (method.equals("POST", true)) p.web.postUrl(url, (postData ?: "").toByteArray()) else p.web.loadUrl(url, extra)
        }
        val start = System.currentTimeMillis()
        var end = start + minOf(maxMs, HIDDEN_MS)
        var wasShown = false
        Thread.sleep(1200)
        var passes = 0
        while (System.currentTimeMillis() < end && !cancelled) {
            val state = js("(function(){try{return JSON.stringify({r:document.readyState,t:document.title||'',h:(document.documentElement?document.documentElement.innerHTML:'').slice(0,4000),u:location.href})}catch(e){return '{}'}})()")
            val o = runCatching { Json.parseToJsonElement(state).let { it as kotlinx.serialization.json.JsonObject } }.getOrNull()
            val ready = o?.get("r")?.jsonPrimitive?.content == "complete"
            val title = o?.get("t")?.jsonPrimitive?.content ?: ""
            val head = o?.get("h")?.jsonPrimitive?.content ?: ""
            val cookie = CookieManager.getInstance().getCookie(url) ?: ""
            // The real page: loaded, not a check page (twice in a row, the check reloads the page).
            if (ready && head.isNotBlank() && !isChallenge(title, head)) { if (++passes >= 2 || cookie.contains("cf_clearance")) break } else passes = 0
            // Still the check after a few seconds, with the app in front: it probably wants a tap.
            if (!wasShown && interactive && p.box != null && System.currentTimeMillis() - start > SHOW_AFTER_MS && Foreground.current != null) {
                wasShown = true
                onMain { show(p, site) }
                end = start + maxMs
            }
            Thread.sleep(700)
        }
        if (cancelled) { if (wasShown) restUntil[site] = System.currentTimeMillis() + 3 * 60_000L; throw IllegalStateException("Cloudflare check cancelled") }
        // JSON or text answers (APIs) are shown by the WebView as text: give the text back.
        val type = js("document.contentType||'text/html'")
        val html = if (type.contains("html", true)) js("(function(){return document.documentElement?document.documentElement.outerHTML:''})()")
            else js("(function(){return document.body?document.body.innerText:''})()")
        val finalUrl = js("location.href").ifBlank { url }
        if (type.contains("html", true) && isChallenge("", html.take(6000))) {
            if (wasShown) restUntil[site] = System.currentTimeMillis() + 10 * 60_000L
            throw IllegalStateException("Cloudflare check not passed in ${(System.currentTimeMillis() - start) / 1000} s (it may need a tap: open the app and try again)")
        }
        CookieManager.getInstance().flush()
        val host = runCatching { URI(url).host }.getOrNull() ?: ""
        val cookies = (CookieManager.getInstance().getCookie(url) ?: "").split(';').mapNotNull { kv ->
            val i = kv.indexOf('='); if (i <= 0) null else Triple(kv.substring(0, i).trim(), kv.substring(i + 1).trim(), host)
        }
        return Result(finalUrl, html, cookies, userAgent.ifBlank { onMain { p.web.settings.userAgentString } }, if (type.contains("html", true)) "text/html; charset=utf-8" else "$type; charset=utf-8") to wasShown
    }

    companion object {
        /** A check on its own (hidden page). */
        const val HIDDEN_MS = 45_000L
        /** Shown to the person after this long on the check page. */
        const val SHOW_AFTER_MS = 10_000L
    }
}
