package com.madaratn.novelreader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The video or the music playing in the app, as Android shows any media player: controls in
 * the notification shade and on the lock screen (previous / play-pause / next), and the
 * buttons of headphones, Bluetooth headsets and car stereos.
 * The page tells what plays (update) and gets back the buttons pressed ("action").
 * The music (src/lib/music.ts) also asks to go on in the background: while it plays, a
 * foreground service (PlaybackService) keeps the app awake with the screen off or another
 * app in front, and headphones unplugged pause it. (A call or another app that plays: the
 * WebView holds the audio focus of what it plays, and pauses it itself, then plays it again
 * after a call. A focus asked for here took it from the WebView, which paused the music.)
 *
 * update({title, artist, art, playing, position, duration, hasNext, hasPrev, background}); clear()
 * art: an http(s) address, or a picture in a data: address (left out: the same picture as before).
 */
@CapacitorPlugin(name = "Media")
public class MediaPlugin extends Plugin {
    static final String CHANNEL = "playback";
    static final int ID = 43;
    static final String ACTION = "com.madaratn.novelreader.MEDIA_ACTION";
    private MediaSession session;
    private BroadcastReceiver receiver;
    private final Handler main = new Handler(Looper.getMainLooper());
    private String artUrl = "";
    private Bitmap art;
    private String title = "", artist = "";
    private boolean playing, hasNext, hasPrev, background;
    private long position, duration;

