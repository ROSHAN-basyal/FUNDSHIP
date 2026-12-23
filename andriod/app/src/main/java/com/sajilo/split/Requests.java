package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.text.TextUtils;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Things that need your answer, one bordered card each, answered right where you see them. */
final class Requests {
    private Requests() {}

    static LiveList.Item lend(MainActivity app, JSONObject lend, boolean focused) {
        String id = text(lend, "id");
        return new LiveList.Item(id, focused + lend.toString(), () -> lendCard(app, lend, focused));
    }

    static LiveList.Item connection(MainActivity app, JSONObject request) {
        return new LiveList.Item(text(request, "id"), request.toString(), () -> connectionCard(app, request));
    }

    private static View lendCard(MainActivity app, JSONObject lend, boolean focused) {
        String id = text(lend, "id");
        String amount = Format.money(lend.optLong("amount"));
        String purpose = text(lend, "purpose");
        String fullName = text(lend, "payeeName");
        String name = Format.shortName(fullName, Ledger.connectionNames(app.data()));
        LinearLayout card = card(app, focused);
        LinearLayout words = who(app, card, fullName, name + " lent you", amount);
        words.addView(new NativeUi.TimeText(app, purpose + " · ", text(lend, "createdAt"), ""), NativeUi.below(app, -1, -2, 1));

        View split = breakdown(app, lend);
        if (split != null) {
            int ways = lend.optJSONArray("splitBreakdown").length();
            split.setVisibility(focused ? View.VISIBLE : View.GONE);
            TextView toggle = NativeUi.link(app, focused ? "Hide the split" : "Split " + ways + " ways");
            toggle.setOnClickListener(view -> {
                boolean open = split.getVisibility() != View.VISIBLE;
                NativeUi.animateChanges((ViewGroup) card.getParent());
                split.setVisibility(open ? View.VISIBLE : View.GONE);
                toggle.setText(open ? "Hide the split" : "Split " + ways + " ways");
            });
            LinearLayout.LayoutParams params = NativeUi.size(app, -2, 48);
            // A full-size touch target without a full-size gap.
            params.topMargin = -NativeUi.dp(app, 9);
            params.bottomMargin = -NativeUi.dp(app, 14);
            words.addView(toggle, params);
            split.setBackground(NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 13));
            int side = NativeUi.dp(app, 12);
            split.setPadding(side, NativeUi.dp(app, 6), side, NativeUi.dp(app, 6));
            card.addView(split, NativeUi.below(app, -1, -2, 8));
        }

