package com.madaratn.novelreader;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Keeps a watch party going while the app is not in front (another app opened, the screen off).
 * Without it Android soon freezes the app: the friends stop hearing from this phone and lose it,
 * and when it is the host's phone the party drops for everyone. Android shows "Watch party in
 * progress", with a button to leave, until the party ends (PlayerPlugin.party).
 */
public class PartyService extends Service {
    static final String CHANNEL = "party";
    static final int ID = 44;
    static final String LEAVE = "com.madaratn.novelreader.PARTY_LEAVE";
    // A whole film and more; past that the phone may sleep again (a party forgotten with the screen off).
    static final long AWAKE_MAX = 4 * 3600 * 1000L;

    // Android ends the whole app when a service started this way is stopped before it has put
    // itself in the foreground: a stop that comes that early waits until it has (as DownloadService).
    private static volatile boolean starting = false, stopAsked = false;
    private PowerManager.WakeLock wake;

    static synchronized void set(Context c, boolean on, String title, String text, String leave) {
        Intent i = new Intent(c, PartyService.class).putExtra("title", title).putExtra("text", text).putExtra("leave", leave);
        try {
            if (on) { stopAsked = false; starting = true; ContextCompat.startForegroundService(c, i); }
            else if (starting) stopAsked = true;
            else c.stopService(i);
        } catch (Exception e) {
            starting = false;
            // Not allowed from the background (Android 12+): the party goes on as long as the app runs.
            android.util.Log.w("NovelReader", "party service: " + e);
        }
    }

    private static String or(String s, String other) { return s != null && !s.isEmpty() ? s : other; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String title = or(intent != null ? intent.getStringExtra("title") : null, getString(R.string.party_channel));
        String text = or(intent != null ? intent.getStringExtra("text") : null, getString(R.string.party_running));
        String leave = or(intent != null ? intent.getStringExtra("leave") : null, getString(R.string.party_leave));
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.party_channel), NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent quit = PendingIntent.getBroadcast(this, ID, new Intent(LEAVE).setPackage(getPackageName()), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title).setContentText(text)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .setContentIntent(open)
            .addAction(0, leave, quit);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(ID, n.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(ID, n.build());
        } catch (Exception e) {
            android.util.Log.w("NovelReader", "party service: " + e);
            synchronized (PartyService.class) { starting = false; stopAsked = false; }
            stopSelf();
            return START_NOT_STICKY;
        }
        awake();
        synchronized (PartyService.class) {
            starting = false;
            if (stopAsked) { stopAsked = false; leave(); }
        }
        return START_NOT_STICKY;
    }

    /** The processor stays awake with the screen off: the party's messages keep coming and going. */
    private void awake() {
        try {
            if (wake == null) {
                wake = ((PowerManager) getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NovelReader:party");
                wake.setReferenceCounted(false);
            }
            wake.acquire(AWAKE_MAX);
        } catch (Exception e) { android.util.Log.w("NovelReader", "party wake lock: " + e); }
    }

    private void letSleep() {
        try { if (wake != null && wake.isHeld()) wake.release(); } catch (Exception ignored) {}
    }

    private void leave() {
        letSleep();
        try { stopForeground(STOP_FOREGROUND_REMOVE); } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onDestroy() {
        letSleep();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
