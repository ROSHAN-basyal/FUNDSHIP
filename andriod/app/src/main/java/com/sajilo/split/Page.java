package com.sajilo.split;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.InsetDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.view.ViewCompat;

import java.util.List;

/** A glass header with the body scrolling below it. Built once and then only told that the data changed. */
abstract class Page {
    final MainActivity app;
    final View view;
    final ScrollView scroll;
    final LinearLayout body;
    private final LinearLayout bar;

    Page(MainActivity app) {
        this.app = app;
        bar = NativeUi.line(app);
        body = NativeUi.column(app);
        body.setPadding(0, 0, 0, dp(36));
        Glass.Frame frame = new Glass.Frame(app, bar, body);
        view = frame;
        scroll = frame.scroll();
        view.setBackgroundColor(NativeUi.BACKGROUND);
        view.setClickable(true);
        view.addOnLayoutChangeListener((ignored, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (right - left != oldRight - oldLeft) view.post(this::fitWidth);
        });
        fitWidth();
        fitTop(app.safeTop());
    }

    abstract void render();

    /** The header reaches up behind the status bar, so there is no seam where the page passes below. */
    final void fitTop(int safeTop) {
        bar.setMinimumHeight(dp(62) + safeTop);
        bar.setPadding(bar.getPaddingLeft(), dp(8) + safeTop, bar.getPaddingRight(), dp(8));
    }

    private void fitWidth() {
        int width = view.getWidth() > 0 ? view.getWidth() : app.getResources().getDisplayMetrics().widthPixels;
        // A readable column on tablets and in landscape.
        int side = Math.max(dp(16), (width - dp(560)) / 2);
        if (body.getPaddingLeft() == side) return;
        body.setPadding(side, 0, side, body.getPaddingBottom());
        bar.setPadding(side, bar.getPaddingTop(), side, bar.getPaddingBottom());
    }

    final int dp(float value) { return NativeUi.dp(app, value); }

    final <T extends View> T add(LinearLayout parent, T child, float width, float height, float top) {
        parent.addView(child, NativeUi.below(app, width, height, top));
        return child;
    }

    final LinearLayout bar() { return bar; }

    final void back() {
        LinearLayout.LayoutParams params = NativeUi.size(app, 44, 44);
        params.leftMargin = -dp(11);
        params.rightMargin = dp(4);
        View back = NativeUi.iconButton(app, R.drawable.ic_back, "Back");
        back.setOnClickListener(ignored -> app.back());
        bar.addView(back, params);
    }

    final void title(String text) {
        TextView title = NativeUi.heading(app, text, 18);
        title.setMaxLines(2);
        title.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(title, NativeUi.fill());
    }

    /** Always in reach in the header, and never on top of the money below it. */
    final TextView lendButton(String personId) {
        TextView lend = NativeUi.softButton(app, "Lend", R.drawable.ic_add);
        lend.setOnClickListener(ignored -> { if (!FundshipSheet.isShowing()) LendSheet.open(app, personId); });
        LinearLayout.LayoutParams params = NativeUi.size(app, -2, 42);
        params.leftMargin = dp(12);
        bar.addView(lend, params);
        return lend;
    }

    final TextView heading(LinearLayout parent, String title) {
        TextView heading = NativeUi.text(app, title, 17, NativeUi.INK, NativeUi.SEMIBOLD);
        ViewCompat.setAccessibilityHeading(heading, true);
        parent.addView(heading, NativeUi.size(app, -2, -2));
        return heading;
    }

    /** A small + at the end of someone's row, to lend to them without opening their page. */
    final void lendButton(NativeUi.Row row, Ledger.Person person) {
        ImageView add = NativeUi.iconButton(app, R.drawable.ic_add, "Lend to " + person.name);
        // Looks small beside the amount, but is a full-size touch target.
        add.setBackground(new InsetDrawable(NativeUi.ripple(app, NativeUi.outlined(app, NativeUi.PAPER, NativeUi.RULE, 18), 18), dp(5)));
        add.setOnClickListener(ignored -> { if (!FundshipSheet.isShowing()) LendSheet.openQuick(app, person.id); });
        LinearLayout.LayoutParams params = NativeUi.size(app, 46, 46);
        params.leftMargin = dp(7);
        params.rightMargin = -dp(5);
        row.addView(add, params);
    }

