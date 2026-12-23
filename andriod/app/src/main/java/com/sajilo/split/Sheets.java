package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** The smaller sheets: unlocking, a lend you sent, and changing your password or MPIN. */
final class Sheets {
    private Sheets() {}

    static void askMpin(MainActivity app, Runnable onUnlocked) {
        FundshipSheet[] sheet = new FundshipSheet[1];
        MpinPad[] pad = new MpinPad[1];
        pad[0] = new MpinPad(app, mpin -> {
            pad[0].setBusy();
            app.api().post("/auth/verify-mpin", json("mpin", mpin), new Reply(app, message -> pad[0].fail(message)) {
                @Override public void success(JSONObject ignored) {
                    sheet[0].dismiss();
                    onUnlocked.run();
                }
            });
        });
        sheet[0] = FundshipSheet.show(app, "Enter your MPIN", pad[0], null, pad[0], null);
    }

    /** A lend that still waits for someone. Follows the data, and closes once nothing is left to wait for. */
    static final class SentSheet {
        private final MainActivity app;
        private final String key;
        private final LinearLayout content;
        private final FundshipSheet sheet;

        SentSheet(MainActivity app, Ledger.Sent entry, Runnable onClosed) {
            this.app = app;
            key = entry.key;
            content = NativeUi.column(app);
            fill(entry);
            sheet = FundshipSheet.show(app, entry.purpose(), content);
            sheet.setOnDismiss(onClosed);
        }

        void render() {
            for (Ledger.Sent entry : Ledger.waiting(app.data())) {
                if (!entry.key.equals(key)) continue;
                fill(entry);
                return;
            }
            sheet.dismiss();
        }

        void dismiss() { sheet.dismiss(); }

        private void fill(Ledger.Sent entry) {
            String signature = entry.shares.toString();
            if (signature.equals(content.getTag())) return;
            content.setTag(signature);
            content.removeAllViews();
            String me = Ledger.userId(app.data());
            JSONObject any = entry.shares.get(0);
            long total = any.optLong("totalAmount");
            content.addView(new NativeUi.TimeText(app, "", entry.createdAt(), total > 0 ? " · " + Format.money(total) + " in total" : ""));
            LinearLayout box = NativeUi.panel(NativeUi.column(app));
            content.addView(box, NativeUi.below(app, -1, -2, 12));
            for (JSONObject share : Ledger.objects(any.optJSONArray("splitBreakdown"))) {
                if (me.equals(text(share, "userId"))) line(box, "You", "your own share", NativeUi.SOFT, share.optLong("amount"));
            }
            for (JSONObject share : entry.shares) {
                String status = text(share, "status");
                boolean confirmed = "verified".equals(status);
                String answer = confirmed ? "confirmed" : "discarded".equals(status) ? "declined" : "hasn’t answered yet";
                line(box, text(share, "payerName"), answer, confirmed ? NativeUi.OWED : NativeUi.SOFT, share.optLong("amount"));
            }
            List<String> names = Ledger.connectionNames(app.data());
            List<String> who = new ArrayList<>();
            for (JSONObject item : entry.waiting) who.add(Format.shortName(text(item, "payerName"), names));
            TextView takeBack = NativeUi.quietButton(app, "");
            takeBack.setMaxLines(2);
            NativeUi.sure(takeBack, "Take it back", "Tap again to take it back from " + Format.listNames(who), () -> {
                NativeUi.busy(takeBack, true, "Taking it back…");
                app.run("DELETE", "/payments/" + text(entry.waiting.get(0), "id") + "?scope=split", null, "Taken back.", ok -> NativeUi.busy(takeBack, false, "Take it back"));
            });
            content.addView(takeBack, NativeUi.below(app, -1, 50, 16));
            if (entry.waiting.size() < entry.shares.size()) {
                TextView note = NativeUi.meta(app, "Answers you already have stay in the history.");
                note.setGravity(Gravity.CENTER);
                content.addView(note, NativeUi.below(app, -1, -2, 14));
            }
        }

        private void line(LinearLayout box, String name, String answer, int color, long amount) {
            LinearLayout line = NativeUi.line(app);
            line.setMinimumHeight(NativeUi.dp(app, 58));
            line.setPadding(NativeUi.dp(app, 14), NativeUi.dp(app, 8), NativeUi.dp(app, 14), NativeUi.dp(app, 8));
            LinearLayout words = NativeUi.column(app);
            words.addView(NativeUi.text(app, name, 17, NativeUi.INK, NativeUi.MEDIUM));
            words.addView(NativeUi.text(app, answer, 14.5f, color, NativeUi.REGULAR));
            line.addView(words, NativeUi.fill());
            line.addView(Page.amount(app, Format.money(amount), NativeUi.INK), Page.amountPlace(app));
            box.addView(line, NativeUi.size(app, -1, -2));
        }
    }

