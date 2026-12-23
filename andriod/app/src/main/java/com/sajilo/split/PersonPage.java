package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.graphics.Paint;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Where you stand with one person, and everything that led there. Works offline from the last sync. */
final class PersonPage extends Page {
    final String personId;
    private final BalanceTile balance;
    private final Section asks;
    private final Section history;
    private final TextView empty;

    PersonPage(MainActivity app, String personId) {
        super(app);
        this.personId = personId;
        Ledger.Person person = Ledger.person(app.data(), personId);
        back();
        if (person != null) {
            LinearLayout.LayoutParams params = NativeUi.size(app, 36, 36);
            params.rightMargin = dp(10);
            bar().addView(NativeUi.avatar(app, person.name, 36), params);
        }
        title(person == null ? "This person isn’t in your list." : person.name);
        if (person != null) lendButton(personId);
        balance = add(body, new BalanceTile(app), -1, -2, 16);
        asks = section("For you to confirm", false);
        history = section("History", true);
        empty = add(body, NativeUi.text(app, "Nothing yet. What you lend each other shows up here.", 16, NativeUi.SOFT, NativeUi.REGULAR), -1, -2, 24);
        render();
    }

    @Override void render() {
        NativeUi.animateChanges(body);
        JSONObject data = app.data();
        Ledger.Person person = Ledger.person(data, personId);
        long owed = person == null ? 0 : person.amount;
        balance.setVisibility(person == null ? View.GONE : View.VISIBLE);
        balance.show(owed > 0 ? "Owes you" : owed < 0 ? "You owe them" : "You two are settled", owed);

        String me = Ledger.userId(data);
        List<LiveList.Item> toConfirm = new ArrayList<>();
        List<LiveList.Item> rest = new ArrayList<>();
        for (JSONObject lend : Ledger.historyWith(data, personId)) {
            if ("pending".equals(text(lend, "status")) && me.equals(text(lend, "payerId"))) toConfirm.add(Requests.lend(app, lend, false));
            else rest.add(new LiveList.Item(text(lend, "id"), Format.day(text(lend, "createdAt")) + lend, () -> entry(lend, me)));
        }
        asks.show(toConfirm);
        asks.count(toConfirm.size());
        history.show(rest);
        empty.setVisibility(toConfirm.isEmpty() && rest.isEmpty() ? View.VISIBLE : View.GONE);
        NativeUi.refreshTimes(body);
    }

    private View entry(JSONObject lend, String me) {
        boolean youLent = me.equals(text(lend, "payeeId"));
        String status = text(lend, "status");
        LinearLayout split = Requests.breakdown(app, lend);
        List<String> detail = new ArrayList<>();
        detail.add(youLent ? "you lent" : "lent you");
        detail.add(Format.day(text(lend, "createdAt")));
        if (split != null) detail.add("split " + split.getChildCount() + " ways");
        if ("discarded".equals(status)) detail.add("declined");
        if ("pending".equals(status)) detail.add("not confirmed yet");
        int color = !"verified".equals(status) ? NativeUi.SOFT : youLent ? NativeUi.OWED : NativeUi.OWE;
        NativeUi.Row row = row(app, null, text(lend, "purpose"), NativeUi.meta(app, String.join(" · ", detail)), Format.money(lend.optLong("amount")), color);
        if ("discarded".equals(status)) {
            TextView figure = (TextView) row.getChildAt(1);
            figure.setPaintFlags(figure.getPaintFlags() | Paint.STRIKE_THRU_TEXT_FLAG);
        }
        if (split == null) return row;
        LinearLayout box = NativeUi.column(app);
        box.addView(row, NativeUi.size(app, -1, -2));
        split.setPadding(dp(14), 0, dp(14), dp(12));
        split.setVisibility(View.GONE);
        box.addView(split, NativeUi.size(app, -1, -2));
        row.onTap(() -> {
            boolean open = split.getVisibility() != View.VISIBLE;
            NativeUi.animateChanges((ViewGroup) box.getParent());
            split.setVisibility(open ? View.VISIBLE : View.GONE);
        });
        return box;
    }
}
