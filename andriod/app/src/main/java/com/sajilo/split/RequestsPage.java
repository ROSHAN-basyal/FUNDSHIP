package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/** Everything still open: what waits for you, and what waits for others. */
final class RequestsPage extends Page {
    private final Section incoming;
    private final Section outgoing;
    private final TextView empty;

    RequestsPage(MainActivity app) {
        super(app);
        back();
        title("Requests");
        incoming = section("Incoming", false);
        outgoing = section("Outgoing", true);
        empty = add(body, NativeUi.text(app, "Nothing open. What you lend waits here until it’s confirmed.", 16, NativeUi.SOFT, NativeUi.REGULAR), -1, -2, 24);
        render();
    }

    /** How many entries wait for you, and how many for others. */
    static int incomingCount(JSONObject data) {
        return Ledger.incoming(data).size() + Ledger.connectionRequests(data, false).size();
    }

    static int outgoingCount(JSONObject data, int unsent) {
        return unsent + Ledger.waiting(data).size() + Ledger.connectionRequests(data, true).size();
    }

    @Override void render() {
        NativeUi.animateChanges(body);
        JSONObject data = app.data();
        renderIncoming(data);
        renderOutgoing(data);
        boolean first = incoming.view.getVisibility() != View.VISIBLE;
        ((LinearLayout.LayoutParams) incoming.view.getLayoutParams()).topMargin = dp(16);
        ((LinearLayout.LayoutParams) outgoing.view.getLayoutParams()).topMargin = dp(first ? 16 : 24);
        empty.setVisibility(first && outgoing.view.getVisibility() != View.VISIBLE ? View.VISIBLE : View.GONE);
        NativeUi.refreshTimes(body);
    }

    private void renderIncoming(JSONObject data) {
        List<LiveList.Item> items = new ArrayList<>();
        for (JSONObject request : Ledger.connectionRequests(data, false)) items.add(Requests.connection(app, request));
        long total = 0;
        List<JSONObject> lends = Ledger.incoming(data);
        for (JSONObject lend : lends) {
            items.add(Requests.lend(app, lend, false));
            total += lend.optLong("amount");
        }
        incoming.show(items);
        incoming.count(items.size());
        int count = lends.size();
        if (count < 2) return;
        TextView all = NativeUi.quietButton(app, "");
        String sum = Format.money(total);
        NativeUi.sure(all, "Confirm all " + count, "Tap again to confirm " + sum, () -> app.unlock("Confirm " + count + " requests", sum + " in total", () ->
            app.run("POST", "/payments/verify-all", null, "Confirmed " + count + " requests.", ok -> {})));
        incoming.end(all, 10);
    }

    private void renderOutgoing(JSONObject data) {
        List<LiveList.Item> items = new ArrayList<>();
        boolean online = app.isOnline();
        for (JSONObject item : app.queue().unsent(Ledger.userId(data))) {
            items.add(new LiveList.Item(text(item, "id"), online + text(item, "status") + text(item, "lastError"), () -> unsentRow(item, online)));
        }
        List<String> names = Ledger.connectionNames(data);
        for (Ledger.Sent entry : Ledger.waiting(data)) {
            List<String> who = new ArrayList<>();
            for (JSONObject item : entry.waiting) who.add(Format.shortName(text(item, "payerName"), names));
            String waitingFor = Format.listNames(who);
            items.add(new LiveList.Item(entry.key, waitingFor + entry.waitingTotal(), () -> sentRow(entry, waitingFor)));
        }
        for (JSONObject request : Ledger.connectionRequests(data, true)) {
            String id = text(request, "id");
            items.add(new LiveList.Item(id, "", () -> {
                NativeUi.Row row = row(app, null, text(request.optJSONObject("person"), "name"), NativeUi.meta(app, "Hasn’t accepted to connect yet"), "", 0);
                actions(row, takeBack("/connections/" + id, "Tap again to take back"));
                return row;
            }));
        }
        outgoing.show(items);
        outgoing.count(items.size());
    }

    private View sentRow(Ledger.Sent entry, String waitingFor) {
        View detail = new NativeUi.TimeText(app, waitingFor + " · ", entry.createdAt(), "");
        NativeUi.Row row = row(app, null, entry.purpose(), detail, Format.money(entry.waitingTotal()), NativeUi.OWED);
        row.onTap(() -> app.openSent(entry.key));
        int people = entry.waiting.size();
        actions(row, takeBack("/payments/" + text(entry.waiting.get(0), "id") + "?scope=split", people > 1 ? "Tap again for all " + people : "Tap again to take back"));
        return row;
    }

    /** A lend that is still on this phone. */
    private View unsentRow(JSONObject item, boolean online) {
        String id = text(item, "id");
        String status = text(item, "status");
        String to = text(item, "label");
        boolean failed = "failed".equals(status);
        String state = failed ? "Not sent. " + text(item, "lastError") : online ? "Sending to " + to + "…" : "Goes to " + to + " when you’re online";
        TextView detail = NativeUi.meta(app, state);
        if (failed) detail.setTextColor(NativeUi.OWE);
        NativeUi.Row row = row(app, null, text(item, "purpose"), detail, Format.money(item.optLong("amount")), NativeUi.SOFT);
        if ("sending".equals(status)) return row;
        TextView remove = NativeUi.link(app, "");
        NativeUi.sure(remove, "Remove", "Tap again to remove", () -> {
            app.queue().remove(id);
            app.note("Removed.");
        });
        if (failed) {
            TextView retry = NativeUi.link(app, "Try again");
            retry.setOnClickListener(view -> app.queue().retry(id));
            actions(row, retry, remove);
        } else actions(row, remove);
        return row;
    }

    private TextView takeBack(String path, String question) {
        TextView view = NativeUi.link(app, "");
        NativeUi.sure(view, "Take back", question, () -> {
            view.setEnabled(false);
            app.run("DELETE", path, null, "Taken back.", ok -> view.setEnabled(true));
        });
        return view;
    }

    /** Small bordered buttons under the words of a row. They look smaller than the area you can tap. */
    private void actions(NativeUi.Row row, TextView... actions) {
        LinearLayout line = NativeUi.line(app);
        for (TextView action : actions) {
            NativeUi.pill(action, false);
            LinearLayout.LayoutParams params = NativeUi.size(app, -2, 48);
            params.rightMargin = dp(8);
            line.addView(action, params);
        }
        LinearLayout.LayoutParams params = NativeUi.size(app, -1, -2);
        params.topMargin = dp(1);
        params.bottomMargin = -dp(5);
        ((LinearLayout) row.getChildAt(0)).addView(line, params);
    }
}
