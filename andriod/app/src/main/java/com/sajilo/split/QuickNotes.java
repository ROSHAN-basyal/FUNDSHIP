package com.sajilo.split;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;

/** Your own notes for "What was it for?": one tap fills the field, Edit changes them. */
final class QuickNotes extends LinearLayout {
    private static final List<String> SUGGESTED = Arrays.asList("Dinner", "Cab", "Tea", "Groceries");
    private static final int COUNT = 4;
    private static final int LENGTH = 24;

    private final MainActivity app;
    private final EditText target;
    private final SwipeRow row;
    private final TextView edit;
    private final List<EditText> fields = new ArrayList<>();
    private final List<TextView> chips = new ArrayList<>();

    QuickNotes(MainActivity app, EditText target) {
        super(app);
        this.app = app;
        this.target = target;
        setGravity(Gravity.CENTER_VERTICAL);
        row = new SwipeRow(app);
        row.line.setMinimumHeight(NativeUi.dp(app, 48));
        addView(row, NativeUi.fill());
        edit = NativeUi.link(app, "");
        edit.setPadding(NativeUi.dp(app, 14), 0, NativeUi.dp(app, 14), 0);
        LayoutParams beside = NativeUi.size(app, -2, -2);
        beside.rightMargin = NativeUi.dp(app, 6);
        addView(edit, beside);
        edit.setOnClickListener(view -> {
            if (fields.isEmpty()) showFields();
            else done();
        });
        showNotes(saved(app));
    }

    private static List<String> saved(MainActivity app) {
        JSONObject user = app.data().optJSONObject("user");
        JSONArray notes = user == null ? null : user.optJSONArray("quickNotes");
        if (notes == null) {
            String kept = onThisPhone(app).getString(Ledger.userId(app.data()), "");
            try { notes = kept.isEmpty() ? null : new JSONArray(kept); }
            catch (JSONException ignored) { /* The suggestions are shown instead. */ }
        }
        if (notes == null) return SUGGESTED;
        List<String> result = new ArrayList<>();
        for (int index = 0; index < notes.length(); index++) result.add(notes.optString(index));
        return result;
    }

    /** With your account, or on this phone while the server is too old to keep them. */
    private void save(List<String> notes) {
        JSONArray list = new JSONArray(notes);
        JSONObject user = app.data().optJSONObject("user");
        if (user == null || !user.has("quickNotes")) {
            onThisPhone(app).edit().putString(Ledger.userId(app.data()), list.toString()).apply();
            return;
        }
        JSONObject body = new JSONObject();
        try { body.put("quickNotes", list); }
        catch (JSONException ignored) { return; }
        // Shown right away. If saving fails, the old ones come back.
        app.run("POST", "/profile", body, "", ok -> { if (!ok && fields.isEmpty()) showNotes(saved(app)); });
    }

    private static SharedPreferences onThisPhone(Context context) {
        return context.getSharedPreferences("fundship_quick_notes", Context.MODE_PRIVATE);
    }

    /** Fills in the note that matches what is typed. */
    void mark() {
        String typed = target.getText().toString().trim();
        for (TextView chip : chips) {
            boolean on = typed.contentEquals(chip.getText());
            chip.setSelected(on);
            NativeUi.pill(chip, on);
        }
    }

    private void showNotes(List<String> notes) {
        row.line.removeAllViews();
        row.scrollTo(0, 0);
        fields.clear();
        chips.clear();
        edit.setText("Edit");
        edit.setContentDescription("Edit quick notes");
        if (notes.isEmpty()) row.line.addView(NativeUi.meta(app, "Quick notes"));
        for (String note : notes) {
            TextView chip = NativeUi.link(app, note);
            chip.setMaxLines(1);
            chip.setOnClickListener(view -> {
                target.setText(chip.isSelected() ? "" : note);
                target.setSelection(target.length());
                SwipeRow.reveal(chip);
            });
            chips.add(chip);
            row.line.addView(chip);
        }
        mark();
    }

    private void showFields() {
        List<String> notes = saved(app);
        row.line.removeAllViews();
        row.scrollTo(0, 0);
        chips.clear();
        edit.setText("Done");
        edit.setContentDescription("Save quick notes");
        for (int index = 0; index < COUNT; index++) {
            EditText field = NativeUi.input(app, "Note " + (index + 1), 16);
            field.setFilters(new InputFilter[] { new InputFilter.LengthFilter(LENGTH) });
            field.setContentDescription("Quick note " + (index + 1));
            field.setText(index < notes.size() ? notes.get(index) : "");
            boolean last = index == COUNT - 1;
            field.setImeOptions(last ? EditorInfo.IME_ACTION_DONE : EditorInfo.IME_ACTION_NEXT);
            if (last) field.setOnEditorActionListener((view, action, event) -> {
                done();
                return true;
            });
            else {
                int next = index + 1;
                field.setOnEditorActionListener((view, action, event) -> fields.get(next).requestFocus());
            }
            fields.add(field);
            NativeUi.FieldBox box = new NativeUi.FieldBox(app, field);
            box.addView(field, NativeUi.size(app, -1, 40));
            row.line.addView(box, NativeUi.size(app, 116, -2));
        }
        fields.get(0).requestFocus();
        fields.get(0).setSelection(fields.get(0).length());
    }

    /** Keeps what was typed, if anything is being edited. */
    void done() {
        if (fields.isEmpty()) return;
        LinkedHashSet<String> typed = new LinkedHashSet<>();
        for (EditText field : fields) {
            String note = field.getText().toString().trim();
            if (!note.isEmpty()) typed.add(note);
        }
        List<String> notes = new ArrayList<>(typed);
        // Before the fields go away, so the keyboard stays where it is.
        target.requestFocus();
        boolean changed = !notes.equals(saved(app));
        showNotes(notes);
        if (changed) save(notes);
    }
}
