package com.maaya.coach;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import com.getcapacitor.CapConfig;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/** An incoming call, from the message that wakes the phone to Answer or Decline. */
public class Ringing {

    static final String CALL = "call";
    static final String TICKET = "ticket";
    /** The server gives up after 60 seconds, and the message needs some of them. */
    static final long RING_MS = 45_000;
    /** How long an answer may wait for the page that starts the call. */
    static final long ANSWER_MS = 30_000;

    private static final String CHANNEL = "calls";
    private static final String NOTES = "notes";
    private static final int ID = 1;
    private static final long[] BUZZ = { 0, 800, 600, 800, 1200 };

    /** The ring on the screen, if there is one. */
    private static volatile IncomingActivity screen;
    /** A page of the app shows this call itself, so the phone stays quiet about it. */
    private static volatile String onPage;
    /** Answered or put off on another device. That message can come before the ring itself. */
    private static volatile String over;
    private static String answered;
    private static long answeredAt;

    /** The messages of our server. They hold only data, so Android always leaves the showing to us. */
    public static class Messages extends FirebaseMessagingService {

        @Override
        public void onMessageReceived(@NonNull RemoteMessage message) {
            Map<String, String> data = message.getData();
            if ("ring".equals(data.get("kind"))) ring(this, data.get(CALL), data.get(TICKET));
            else if ("over".equals(data.get("kind"))) end(this, data.get(CALL));
            else remind(this, data);
        }
        // A new address needs no work here: the app saves its address each time it opens.
    }

    static void ring(Context context, String call, String ticket) {
        // It becomes part of an address.
        if (call == null || !call.matches("[0-9a-f-]{36}")) return;
        if (call.equals(over) || (call.equals(onPage) && MainActivity.isInFront())) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(ringingChannel(context));

        Person coach = new Person.Builder().setName(context.getString(R.string.caller)).setImportant(true).build();
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setContentTitle(context.getString(R.string.caller))
            .setContentText(context.getString(R.string.calling))
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(coach, declining(context, call, ticket), showing(context, call, ticket, true)))
            .setContentIntent(showing(context, call, ticket, false))
            // Locked, this opens the ringing screen. Unlocked, or without the permission, Android shows the notification
            // with its two buttons instead.
            .setFullScreenIntent(showing(context, call, ticket, false), true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setTimeoutAfter(RING_MS)
            .build();
        // Rings again and again until somebody reacts.
        notification.flags |= Notification.FLAG_INSISTENT;
        show(context, call, ID, notification);
    }

    /** The person can turn off all notifications, or only the calls. */
    static boolean isAllowed(Context context) {
        NotificationChannel calls = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
            && (calls == null || calls.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    /** With the ringtone of the phone. Silent mode and "Do not disturb" count as for every other call. */
    private static NotificationChannel ringingChannel(Context context) {
        NotificationChannel channel = new NotificationChannel(CHANNEL, context.getString(R.string.channel_calls), NotificationManager.IMPORTANCE_HIGH);
        channel.setSound(
            Settings.System.DEFAULT_RINGTONE_URI,
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        channel.enableVibration(true);
        channel.setVibrationPattern(BUZZ);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        return channel;
    }

    /** The ringing screen. It also takes the answer of the notification, because it may show over the lock screen. */
    private static PendingIntent showing(Context context, String call, String ticket, boolean isAnswer) {
        Intent intent = new Intent(context, IncomingActivity.class)
            .putExtra(CALL, call)
            .putExtra(TICKET, ticket)
            .putExtra(IncomingActivity.ANSWER, isAnswer)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, isAnswer ? 1 : 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent declining(Context context, String call, String ticket) {
        Intent intent = new Intent(context, Decline.class).putExtra(CALL, call).putExtra(TICKET, ticket);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** A reminder: an ordinary notification that opens a page. */
    private static void remind(Context context, Map<String, String> data) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(NOTES, context.getString(R.string.channel_notes), NotificationManager.IMPORTANCE_DEFAULT)
        );
        PendingIntent open = PendingIntent.getActivity(
            context, 2, MainActivity.at(context, data.get("path")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        show(context, data.get("tag"), ID, new NotificationCompat.Builder(context, NOTES)
            .setSmallIcon(R.drawable.ic_note)
            .setContentTitle(data.get("title"))
            .setContentText(data.get("body"))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build());
    }

    private static void end(Context context, String call) {
        if (call == null) return;
        over = call;
        NotificationManagerCompat.from(context).cancel(call, ID);
        IncomingActivity shown = screen;
        // Messages come in on a thread of their own.
        if (shown != null && shown.shows(call)) shown.runOnUiThread(shown::finish);
    }

    private static void show(Context context, String tag, int id, Notification notification) {
        try {
            NotificationManagerCompat.from(context).notify(tag, id, notification);
        } catch (SecurityException e) {
            Log.w("Maaya", "Notifications are not allowed");
        }
    }

    static void opened(IncomingActivity activity) {
        screen = activity;
    }

    static void closed(IncomingActivity activity) {
        if (screen == activity) screen = null;
    }

    static void stop(Context context, String call) {
        NotificationManagerCompat.from(context).cancel(call, ID);
        if (screen != null) screen.finish();
    }

    /** A page shows this call with buttons of its own. Behind the lock screen nobody sees them, so then the phone rings on. */
    static void showsOnPage(Context context, String call) {
        onPage = call;
        if (MainActivity.isInFront()) stop(context, call);
    }

    /** The page that shows the call has come to the front. */
    static void stopOnPage(Context context) {
        if (onPage != null) NotificationManagerCompat.from(context).cancel(onPage, ID);
    }

    static void answer(Activity from, String call) {
        answered = call;
        answeredAt = SystemClock.elapsedRealtime();
        // The ringing screen stays until the app is on top of it. So there is always a window above the lock screen.
        NotificationManagerCompat.from(from).cancel(call, ID);
        MainActivity.answer(from, call);
    }

    /** Somebody has answered, and the page has not started the call yet. */
    static boolean isAnswered() {
        return answered != null && SystemClock.elapsedRealtime() - answeredAt < ANSWER_MS;
    }

    /** Whether this call was answered outside of the page. */
    static boolean isAnswered(String call) {
        return isAnswered() && answered.equals(call);
    }

    static void answerIsUsed() {
        answered = null;
    }

    public static class Decline extends BroadcastReceiver {

        @Override
        public void onReceive(Context context, Intent intent) {
            PendingResult result = goAsync();
            decline(context, intent.getStringExtra(CALL), intent.getStringExtra(TICKET), result::finish);
        }
    }

    /**
     * Tells the server with the ticket that came with the ring, because no page is open that could do it. When that
     * fails the call rings out there, as a missed one.
     */
    static void decline(Context context, String call, String ticket, Runnable after) {
        stop(context, call);
        String server = CapConfig.loadDefault(context).getServerUrl();
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(server + "/api/hooks/phone/decline").openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(4_000);
                connection.setReadTimeout(4_000);
                connection.setRequestProperty("Authorization", "Bearer " + ticket);
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(0);
                connection.getOutputStream().close();
                Log.i("Maaya", "Declined: " + connection.getResponseCode());
            } catch (Exception e) {
                Log.w("Maaya", "The server does not know about the decline: " + e.getClass().getSimpleName());
            } finally {
                if (connection != null) connection.disconnect();
                after.run();
            }
        }).start();
    }
}
