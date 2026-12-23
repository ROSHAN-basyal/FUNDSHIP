package com.sajilo.split;

import android.animation.ValueAnimator;
import android.content.Context;
import android.util.TypedValue;

import androidx.appcompat.widget.AppCompatTextView;
import androidx.core.widget.TextViewCompat;

/** A balance. Rolls to a new amount instead of jumping, and shrinks when it would not fit its box. */
final class AmountText extends AppCompatTextView {
    static final float HEIGHT = 32;
    private static final int SIZE = 23;

    private long amount;
    private long shown;
    private ValueAnimator motion;

    AmountText(Context context) {
        super(context);
        NativeUi.style(this, SIZE, NativeUi.SOFT, NativeUi.SEMIBOLD);
        setFontFeatureSettings("tnum");
        setMaxLines(1);
        TextViewCompat.setAutoSizeTextTypeUniformWithConfiguration(this, 13, SIZE, 1, TypedValue.COMPLEX_UNIT_DIP);
        render(0);
    }

    void setAmount(long next) {
        if (motion != null) motion.cancel();
        amount = next;
        setContentDescription(Format.money(next));
        if (shown == next || !isShown()) {
            render(next);
            return;
        }
        long from = shown;
        motion = ValueAnimator.ofFloat(0, 1);
        motion.setDuration(620);
        motion.setInterpolator(NativeUi.SPRING);
        motion.addUpdateListener(animation -> {
            float progress = (float) animation.getAnimatedValue();
            render(progress >= 1 ? amount : from + Math.round((amount - from) * (double) progress));
        });
        motion.start();
    }

    private void render(long value) {
        shown = value;
        setText(Format.money(value));
    }
}
