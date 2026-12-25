package com.madaratn.novelreader;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import com.getcapacitor.Bridge;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.Cache;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * MangaDex answers "Bot challenge not passed" (HTTP 403) to whatever calls itself a browser, and
 * a page shown by Android's WebView does: its lists, its covers and its pages were all refused.
 * What the page asks MangaDex is sent from here instead, in the app's own name (as on the PC:
 * electron/manga-fetch.cjs and electron/page-headers.cjs), and its pictures are kept on the
 * phone for a week (the lists ask for the same covers again and again).
 *
 * Two shapes of request are taken: a picture asked for directly (an &lt;img&gt;), and what the page
 * fetches, which Capacitor sends to the app's own address with the real one in a parameter.
 * Anything else, and any failure here (no network...), goes its usual way: the page then says
 * what is wrong itself.
 */
final class MangaDexRequests {
    private static final String API = "api.mangadex.org", PICTURES = "uploads.mangadex.org";
    private static OkHttpClient client;
    private static String userAgent = "NovelReader";

    private MangaDexRequests() {}

    private static synchronized OkHttpClient client(Context ctx) {
        if (client == null) {
            String version = "";
            try { version = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; } catch (Exception ignored) {}
            userAgent = "NovelReader/" + version + " (+https://github.com/madaratn/NovelReader-Windows)";
            client = new OkHttpClient.Builder()
                .cache(new Cache(new File(ctx.getCacheDir(), "mangadex"), 64L * 1024 * 1024))
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                // A cover or a page never changes under its address: kept a week, whatever the site says.
                .addNetworkInterceptor(chain -> {
                    Response r = chain.proceed(chain.request());
                    if (!PICTURES.equals(chain.request().url().host()) || r.code() != 200) return r;
                    return r.newBuilder().removeHeader("Pragma").removeHeader("Expires").header("Cache-Control", "public, max-age=604800").build();
                })
                .build();
        }
        return client;
    }

    private static boolean ours(Uri u) {
        String host = u == null ? null : u.getHost();
        return host != null && "https".equalsIgnoreCase(u.getScheme()) && u.getPort() == -1 && u.getUserInfo() == null
            && (API.equalsIgnoreCase(host) || PICTURES.equalsIgnoreCase(host));
    }

    /** The MangaDex address this request is for, or null when it is not for MangaDex. */
    static Uri target(Bridge bridge, WebResourceRequest request) {
        if (request == null || request.isForMainFrame() || !"GET".equalsIgnoreCase(request.getMethod())) return null;
        Uri u = request.getUrl();
        if (u == null || u.getHost() == null) return null;
        // A picture asked for directly.
        if (PICTURES.equalsIgnoreCase(u.getHost())) return ours(u) ? u : null;
        // What the page fetches: https://localhost/_capacitor_http_interceptor_?u=<the address>.
        String path = u.getPath();
        if (path == null || !path.startsWith(Bridge.CAPACITOR_HTTP_INTERCEPTOR_START)) return null;
        String local = bridge == null ? null : bridge.getLocalUrl();
        if (local == null || !u.getHost().equalsIgnoreCase(Uri.parse(local).getHost())) return null;
        String real = u.getQueryParameter(Bridge.CAPACITOR_HTTP_INTERCEPTOR_URL_PARAM);
        Uri t = real == null ? null : Uri.parse(real);
        return ours(t) ? t : null;
    }

    private static String header(WebResourceRequest request, String name) {
        Map<String, String> all = request.getRequestHeaders();
        if (all != null) for (Map.Entry<String, String> e : all.entrySet()) if (name.equalsIgnoreCase(e.getKey())) return e.getValue();
        return null;
    }

    /** HTTP/2 answers come without these words, and a WebResourceResponse wants some. */
    private static String reason(int code) {
        switch (code) {
            case 200: return "OK";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 429: return "Too Many Requests";
            case 500: return "Internal Server Error";
            case 502: return "Bad Gateway";
            case 503: return "Service Unavailable";
            default: return code < 300 ? "OK" : "Error";
        }
    }

    /** MangaDex's answer, or null for the request to go its usual way. */
    static WebResourceResponse answer(Context ctx, Bridge bridge, WebResourceRequest request) {
        Uri t;
        try { t = target(bridge, request); } catch (Exception e) { return null; }
        if (t == null) return null;
        Response res = null;
        try {
            OkHttpClient c = client(ctx);
            boolean picture = PICTURES.equalsIgnoreCase(t.getHost());
            String accept = header(request, "Accept");
            Request.Builder b = new Request.Builder().url(t.toString())
                .header("User-Agent", userAgent)
                .header("Accept", accept != null && !accept.isEmpty() ? accept : picture ? "image/*,*/*;q=0.8" : "application/json");
            res = c.newCall(b.build()).execute();
            int code = res.code();
            // (A WebResourceResponse cannot be a redirect; OkHttp follows them, so none is expected.)
            if (code < 200 || (code >= 300 && code < 400)) { res.close(); return null; }
            String type = res.header("Content-Type", picture ? "image/jpeg" : "application/json");
            String mime = type.split(";")[0].trim();
            String charset = mime.startsWith("image/") ? null : "utf-8";
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", picture && code == 200 ? "public, max-age=604800" : "no-store");
            // (A picture the page may also draw or keep for offline reading.)
            if (picture) headers.put("Access-Control-Allow-Origin", "*");
            String retry = res.header("Retry-After");
            if (retry != null) headers.put("Retry-After", retry);
            return new WebResourceResponse(mime, charset, code, reason(code), headers, res.body().byteStream());
        } catch (Exception e) {
            if (res != null) try { res.close(); } catch (Exception ignored) {}
            android.util.Log.w("novelreader", "MangaDex request not sent from the app: " + e);
            return null;
        }
    }
}
