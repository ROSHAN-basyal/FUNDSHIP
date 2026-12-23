package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/** You, adding people, and the few settings there are. */
final class YouPage extends Page {
    private final FrameLayout photo;
    private final AddPerson addPerson;
    private final LinearLayout settings;
    private final TextView notifications;
    private String photoSignature = "";

    YouPage(MainActivity app) {
        super(app);
        JSONObject user = app.data().optJSONObject("user");
        String id = text(user, "credentialId");
        back();
        title("You");

        LinearLayout card = add(body, NativeUi.line(app), -1, -2, 16);
        card.setBackground(NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 18));
        card.setPadding(dp(14), dp(14), dp(8), dp(14));
        photo = new FrameLayout(app);
        card.addView(photo, NativeUi.size(app, 56, 56));
        LinearLayout words = NativeUi.column(app);
        words.addView(NativeUi.heading(app, text(user, "name"), 19));
        words.addView(NativeUi.meta(app, "Your ID is " + id), NativeUi.below(app, -1, -2, 2));
        LinearLayout.LayoutParams beside = NativeUi.fill();
        beside.leftMargin = dp(14);
        card.addView(words, beside);
        TextView copy = NativeUi.link(app, "Copy");
        copy.setContentDescription("Copy your ID");
        copy.setPadding(dp(10), 0, dp(10), 0);
        copy.setOnClickListener(view -> copy(id));
        card.addView(copy, NativeUi.size(app, -2, 48));

        LinearLayout adding = add(body, NativeUi.column(app), -1, -2, 26);
        heading(adding, "Add someone");
        addPerson = add(adding, new AddPerson(app), -1, -2, 10);

        LinearLayout options = add(body, NativeUi.column(app), -1, -2, 26);
        heading(options, "Settings");
        settings = add(options, NativeUi.panel(NativeUi.column(app)), -1, -2, 10);
        notifications = NativeUi.meta(app, "");
        setting("Notifications", notifications, app::openNotificationSettings);
        setting("Change MPIN", null, () -> Sheets.changeMpin(app));
        setting("Change password", null, () -> Sheets.changePassword(app));

        TextView signOut = NativeUi.quietButton(app, "");
        NativeUi.sure(signOut, "Sign out", "Tap again to sign out", app::signOut);
        add(body, signOut, -1, 48, 14);
        TextView version = NativeUi.meta(app, "Version " + BuildConfig.VERSION_NAME);
        version.setGravity(Gravity.CENTER);
        add(body, version, -1, -2, 16);
        render();
    }

    @Override void render() {
        JSONObject user = app.data().optJSONObject("user");
        String signature = text(user, "profilePhoto");
        if (!signature.equals(photoSignature) || photo.getChildCount() == 0) {
            photoSignature = signature;
            View portrait = NativeUi.portrait(app, user, 56);
            portrait.setContentDescription("Change your photo");
            portrait.setOnClickListener(view -> app.choosePhoto());
            photo.removeAllViews();
            photo.addView(portrait, new FrameLayout.LayoutParams(-1, -1));
        }
        addPerson.render();
        notifications.setText(PaymentNotificationManager.allowed(app) ? "On, when someone says they lent you money" : "Off. Tap to turn them on");
    }

    private void setting(String label, View detail, Runnable action) {
        NativeUi.Row row = row(app, null, label, detail, "", NativeUi.INK);
        row.onTap(action);
        settings.addView(row, NativeUi.size(app, -1, -2));
    }

    private void copy(String id) {
        ClipboardManager clipboard = (ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE);
        if (clipboard == null) return;
        clipboard.setPrimaryClip(ClipData.newPlainText("Fundship ID", id));
        // Android 13 and later show their own confirmation.
        if (Build.VERSION.SDK_INT < 33) app.note("ID copied.");
    }
}