    @Override
    public void load() {
        session = new MediaSession(getContext(), "NovelReader");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play", -1); }
            @Override public void onPause() { send("pause", -1); }
            @Override public void onSkipToNext() { send("next", -1); }
            @Override public void onSkipToPrevious() { send("prev", -1); }
            @Override public void onSeekTo(long pos) { send("seek", pos); }
            @Override public void onFastForward() { send("forward", -1); }
            @Override public void onRewind() { send("backward", -1); }
            @Override public void onStop() { send("pause", -1); }
        });
        Intent open = new Intent(getContext(), MainActivity.class);
        session.setSessionActivity(PendingIntent.getActivity(getContext(), 10, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { send(i.getStringExtra("a"), -1); }
        };
        IntentFilter f = new IntentFilter(ACTION);
        if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(receiver, f, Context.RECEIVER_NOT_EXPORTED);
        else getContext().registerReceiver(receiver, f);
    }

    private void send(String action, long pos) {
        if (action == null) return;
        android.util.Log.i("NovelReader", "media action: " + action);
        JSObject r = new JSObject();
        r.put("action", action);
        if (pos >= 0) r.put("position", pos / 1000.0);
        notifyListeners("action", r);
    }

    @PluginMethod
    public void update(PluginCall call) {
        title = call.getString("title", "");
        artist = call.getString("artist", "");
        playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        background = Boolean.TRUE.equals(call.getBoolean("background", false));
        hasNext = Boolean.TRUE.equals(call.getBoolean("hasNext", false));
        hasPrev = Boolean.TRUE.equals(call.getBoolean("hasPrev", false));
        position = (long) (call.getDouble("position", 0.0) * 1000);
        duration = (long) (call.getDouble("duration", 0.0) * 1000);
        // The music sends its cover once per piece; a video, each time.
        if (call.hasOption("art")) {
            String url = call.getString("art", "");
            if (url == null) url = "";
            if (!url.equals(artUrl)) { artUrl = url; art = null; if (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("data:image/")) loadArt(url); }
        }
        main.post(this::publish);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        main.post(() -> {
            PlaybackService.stop(false);
            headphones(false);
            try { session.setActive(false); } catch (Exception ignored) {}
            NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(ID);
        });
        call.resolve();
    }

    private void loadArt(final String url) {
        new Thread(() -> {
            try {
                Bitmap b = null;
                if (url.startsWith("data:")) {
                    byte[] bytes = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
                    b = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                } else {
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(6000); c.setReadTimeout(8000);
                    try (InputStream in = c.getInputStream()) { b = BitmapFactory.decodeStream(in); }
                }
                if (b != null && b.getWidth() > 512) b = Bitmap.createScaledBitmap(b, 512, Math.max(1, b.getHeight() * 512 / b.getWidth()), true);
                final Bitmap done = b;
                main.post(() -> { if (url.equals(artUrl)) { art = done; publish(); } });
            } catch (Exception ignored) {}
        }).start();
    }

    // ---- While the music plays: headphones (or a Bluetooth headset) taken off pause it ----------
    private BroadcastReceiver noisy;

    private void headphones(boolean watch) {
        if (watch == (noisy != null)) return;
        Context c = getContext();
        if (watch) {
            noisy = new BroadcastReceiver() {
                @Override public void onReceive(Context x, Intent i) { send("pause", -1); }
            };
            IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            try {
                if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(noisy, f, Context.RECEIVER_NOT_EXPORTED);
                else c.registerReceiver(noisy, f);
            } catch (Exception e) { android.util.Log.w("NovelReader", "music headphones: " + e); noisy = null; }
        } else {
            try { c.unregisterReceiver(noisy); } catch (Exception ignored) {}
            noisy = null;
        }
    }

    private PendingIntent button(String a, int code) {
        Intent i = new Intent(ACTION).setPackage(getContext().getPackageName()).putExtra("a", a);
        return PendingIntent.getBroadcast(getContext(), code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void publish() {
        try {
            MediaMetadata.Builder m = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
            if (art != null) m.putBitmap(MediaMetadata.METADATA_KEY_ART, art);
            session.setMetadata(m.build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND;
            if (hasNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
            if (hasPrev) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position, playing ? 1f : 0f).build());
            session.setActive(true);

            Context c = getContext();
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, c.getString(R.string.playback_channel), NotificationManager.IMPORTANCE_LOW));
            Notification.Builder n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title).setContentText(artist)
                .setContentIntent(session.getController().getSessionActivity())
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(playing).setShowWhen(false).setOnlyAlertOnce(true);
            if (art != null) n.setLargeIcon(art);
            int shown = 0;
            int[] compact;
            if (hasPrev) { n.addAction(new Notification.Action.Builder(Icon.createWithResource(c, android.R.drawable.ic_media_previous), c.getString(R.string.media_prev), button("prev", 1)).build()); shown++; }
            n.addAction(new Notification.Action.Builder(Icon.createWithResource(c, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play), c.getString(playing ? R.string.media_pause : R.string.media_play), button(playing ? "pause" : "play", 2)).build());
            int playIndex = shown; shown++;
            if (hasNext) { n.addAction(new Notification.Action.Builder(Icon.createWithResource(c, android.R.drawable.ic_media_next), c.getString(R.string.media_next), button("next", 3)).build()); shown++; }
            compact = shown == 3 ? new int[]{0, 1, 2} : shown == 2 ? new int[]{0, 1} : new int[]{playIndex};
            n.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(compact));
            Notification built = n.build();
            // The music, playing: the notification belongs to the service that keeps it going.
            boolean keepGoing = background && playing;
            headphones(keepGoing);
            if (keepGoing) PlaybackService.play(c.getApplicationContext(), built);
            else { PlaybackService.stop(true); nm.notify(ID, built); }
        } catch (Exception e) { android.util.Log.w("NovelReader", "media: " + e); }
    }

    @Override
    protected void handleOnDestroy() {
        try { PlaybackService.stop(false); } catch (Exception ignored) {}
        try { headphones(false); } catch (Exception ignored) {}
        try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) {}
        try { session.release(); } catch (Exception ignored) {}
        try { ((NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID); } catch (Exception ignored) {}
    }

    /**
     * The music playing (update with background: true; the videos do not ask): a foreground
     * service carries the media notification and keeps the app, and the page that plays, going
     * with the screen off or another app in front, the processor awake for what comes next (a
     * station composes its next piece while one plays). Paused, it stays in the foreground a
     * few minutes without keeping the processor awake: after a call the WebView plays again by
     * itself, and Android does not let an app in the background start such a service. Then it
     * goes, and the notification of the pause can be swiped away; stopped, it goes at once.
     */
    public static class PlaybackService extends Service {
        private static PlaybackService running;
        private static Notification note;
        // Android ends the whole app when a service started this way is stopped before it has put
        // itself in the foreground: a stop that comes that early waits until it has (as DownloadService).
        // All on the main thread (MediaPlugin.publish, clear, and the service's own calls).
        private static boolean starting, wanted, keepNote;
        static final long PAUSE_KEPT = 5 * 60 * 1000L;
        private boolean front;
        private PowerManager.WakeLock wake;
        private final Handler later = new Handler(Looper.getMainLooper());
        private final Runnable leaveIfPaused = () -> { if (!wanted) leave(); };

        static void play(Context c, Notification n) {
            note = n;
            wanted = true;
            PlaybackService s = running;
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (s != null && s.front) { s.later.removeCallbacks(s.leaveIfPaused); s.awake(); nm.notify(ID, n); return; }
            if (starting) return;
            try {
                starting = true;
                ContextCompat.startForegroundService(c, new Intent(c, PlaybackService.class));
            } catch (Exception e) {
                // Not allowed from the background (Android 12+): the music goes on as long as the app lives.
                starting = false;
                android.util.Log.w("NovelReader", "music service: " + e);
                nm.notify(ID, n);
            }
        }

        static void stop(boolean keepNotification) {
            wanted = false;
            keepNote = keepNotification;
            PlaybackService s = running;
            if (s != null && !starting) s.settle();
        }

        /** Not playing: a pause waits a few minutes before it goes, a stop goes at once. */
        private void settle() {
            letSleep();
            later.removeCallbacks(leaveIfPaused);
            if (keepNote && front) later.postDelayed(leaveIfPaused, PAUSE_KEPT);
            else leave();
        }

        @Override
        public int onStartCommand(Intent intent, int flags, int startId) {
            running = this;
            starting = false;
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.playback_channel), NotificationManager.IMPORTANCE_LOW));
            Notification n = note != null ? note : new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(getString(R.string.app_name)).build();
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                else startForeground(ID, n);
                front = true;
            } catch (Exception e) {
                android.util.Log.w("NovelReader", "music service: " + e);
                stopSelf();
                return START_NOT_STICKY;
            }
            if (wanted) awake();
            else settle();
            return START_NOT_STICKY;
        }

        /** Keeps the processor awake; renewed with each update while the music plays. */
        private void awake() {
            try {
                if (wake == null) {
                    wake = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NovelReader:music");
                    wake.setReferenceCounted(false);
                }
                wake.acquire(30 * 60 * 1000L);
            } catch (Exception e) { android.util.Log.w("NovelReader", "music wake lock: " + e); }
        }

        private void letSleep() {
            try { if (wake != null && wake.isHeld()) wake.release(); } catch (Exception ignored) {}
        }

        private void leave() {
            later.removeCallbacks(leaveIfPaused);
            front = false;
            try { stopForeground(keepNote ? STOP_FOREGROUND_DETACH : STOP_FOREGROUND_REMOVE); } catch (Exception ignored) {}
            stopSelf();
        }

        @Override
        public void onDestroy() {
            if (running == this) running = null;
            front = false;
            later.removeCallbacks(leaveIfPaused);
            letSleep();
            super.onDestroy();
        }

        @Override
        public IBinder onBind(Intent intent) { return null; }
    }
}
