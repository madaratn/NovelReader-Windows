package com.madaratn.novelreader;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.view.WindowManager;
import com.getcapacitor.JSArray;

/** Video player helpers: the small floating window (a video in full screen only). */
@CapacitorPlugin(name = "Player")
public class PlayerPlugin extends Plugin {
    private BroadcastReceiver partyLeave;

    @Override
    public void load() {
        // The "Leave" button of the watch party's notification (PartyService).
        partyLeave = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { notifyListeners("partyLeave", new JSObject()); }
        };
        IntentFilter f = new IntentFilter(PartyService.LEAVE);
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(partyLeave, f, Context.RECEIVER_NOT_EXPORTED);
        else getContext().registerReceiver(partyLeave, f);
    }

    @Override
    protected void handleOnDestroy() {
        try { getContext().unregisterReceiver(partyLeave); } catch (Exception ignored) {}
        // The page that held the party is gone with the app's window.
        PartyService.set(getContext(), false, null, null, null);
    }

    /**
     * The screen's brightness while a book is open ({value}: 0.05 to 1; below 0, the phone's own
     * again). Android keeps it for this app's window only; the phone's automatic brightness
     * does not lower it meanwhile.
     */
    @PluginMethod
    public void brightness(PluginCall call) {
        double v = call.getDouble("value", -1.0);
        getActivity().runOnUiThread(() -> {
            WindowManager.LayoutParams lp = getActivity().getWindow().getAttributes();
            lp.screenBrightness = v < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : (float) Math.max(0.05, Math.min(1.0, v));
            getActivity().getWindow().setAttributes(lp);
            call.resolve();
        });
    }

    /**
     * In a watch party ({on, title, text, leave}): the screen stays on while the app is in front, and
     * the app keeps going when it is not (PartyService), so the friends do not lose this phone.
     */
    @PluginMethod
    public void party(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        PartyService.set(getContext(), on, call.getString("title", ""), call.getString("text", ""), call.getString("leave", ""));
        getActivity().runOnUiThread(() -> { ((MainActivity) getActivity()).partyAwake(on); call.resolve(); });
    }

    @PluginMethod
    public void enterPip(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            MainActivity a = MainActivity.current;
            JSObject r = new JSObject();
            r.put("ok", a != null && a.enterPip());
            call.resolve(r);
        });
    }

    /**
     * Opens the video in another player app (VLC, MX Player…), chosen by the user.
     * Used when the phone's built-in player shows the picture without the sound
     * (Dolby / DTS sound, which Android's WebView cannot decode).
     * {url, title, position (ms), headers: ["Name", "value", …]} -> {ok}
     */
    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) { call.reject("bad address"); return; }
        Intent view = new Intent(Intent.ACTION_VIEW);
        view.setDataAndType(Uri.parse(url), "video/*");
        String title = call.getString("title", "");
        if (title != null && !title.isEmpty()) { view.putExtra("title", title); view.putExtra("android.intent.extra.TITLE", title); }
        Long position = call.getLong("position", 0L);
        if (position != null && position > 0) { view.putExtra("position", position.intValue()); view.putExtra("from_start", false); }
        try {
            JSArray h = call.getArray("headers", new JSArray());
            if (h.length() > 1) { String[] arr = new String[h.length()]; for (int i = 0; i < h.length(); i++) arr[i] = h.getString(i); view.putExtra("headers", arr); }
        } catch (Exception ignored) {}
        view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        JSObject r = new JSObject();
        try {
            Intent chooser = Intent.createChooser(view, call.getString("chooserTitle", "Play with"));
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(chooser);
            r.put("ok", true);
        } catch (Exception e) { r.put("ok", false); r.put("error", String.valueOf(e.getMessage())); }
        call.resolve(r);
    }

    /** What kind of device this is ({tv}). */
    @PluginMethod
    public void device(PluginCall call) {
        MainActivity a = MainActivity.current;
        JSObject r = new JSObject();
        r.put("tv", a != null && a.isTv());
        call.resolve(r);
    }

    /** The reader turns its pages with the volume buttons while it asks for it (see MainActivity.dispatchKeyEvent). */
    @PluginMethod
    public void volumeKeys(PluginCall call) {
        MainActivity.volumePaging = Boolean.TRUE.equals(call.getBoolean("on", false));
        call.resolve();
    }

    /** A chapter scrolling by itself: the screen stays on meanwhile (nobody touches it). */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> { ((MainActivity) getActivity()).readerAwake(on); call.resolve(); });
    }

    /** Back with nothing left to go back to: the app goes to the background (as the Home button does). */
    @PluginMethod
    public void leave(PluginCall call) {
        getActivity().runOnUiThread(() -> { getActivity().moveTaskToBack(true); call.resolve(); });
    }
}
