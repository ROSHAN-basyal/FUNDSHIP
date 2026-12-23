package com.sajilo.split;

import android.animation.TimeInterpolator;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.style.MetricAffectingSpan;
import android.transition.ChangeBounds;
import android.transition.Fade;
import android.transition.TransitionManager;
import android.transition.TransitionSet;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.DrawableRes;
import androidx.annotation.FontRes;
import androidx.annotation.NonNull;
import androidx.appcompat.widget.AppCompatEditText;
import androidx.appcompat.widget.AppCompatImageView;
import androidx.appcompat.widget.AppCompatTextView;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.drawable.RoundedBitmapDrawable;
import androidx.core.graphics.drawable.RoundedBitmapDrawableFactory;
import androidx.core.view.ViewCompat;

import org.json.JSONObject;

/** The shared look: neutral page, bordered panels, one typeface. Colour only speaks about money: green is owed to you, red you owe. */
final class NativeUi {
    static final int BACKGROUND = 0xFFF7F7F5;
    static final int PAPER = 0xFFFFFFFF;
    static final int WASH = 0xFFF0F0EE;
    static final int RULE = 0xFFE4E4E1;
    static final int INK = 0xFF1F2624;
    /** What you press, what is chosen, what is active. Darker than the green of money. */
    static final int THEME = 0xFF14453A;
    static final int SOFT = 0xFF636A67;
    static final int FAINT = 0xFF9A9F9C;
    static final int OWED = 0xFF1F7A64;
    static final int OWED_SOFT = 0xFFECF5F1;
    static final int OWED_RULE = 0xFFD0E4DC;
    static final int OWE = 0xFFB8493C;
    static final int OWE_SOFT = 0xFFFBF1EE;
    static final int OWE_RULE = 0xFFEED8D2;
    static final int AVATAR = 0xFFE8E9E6;

    static final TimeInterpolator SPRING = new PathInterpolator(.2f, .9f, .25f, 1f);
    static final TimeInterpolator LEAVE = new PathInterpolator(.4f, 0f, .8f, .3f);

    static final int REGULAR = R.font.anek_regular;
    static final int MEDIUM = R.font.anek_medium;
    static final int SEMIBOLD = R.font.anek_semibold;

    private NativeUi() {}

    static int dp(Context context, float value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    static Typeface font(Context context, @FontRes int font) {
        Typeface typeface = ResourcesCompat.getFont(context, font);
        return typeface == null ? Typeface.DEFAULT : typeface;
    }

    static <T extends TextView> T style(T view, float sp, int color, @FontRes int font) {
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setTypeface(font(view.getContext(), font));
        view.setIncludeFontPadding(false);
        view.setLineSpacing(0, 1.12f);
        return view;
    }

    static TextView text(Context context, CharSequence value, float sp, int color, @FontRes int font) {
        TextView view = style(new AppCompatTextView(context), sp, color, font);
        view.setText(value);
        return view;
    }

    static TextView meta(Context context, CharSequence value) {
        TextView view = text(context, value, 14.5f, SOFT, REGULAR);
        view.setGravity(Gravity.CENTER_VERTICAL);
        return view;
    }

    static TextView heading(Context context, CharSequence value, float sp) {
        TextView view = text(context, value, sp, INK, SEMIBOLD);
        view.setLetterSpacing(-.015f);
        view.setLineSpacing(0, 1);
        ViewCompat.setAccessibilityHeading(view, true);
        return view;
    }

    /** Puts one part of a sentence in a heavier weight. */
    static CharSequence emphasize(Context context, String sentence, String part) {
        SpannableStringBuilder result = new SpannableStringBuilder(sentence);
        int start = sentence.indexOf(part);
        if (start >= 0) result.setSpan(new FontSpan(font(context, SEMIBOLD)), start, start + part.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return result;
    }

    static GradientDrawable shape(Context context, int color, float radiusDp) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(context, radiusDp));
        return drawable;
    }

    static GradientDrawable outlined(Context context, int color, int border, float radiusDp) {
        GradientDrawable drawable = shape(context, color, radiusDp);
        drawable.setStroke(Math.max(1, dp(context, 1)), border);
        return drawable;
    }

    /** A bordered box that holds what belongs together, with hairlines between its parts. */
    static <T extends LinearLayout> T panel(T view) {
        view.setBackground(outlined(view.getContext(), PAPER, RULE, 18));
        view.setClipToOutline(true);
        return divided(view);
    }

    static <T extends LinearLayout> T divided(T view) {
        GradientDrawable hairline = new GradientDrawable();
        hairline.setColor(RULE);
        hairline.setSize(-1, Math.max(1, dp(view.getContext(), 1)));
        view.setDividerDrawable(hairline);
        view.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        return view;
    }

    static RippleDrawable ripple(Context context, Drawable content, float radiusDp) {
        return new RippleDrawable(ColorStateList.valueOf(0x1410201C), content, shape(context, Color.WHITE, radiusDp));
    }

