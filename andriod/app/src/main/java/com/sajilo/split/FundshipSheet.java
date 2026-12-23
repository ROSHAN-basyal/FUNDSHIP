package com.sajilo.split;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.util.ArrayList;
import java.util.List;

/**
 * The bottom sheet used for everything that is not a page. It is as tall as its
 * content, moves together with the keyboard, and closes with Back, the close
 * button, a tap outside, or by dragging its title down.
 */
final class FundshipSheet {
    interface Action { void run(FundshipSheet sheet); }

    /** Light, because the page behind also goes soft. */
    private static final int SCRIM = 0x471F2624;
    private static final List<FundshipSheet> OPEN = new ArrayList<>();

    private final Context context;
    private final SheetDialog dialog;
    private final FrameLayout root;
    private final LinearLayout panel;
    private final ImageView close;
    private TextView primary;
    private TextView problem;
    private boolean cancelable = true;
    private Runnable onDismiss;

    /** How far the panel is pushed down by opening or dragging, and by the keyboard's own animation. */
    private float slide;
    private float openness;
    private float keyboardShift;
    private ValueAnimator motion;

    /** True while a sheet covers the page, and with it anything shown on the page. */
    static boolean isShowing() { return !OPEN.isEmpty(); }

    /** Clears the way for something more important, or for the end of the activity. */
    static void dismissAll(Activity activity) {
        for (FundshipSheet sheet : new ArrayList<>(OPEN)) if (sheet.cancelable || activity.isFinishing() || activity.isDestroyed()) sheet.dismiss();
    }

    static FundshipSheet show(Context context, String title, View content) {
        return show(context, title, content, null, null, null);
    }

    /** @param focus the field to start typing in, or null to leave the keyboard closed */
    static FundshipSheet show(Context context, String title, View content, String primaryLabel, View focus, Action action) {
        return new FundshipSheet(context, title, content, primaryLabel, focus, action);
    }

    private FundshipSheet(Context context, String title, View content, String primaryLabel, View focus, Action action) {
        this.context = context;
        dialog = new SheetDialog(context);
        root = new FrameLayout(context);
        panel = NativeUi.column(context);
        close = NativeUi.iconButton(context, R.drawable.ic_close, "Close");

        GradientDrawable paper = new GradientDrawable();
        paper.setColor(NativeUi.PAPER);
        float radius = dp(24);
        paper.setCornerRadii(new float[] { radius, radius, radius, radius, 0, 0, 0, 0 });
        panel.setBackground(paper);
        panel.setClickable(true);

        LinearLayout header = NativeUi.line(context);
        header.setPadding(dp(20), 0, dp(10), 0);
        header.addView(NativeUi.heading(context, title, 20), NativeUi.fill());
        header.addView(close, NativeUi.size(context, 48, 48));
        header.setMinimumHeight(dp(56));
        close.setOnClickListener(view -> dismiss());
        dragToClose(header);
        panel.addView(header, NativeUi.size(context, -1, -2));

        ScrollView scroll = new ScrollView(context);
        scroll.setClipToPadding(false);
        scroll.setClipChildren(false);
        scroll.setPadding(dp(20), 0, dp(20), dp(primaryLabel == null ? 24 : 8));
        scroll.setVerticalScrollBarEnabled(false);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        // Shrinks when the sheet would be taller than the screen, and then scrolls.
        panel.addView(scroll, new LinearLayout.LayoutParams(-1, -2, 1));

        if (primaryLabel != null) {
            LinearLayout footer = NativeUi.column(context);
            footer.setPadding(dp(20), dp(8), dp(20), dp(12));
            problem = NativeUi.text(context, "", 15.5f, NativeUi.OWE, NativeUi.MEDIUM);
            problem.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE);
            problem.setPadding(0, 0, 0, dp(6));
            problem.setVisibility(View.GONE);
            footer.addView(problem, NativeUi.size(context, -1, -2));
            primary = NativeUi.button(context, primaryLabel);
            primary.setOnClickListener(view -> action.run(this));
            footer.addView(primary, NativeUi.size(context, -1, -2));
            panel.addView(footer, NativeUi.size(context, -1, -2));
        }

        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        root.addView(panel, place);
        root.setOnClickListener(view -> { if (cancelable) dismiss(); });
        ViewCompat.setAccessibilityPaneTitle(panel, title);
        followInsets(place);

