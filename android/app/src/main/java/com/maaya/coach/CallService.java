package com.maaya.coach;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.ServiceCompat;

/**
 * Lets the page go on listening and speaking when the screen turns off or another app comes to the front, and pauses the
 * music of other apps. The sound itself is all in the page.
 */
public class CallService extends Service {

    private static final String CHANNEL = "in-call";
    private static final String HANG_UP = "hang-up";
    private static final int ID = 2;

    private AudioFocusRequest focus;

    /** Call it while the app is in front. Android allows the microphone only then. */
    static void start(Context context) {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return;
        try {
            context.startService(new Intent(context, CallService.class));
        } catch (IllegalStateException e) {
            Log.w("Maaya", "The call ends when the screen turns off");
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, CallService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && HANG_UP.equals(intent.getAction())) {
            MainActivity.hangUp();
            return START_NOT_STICKY;
        }
        if (focus != null) return START_NOT_STICKY;
        try {
            ServiceCompat.startForeground(this, ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } catch (RuntimeException e) {
            // The app left the front in the meantime. The call goes on as long as the screen is on.
            Log.w("Maaya", "No service for the call: " + e.getClass().getSimpleName());
            stopSelf();
            return START_NOT_STICKY;
        }
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build())
            .setOnAudioFocusChangeListener(change -> {})
            .build();
        getSystemService(AudioManager.class).requestAudioFocus(focus);
        return START_NOT_STICKY;
    }

    private Notification notification() {
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, getString(R.string.channel_in_call), NotificationManager.IMPORTANCE_LOW)
        );
        PendingIntent hangUp = PendingIntent.getService(this, 0, new Intent(this, CallService.class).setAction(HANG_UP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open = PendingIntent.getActivity(this, 3, MainActivity.at(this, null), PendingIntent.FLAG_IMMUTABLE);
        Person coach = new Person.Builder().setName(getString(R.string.caller)).setImportant(true).build();
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setContentTitle(getString(R.string.caller))
            .setContentText(getString(R.string.in_call))
            .setStyle(NotificationCompat.CallStyle.forOngoingCall(coach, hangUp))
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setUsesChronometer(true)
            .setOngoing(true)
            .build();
    }

    /** Swiped away, and the page with it. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (focus != null) getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
