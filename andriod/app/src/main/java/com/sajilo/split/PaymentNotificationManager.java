package com.sajilo.split;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The one kind of notification there is: someone says they lent you money. */
final class PaymentNotificationManager {
    /** Kept from earlier versions, so the sound people chose for it stays. */
    static final String CHANNEL_ID = "payment_requests_v1";
    private static final String[] RETIRED_CHANNELS = { "urgent_poll_alerts_v4", "urgent_poll_alerts_v3", "incoming_poll_calls_v2", "sajilo_updates_v1", "event_reminders_v1" };
    private static final String GROUP_KEY = "sajilo_incoming_payments";
    private static final String PREFS = "fundship_payment_notifications";
    private static final String DELIVERED_IDS = "delivered_ids";

    private PaymentNotificationManager() {}

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        // Removing a channel also removes whatever it was still showing.
        for (String retired : RETIRED_CHANNELS) manager.deleteNotificationChannel(retired);
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.lend_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(context.getString(R.string.lend_channel_description));
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 220, 120, 220 });
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
    }

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    static Intent settingsIntent(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
        }
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.getPackageName()));
    }

    @SuppressLint("MissingPermission") // allowed() checks it.
    static void showIncoming(Context context, String requestId, String senderName, long amount, String purpose) {
        if (requestId.isEmpty() || !allowed(context)) return;
        createChannel(context);
        Intent app = new Intent(context, MainActivity.class)
            .putExtra(MainActivity.EXTRA_REQUEST, requestId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent review = PendingIntent.getActivity(
            context,
            ("review:" + requestId).hashCode() & 0x7fffffff,
            app,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        String title = context.getString(R.string.lend_notification_title, Format.firstName(senderName), Format.money(amount));
        String detail = context.getString(R.string.lend_notification_text, purpose);
        Notification onLockScreen = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_fundship)
            .setContentTitle(context.getString(R.string.lend_public_title))
            .setContentText(context.getString(R.string.lend_public_text))
            .build();
        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_fundship)
            .setColor(NativeUi.THEME)
            .setContentTitle(title)
            .setContentText(detail)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(detail))
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(onLockScreen)
            .setContentIntent(review)
            .setAutoCancel(true)
            .setGroup(GROUP_KEY)
            .build();
        NotificationManagerCompat.from(context).notify(notificationId(requestId), notification);
        Set<String> delivered = deliveredIds(context);
        if (delivered.size() >= 256) delivered.clear();
        delivered.add(requestId);
        saveDeliveredIds(context, delivered);
    }

    static boolean wasDelivered(Context context, String requestId) { return deliveredIds(context).contains(requestId); }

    /** Takes down notifications for requests that were answered somewhere else. */
    static void reconcile(Context context, List<JSONObject> incoming) {
        Set<Integer> expected = new HashSet<>();
        Set<String> expectedIds = new HashSet<>();
        for (JSONObject item : incoming) {
            String id = item.optString("id");
            expected.add(notificationId(id));
            expectedIds.add(id);
        }
        Set<String> delivered = deliveredIds(context);
        if (delivered.retainAll(expectedIds)) saveDeliveredIds(context, delivered);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification active : manager.getActiveNotifications()) {
            if (CHANNEL_ID.equals(active.getNotification().getChannelId()) && !expected.contains(active.getId())) manager.cancel(active.getId());
        }
    }

    /** After signing out, nothing about the account stays on screen. */
    static void clear(Context context) {
        NotificationManagerCompat.from(context).cancelAll();
        saveDeliveredIds(context, new HashSet<>());
    }

    private static Set<String> deliveredIds(Context context) {
        SharedPreferences preferences = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        return new HashSet<>(preferences.getStringSet(DELIVERED_IDS, new HashSet<>()));
    }

    private static void saveDeliveredIds(Context context, Set<String> ids) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(DELIVERED_IDS, new HashSet<>(ids)).apply();
    }

    private static int notificationId(String requestId) { return ("payment:" + requestId).hashCode() & 0x7fffffff; }
}