        dialog.setContentView(root);
        Window window = dialog.getWindow();
        if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, false);
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, root);
            bars.setAppearanceLightStatusBars(true);
            bars.setAppearanceLightNavigationBars(true);
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE | (focus == null
                ? WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
                : WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE));
        }
        if (focus != null) focus.requestFocus();
        dialog.setOnDismissListener(ignored -> {
            if (onDismiss != null) onDismiss.run();
        });
        OPEN.add(this);
        dialog.show();

        // Start just below the screen; the first layout tells how far that is.
        panel.setVisibility(View.INVISIBLE);
        panel.post(() -> {
            slide = panel.getHeight();
            place();
            panel.setVisibility(View.VISIBLE);
            moveTo(0, 420, null);
        });
    }

    void dismiss() { dialog.dismiss(); }

    void setCancelable(boolean value) {
        cancelable = value;
        dialog.setCancelable(value);
        close.setVisibility(value ? View.VISIBLE : View.GONE);
    }

    void setOnDismiss(Runnable action) { onDismiss = action; }

    void setBusy(boolean busy, String busyLabel, String normalLabel) {
        if (primary != null) NativeUi.busy(primary, busy, busy ? busyLabel : normalLabel);
    }

    /** Shows the button as not ready yet. It stays tappable, so it can say what is missing. */
    void setReady(boolean ready, String label) {
        if (primary == null || !primary.isEnabled()) return;
        primary.setText(label);
        primary.setTextColor(ready ? Color.WHITE : NativeUi.SOFT);
        primary.setBackground(NativeUi.ripple(context, ready ? NativeUi.THEME : NativeUi.WASH, 13));
    }

    /** Says right above the button what is wrong. Empty takes it away. */
    void setProblem(String message) {
        problem.setText(message);
        problem.setVisibility(message.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private int dp(float value) { return NativeUi.dp(context, value); }

    private void place() {
        panel.setTranslationY(slide + keyboardShift);
        openness = panel.getHeight() == 0 ? 0 : 1 - Math.min(1, Math.max(0, slide / panel.getHeight()));
        softenPage();
        root.setBackgroundColor(Color.argb(Math.round(Color.alpha(SCRIM) * openness), Color.red(SCRIM), Color.green(SCRIM), Color.blue(SCRIM)));
    }

    private void softenPage() {
        float most = openness;
        for (FundshipSheet sheet : OPEN) if (sheet.context == context) most = Math.max(most, sheet.openness);
        Glass.soften(context, most);
    }

    private void moveTo(float target, long duration, Runnable finished) {
        if (motion != null) motion.cancel();
        motion = ValueAnimator.ofFloat(slide, target);
        motion.setDuration(duration);
        motion.setInterpolator(target == 0 ? NativeUi.SPRING : NativeUi.LEAVE);
        motion.addUpdateListener(animation -> {
            slide = (float) animation.getAnimatedValue();
            place();
        });
        if (finished != null) motion.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) { finished.run(); }
        });
        motion.start();
    }

    private void followInsets(FrameLayout.LayoutParams place) {
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            place.topMargin = bars.top + dp(12);
            place.width = context.getResources().getDisplayMetrics().widthPixels > dp(560) ? dp(560) : -1;
            panel.setPadding(0, 0, 0, Math.max(0, bars.bottom - keyboard));
            root.setPadding(bars.left, 0, bars.right, keyboard);
            panel.setLayoutParams(place);
            return WindowInsetsCompat.CONSUMED;
        });
        // The layout jumps to its final place at once; this walks the panel there with the keyboard.
        ViewCompat.setWindowInsetsAnimationCallback(root, new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_STOP) {
            @NonNull @Override public WindowInsetsCompat onProgress(@NonNull WindowInsetsCompat insets, @NonNull List<WindowInsetsAnimationCompat> running) {
                WindowInsetsCompat target = ViewCompat.getRootWindowInsets(root);
                if (target != null) {
                    keyboardShift = floor(target) - floor(insets);
                    place();
                }
                return insets;
            }

            @Override public void onEnd(@NonNull WindowInsetsAnimationCompat animation) {
                keyboardShift = 0;
                place();
            }

            private int floor(WindowInsetsCompat insets) {
                return Math.max(insets.getInsets(WindowInsetsCompat.Type.ime()).bottom, insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom);
            }
        });
    }

    @SuppressLint("ClickableViewAccessibility") // Dragging is an extra; the close button does the same.
    private void dragToClose(View handle) {
        float[] startY = { 0 };
        VelocityTracker[] speed = { null };
        handle.setOnTouchListener((view, event) -> {
            if (!cancelable) return false;
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    if (motion != null) motion.cancel();
                    startY[0] = event.getRawY() - slide;
                    speed[0] = VelocityTracker.obtain();
                    return true;
                case MotionEvent.ACTION_MOVE:
                    slide = Math.max(0, event.getRawY() - startY[0]);
                    // The view moves under the finger, so speed is measured on the screen.
                    MotionEvent onScreen = MotionEvent.obtain(event);
                    onScreen.setLocation(event.getRawX(), event.getRawY());
                    if (speed[0] != null) speed[0].addMovement(onScreen);
                    onScreen.recycle();
                    place();
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    float velocity = 0;
                    if (speed[0] != null) {
                        speed[0].computeCurrentVelocity(1000);
                        velocity = speed[0].getYVelocity();
                        speed[0].recycle();
                        speed[0] = null;
                    }
                    if (slide > panel.getHeight() / 3f || (slide > dp(24) && velocity > dp(700))) dismiss();
                    else moveTo(0, 260, null);
                    return true;
                default:
                    return false;
            }
        });
    }

    /** Slides out before it closes, whoever asked for it: Back, a tap outside, or code. */
    private final class SheetDialog extends Dialog {
        private boolean leaving;

        SheetDialog(Context context) { super(context, R.style.FundshipSheet); }

        @Override protected void onStop() {
            super.onStop();
            openness = 0;
            softenPage();
        }

        @Override public void dismiss() {
            boolean gone = FundshipSheet.this.context instanceof Activity
                && (((Activity) FundshipSheet.this.context).isFinishing() || ((Activity) FundshipSheet.this.context).isDestroyed());
            if (leaving && !gone) return;
            // Right away, because Android reports a closed dialog only later.
            OPEN.remove(FundshipSheet.this);
            if (gone || !isShowing() || panel.getHeight() == 0) {
                super.dismiss();
                return;
            }
            leaving = true;
            Window window = getWindow();
            if (window != null) {
                window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
                WindowCompat.getInsetsController(window, root).hide(WindowInsetsCompat.Type.ime());
            }
            moveTo(panel.getHeight() + root.getPaddingBottom(), 220, () -> { if (isShowing()) super.dismiss(); });
        }
    }
}
