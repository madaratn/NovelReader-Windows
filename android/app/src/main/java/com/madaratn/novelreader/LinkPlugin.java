package com.madaratn.novelreader;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Links that open the app (novelreader://party/CODE: an invitation to a watch party).
 *  take() gives the link the app was started with (once);
 *  "open" event: a link was opened while the app was already running.
 * Books opened with the app from elsewhere (a file manager, downloads, a messaging app: EPUB or
 * text): copied into the app's cache, then
 *  takeFile() gives the one the app was started with (once);
 *  "file" event: one was opened while the app was already running.
 */
@CapacitorPlugin(name = "Link")
public class LinkPlugin extends Plugin {
    private String pending = "";
    private Uri pendingFile = null;
    static final long MAX_BOOK = 200L * 1024 * 1024;

    /** The book file carried by [i] (opened or shared with the app), or null. */
    static Uri fileOf(Intent i) {
        if (i == null) return null;
        Uri u = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) u = i.getData();
        else if (Intent.ACTION_SEND.equals(i.getAction())) { Object x = i.getParcelableExtra(Intent.EXTRA_STREAM); if (x instanceof Uri) u = (Uri) x; }
        if (u == null) return null;
        String scheme = u.getScheme();
        return "content".equals(scheme) || "file".equals(scheme) ? u : null;
    }

    private String nameOf(Uri u) {
        try (Cursor c = getContext().getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) { String n = c.getString(0); if (n != null && !n.isEmpty()) return n; }
        } catch (Exception ignored) {}
        String last = u.getLastPathSegment();
        return last == null || last.isEmpty() ? "book.epub" : last;
    }

    /** The file copied into the cache (the last one only), as {path, name}. */
    private JSObject copy(Uri u) throws java.io.IOException {
        java.io.File dir = new java.io.File(getContext().getCacheDir(), "opened");
        if (dir.isDirectory()) { java.io.File[] old = dir.listFiles(); if (old != null) for (java.io.File f : old) f.delete(); }
        if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("no cache folder");
        String name = nameOf(u).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").trim();
        if (name.isEmpty()) name = "book.epub";
        if (name.length() > 150) name = name.substring(name.length() - 150);
        java.io.File out = new java.io.File(dir, name);
        long total = 0;
        try (java.io.InputStream in = getContext().getContentResolver().openInputStream(u); java.io.OutputStream os = new java.io.FileOutputStream(out)) {
            if (in == null) throw new java.io.IOException("no stream");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) { total += n; if (total > MAX_BOOK) throw new java.io.IOException("This file is too large."); os.write(buf, 0, n); }
        } catch (java.io.IOException e) { out.delete(); throw e; }
        JSObject r = new JSObject();
        r.put("path", out.getAbsolutePath());
        r.put("name", name);
        return r;
    }

    /** The novelreader:// link carried by [i], or "" (anything else is not ours). */
    static String linkOf(Intent i) {
        if (i == null || !Intent.ACTION_VIEW.equals(i.getAction())) return "";
        Uri u = i.getData();
        return u != null && "novelreader".equals(u.getScheme()) ? u.toString() : "";
    }

    @Override
    public void load() {
        Intent i = getActivity().getIntent();
        pending = linkOf(i);
        // Read once: turning the screen or coming back to the app must not join again.
        if (!pending.isEmpty()) i.setData(null);
        pendingFile = pending.isEmpty() ? fileOf(i) : null;
        if (pendingFile != null) { i.setData(null); i.removeExtra(Intent.EXTRA_STREAM); }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        String url = linkOf(intent);
        Uri file = url.isEmpty() ? fileOf(intent) : null;
        if (file != null) {
            intent.setData(null);
            intent.removeExtra(Intent.EXTRA_STREAM);
            new Thread(() -> { try { notifyListeners("file", copy(file), true); } catch (Exception ignored) {} }).start();
            return;
        }
        if (url.isEmpty()) return;
        intent.setData(null);
        JSObject r = new JSObject();
        r.put("url", url);
        notifyListeners("open", r, true);
    }

    @PluginMethod
    public void takeFile(PluginCall call) {
        Uri u = pendingFile;
        pendingFile = null;
        if (u == null) { call.resolve(new JSObject()); return; }
        new Thread(() -> { try { call.resolve(copy(u)); } catch (Exception e) { call.reject("The file could not be read: " + e.getMessage()); } }).start();
    }

    /** Sharing a text (a novel's link) with another app: the phone's share sheet. */
    @PluginMethod
    public void shareText(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.isEmpty()) { call.reject("Nothing to share"); return; }
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, text);
        String title = call.getString("title", "");
        if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
        Intent chooser = Intent.createChooser(send, call.getString("chooserTitle", "Share"));
        try { getActivity().startActivity(chooser); call.resolve(); }
        catch (Exception e) { call.reject("Sharing is not available: " + e.getMessage()); }
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSObject r = new JSObject();
        r.put("url", pending);
        pending = "";
        call.resolve(r);
    }
}