    static RippleDrawable ripple(Context context, int color, float radiusDp) {
        int pressed = Color.luminance(color) < .2f && Color.alpha(color) > 0 ? 0x40FFFFFF : 0x1410201C;
        return new RippleDrawable(
            ColorStateList.valueOf(pressed),
            Color.alpha(color) == 0 ? null : shape(context, color, radiusDp),
            shape(context, Color.WHITE, radiusDp)
        );
    }

    static LinearLayout column(Context context) {
        LinearLayout view = new LinearLayout(context);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }

    static LinearLayout line(Context context) {
        LinearLayout view = new LinearLayout(context);
        view.setGravity(Gravity.CENTER_VERTICAL);
        return view;
    }

    static LinearLayout.LayoutParams size(Context context, float width, float height) {
        return new LinearLayout.LayoutParams(width < 0 ? (int) width : dp(context, width), height < 0 ? (int) height : dp(context, height));
    }

    static LinearLayout.LayoutParams below(Context context, float width, float height, float top) {
        LinearLayout.LayoutParams params = size(context, width, height);
        params.topMargin = dp(context, top);
        return params;
    }

    static LinearLayout.LayoutParams fill() { return new LinearLayout.LayoutParams(0, -2, 1); }

    /** The one filled button of a screen. */
    static TextView button(Context context, String label) { return filled(context, label, 17, 24, 52); }
    static TextView smallButton(Context context, String label) { return filled(context, label, 16, 18, 44); }

    /** For everything beside the main button. */
    static TextView quietButton(Context context, String label) {
        TextView view = action(context, label, INK, 16, 14, 44);
        view.setBackground(quietBackground(context));
        return view;
    }

    static TextView softButton(Context context, String label, @DrawableRes int icon) {
        TextView view = action(context, label, THEME, 16, 14, 42);
        view.setBackground(ripple(context, outlined(context, PAPER, RULE, 21), 21));
        view.setCompoundDrawablesRelativeWithIntrinsicBounds(icon, 0, 0, 0);
        view.setCompoundDrawablePadding(dp(context, 6));
        return view;
    }

    private static TextView filled(Context context, String label, float sp, float side, float height) {
        TextView view = action(context, label, Color.WHITE, sp, side, height);
        view.setBackground(ripple(context, THEME, 13));
        return view;
    }

