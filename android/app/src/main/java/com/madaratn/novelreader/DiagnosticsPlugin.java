package com.madaratn.novelreader;

import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Process;
import android.os.SystemClock;
import android.webkit.WebView;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.ArrayDeque;
import java.util.Locale;

/**
 * "Report a problem" on the phone (features/report.tsx): versions, memory, and the app's own
 * recent log lines — logcat of this process only, which Android allows any app: the video
 * engine's lines (System.out / System.err) apart from the others (WebView, Android). The report
 * is copied to the clipboard here; nothing leaves the phone unless the person pastes or shares it.
 */
@CapacitorPlugin(name = "Diagnostics")
public class DiagnosticsPlugin extends Plugin {
    private static final int KEEP = 300;

    @PluginMethod
    public void collect(PluginCall call) {
        new Thread(() -> {
            JSObject r = new JSObject();
            Context ctx = getContext();
            try {
                PackageInfo p = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                r.put("app", p.versionName);
            } catch (Exception ignored) {}
            r.put("os", "Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ") · " + Build.MANUFACTURER + " " + Build.MODEL);
            try {
                PackageInfo w = WebView.getCurrentWebViewPackage();
                if (w != null) r.put("webview", w.versionName);
            } catch (Exception ignored) {}
            r.put("locale", Locale.getDefault().toLanguageTag());
            try {
                ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                am.getMemoryInfo(mi);
                r.put("memoryMB", mi.totalMem / 1048576);
                r.put("freeMB", mi.availMem / 1048576);
                r.put("lowMemory", mi.lowMemory);
            } catch (Exception ignored) {}
            r.put("uptimeMin", (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()) / 60000);
            ArrayDeque<String> engine = new ArrayDeque<>(), app = new ArrayDeque<>();
            try {
                java.lang.Process lc = new ProcessBuilder("logcat", "-d", "-v", "threadtime", "-t", "4000", "--pid=" + Process.myPid())
                    .redirectErrorStream(true).start();
                try (BufferedReader in = new BufferedReader(new InputStreamReader(lc.getInputStream()))) {
                    String line;
                    while ((line = in.readLine()) != null) {
                        String l = shorten(line);
                        if (l == null) continue;
                        ArrayDeque<String> to = l.contains(" System.out: ") || l.contains(" System.err: ") ? engine : app;
                        to.addLast(l);
                        if (to.size() > KEEP) to.removeFirst();
                    }
                }
                lc.waitFor();
            } catch (Exception e) {
                app.addLast("(the phone's logs could not be read: " + e.getMessage() + ")");
            }
            JSArray e = new JSArray(), a = new JSArray();
            for (String s : engine) e.put(s);
            for (String s : app) a.put(s);
            r.put("engineLogs", e);
            r.put("mainLogs", a);
            call.resolve(r);
        }).start();
    }

    // "11-30 17:55:01.123  1234  1250 I System.out: [miwayomi] …" → "17:55:01 I System.out: [miwayomi] …"
    private static String shorten(String line) {
        if (line == null || line.isEmpty() || line.startsWith("-----")) return null;
        String[] p = line.trim().split("\\s+", 6);
        String out = p.length < 6 ? line : (p[1].length() >= 8 ? p[1].substring(0, 8) : p[1]) + " " + p[4] + " " + p[5];
        return out.length() > 1500 ? out.substring(0, 1500) : out;
    }

    @PluginMethod
    public void copy(PluginCall call) {
        String text = call.getString("text", "");
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("NovelReader", text));
                call.resolve();
            } catch (Exception e) {
                call.reject("Could not copy: " + e.getMessage());
            }
        });
    }
}
