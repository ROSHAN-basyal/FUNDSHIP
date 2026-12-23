package com.sajilo.split;

import android.content.Context;
import android.graphics.Rect;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;

/** One line that you swipe sideways, out to both edges of the sheet. */
final class SwipeRow extends HorizontalScrollView {
    /** The space beside the content of a sheet. */
    private static final int EDGE = 20;

    final LinearLayout line;

    SwipeRow(Context context) {
        super(context);
        line = NativeUi.line(context);
        GradientDrawable gap = new GradientDrawable();
        gap.setSize(NativeUi.dp(context, 8), 1);
        line.setDividerDrawable(gap);
        line.setShowDividers(LinearLayout.SHOW_DIVIDER_MIDDLE);
        setPadding(NativeUi.dp(context, EDGE), 0, NativeUi.dp(context, EDGE), 0);
        setClipToPadding(false);
        setHorizontalScrollBarEnabled(false);
        setFillViewport(true);
        addView(line, new LayoutParams(-2, -2));
    }

    /** Every parent up to the sheet has to let it draw past its sides. */
    static LinearLayout.LayoutParams wide(Context context, float top) {
        LinearLayout.LayoutParams params = NativeUi.below(context, -1, -2, top);
        params.leftMargin = params.rightMargin = -NativeUi.dp(context, EDGE);
        return params;
    }

    /** Brings something that is cut off by the edge into view. */
    static void reveal(View child) {
        child.requestRectangleOnScreen(new Rect(0, 0, child.getWidth(), child.getHeight()), false);
    }
}
