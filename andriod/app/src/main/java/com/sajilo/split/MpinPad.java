package com.sajilo.split;

import android.animation.ObjectAnimator;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.function.Consumer;

/** Four dots and a keypad. Submits by itself on the fourth digit. */
final class MpinPad extends LinearLayout {
    private final View[] dots = new View[4];
    private final LinearLayout dotRow;
    private final TextView message;
    private final Consumer<String> onComplete;
    private String digits = "";
    private boolean busy;

    MpinPad(Context context, Consumer<String> onComplete) {
        super(context);
        this.onComplete = onComplete;
        setOrientation(VERTICAL);
        setGravity(Gravity.CENTER_HORIZONTAL);
        setFocusable(true);
        setFocusableInTouchMode(true);

        dotRow = NativeUi.line(context);
        dotRow.setGravity(Gravity.CENTER);
        dotRow.setPadding(0, NativeUi.dp(context, 22), 0, NativeUi.dp(context, 10));
        for (int index = 0; index < dots.length; index++) {
            dots[index] = new View(context);
            LayoutParams params = NativeUi.size(context, 15, 15);
            params.setMargins(NativeUi.dp(context, 11), 0, NativeUi.dp(context, 11), 0);
            dotRow.addView(dots[index], params);
        }
        addView(dotRow, NativeUi.size(context, -1, -2));

        message = NativeUi.text(context, "", 16, NativeUi.OWE, NativeUi.MEDIUM);
        message.setGravity(Gravity.CENTER);
        message.setMinHeight(NativeUi.dp(context, 34));
        message.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
        addView(message, NativeUi.size(context, -1, -2));

        String[][] keys = { { "1", "2", "3" }, { "4", "5", "6" }, { "7", "8", "9" }, { "", "0", "<" } };
        for (String[] line : keys) {
            LinearLayout row = NativeUi.line(context);
            for (String key : line) row.addView(key(key), new LayoutParams(0, NativeUi.dp(context, 66), 1));
            addView(row, NativeUi.size(context, -1, -2));
        }
        showDots();
    }

    /** Clears the digits and says why. */
    void fail(String reason) {
        busy = false;
        digits = "";
        message.setText(reason);
        showDots();
        performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        float step = NativeUi.dp(getContext(), 9);
        ObjectAnimator.ofFloat(dotRow, View.TRANSLATION_X, 0, -step, step, -step, step, 0).setDuration(380).start();
    }

    void reset() {
        busy = false;
        digits = "";
        message.setText("");
        showDots();
    }

    void setBusy() {
        busy = true;
        dotRow.setAlpha(.4f);
    }

    /** Works with a hardware keyboard too. */
    @Override public boolean onKeyDown(int code, KeyEvent event) {
        if (code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9) press(String.valueOf(code - KeyEvent.KEYCODE_0));
        else if (code >= KeyEvent.KEYCODE_NUMPAD_0 && code <= KeyEvent.KEYCODE_NUMPAD_9) press(String.valueOf(code - KeyEvent.KEYCODE_NUMPAD_0));
        else if (code == KeyEvent.KEYCODE_DEL) press("<");
        else return super.onKeyDown(code, event);
        return true;
    }

    private View key(String key) {
        if (key.isEmpty()) return new View(getContext());
        View view;
        if (key.equals("<")) {
            ImageView erase = NativeUi.iconButton(getContext(), R.drawable.ic_backspace, "Delete last digit");
            erase.setBackground(NativeUi.ripple(getContext(), Color.TRANSPARENT, 33));
            view = erase;
        } else {
            TextView digit = NativeUi.text(getContext(), key, 31, NativeUi.INK, NativeUi.MEDIUM);
            digit.setGravity(Gravity.CENTER);
            digit.setBackground(NativeUi.ripple(getContext(), Color.TRANSPARENT, 33));
            view = digit;
        }
        view.setOnClickListener(ignored -> {
            view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            press(key);
        });
        return view;
    }

    private void press(String key) {
        if (busy) return;
        if (key.equals("<")) digits = digits.isEmpty() ? "" : digits.substring(0, digits.length() - 1);
        else if (digits.length() < 4) digits += key;
        message.setText("");
        showDots();
        if (digits.length() == 4) onComplete.accept(digits);
    }

    private void showDots() {
        dotRow.setAlpha(1);
        dotRow.setContentDescription(digits.length() + " of 4 digits entered");
        for (int index = 0; index < dots.length; index++) {
            boolean on = index < digits.length();
            GradientDrawable dot = NativeUi.shape(getContext(), on ? NativeUi.THEME : Color.TRANSPARENT, 8);
            if (!on) dot.setStroke(NativeUi.dp(getContext(), 2), NativeUi.FAINT);
            dots[index].setBackground(dot);
            dots[index].animate().scaleX(on ? 1.12f : 1).scaleY(on ? 1.12f : 1).setDuration(180).setInterpolator(NativeUi.SPRING).start();
        }
    }
}
