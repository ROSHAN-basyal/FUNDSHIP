package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.widget.AppCompatImageView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** The next request to answer, the way to all of them, your balance, and the people with money open. */
final class HomePage extends Page {
    private final TextView offline;
    private final TextView lend;
    private final FrameLayout me;
    private final LinearLayout balance;
    private final BalanceTile owedToYou;
    private final BalanceTile youOwe;
    private final Section asks;
    private final LinearLayout requests;
    private final TextView requestsState;
    private final LinearLayout firstSteps;
    private final TextView yourId;
    private AddPerson addPerson;
    private final Section people;
    private boolean allPeople;
    private String portraitSignature = "";
    private String focusedRequest = "";
    private boolean scrollToRequest;

    HomePage(MainActivity app) {
        super(app);
        LinearLayout bar = bar();
        bar.addView(NativeUi.logo(app), NativeUi.size(app, 22, 25));
        TextView name = NativeUi.text(app, "Fundship", 18, NativeUi.INK, NativeUi.SEMIBOLD);
        name.setPadding(dp(9), 0, 0, 0);
        bar.addView(name, NativeUi.fill());
        offline = NativeUi.text(app, "Offline", 15, NativeUi.SOFT, NativeUi.MEDIUM);
        offline.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        bar.addView(offline);
        me = new FrameLayout(app);
        lend = lendButton(null);
        LinearLayout.LayoutParams last = NativeUi.size(app, 42, 42);
        last.leftMargin = dp(12);
        bar.addView(me, last);

        asks = section("For you to confirm", false);
        ((LinearLayout.LayoutParams) asks.view.getLayoutParams()).topMargin = dp(16);
        requestsState = NativeUi.meta(app, "");
        NativeUi.Row all = row(app, null, "Requests", requestsState, "", 0);
        ImageView next = new AppCompatImageView(app);
        next.setImageResource(R.drawable.ic_next);
        all.addView(next, NativeUi.size(app, 20, 20));
        all.onTap(app::openRequests);
        requests = add(body, NativeUi.panel(NativeUi.column(app)), -1, -2, 10);
        requests.addView(all, NativeUi.size(app, -1, -2));

        balance = add(body, NativeUi.line(app), -1, -2, 22);
        balance.setBaselineAligned(false);
        owedToYou = new BalanceTile(app);
        youOwe = new BalanceTile(app);
        balance.addView(owedToYou, NativeUi.fill());
        LinearLayout.LayoutParams beside = NativeUi.fill();
        beside.leftMargin = dp(10);
        balance.addView(youOwe, beside);

        firstSteps = add(body, NativeUi.column(app), -1, -2, 16);
        firstSteps.setBackground(NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 18));
        firstSteps.setPadding(dp(18), dp(20), dp(18), dp(18));
        firstSteps.addView(NativeUi.heading(app, "Who do you share money with?", 22));
        firstSteps.addView(NativeUi.text(app, "Add someone by their Fundship ID. Once they accept, you can lend to them and split what you pay for.", 16, NativeUi.SOFT, NativeUi.REGULAR), NativeUi.below(app, -1, -2, 8));
        yourId = NativeUi.meta(app, "");
        firstSteps.addView(yourId, NativeUi.below(app, -1, -2, 12));

