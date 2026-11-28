package com.madaratn.novelreader;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;

/**
 * App updates on Android: the interface finds a newer APK on GitHub, this downloads
 * it in the background, then opens Android's installer (Android always asks the
 * person to confirm; the library stays, the key is the same).
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private File apkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        dir.mkdirs();
        return new File(dir, "NovelReader-update.apk");
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        long expected = call.getLong("size", -1L);
        // The checksum published with the APK (SHA256SUMS-android.txt): nothing is kept without it.
        String sha256 = String.valueOf(call.getString("sha256", "")).toLowerCase();
        if (url == null || !url.startsWith("https://")) { call.reject("Invalid URL"); return; }
        if (!sha256.matches("[0-9a-f]{64}")) { call.reject("This update has no published checksum: it is not installed."); return; }
        new Thread(() -> {
            File out = apkFile();
            File part = new File(out.getPath() + ".part");
            try {
                HttpURLConnection c = null;
                String u = url;
                for (int i = 0; i < 6; i++) {
                    c = (HttpURLConnection) new URL(u).openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(30000);
                    c.setRequestProperty("User-Agent", "NovelReader-Android");
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                        u = new URL(new URL(u), c.getHeaderField("Location")).toString();
                        c.disconnect();
                        continue;
                    }
                    if (code != 200) throw new Exception("HTTP " + code);
                    break;
                }
                long total = c.getContentLengthLong() > 0 ? c.getContentLengthLong() : expected;
                long done = 0;
                int lastPct = -1;
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = c.getInputStream(); OutputStream os = new FileOutputStream(part)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        digest.update(buf, 0, n);
                        done += n;
                        int pct = total > 0 ? (int) (done * 100 / total) : 0;
                        if (pct != lastPct) {
                            lastPct = pct;
                            JSObject p = new JSObject();
                            p.put("percent", pct);
                            notifyListeners("progress", p);
                        }
                    }
                }
                if (expected > 0 && done != expected) throw new Exception("Incomplete download (" + done + " / " + expected + ")");
                StringBuilder got = new StringBuilder();
                for (byte b : digest.digest()) got.append(String.format("%02x", b));
                if (!got.toString().equals(sha256)) throw new Exception("the file does not match the checksum published with it");
                // Same app, same key: Android would refuse another one at install time, later and less clearly.
                if (!sameApp(part)) throw new Exception("the file is not NovelReader signed with this app's key");
                if (out.exists()) out.delete();
                if (!part.renameTo(out)) throw new Exception("Could not save the update");
                JSObject r = new JSObject();
                r.put("size", done);
                call.resolve(r);
            } catch (Exception e) {
                part.delete();
                call.reject("Download failed: " + e.getMessage());
            }
        }, "nr-update").start();
    }

    /** The downloaded APK is this app (same package) signed with the same key as the installed one. */
    @SuppressWarnings("deprecation")
    private boolean sameApp(File apk) {
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            int flag = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo theirs = pm.getPackageArchiveInfo(apk.getPath(), flag), ours = pm.getPackageInfo(pkg, flag);
            if (theirs == null || ours == null || !pkg.equals(theirs.packageName)) return false;
            Signature[] a, b;
            if (Build.VERSION.SDK_INT >= 28) {
                if (theirs.signingInfo == null || ours.signingInfo == null) return false;
                a = theirs.signingInfo.getApkContentsSigners(); b = ours.signingInfo.getApkContentsSigners();
            } else { a = theirs.signatures; b = ours.signatures; }
            if (a == null || b == null || a.length == 0 || a.length != b.length) return false;
            java.util.Set<String> sa = new java.util.HashSet<>(), sb = new java.util.HashSet<>();
            for (Signature x : a) sa.add(x.toCharsString());
            for (Signature x : b) sb.add(x.toCharsString());
            return sa.equals(sb);
        } catch (Exception e) { return false; }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        r.put("downloaded", apkFile().exists());
        call.resolve(r);
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        File f = apkFile();
        if (!f.exists()) { call.reject("No downloaded update"); return; }
        if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) {
            // First time: Android asks to allow NovelReader to install apps.
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(s);
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", f);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        c.startActivity(i);
        r.put("started", true);
        call.resolve(r);
    }
}
