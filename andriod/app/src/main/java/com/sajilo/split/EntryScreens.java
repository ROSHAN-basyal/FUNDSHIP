package com.sajilo.split;

import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.function.Consumer;

/** Everything before Home: signing in, and the password and MPIN a new account starts with. */
final class EntryScreens {
    private EntryScreens() {}

    static View signIn(MainActivity app, String knownId, String message) {
        LinearLayout page = page(app, "Fundship", "Remember who paid, so nobody has to ask.");
        Field id = Field.plain(app, "Your ID", View.AUTOFILL_HINT_USERNAME);
        id.field.setText(knownId);
        Field password = Field.secret(app, "Password", View.AUTOFILL_HINT_PASSWORD);
        TextView error = Sheets.error(app);
        error.setText(message);
        TextView signIn = NativeUi.button(app, "Sign in");
        page.addView(id, NativeUi.below(app, -1, -2, 26));
        page.addView(password, NativeUi.below(app, -1, -2, 16));
        page.addView(error, NativeUi.below(app, -1, -2, 8));
        page.addView(signIn, NativeUi.below(app, -1, -2, 4));
        page.addView(NativeUi.text(app, "No ID yet? Ask the person who runs your beta.", 15, NativeUi.SOFT, NativeUi.REGULAR), NativeUi.below(app, -1, -2, 26));
        Runnable submit = () -> {
            if (!signIn.isEnabled()) return;
            String user = id.value().trim();
            if (user.isEmpty() || password.value().isEmpty()) {
                error.setText("Enter your ID and password.");
                return;
            }
            error.setText("");
            NativeUi.busy(signIn, true, "Signing in…");
            app.signIn(user, password.value(), reason -> {
                NativeUi.busy(signIn, false, "Sign in");
                error.setText(reason);
            });
        };
        signIn.setOnClickListener(view -> submit.run());
        password.onDone(submit);
        return scroll(app, page);
    }

    /** @param issued the password just typed at sign-in, or empty when the app was reopened here */
    static View firstPassword(MainActivity app, String issued) {
        LinearLayout page = page(app, "Choose your password", "It replaces the one you were given. Use at least 8 characters.");
        boolean askCurrent = issued.isEmpty();
        Field current = Field.secret(app, "Password you were given", View.AUTOFILL_HINT_PASSWORD);
        current.field.setText(issued);
        Field next = Field.secret(app, "New password", View.AUTOFILL_HINT_PASSWORD);
        TextView error = Sheets.error(app);
        TextView save = NativeUi.button(app, "Continue");
        if (askCurrent) page.addView(current, NativeUi.below(app, -1, -2, 26));
        page.addView(next, NativeUi.below(app, -1, -2, askCurrent ? 16 : 26));
        page.addView(error, NativeUi.below(app, -1, -2, 8));
        page.addView(save, NativeUi.below(app, -1, -2, 4));
        Runnable submit = () -> {
            if (!save.isEnabled()) return;
            if (next.value().length() < 8) {
                error.setText("Use at least 8 characters.");
                return;
            }
            if (next.value().equals(current.value())) {
                error.setText("Choose something different from the password you were given.");
                return;
            }
            error.setText("");
            NativeUi.busy(save, true, "Saving…");
            Consumer<String> failed = reason -> {
                NativeUi.busy(save, false, "Continue");
                error.setText(reason);
            };
            app.api().post("/auth/change-password", Sheets.json("oldPassword", current.value(), "newPassword", next.value()), new Sheets.Reply(app, failed) {
                @Override public void success(JSONObject ignored) { app.load(failed); }
            });
        };
        save.setOnClickListener(view -> submit.run());
        next.onDone(submit);
        otherAccount(app, page);
        return scroll(app, page);
    }

    static View firstMpin(MainActivity app) {
        LinearLayout page = page(app, "Choose a 4-digit MPIN", "You’ll enter it when you confirm that you owe someone.");
        TextView title = (TextView) page.getChildAt(1);
        String[] first = { "" };
        MpinPad[] pad = new MpinPad[1];
        Consumer<String> restart = reason -> {
            first[0] = "";
            title.setText("Choose a 4-digit MPIN");
            pad[0].fail(reason);
        };
        pad[0] = new MpinPad(app, mpin -> {
            if (first[0].isEmpty()) {
                first[0] = mpin;
                title.setText("Enter it once more");
                pad[0].postDelayed(pad[0]::reset, 140);
                return;
            }
            if (!mpin.equals(first[0])) {
                restart.accept("Those didn’t match. Start again.");
                return;
            }
            pad[0].setBusy();
            app.api().post("/auth/set-mpin", Sheets.json("newMpin", mpin), new Sheets.Reply(app, restart) {
                @Override public void success(JSONObject ignored) { app.load(restart); }
            });
        });
        page.addView(pad[0], NativeUi.below(app, -1, -2, 18));
        otherAccount(app, page);
        return scroll(app, page);
    }

    static View loading(MainActivity app) {
        LinearLayout page = NativeUi.column(app);
        page.setGravity(Gravity.CENTER);
        View logo = NativeUi.logo(app);
        logo.setContentDescription("Loading");
        page.addView(logo, NativeUi.size(app, 50, 57));
        breathe(logo, .35f);
        return page;
    }

    static View failed(MainActivity app, String reason) {
        LinearLayout page = page(app, "Couldn’t open your account", reason);
        TextView retry = NativeUi.button(app, "Try again");
        retry.setOnClickListener(view -> app.open());
        page.addView(retry, NativeUi.below(app, -2, -2, 28));
        otherAccount(app, page);
        return scroll(app, page);
    }

    private static void breathe(View view, float alpha) {
        view.animate().alpha(alpha).setStartDelay(alpha < 1 ? 400 : 0).setDuration(900)
            .withEndAction(() -> { if (view.isAttachedToWindow()) breathe(view, alpha < 1 ? 1 : .35f); }).start();
    }

    private static void otherAccount(MainActivity app, LinearLayout page) {
        TextView other = NativeUi.link(app, "Use another account");
        other.setOnClickListener(view -> app.signOut());
        page.addView(other, NativeUi.below(app, -2, 48, 12));
    }

    private static LinearLayout page(MainActivity app, String title, String note) {
        LinearLayout page = NativeUi.column(app);
        page.setGravity(Gravity.CENTER_VERTICAL);
        int width = app.getResources().getDisplayMetrics().widthPixels;
        int side = Math.max(NativeUi.dp(app, width < NativeUi.dp(app, 360) ? 18 : 24), (width - NativeUi.dp(app, 420)) / 2);
        page.setPadding(side, NativeUi.dp(app, 40), side, NativeUi.dp(app, 40));
        page.addView(NativeUi.logo(app), NativeUi.size(app, 35, 40));
        TextView heading = NativeUi.heading(app, title, 27);
        page.addView(heading, NativeUi.below(app, -1, -2, 20));
        page.addView(NativeUi.text(app, note, 16.5f, NativeUi.SOFT, NativeUi.REGULAR), NativeUi.below(app, -1, -2, 8));
        return page;
    }

    private static View scroll(MainActivity app, LinearLayout page) {
        ScrollView scroll = new ScrollView(app);
        scroll.setFillViewport(true);
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(page, new ScrollView.LayoutParams(-1, -2));
        return scroll;
    }
}