        people = section("People", true);
        render();
    }

    /** Puts one request first, opened and outlined. Used by notifications. */
    void focus(String requestId) {
        focusedRequest = requestId;
        scrollToRequest = true;
        render();
    }

    void clearFocus() {
        if (focusedRequest.isEmpty()) return;
        focusedRequest = "";
        render();
    }

    @Override void render() {
        NativeUi.animateChanges(body);
        JSONObject data = app.data();
        boolean alone = Ledger.connections(data).isEmpty();
        lend.setVisibility(alone ? View.GONE : View.VISIBLE);
        offline.setVisibility(app.isOnline() ? View.GONE : View.VISIBLE);
        renderPortrait(data.optJSONObject("user"));
        renderBalance(data, alone);
        renderRequests(data);
        ((LinearLayout.LayoutParams) balance.getLayoutParams()).topMargin = dp(requests.getVisibility() == View.VISIBLE ? 24 : 16);
        renderFirstSteps(data, alone);
        renderPeople(data, alone);
        NativeUi.refreshTimes(body);
    }

    private void renderPortrait(JSONObject user) {
        String signature = text(user, "name") + text(user, "profilePhoto");
        if (signature.equals(portraitSignature)) return;
        portraitSignature = signature;
        View portrait = NativeUi.portrait(app, user, 42);
        portrait.setContentDescription("You, people and settings");
        portrait.setOnClickListener(view -> app.openYou());
        me.removeAllViews();
        me.addView(portrait, new FrameLayout.LayoutParams(-1, -1));
    }

    private void renderBalance(JSONObject data, boolean alone) {
        balance.setVisibility(alone ? View.GONE : View.VISIBLE);
        JSONObject totals = data.optJSONObject("totals");
        long owed = totals == null ? 0 : totals.optLong("owedToYou");
        long owe = totals == null ? 0 : totals.optLong("youOwe");
        owedToYou.show("You’re owed", owed);
        youOwe.show("You owe", -owe);
    }

    /** One request at a time. The rest, and what you sent yourself, are behind the button. */
    private void renderRequests(JSONObject data) {
        LiveList.Item next = null;
        boolean found = false;
        for (JSONObject lend : Ledger.incoming(data)) {
            boolean focused = text(lend, "id").equals(focusedRequest);
            if (next == null || focused) next = Requests.lend(app, lend, focused);
            found |= focused;
        }
        List<JSONObject> invites = Ledger.connectionRequests(data, false);
        if (!found && !invites.isEmpty()) next = Requests.connection(app, invites.get(0));
        int incoming = RequestsPage.incomingCount(data);
        asks.show(next == null ? Collections.emptyList() : Collections.singletonList(next));
        asks.count(incoming);

        List<JSONObject> unsent = app.queue().unsent(Ledger.userId(data));
        int outgoing = RequestsPage.outgoingCount(data, unsent.size());
        int failed = 0;
        for (JSONObject item : unsent) if ("failed".equals(text(item, "status"))) failed++;
        List<String> open = new ArrayList<>();
        if (incoming > 0) open.add(incoming + " incoming");
        if (outgoing > 0) open.add(outgoing + " outgoing");
        requestsState.setText(failed > 0 ? failed + " not sent" : String.join(" · ", open));
        requestsState.setTextColor(failed > 0 ? NativeUi.OWE : NativeUi.SOFT);
        requests.setVisibility(open.isEmpty() ? View.GONE : View.VISIBLE);
        ((LinearLayout.LayoutParams) requests.getLayoutParams()).topMargin = dp(next == null ? 16 : 10);

        if (found && scrollToRequest) {
            scrollToRequest = false;
            scroll.post(() -> scroll.smoothScrollTo(0, 0));
        }
    }

    private void renderFirstSteps(JSONObject data, boolean alone) {
        firstSteps.setVisibility(alone ? View.VISIBLE : View.GONE);
        if (!alone) return;
        String id = text(data.optJSONObject("user"), "credentialId");
        yourId.setText(NativeUi.emphasize(app, "Yours is " + id + ", if they’d rather add you.", id));
        if (addPerson == null) {
            addPerson = new AddPerson(app);
            firstSteps.addView(addPerson, 2, NativeUi.below(app, -1, -2, 18));
        }
        addPerson.render();
    }

    /** Only people with money open. The settled ones are one tap away. */
    private void renderPeople(JSONObject data, boolean alone) {
        List<LiveList.Item> items = new ArrayList<>();
        int settled = 0;
        for (Ledger.Person person : Ledger.people(data)) {
            if (person.amount == 0) {
                if (alone) continue;
                settled++;
                if (!allPeople) continue;
            }
            items.add(new LiveList.Item(person.id, person.name + person.amount, () -> {
                String state = person.amount > 0 ? "owes you" : person.amount < 0 ? "you owe" : "settled";
                NativeUi.Row row = row(app, NativeUi.avatar(app, person.name, 40), person.name, NativeUi.meta(app, state),
                    person.amount == 0 ? "" : Format.money(person.amount), person.amount > 0 ? NativeUi.OWED : NativeUi.OWE);
                row.onTap(() -> app.openPerson(person.id));
                if (person.amount != 0) lendButton(row, person);
                return row;
            }));
        }
        people.show(items);
        if (settled == 0) return;
        String who = settled == 1 ? "1 settled person" : settled + " settled people";
        people.more((allPeople ? "Hide " : "Show ") + who, () -> allPeople = !allPeople);
    }
}