    static void changePassword(MainActivity app) {
        LinearLayout form = NativeUi.column(app);
        Field current = Field.secret(app, "Current password", View.AUTOFILL_HINT_PASSWORD);
        Field next = Field.secret(app, "New password", View.AUTOFILL_HINT_PASSWORD);
        TextView error = error(app);
        form.addView(current, NativeUi.size(app, -1, -2));
        form.addView(next, NativeUi.below(app, -1, -2, 18));
        form.addView(error, NativeUi.below(app, -1, -2, 8));
        FundshipSheet.Action save = sheet -> {
            if (next.value().length() < 8) {
                error.setText("Use at least 8 characters.");
                return;
            }
            error.setText("");
            sheet.setBusy(true, "Saving…", "Change password");
            app.api().post("/auth/change-password", json("oldPassword", current.value(), "newPassword", next.value()), new Reply(app, message -> {
                sheet.setBusy(false, "", "Change password");
                error.setText(message);
            }) {
                @Override public void success(JSONObject ignored) {
                    sheet.dismiss();
                    app.note("Password changed.");
                }
            });
        };
        FundshipSheet sheet = FundshipSheet.show(app, "Change password", form, "Change password", current.field, save);
        next.onDone(() -> save.run(sheet));
    }

    /** Old MPIN, new MPIN twice, then the account password to seal it. */
    static void changeMpin(MainActivity app) {
        String[] mpins = new String[2];
        int[] step = { 0 };
        String[] notes = { "Enter your current MPIN.", "Enter a new one.", "Enter the new one again." };
        FundshipSheet[] sheet = new FundshipSheet[1];
        MpinPad[] pad = new MpinPad[1];
        LinearLayout content = NativeUi.column(app);
        TextView note = NativeUi.text(app, notes[0], 17, NativeUi.SOFT, NativeUi.REGULAR);
        note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        content.addView(note);
        pad[0] = new MpinPad(app, mpin -> {
            if (step[0] == 2 && !mpin.equals(mpins[1])) {
                step[0] = 1;
                note.setText(notes[1]);
                pad[0].fail("Those didn’t match. Choose the new one again.");
                return;
            }
            if (step[0] < 2) {
                mpins[step[0]] = mpin;
                note.setText(notes[++step[0]]);
                // Leaves the fourth dot visible for a moment before the next round.
                pad[0].postDelayed(pad[0]::reset, 140);
                return;
            }
            sheet[0].dismiss();
            sealMpin(app, mpins[0], mpins[1]);
        });
        content.addView(pad[0], NativeUi.size(app, -1, -2));
        sheet[0] = FundshipSheet.show(app, "Change MPIN", content, null, pad[0], null);
    }

    private static void sealMpin(MainActivity app, String current, String next) {
        LinearLayout form = NativeUi.column(app);
        Field password = Field.secret(app, "Account password", View.AUTOFILL_HINT_PASSWORD);
        TextView error = error(app);
        form.addView(password, NativeUi.size(app, -1, -2));
        form.addView(error, NativeUi.below(app, -1, -2, 8));
        FundshipSheet.Action save = sheet -> {
            if (password.value().isEmpty()) {
                error.setText("Enter your password.");
                return;
            }
            error.setText("");
            sheet.setBusy(true, "Saving…", "Change MPIN");
            app.api().post("/auth/change-mpin", json("password", password.value(), "oldMpin", current, "newMpin", next), new Reply(app, message -> {
                sheet.setBusy(false, "", "Change MPIN");
                error.setText(message);
            }) {
                @Override public void success(JSONObject ignored) {
                    app.lock();
                    sheet.dismiss();
                    app.note("MPIN changed.");
                }
            });
        };
        FundshipSheet sheet = FundshipSheet.show(app, "Change MPIN", form, "Change MPIN", password.field, save);
        password.onDone(() -> save.run(sheet));
    }

    static TextView error(MainActivity app) {
        TextView view = NativeUi.text(app, "", 16, NativeUi.OWE, NativeUi.MEDIUM);
        view.setMinHeight(NativeUi.dp(app, 36));
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
        return view;
    }

    static JSONObject json(String... pairs) {
        JSONObject body = new JSONObject();
        try {
            for (int index = 0; index < pairs.length; index += 2) body.put(pairs[index], pairs[index + 1]);
        } catch (JSONException impossible) {
            throw new IllegalArgumentException(impossible);
        }
        return body;
    }

    /** Hands failures to the screen that asked, and drops answers that arrive after the app closed. */
    abstract static class Reply implements FundsApi.Callback {
        private final MainActivity app;
        private final Consumer<String> onError;

        Reply(MainActivity app, Consumer<String> onError) {
            this.app = app;
            this.onError = onError;
        }

        @Override public void error(String message) {
            if (!app.isDestroyed()) onError.accept(message);
        }
    }
}