    /** A titled part of the page that disappears when it has nothing to show. */
    final class Section {
        final LinearLayout view = NativeUi.column(app);
        final LiveList list = new LiveList(app);
        final LinearLayout foot = NativeUi.column(app);
        private final TextView count;

        /** @param panel one box around everything, or none when each entry brings its own */
        Section(String title, boolean panel) {
            LinearLayout top = NativeUi.line(app);
            heading(top, title);
            count = NativeUi.text(app, "", 13.5f, Color.WHITE, NativeUi.SEMIBOLD);
            count.setGravity(Gravity.CENTER);
            count.setMinWidth(dp(22));
            count.setPadding(dp(7), 0, dp(7), 0);
            count.setBackground(NativeUi.shape(app, NativeUi.THEME, 11));
            count.setVisibility(View.GONE);
            LinearLayout.LayoutParams beside = NativeUi.size(app, -2, 22);
            beside.leftMargin = dp(8);
            top.addView(count, beside);
            view.addView(top, NativeUi.size(app, -1, -2));

            LinearLayout box = NativeUi.column(app);
            if (panel) {
                NativeUi.panel(box);
                NativeUi.divided(list);
            }
            box.addView(list, NativeUi.size(app, -1, -2));
            box.addView(foot, NativeUi.size(app, -1, -2));
            view.addView(box, NativeUi.below(app, -1, -2, panel ? 10 : 0));
            body.addView(view, NativeUi.below(app, -1, -2, 24));
        }

        void show(List<LiveList.Item> items) {
            list.show(items);
            list.setVisibility(items.isEmpty() ? View.GONE : View.VISIBLE);
            foot.removeAllViews();
            foot.setVisibility(View.GONE);
            view.setVisibility(items.isEmpty() ? View.GONE : View.VISIBLE);
        }

        void count(int value) {
            count.setText(String.valueOf(value));
            count.setVisibility(value > 0 ? View.VISIBLE : View.GONE);
        }

        /** An action that belongs to the whole list. */
        void end(View action, float top) {
            foot.addView(action, NativeUi.below(app, -1, 46, top));
            foot.setVisibility(View.VISIBLE);
            view.setVisibility(View.VISIBLE);
        }

        void more(String label, Runnable open) {
            TextView more = NativeUi.link(app, label);
            more.setGravity(Gravity.CENTER);
            more.setOnClickListener(ignored -> {
                open.run();
                render();
            });
            end(more, 0);
        }
    }

    final Section section(String title, boolean panel) { return new Section(title, panel); }

    /** A name with a quieter line under it, and an amount at the end. */
    static NativeUi.Row row(Context context, View start, String name, View detail, String amount, int color) {
        NativeUi.Row row = new NativeUi.Row(context);
        if (start != null) {
            LinearLayout.LayoutParams params = NativeUi.size(context, 40, 40);
            params.rightMargin = NativeUi.dp(context, 12);
            row.addView(start, params);
        }
        LinearLayout words = NativeUi.column(context);
        words.addView(NativeUi.text(context, name, 17, NativeUi.INK, NativeUi.MEDIUM), NativeUi.size(context, -1, -2));
        if (detail != null) words.addView(detail, NativeUi.below(context, -1, -2, 1));
        row.addView(words, NativeUi.fill());
        if (!amount.isEmpty()) row.addView(amount(context, amount, color), amountPlace(context));
        return row;
    }

    static TextView amount(Context context, String amount, int color) {
        TextView figure = NativeUi.text(context, amount, 16.5f, color, NativeUi.SEMIBOLD);
        figure.setFontFeatureSettings("tnum");
        return figure;
    }

    static LinearLayout.LayoutParams amountPlace(Context context) {
        LinearLayout.LayoutParams params = NativeUi.size(context, -2, -2);
        params.leftMargin = NativeUi.dp(context, 14);
        return params;
    }
}
