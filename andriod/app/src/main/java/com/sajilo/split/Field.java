package com.sajilo.split;

import android.content.Context;
import android.os.Build;
import android.text.InputType;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Locale;

/** A labelled field in a box. Passwords get a Show button. */
final class Field extends LinearLayout {
    final EditText field;

    private Field(Context context, String label, boolean secret, String autofill) {
        super(context);
        setOrientation(VERTICAL);
        addView(NativeUi.text(context, label, 15, NativeUi.SOFT, NativeUi.MEDIUM));
        field = NativeUi.input(context, "", 18);
        field.setContentDescription(label);
        field.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        setAutofill(autofill);
        NativeUi.FieldBox line = new NativeUi.FieldBox(context, field);
        line.addView(field, new LayoutParams(0, NativeUi.dp(context, 50), 1));
        addView(line, NativeUi.below(context, -1, -2, 6));
        if (!secret) {
            field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            return;
        }
        reveal(false);
        TextView show = NativeUi.link(context, "Show");
        show.setContentDescription("Show " + label.toLowerCase(Locale.ROOT));
        show.setOnClickListener(view -> {
            boolean hidden = "Show".contentEquals(show.getText());
            reveal(hidden);
            show.setText(hidden ? "Hide" : "Show");
            show.setContentDescription((hidden ? "Hide " : "Show ") + label.toLowerCase(Locale.ROOT));
        });
        LayoutParams params = NativeUi.size(context, -2, 48);
        params.leftMargin = NativeUi.dp(context, 12);
        line.addView(show, params);
    }

    static Field plain(Context context, String label, String autofill) { return new Field(context, label, false, autofill); }
    static Field secret(Context context, String label, String autofill) { return new Field(context, label, true, autofill); }

    String value() { return field.getText().toString(); }

    void onDone(Runnable action) {
        field.setImeOptions(EditorInfo.IME_ACTION_DONE);
        field.setOnEditorActionListener((view, code, event) -> {
            action.run();
            return true;
        });
    }

    private void setAutofill(String hint) {
        if (Build.VERSION.SDK_INT >= 26) field.setAutofillHints(hint);
    }

    private void reveal(boolean visible) {
        int cursor = field.getSelectionEnd();
        field.setInputType(InputType.TYPE_CLASS_TEXT | (visible ? InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_VARIATION_PASSWORD));
        // Changing the input type also changes the typeface.
        field.setTypeface(NativeUi.font(getContext(), NativeUi.MEDIUM));
        if (cursor >= 0) field.setSelection(Math.min(cursor, field.length()));
    }
}