        TextView confirm = NativeUi.smallButton(app, "Confirm");
        TextView decline = NativeUi.quietButton(app, "");
        confirm.setOnClickListener(view -> app.unlock(
            "You owe " + name + " " + amount,
            "For " + purpose,
            () -> {
                enable(false, confirm, decline);
                app.run("POST", "/payments/" + id + "/verify", null, "Confirmed. " + amount + " added to what you owe " + name + ".", ok -> {
                    if (ok) thump(app);
                    enable(true, confirm, decline);
                });
            }
        ));
        NativeUi.sure(decline, "Decline", "Tap again", () -> {
            enable(false, confirm, decline);
            app.run("POST", "/payments/" + id + "/discard", null, "Declined. " + name + " will see it in the history.", ok -> enable(true, confirm, decline));
        });
        actions(app, card, confirm, decline);
        return card;
    }

    private static View connectionCard(MainActivity app, JSONObject request) {
        JSONObject person = request.optJSONObject("person");
        String name = text(person, "name");
        LinearLayout card = card(app, false);
        LinearLayout words = who(app, card, name, name, "");
        words.addView(NativeUi.meta(app, "Wants to connect · " + text(person, "credentialId")), NativeUi.below(app, -1, -2, 1));
        TextView accept = NativeUi.smallButton(app, "Accept");
        TextView decline = NativeUi.quietButton(app, "");
        accept.setOnClickListener(view -> respond(app, request, true, "You and " + name + " are connected.", accept, decline));
        NativeUi.sure(decline, "Decline", "Tap again", () -> respond(app, request, false, "Declined.", accept, decline));
        actions(app, card, accept, decline);
        return card;
    }

    /** Who is asking, with the amount at the end. Returns the column for the lines under the name. */
    private static LinearLayout who(MainActivity app, LinearLayout card, String person, String title, String amount) {
        LinearLayout line = new LinearLayout(app);
        line.setBaselineAligned(false);
        line.addView(NativeUi.avatar(app, person, 40), NativeUi.size(app, 40, 40));
        LinearLayout words = NativeUi.column(app);
        words.addView(NativeUi.text(app, title, 17, NativeUi.INK, NativeUi.MEDIUM), NativeUi.size(app, -1, -2));
        LinearLayout.LayoutParams beside = NativeUi.fill();
        beside.leftMargin = NativeUi.dp(app, 12);
        line.addView(words, beside);
        if (!amount.isEmpty()) line.addView(Page.amount(app, amount, NativeUi.OWE), Page.amountPlace(app));
        card.addView(line, NativeUi.size(app, -1, -2));
        return words;
    }

    private static void respond(MainActivity app, JSONObject request, boolean accept, String done, TextView... buttons) {
        JSONObject body = new JSONObject();
        try { body.put("accept", accept); }
        catch (JSONException ignored) { return; }
        enable(false, buttons);
        app.run("POST", "/connections/" + text(request, "id") + "/respond", body, done, ok -> enable(true, buttons));
    }

    /** Who carries which part of a split, or null for a plain lend. */
    static LinearLayout breakdown(MainActivity app, JSONObject lend) {
        JSONArray shares = lend.optJSONArray("splitBreakdown");
        if (shares == null || shares.length() < 2) return null;
        String me = Ledger.userId(app.data());
        LinearLayout list = NativeUi.column(app);
        for (JSONObject share : Ledger.objects(shares)) {
            LinearLayout line = NativeUi.line(app);
            line.setPadding(0, NativeUi.dp(app, 5), 0, NativeUi.dp(app, 5));
            String name = me.equals(text(share, "userId")) ? "You" : text(share, "name");
            TextView who = NativeUi.text(app, name, 15, NativeUi.INK, NativeUi.REGULAR);
            who.setMaxLines(1);
            who.setEllipsize(TextUtils.TruncateAt.END);
            line.addView(who, NativeUi.size(app, -2, -2));
            LinearLayout.LayoutParams note = NativeUi.fill();
            note.leftMargin = NativeUi.dp(app, 8);
            line.addView(NativeUi.text(app, share.optBoolean("initiator") ? "paid" : "", 13.5f, NativeUi.SOFT, NativeUi.REGULAR), note);
            TextView amount = NativeUi.text(app, Format.money(share.optLong("amount")), 15, NativeUi.INK, NativeUi.MEDIUM);
            amount.setFontFeatureSettings("tnum");
            line.addView(amount);
            list.addView(line, NativeUi.size(app, -1, -2));
        }
        return list;
    }

    private static LinearLayout card(MainActivity app, boolean focused) {
        LinearLayout card = NativeUi.column(app);
        int pad = NativeUi.dp(app, 14);
        card.setPadding(pad, pad, pad, pad);
        GradientDrawable background = NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 18);
        if (focused) background.setStroke(NativeUi.dp(app, 2), NativeUi.THEME);
        card.setBackground(background);
        card.setLayoutParams(NativeUi.below(app, -1, -2, 10));
        return card;
    }

    private static void actions(MainActivity app, LinearLayout card, TextView yes, TextView no) {
        LinearLayout actions = NativeUi.line(app);
        actions.addView(no, NativeUi.fill());
        LinearLayout.LayoutParams params = NativeUi.fill();
        params.leftMargin = NativeUi.dp(app, 10);
        actions.addView(yes, params);
        card.addView(actions, NativeUi.below(app, -1, -2, 12));
    }

    private static void enable(boolean on, TextView... buttons) {
        for (TextView button : buttons) {
            button.setEnabled(on);
            button.setAlpha(on ? 1 : .5f);
        }
    }

    private static void thump(MainActivity app) {
        View root = app.getWindow().getDecorView();
        root.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY);
    }
}
