package com.sajilo.split;

import static com.sajilo.split.Ledger.text;

import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

/** One field to connect with someone, and who has not answered yet. */
final class AddPerson extends LinearLayout {
    private final MainActivity app;
    private final EditText field;
    private final TextView add;
    private final LinearLayout waiting;

    AddPerson(MainActivity app) {
        super(app);
        this.app = app;
        setOrientation(VERTICAL);
        field = NativeUi.input(app, "Their Fundship ID", 17);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImeOptions(EditorInfo.IME_ACTION_SEND);
        field.setOnEditorActionListener((view, action, event) -> {
            submit();
            return true;
        });
        LinearLayout line = NativeUi.line(app);
        NativeUi.FieldBox box = new NativeUi.FieldBox(app, field);
        box.addView(field, new LayoutParams(0, NativeUi.dp(app, 48), 1));
        line.addView(box, NativeUi.fill());
        add = NativeUi.smallButton(app, "Add");
        add.setOnClickListener(view -> submit());
        LayoutParams beside = NativeUi.size(app, -2, 50);
        beside.leftMargin = NativeUi.dp(app, 10);
        line.addView(add, beside);
        addView(line, NativeUi.size(app, -1, -2));
        waiting = NativeUi.column(app);
        addView(waiting, NativeUi.below(app, -1, -2, 6));
        render();
    }

    void render() {
        waiting.removeAllViews();
        for (JSONObject request : Ledger.connectionRequests(app.data(), true)) {
            String name = text(request.optJSONObject("person"), "name");
            waiting.addView(NativeUi.meta(app, "Waiting for " + name + " to accept"), NativeUi.below(app, -1, -2, 6));
        }
        waiting.setVisibility(waiting.getChildCount() == 0 ? View.GONE : View.VISIBLE);
    }

    private void submit() {
        String id = field.getText().toString().trim();
        if (id.isEmpty() || !add.isEnabled()) return;
        JSONObject body = new JSONObject();
        try { body.put("credentialId", id); }
        catch (JSONException ignored) { return; }
        NativeUi.busy(add, true, "Add");
        app.run("POST", "/connections/request", body, "Sent. They’ll appear here once they accept.", ok -> {
            NativeUi.busy(add, false, "Add");
            if (ok) field.setText("");
        });
    }
}
