package com.sajilo.split;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.view.Gravity;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Checkable;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.graphics.ColorUtils;

import java.util.function.Consumer;

/** A labelled switch. The whole row is the control, for fingers and for TalkBack. */
final class Toggle extends LinearLayout implements Checkable {
    private final Knob knob;
    private boolean checked;
    private Consumer<Boolean> onChange = value -> {};

    Toggle(Context context, String label) {
        super(context);
        setGravity(Gravity.CENTER_VERTICAL);
        setMinimumHeight(NativeUi.dp(context, 56));
        setPadding(NativeUi.dp(context, 14), 0, NativeUi.dp(context, 14), 0);
        addView(NativeUi.text(context, label, 16.5f, NativeUi.INK, NativeUi.MEDIUM), NativeUi.fill());
        knob = new Knob(context);
        addView(knob, NativeUi.size(context, 50, 30));
        setContentDescription(label);
        setFocusable(true);
        setOnClickListener(view -> {
            toggle();
            onChange.accept(checked);
        });
    }

    /** Without the padding of a row, to sit at the end of a line. */
    static Toggle small(Context context, String label, String description) {
        Toggle toggle = new Toggle(context, label);
        toggle.setMinimumHeight(0);
        toggle.setPadding(NativeUi.dp(context, 14), 0, 0, 0);
        TextView words = (TextView) toggle.getChildAt(0);
        words.setTextSize(15);
        LayoutParams beside = NativeUi.size(context, -2, -2);
        beside.rightMargin = NativeUi.dp(context, 9);
        words.setLayoutParams(beside);
        toggle.setContentDescription(description);
        return toggle;
    }

    void onChange(Consumer<Boolean> action) { onChange = action; }

    @Override public boolean isChecked() { return checked; }
    @Override public void toggle() { setChecked(!checked); }
    @Override public void setChecked(boolean value) {
        if (checked == value) return;
        checked = value;
        knob.moveTo(value ? 1 : 0);
    }

    @Override public CharSequence getAccessibilityClassName() { return Switch.class.getName(); }
    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setCheckable(true);
        info.setChecked(checked);
    }

    private static final class Knob extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float position;
        private float held;
        private ValueAnimator motion;
        private ValueAnimator hold;

        Knob(Context context) { super(context); }

        void moveTo(float target) {
            if (motion != null) motion.cancel();
            if (!isLaidOut()) {
                position = target;
                invalidate();
                return;
            }
            motion = ValueAnimator.ofFloat(position, target);
            motion.setDuration(240);
            motion.setInterpolator(NativeUi.SPRING);
            motion.addUpdateListener(animation -> {
                position = (float) animation.getAnimatedValue();
                invalidate();
            });
            motion.start();
        }

        /** The row passes its own pressed state on to this. */
        @Override public void setPressed(boolean pressed) {
            if (pressed == isPressed()) return;
            super.setPressed(pressed);
            if (hold != null) hold.cancel();
            hold = ValueAnimator.ofFloat(held, pressed ? 1 : 0);
            hold.setDuration(220);
            hold.setInterpolator(NativeUi.SPRING);
            hold.addUpdateListener(animation -> {
                held = (float) animation.getAnimatedValue();
                invalidate();
            });
            hold.start();
        }

        @Override protected void onDraw(@NonNull Canvas canvas) {
            float radius = getHeight() / 2f;
            float along = getLayoutDirection() == LAYOUT_DIRECTION_RTL ? 1 - position : position;
            paint.setColor(ColorUtils.blendARGB(0xFFD2D3D0, NativeUi.THEME, position));
            canvas.drawRoundRect(0, 0, getWidth(), getHeight(), radius, radius, paint);
            // Stretches like a drop while it is held and on its way across.
            float gap = NativeUi.dp(getContext(), 3);
            float size = getHeight() - 2 * gap;
            float stretch = NativeUi.dp(getContext(), 6) * Math.max(held, (float) Math.sin(Math.PI * position));
            float left = gap + along * (getWidth() - 2 * gap - size - stretch);
            paint.setColor(Color.WHITE);
            paint.setShadowLayer(NativeUi.dp(getContext(), 2), 0, NativeUi.dp(getContext(), 1), 0x2E10201C);
            canvas.drawRoundRect(left, gap, left + size + stretch, gap + size, size / 2, size / 2, paint);
            paint.clearShadowLayer();
        }
    }
}
