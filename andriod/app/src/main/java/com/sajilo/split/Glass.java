package com.sajilo.split;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RecordingCanvas;
import android.graphics.RenderEffect;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.os.Build;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ScrollView;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

/** The few places that behave like glass: the header, the page behind a sheet, and lit edges. Plain before Android 12. */
final class Glass {
    /** The page colour, see-through enough for a hint of what passes below, never enough to disturb the text. */
    private static final int TINT = 0xC7F7F7F5;

    private Glass() {}

    /** Adds a thin lit edge inside the border, brightest at the top. */
    static Drawable lit(Context context, GradientDrawable box, float radiusDp) {
        return new LayerDrawable(new Drawable[] { box, new Edge(NativeUi.dp(context, 1), NativeUi.dp(context, radiusDp)) });
    }

    /** Lets the page go soft while a sheet is in front of it. @param amount from 0, sharp, to 1 */
    static void soften(Context context, float amount) {
        if (Build.VERSION.SDK_INT < 31 || !(context instanceof Activity)) return;
        View page = ((Activity) context).findViewById(android.R.id.content);
        if (page != null) Blur.apply(page, Math.round(NativeUi.dp(context, 7) * amount));
    }

    private static final class Edge extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float width;
        private final float radius;

        Edge(float width, float radius) {
            this.width = Math.max(1, width);
            this.radius = radius;
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(this.width);
        }

        @Override protected void onBoundsChange(@NonNull Rect bounds) {
            paint.setShader(new LinearGradient(0, bounds.top, 0, bounds.bottom, 0xF2FFFFFF, 0x4DFFFFFF, Shader.TileMode.CLAMP));
        }

        @Override public void draw(@NonNull Canvas canvas) {
            Rect box = getBounds();
            float in = width * 1.5f;
            canvas.drawRoundRect(box.left + in, box.top + in, box.right - in, box.bottom - in, radius - in, radius - in, paint);
        }

        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        @SuppressLint("Deprecated") @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** A page that scrolls below its own header. */
    static final class Frame extends FrameLayout {
        private final View header;
        private final ScrollView scroll;
        private final Paint paint = new Paint();
        private final Blur blur = Build.VERSION.SDK_INT >= 31 ? new Blur() : null;

        Frame(Context context, View header, View body) {
            super(context);
            this.header = header;
            scroll = new Scroll(context);
            scroll.setClipToPadding(false);
            scroll.setVerticalScrollBarEnabled(false);
            scroll.setFillViewport(true);
            scroll.addView(body, new ScrollView.LayoutParams(-1, -2));
            addView(scroll, new LayoutParams(-1, -1));
            // Nothing that passes below may be tapped through it.
            header.setClickable(true);
            header.setFocusable(false);
            addView(header, new LayoutParams(-1, -2));
        }

        ScrollView scroll() { return scroll; }

        @Override protected void onMeasure(int width, int height) {
            measureChildWithMargins(header, width, 0, height, 0);
            if (scroll.getPaddingTop() != header.getMeasuredHeight()) scroll.setPadding(0, header.getMeasuredHeight(), 0, 0);
            super.onMeasure(width, height);
        }

        @Override protected boolean drawChild(@NonNull Canvas canvas, View child, long time) {
            boolean glass = blur != null && canvas.isHardwareAccelerated();
            if (Build.VERSION.SDK_INT >= 31 && glass && child == scroll) {
                boolean more = super.drawChild(blur.record(getWidth(), getHeight()), child, time);
                blur.show(canvas);
                return more;
            }
            if (child == header) {
                int bottom = header.getBottom();
                if (Build.VERSION.SDK_INT >= 31 && glass) blur.showBehind(canvas, getWidth(), bottom, NativeUi.dp(getContext(), 16));
                paint.setColor(glass ? TINT : NativeUi.BACKGROUND);
                canvas.drawRect(0, 0, getWidth(), bottom, paint);
                paint.setColor(NativeUi.RULE);
                canvas.drawRect(0, bottom - Math.max(1, NativeUi.dp(getContext(), 1)), getWidth(), bottom, paint);
            }
            return super.drawChild(canvas, child, time);
        }
    }

    /** Knows that its top is covered by the header when it brings something focused into view. */
    private static final class Scroll extends ScrollView {
        Scroll(Context context) { super(context); }

        @Override protected int computeScrollDeltaToGetChildRectOnScreen(Rect rect) {
            rect.top -= getPaddingTop();
            return super.computeScrollDeltaToGetChildRectOnScreen(rect);
        }
    }

    @RequiresApi(31)
    private static final class Blur {
        private final RenderNode page = new RenderNode("page");
        private final RenderNode glass = new RenderNode("glass");
        private int radius;

        static void apply(View view, int radius) {
            view.setRenderEffect(radius <= 0 ? null : RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP));
        }

        RecordingCanvas record(int width, int height) {
            page.setPosition(0, 0, width, height);
            return page.beginRecording();
        }

        void show(Canvas canvas) {
            page.endRecording();
            canvas.drawRenderNode(page);
        }

        /** Draws the page once more, blurred, where the header is. */
        void showBehind(Canvas canvas, int width, int height, int radius) {
            if (this.radius != radius) {
                this.radius = radius;
                ColorMatrix vivid = new ColorMatrix();
                vivid.setSaturation(1.5f);
                glass.setRenderEffect(RenderEffect.createColorFilterEffect(new ColorMatrixColorFilter(vivid),
                    RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP)));
            }
            // Reaches further down than the header, so colours glow in before they arrive.
            glass.setPosition(0, 0, width, height + radius * 2);
            RecordingCanvas inside = glass.beginRecording();
            inside.drawColor(NativeUi.BACKGROUND);
            inside.drawRenderNode(page);
            glass.endRecording();
            canvas.save();
            canvas.clipRect(0, 0, width, height);
            canvas.drawRenderNode(glass);
            canvas.restore();
        }
    }
}