    private static TextView action(Context context, String label, int color, float sp, float side, float height) {
        TextView view = style(new ActionText(context), sp, color, SEMIBOLD);
        view.setText(label);
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(context, side), 0, dp(context, side), 0);
        view.setMinHeight(dp(context, height));
        return view;
    }

    private static RippleDrawable quietBackground(Context context) {
        return ripple(context, outlined(context, PAPER, RULE, 13), 13);
    }

    /** A small action inside a line of text or at the end of a panel. */
    static TextView link(Context context, String label) {
        TextView view = style(new LinkText(context), 15, THEME, MEDIUM);
        view.setText(label);
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setMinHeight(dp(context, 48));
        view.setBackground(ripple(context, Color.TRANSPARENT, 8));
        return view;
    }

    /** A small rounded button that looks smaller than the area you can tap. @param on filled, for a choice that is made */
    static void pill(TextView view, boolean on) {
        Context context = view.getContext();
        view.setBackground(new InsetDrawable(ripple(context, outlined(context, on ? THEME : PAPER, on ? THEME : RULE, 17), 17), 0, dp(context, 7), 0, dp(context, 7)));
        view.setPadding(dp(context, 13), 0, dp(context, 13), 0);
        view.setTextColor(on ? Color.WHITE : INK);
    }

    static ImageView iconButton(Context context, @DrawableRes int icon, String description) {
        ImageView view = new AppCompatImageView(context);
        view.setImageResource(icon);
        view.setScaleType(ImageView.ScaleType.CENTER);
        view.setContentDescription(description);
        view.setBackground(ripple(context, Color.TRANSPARENT, 24));
        view.setClickable(true);
        view.setFocusable(true);
        return view;
    }

    static ImageView logo(Context context) {
        ImageView view = new AppCompatImageView(context);
        view.setImageResource(R.drawable.ic_mark);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return view;
    }

    static TextView avatar(Context context, String name, float sizeDp) {
        TextView view = text(context, Format.initials(name), sizeDp / 2.9f, 0xFF434A47, SEMIBOLD);
        view.setGravity(Gravity.CENTER);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        view.setBackground(ripple(context, AVATAR, sizeDp / 2));
        return view;
    }

    /** Your photo, or your initials when there is none. */
    static View portrait(Context context, JSONObject user, float sizeDp) {
        Bitmap bitmap = photo(Ledger.text(user, "profilePhoto"));
        if (bitmap == null) {
            View initials = avatar(context, Ledger.text(user, "name"), sizeDp);
            initials.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            return initials;
        }
        RoundedBitmapDrawable round = RoundedBitmapDrawableFactory.create(context.getResources(), bitmap);
        round.setCircular(true);
        ImageView view = new AppCompatImageView(context);
        view.setImageDrawable(round);
        view.setScaleType(ImageView.ScaleType.CENTER_CROP);
        view.setBackground(ripple(context, WASH, sizeDp / 2));
        return view;
    }

    private static Bitmap photo(String dataUrl) {
        int comma = dataUrl.indexOf(',');
        if (!dataUrl.startsWith("data:image/") || comma < 0) return null;
        try {
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    static EditText input(Context context, String hint, float sp) {
        EditText view = style(new AppCompatEditText(context), sp, INK, MEDIUM);
        view.setHint(hint);
        view.setHintTextColor(FAINT);
        view.setBackground(null);
        view.setPadding(0, 0, 0, 0);
        view.setSingleLine(true);
        view.setGravity(Gravity.CENTER_VERTICAL);
        view.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        return view;
    }

    /** Two taps for things that cannot be undone, without a dialog. */
    static void sure(TextView view, String label, String question, Runnable onSure) {
        boolean button = !(view instanceof LinkText);
        boolean[] asking = { false };
        Runnable reset = () -> {
            asking[0] = false;
            view.setText(label);
            view.setTextColor(INK);
            if (button) view.setBackground(quietBackground(view.getContext()));
        };
        view.setText(label);
        view.setOnClickListener(ignored -> {
            view.removeCallbacks(reset);
            if (asking[0]) {
                reset.run();
                onSure.run();
                return;
            }
            asking[0] = true;
            view.setText(question);
            view.setTextColor(button ? Color.WHITE : OWE);
            if (button) view.setBackground(ripple(view.getContext(), OWE, 13));
            view.postDelayed(reset, 4000);
        });
    }

    static void busy(TextView button, boolean busy, String label) {
        button.setEnabled(!busy);
        button.setAlpha(busy ? .5f : 1f);
        button.setText(label);
    }

    /** Animates whatever is added, removed or moved inside the view next. */
    static void animateChanges(ViewGroup scene) {
        if (!scene.isLaidOut() || !scene.isShown()) return;
        TransitionManager.beginDelayedTransition(scene, new TransitionSet()
            .addTransition(new Fade())
            .addTransition(new ChangeBounds())
            .setOrdering(TransitionSet.ORDERING_TOGETHER)
            .setDuration(260)
            .setInterpolator(SPRING));
    }

    /** Updates every "5 min ago" below the view. */
    static void refreshTimes(View view) {
        if (view instanceof TimeText) ((TimeText) view).refresh();
        if (!(view instanceof ViewGroup)) return;
        ViewGroup group = (ViewGroup) view;
        for (int index = 0; index < group.getChildCount(); index++) refreshTimes(group.getChildAt(index));
    }

    /** Tells TalkBack that a styled text is a button. */
    private static class ActionText extends AppCompatTextView {
        ActionText(Context context) {
            super(context);
            setClickable(true);
            setFocusable(true);
        }

        @Override public CharSequence getAccessibilityClassName() { return Button.class.getName(); }
    }

    private static final class LinkText extends ActionText {
        LinkText(Context context) { super(context); }
    }

    /** A line of text that ends in, or is, a relative time. */
    static final class TimeText extends AppCompatTextView {
        private final String before;
        private final String iso;
        private final String after;

        TimeText(Context context, String before, String iso, String after) {
            super(context);
            this.before = before;
            this.iso = iso;
            this.after = after;
            style(this, 14.5f, SOFT, REGULAR);
            refresh();
        }

        void refresh() {
            String next = before + Format.ago(iso) + after;
            if (!next.contentEquals(getText())) setText(next);
        }
    }

    /** One line of a panel. */
    static final class Row extends LinearLayout {
        Row(Context context) {
            super(context);
            setGravity(Gravity.CENTER_VERTICAL);
            setMinimumHeight(dp(context, 64));
            setPadding(dp(context, 14), dp(context, 10), dp(context, 14), dp(context, 10));
        }

        void onTap(Runnable action) {
            setBackground(ripple(getContext(), Color.TRANSPARENT, 0));
            setFocusable(true);
            setOnClickListener(ignored -> action.run());
        }

        @Override public CharSequence getAccessibilityClassName() {
            return hasOnClickListeners() ? Button.class.getName() : super.getAccessibilityClassName();
        }
    }

    /** The bordered box around a text field, darker while you type in it. */
    static final class FieldBox extends LinearLayout {
        FieldBox(Context context, EditText field) {
            super(context);
            setGravity(Gravity.CENTER_VERTICAL);
            setPadding(dp(context, 14), 0, dp(context, 14), 0);
            GradientDrawable box = outlined(context, Color.WHITE, RULE, 13);
            setBackground(box);
            field.setOnFocusChangeListener((view, focused) ->
                box.setStroke(focused ? dp(context, 1.5f) : Math.max(1, dp(context, 1)), focused ? THEME : RULE));
        }
    }

    private static final class FontSpan extends MetricAffectingSpan {
        private final Typeface typeface;
        FontSpan(Typeface typeface) { this.typeface = typeface; }
        @Override public void updateMeasureState(@NonNull TextPaint paint) { paint.setTypeface(typeface); }
        @Override public void updateDrawState(TextPaint paint) { paint.setTypeface(typeface); }
    }
}
