package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.graphics.Color;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.method.NumberKeyListener;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

/** Lend: how much, to whom, for what. To one person, or to several once Split is on. */
final class LendSheet {
    private static final int SEARCH_FROM = 10;

    private static final class Draft {
        String userId = "";
        String amount = "";
        final List<String> people = new ArrayList<>();
        /** Off means one person. On means several, and usually you as well. */
        boolean split;
        boolean withMe = true;
        /** Typed shares, keyed by person. Unset means an even split. */
        Map<String, String> custom;
        String purpose = "";
        /** The same draft always goes out under the same ID, so a retry can never lend twice. */
        String requestId = "";
    }

    /** Survives closing the sheet, so nothing you typed is lost by accident. */
    private static Draft unsent = new Draft();
    private static Draft unsentQuick = new Draft();

    private final MainActivity app;
    private final String me;
    private final boolean quick;
    private final Draft draft;
    private final Map<String, String> names = new HashMap<>();
    private final Map<String, TextView> chips = new LinkedHashMap<>();
    private final LinearLayout content;
    private final EditText amount;
    private final EditText purpose;
    private final SwipeRow peopleRow;
    private final LinearLayout splitPart;
    private final TextView summary;
    private final Toggle split;
    private final QuickNotes notes;
    private final SwipeRow shareRow;
    private final TextView mode;
    private FundshipSheet sheet;
    private boolean busy;

    static void forget() {
        unsent = new Draft();
        unsentQuick = new Draft();
    }

    static void open(MainActivity app, String personId) { new LendSheet(app, personId, false); }

    /** From the + beside someone: always one person, never a split. */
    static void openQuick(MainActivity app, String personId) { new LendSheet(app, personId, true); }

    private LendSheet(MainActivity app, String personId, boolean quick) {
        this.app = app;
        this.quick = quick;
        JSONObject data = app.data();
        me = Ledger.userId(data);
        List<String> everyone = Ledger.connectionNames(data);
        List<JSONObject> connections = Ledger.peopleByRecency(data);
        for (JSONObject person : connections) names.put(text(person, "id"), Format.shortName(text(person, "name"), everyone));
        Draft kept = quick ? unsentQuick : unsent;
        if (!kept.userId.equals(me)) kept = new Draft();
        kept.people.retainAll(names.keySet());
        if (names.containsKey(personId) && !kept.people.contains(personId)) {
            kept = new Draft();
            kept.people.add(personId);
        }
        draft = kept;
        draft.userId = me;
        // Whoever is chosen comes first, so you see them without swiping.
        connections.sort((a, b) -> Integer.compare(first(b, personId), first(a, personId)));

        content = NativeUi.column(app);
        content.setClipChildren(false);
        TextView currency = NativeUi.text(app, "रु", 22, NativeUi.SOFT, NativeUi.MEDIUM);
        amount = numberField("0", NativeUi.SEMIBOLD);
        amount.setTextSize(28);
        amount.setContentDescription("Amount in rupees");
        amount.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        NativeUi.FieldBox amountBox = new NativeUi.FieldBox(app, amount);
        amountBox.addView(currency);
        LinearLayout.LayoutParams amountParams = new LinearLayout.LayoutParams(0, dp(52), 1);
        amountParams.leftMargin = dp(8);
        amountBox.addView(amount, amountParams);
        amountBox.addView(NativeUi.text(app, "Amount", 15, NativeUi.SOFT, NativeUi.MEDIUM));
        content.addView(amountBox, NativeUi.size(app, -1, -2));
        amount.setText(draft.amount.isEmpty() ? "" : Format.grouped(Long.parseLong(draft.amount)));
        group(amount, value -> {
            draft.amount = value;
            changed();
        });

        peopleRow = new SwipeRow(app);
        if (connections.size() > SEARCH_FROM) addSearch(connections);
        if (!quick) {
            TextView you = NativeUi.quietButton(app, "You");
            you.setOnClickListener(view -> pick(me));
            chips.put(me, you);
            peopleRow.line.addView(you);
        }
        for (JSONObject person : connections) {
            String id = text(person, "id");
            TextView chip = NativeUi.quietButton(app, names.get(id));
            chip.setMaxLines(1);
            chip.setOnClickListener(view -> pick(id));
            chips.put(id, chip);
            peopleRow.line.addView(chip);
        }
        split = Toggle.small(app, "Split", "Split with several people");
        split.onChange(this::setSplit);
        TextView who = NativeUi.text(app, "Who was it for?", 15, NativeUi.SOFT, NativeUi.MEDIUM);
        if (quick) content.addView(who, NativeUi.below(app, -1, -2, 14));
        else {
            LinearLayout line = NativeUi.line(app);
            line.addView(who, NativeUi.fill());
            line.addView(split, NativeUi.size(app, -2, 44));
            // A full-size touch target without a full-size gap; the people below go up as well.
            content.addView(line, NativeUi.below(app, -1, -2, 3));
        }
        content.addView(peopleRow, SwipeRow.wide(app, quick ? 6 : -5));

        // How it is split, right under the people it is about.
        splitPart = NativeUi.column(app);
        splitPart.setClipChildren(false);
        LinearLayout splitBox = NativeUi.line(app);
        splitBox.setBackground(NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 13));
        splitBox.setPadding(dp(14), 0, 0, 0);
        summary = NativeUi.text(app, "", 16, NativeUi.INK, NativeUi.SEMIBOLD);
        summary.setFontFeatureSettings("tnum");
        summary.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        splitBox.addView(summary, NativeUi.fill());
        mode = NativeUi.link(app, "");
        mode.setPadding(dp(14), 0, dp(14), 0);
        mode.setOnClickListener(view -> switchMode());
        mode.setMinHeight(dp(44));
        splitBox.addView(mode, NativeUi.size(app, -2, -2));
        splitPart.addView(splitBox, NativeUi.below(app, -1, -2, 6));
        shareRow = new SwipeRow(app);
        splitPart.addView(shareRow, SwipeRow.wide(app, 6));
        content.addView(splitPart, NativeUi.size(app, -1, -2));

