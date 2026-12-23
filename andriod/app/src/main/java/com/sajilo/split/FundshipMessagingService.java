package com.sajilo.split;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

public class FundshipMessagingService extends FirebaseMessagingService {
    @Override public void onCreate() {
        super.onCreate();
        PaymentNotificationManager.createChannel(this);
    }

    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        if (!new SecureSessionStore(this).exists()) return;
        Map<String, String> data = message.getData();
        if (!"payment_request".equals(data.get("kind"))) return;
        String requestId = data.getOrDefault("requestId", "");
        if (PaymentNotificationManager.wasDelivered(this, requestId)) return;
        // With the app open, the request simply appears on Home.
        if (MainActivity.refreshIfVisible()) return;
        long amount;
        try { amount = Long.parseLong(data.getOrDefault("amount", "0")); }
        catch (NumberFormatException ignored) { return; }
        PaymentNotificationManager.showIncoming(
            this,
            requestId,
            data.getOrDefault("senderName", "Someone"),
            amount,
            data.getOrDefault("purpose", "")
        );
    }

    @Override public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        PushTokenRegistration.tokenChanged(this, token);
    }

    @Override public void onDeletedMessages() {
        // The normal authenticated sync reconciles missed state the next time
        // FUNDSHIP opens. Refreshing registration here repairs rotated tokens
        // without starting a persistent background service.
        PushTokenRegistration.refresh(this);
    }
}