        purpose = NativeUi.input(app, "What was it for?", 18);
        purpose.setFilters(new InputFilter[] { new InputFilter.LengthFilter(Ledger.MAX_PURPOSE) });
        purpose.setImeOptions(EditorInfo.IME_ACTION_SEND);
        purpose.setContentDescription("What it was for");
        purpose.setText(draft.purpose);
        purpose.setOnEditorActionListener((view, action, event) -> {
            submit();
            return true;
        });
        watch(purpose, value -> {
            draft.purpose = value;
            changed();
        });
        NativeUi.FieldBox purposeBox = new NativeUi.FieldBox(app, purpose);
        purposeBox.addView(purpose, NativeUi.size(app, -1, 48));
        content.addView(purposeBox, NativeUi.below(app, -1, -2, 14));
        notes = new QuickNotes(app, purpose);
        content.addView(notes, SwipeRow.wide(app, 2));

        rebuildShares();
        sheet = FundshipSheet.show(app, "Lend", content, "Lend", amount, ignored -> submit());
        refresh();
        amount.setSelection(amount.length());
    }

    private int dp(float value) { return NativeUi.dp(app, value); }

    private int first(JSONObject person, String personId) {
        String id = text(person, "id");
        return id.equals(personId) ? 2 : draft.people.contains(id) ? 1 : 0;
    }

    private void addSearch(List<JSONObject> connections) {
        EditText search = NativeUi.input(app, "Find", 16);
        search.setContentDescription("Find someone");
        TextView nobody = NativeUi.meta(app, "Nobody by that name.");
        nobody.setVisibility(View.GONE);
        watch(search, value -> {
            String wanted = value.trim().toLowerCase(Locale.ROOT);
            boolean any = false;
            for (JSONObject person : connections) {
                String id = text(person, "id");
                boolean show = draft.people.contains(id) || text(person, "name").toLowerCase(Locale.ROOT).contains(wanted);
                chips.get(id).setVisibility(show ? View.VISIBLE : View.GONE);
                any |= show;
            }
            nobody.setVisibility(any ? View.GONE : View.VISIBLE);
        });
        NativeUi.FieldBox box = new NativeUi.FieldBox(app, search);
        box.addView(search, NativeUi.size(app, -1, 44));
        peopleRow.line.addView(box, NativeUi.size(app, 104, -2));
        peopleRow.line.addView(nobody);
    }

    private void pick(String id) {
        if (busy) return;
        NativeUi.animateChanges(content);
        if (id.equals(me)) draft.withMe = !draft.withMe;
        else if (!draft.split) {
            draft.people.clear();
            draft.people.add(id);
        } else if (!draft.people.remove(id)) draft.people.add(id);
        rebuildShares();
        changed();
        SwipeRow.reveal(chips.get(id));
    }

    private void setSplit(boolean on) {
        NativeUi.animateChanges(content);
        peopleRow.smoothScrollTo(0, 0);
        draft.split = on;
        if (!on) {
            draft.withMe = true;
            draft.custom = null;
            if (draft.people.size() > 1) draft.people.subList(1, draft.people.size()).clear();
        }
        rebuildShares();
        changed();
    }

    private void switchMode() {
        NativeUi.animateChanges(content);
        if (draft.custom != null) draft.custom = null;
        else {
            Map<String, Long> even = shares();
            draft.custom = new HashMap<>();
            for (String id : draft.people) draft.custom.put(id, even.getOrDefault(id, 0L) == 0 ? "" : String.valueOf(even.get(id)));
        }
        rebuildShares();
        changed();
    }

    private boolean includesMe() {
        return draft.split && draft.withMe && !draft.people.isEmpty();
    }

    private List<String> participants() {
        List<String> ids = new ArrayList<>();
        if (includesMe()) ids.add(me);
        ids.addAll(draft.people);
        return ids;
    }

    private boolean isSplit() { return participants().size() > 1; }
    private boolean isCustom() { return isSplit() && draft.custom != null; }
    private long total() { return number(draft.amount); }

    private long typed() {
        long sum = 0;
        for (String id : draft.people) sum += number(draft.custom.get(id));
        return sum;
    }

    private Map<String, Long> shares() {
        if (!isCustom()) return Ledger.equalShares(total(), participants(), me);
        Map<String, Long> shares = new LinkedHashMap<>();
        if (includesMe()) shares.put(me, total() - typed());
        for (String id : draft.people) shares.put(id, number(draft.custom.get(id)));
        return shares;
    }

    private long owed() {
        long sum = 0;
        Map<String, Long> shares = shares();
        for (String id : draft.people) sum += shares.getOrDefault(id, 0L);
        return sum;
    }

    private String problem() {
        if (total() == 0) return "Enter how much.";
        if (draft.people.isEmpty()) return "Choose who it was for.";
        if (draft.purpose.trim().isEmpty()) return "Say what it was for.";
        if (!isCustom()) return total() < participants().size() ? "That’s less than " + Format.money(1) + " each." : "";
        for (String id : draft.people) if (number(draft.custom.get(id)) == 0) return "Give everyone an amount.";
        long left = total() - typed();
        if (includesMe()) return left < 1 ? "Those add up to more than " + Format.money(total()) + "." : "";
        if (left == 0) return "";
        return left > 0 ? Format.money(left) + " still to share out." : Format.money(left) + " too much.";
    }

    private void changed() {
        if (quick) unsentQuick = draft;
        else unsent = draft;
        draft.requestId = "";
        if (sheet != null) sheet.setProblem("");
        refresh();
    }

    private void refresh() {
        for (Map.Entry<String, TextView> entry : chips.entrySet()) {
            boolean you = entry.getKey().equals(me);
            boolean on = you ? draft.withMe : draft.people.contains(entry.getKey());
            TextView chip = entry.getValue();
            if (you) chip.setVisibility(draft.split ? View.VISIBLE : View.GONE);
            if (chip.isSelected() == on && chip.getTag() != null) continue;
            chip.setTag(Boolean.TRUE);
            chip.setSelected(on);
            chip.setTypeface(NativeUi.font(app, NativeUi.MEDIUM));
            chip.setTextColor(on ? Color.WHITE : NativeUi.INK);
            chip.setBackground(NativeUi.ripple(app, NativeUi.outlined(app, on ? NativeUi.THEME : NativeUi.PAPER, on ? NativeUi.THEME : NativeUi.RULE, 13), 13));
        }
        notes.mark();
        split.setChecked(draft.split);
        splitPart.setVisibility(isSplit() ? View.VISIBLE : View.GONE);
        mode.setText(isCustom() ? "Split evenly" : "Set different amounts");
        if (isSplit()) {
            boolean tooMuch = isCustom() && total() < typed();
            summary.setText(isCustom() ? customSummary(total() - typed()) : evenSummary());
            summary.setTextColor(tooMuch ? NativeUi.OWE : NativeUi.INK);
        }
        boolean ready = problem().isEmpty();
        if (sheet != null) sheet.setReady(ready, ready ? "Lend " + Format.money(owed()) : "Lend");
    }

    private String customSummary(long left) {
        if (includesMe()) return "You: " + (left < 0 ? "−" : "") + Format.money(left);
        return left == 0 ? "All shared out" : Format.money(left) + (left > 0 ? " still to share out" : " too much");
    }

    /** What each one owes, and who keeps the leftover rupees when there are any. */
    private String evenSummary() {
        if (total() == 0) return "The same for everyone";
        Map<String, Long> shares = shares();
        long each = Collections.min(shares.values());
        for (Map.Entry<String, Long> share : shares.entrySet()) {
            if (share.getValue() > each) return Format.money(each) + " each, " + (share.getKey().equals(me) ? "you" : names.get(share.getKey())) + " " + Format.money(share.getValue());
        }
        return Format.money(each) + " each";
    }

    /** Only when people or the way of splitting change, so a share keeps its cursor while you type. */
    private void rebuildShares() {
        shareRow.line.removeAllViews();
        shareRow.setVisibility(isCustom() ? View.VISIBLE : View.GONE);
        if (!isCustom()) return;
        for (String id : draft.people) {
            LinearLayout.LayoutParams place = NativeUi.size(app, 152, -2);
            place.weight = 1; // Together they fill the line when there are only a few.
            shareRow.line.addView(shareField(id, names.get(id)), place);
        }
    }

    private View shareField(String id, String name) {
        EditText field = numberField("0", NativeUi.SEMIBOLD);
        field.setTextSize(16.5f);
        field.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        field.setContentDescription(name + "’s share");
        field.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        String value = draft.custom.get(id);
        field.setText(number(value) == 0 ? "" : Format.grouped(number(value)));
        group(field, next -> {
            draft.custom.put(id, next);
            changed();
        });
        NativeUi.FieldBox box = new NativeUi.FieldBox(app, field);
        TextView who = NativeUi.text(app, name, 16, NativeUi.INK, NativeUi.MEDIUM);
        who.setSingleLine(true);
        who.setEllipsize(TextUtils.TruncateAt.END);
        who.setMaxWidth(dp(66));
        box.addView(who);
        TextView currency = NativeUi.text(app, "रु", 16.5f, NativeUi.SOFT, NativeUi.MEDIUM);
        currency.setPadding(dp(6), 0, dp(4), 0);
        box.addView(currency);
        box.addView(field, new LinearLayout.LayoutParams(0, dp(44), 1));
        return box;
    }

    private void submit() {
        if (busy) return;
        notes.done();
        String problem = problem();
        if (!problem.isEmpty()) {
            sheet.setProblem(problem);
            return;
        }
        if (draft.requestId.isEmpty()) draft.requestId = UUID.randomUUID().toString();
        List<String> who = new ArrayList<>();
        for (String id : draft.people) who.add(names.get(id));
        String to = Format.listNames(who);
        String what = draft.purpose.trim();
        boolean split = isSplit();
        String path = split ? "/payments/split" : "/payments/lend";
        JSONObject body = new JSONObject();
        try {
            body.put("clientRequestId", draft.requestId);
            body.put("purpose", what);
            if (split) {
                JSONArray participants = new JSONArray();
                for (Map.Entry<String, Long> share : shares().entrySet()) {
                    participants.put(new JSONObject().put("userId", share.getKey()).put("amount", share.getValue()));
                }
                body.put("totalAmount", total()).put("mode", isCustom() ? "manual" : "equal").put("participants", participants);
            } else {
                body.put("borrowerId", draft.people.get(0)).put("amount", total());
            }
        } catch (JSONException impossible) {
            return;
        }
        long owed = owed();
        if (!app.isOnline()) {
            keepForLater(split, path, body, to, owed, what);
            return;
        }
        setBusy(true);
        app.api().post(path, body, new FundsApi.Callback() {
            @Override public void success(JSONObject snapshot) {
                if (app.isDestroyed()) return;
                app.accept(snapshot);
                finish("Sent. " + to + " will confirm it.");
            }

            @Override public void error(String message) {}

            @Override public void error(String message, int status, boolean networkFailure) {
                if (app.isDestroyed()) return;
                setBusy(false);
                if (networkFailure) keepForLater(split, path, body, to, owed, what);
                else if (status == 401) {
                    sheet.dismiss();
                    app.sessionEnded();
                } else sheet.setProblem(message); // Everything stays filled in.
            }
        });
    }

    private void keepForLater(boolean split, String path, JSONObject body, String to, long owed, String what) {
        if (!app.queue().enqueue(me, split ? "split" : "lend", path, body, to, owed, what)) {
            sheet.setProblem("This phone couldn’t save it. Try again once you’re online.");
            return;
        }
        app.dataChanged();
        finish("Saved. It goes out when you’re back online.");
    }

    private void finish(String message) {
        if (quick) unsentQuick = new Draft();
        else unsent = new Draft();
        sheet.dismiss();
        app.note(message);
    }

    private void setBusy(boolean value) {
        busy = value;
        sheet.setBusy(value, "Sending…", "Lend " + Format.money(owed()));
        amount.setEnabled(!value);
        purpose.setEnabled(!value);
        split.setEnabled(!value);
    }

    private EditText numberField(String hint, int font) {
        EditText field = NativeUi.input(app, hint, 78);
        field.setTypeface(NativeUi.font(app, font));
        field.setLineSpacing(0, 1);
        field.setFontFeatureSettings("tnum");
        field.setInputType(InputType.TYPE_CLASS_NUMBER);
        // Commas are added while typing, so they have to be accepted too.
        field.setKeyListener(new GroupedDigits());
        return field;
    }

    private static long number(String digits) { return digits == null || digits.isEmpty() ? 0 : Long.parseLong(digits); }

    private static String digits(CharSequence value) {
        String digits = value.toString().replaceAll("\\D", "").replaceFirst("^0+", "");
        int longest = String.valueOf(Ledger.MAX_AMOUNT).length();
        return digits.length() > longest ? digits.substring(0, longest) : digits;
    }

    /** Groups the digits while you type and keeps the cursor after the same digit. */
    private static void group(EditText field, Consumer<String> onDigits) {
        field.addTextChangedListener(new TextWatcher() {
            private boolean editing;
            private String last = digits(field.getText());

            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable text) {
                if (editing) return;
                String digits = digits(text);
                String shown = digits.isEmpty() ? "" : Format.grouped(Long.parseLong(digits));
                if (!shown.contentEquals(text)) {
                    int digitsAfterCursor = text.subSequence(Math.max(0, field.getSelectionEnd()), text.length()).toString().replaceAll("\\D", "").length();
                    editing = true;
                    text.replace(0, text.length(), shown);
                    int cursor = shown.length();
                    for (int left = digitsAfterCursor; cursor > 0 && left > 0; cursor--) if (shown.charAt(cursor - 1) != ',') left--;
                    field.setSelection(cursor);
                    editing = false;
                }
                if (digits.equals(last)) return;
                last = digits;
                onDigits.accept(digits);
            }
        });
    }

    private static void watch(EditText field, Consumer<String> onText) {
        field.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable text) { onText.accept(text.toString()); }
        });
    }

    private static final class GroupedDigits extends NumberKeyListener {
        private static final char[] ACCEPTED = "0123456789,".toCharArray();
        @NonNull @Override protected char[] getAcceptedChars() { return ACCEPTED; }
        @Override public int getInputType() { return InputType.TYPE_CLASS_NUMBER; }
    }
}
