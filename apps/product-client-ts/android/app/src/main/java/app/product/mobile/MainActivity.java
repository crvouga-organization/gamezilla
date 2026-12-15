package app.product.mobile;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.net.Uri;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.graphics.lowlatency.CanvasFrontBufferedRenderer;
import androidx.graphics.surface.SurfaceControlCompat;
import java.util.ArrayList;
import java.util.Collection;
import android.view.MotionEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {

    private boolean drawing;
    private boolean unbuffered;
    private final RectF drawingBounds = new RectF();
    private final int[] webViewPosition = new int[2];

    StrokeSurface strokeSurface;
    interface StrokeObserver {
        void posted(long received, long started, long ready, long committed);
    }
    volatile StrokeObserver onStrokePosted;

    private static final class StrokeFrame {
        final String data;
        final boolean first;
        long started;
        final long received = SystemClock.uptimeMillis();

        StrokeFrame(String data, boolean first) {
            this.data = data;
            this.first = first;
        }
    }

    @androidx.annotation.RequiresApi(31)
    final class StrokeSurface extends SurfaceView implements SurfaceHolder.Callback,
            CanvasFrontBufferedRenderer.Callback<StrokeFrame> {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final RectF damage = new RectF();
        private int[] previous = new int[0];
        private WebMessagePort channel;
        private final CanvasFrontBufferedRenderer<StrokeFrame> renderer;
        private final ArrayList<StrokeFrame> pending = new ArrayList<>();
        private boolean active;
        private final int generation;

        StrokeSurface(int generation) {
            super(MainActivity.this);
            this.generation = generation;
            setZOrderOnTop(true);
            getHolder().setFormat(PixelFormat.TRANSLUCENT);
            renderer = new CanvasFrontBufferedRenderer<>(this, this);
            getHolder().addCallback(this);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public void surfaceCreated(SurfaceHolder holder) {}

        @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {
            if (strokeSurface != this || channel != null) return;
            renderer.renderFrontBufferedLayer(new StrokeFrame("", true));
            WebView web = getBridge().getWebView();
            WebMessagePort[] pair = web.createWebMessageChannel();
            channel = pair[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (port != channel || !drawing || strokeSurface != StrokeSurface.this) return;
                    String data = message.getData();
                    if (data == null || data.isEmpty()) clearStroke();
                    else {
                        renderer.renderFrontBufferedLayer(new StrokeFrame(data, !active));
                        active = true;
                    }
                }
            });
            web.postWebMessage(new WebMessage("drawing-surface-" + generation,
                new WebMessagePort[]{pair[1]}), Uri.parse("https://localhost"));
        }

        @Override public void surfaceDestroyed(SurfaceHolder holder) {
            if (channel != null) channel.close();
            channel = null;
            active = false;
        }

        @Override protected void onDetachedFromWindow() {
            renderer.release(true, null);
            super.onDetachedFromWindow();
        }

        void clearStroke() {
            if (active) renderer.cancel();
            active = false;
        }

        @Override public void onDrawMultiBufferedLayer(Canvas canvas, int width, int height,
                Collection<? extends StrokeFrame> frames) {
            canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
        }

        @Override public void onDrawFrontBufferedLayer(Canvas canvas, int width, int height,
                StrokeFrame frame) {
            if (frame.first) previous = new int[0];
            if (frame.data.isEmpty()) {
                canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
                return;
            }
            if (onStrokePosted != null) {
                frame.started = SystemClock.uptimeMillis();
                pending.add(frame);
            }
            int save = canvas.save();
            try {
                render(canvas, frame.data, width, height);
            } finally {
                canvas.restoreToCount(save);
            }
        }

        @Override public void onFrontBufferedLayerRenderComplete(SurfaceControlCompat layer,
                SurfaceControlCompat.Transaction transaction) {
            if (pending.isEmpty()) return;
            StrokeObserver observer = onStrokePosted;
            long ready = SystemClock.uptimeMillis();
            ArrayList<StrokeFrame> batch = new ArrayList<>(pending);
            pending.clear();
            if (observer == null) return;
            transaction.addTransactionCommittedListener(Runnable::run, () -> {
                long committed = SystemClock.uptimeMillis();
                for (StrokeFrame frame : batch) {
                    observer.posted(frame.received, frame.started, ready, committed);
                }
            });
        }

        private void clipChanges(Canvas canvas, int[] points) {
            int shared = 0;
            while (shared < Math.min(previous.length, points.length)
                    && previous[shared] == points[shared] && previous[shared + 1] == points[shared + 1]) {
                shared += 2;
            }
            int from = Math.max(0, shared - 2);
            if (shared >= 2 && previous.length == shared + 2 && points.length == shared + 2) {
                int axis = points[shared] == points[shared - 2] ? 1 : 0;
                int origin = points[shared - 2 + axis];
                if (points[shared + 1 - axis] == previous[shared + 1 - axis]
                        && Integer.signum(points[shared + axis] - origin)
                        == Integer.signum(previous[shared + axis] - origin)) from = shared;
            }
            damage.setEmpty();
            includeTail(previous, from);
            includeTail(points, from);
            canvas.clipRect(damage);
            previous = points;
        }

        private void includeTail(int[] points, int from) {
            for (int i = from; i < points.length; i += 2) {
                int x = points[i], y = points[i + 1];
                damage.union(x - 36, y - 36, x + 36, y + 36);
            }
        }

        private void render(Canvas canvas, String data, int width, int height) {
            if (data.length() > 65536 || !getHolder().getSurface().isValid()) return;
            String[] fields = data.split(";", 5);
            if (fields.length != 5) return;
            try {
                int columns = Integer.parseInt(fields[0]);
                int rows = Integer.parseInt(fields[1]);
                if (columns < 1 || rows < 1) return;
                int ink = Color.BLACK | Integer.parseInt(fields[2]);
                int border = Color.BLACK | Integer.parseInt(fields[3]);
                String[] coords = fields[4].split("[, ]");
                if (coords.length < 2 || coords.length % 2 != 0) return;
                int[] points = new int[coords.length];
                for (int i = 0; i < coords.length; i++) points[i] = Integer.parseInt(coords[i]);
                canvas.scale(width / (100f * columns), height / (100f * rows));
                clipChanges(canvas, points);
                canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
                float x = points[0], y = points[1];
                float startX = x, startY = y;
                path.rewind();
                path.moveTo(x, y);
                for (int i = 2; i < coords.length; i += 2) {
                    x = points[i];
                    y = points[i + 1];
                    path.lineTo(x, y);
                }
                if (coords.length > 2) drawPath(canvas, ink, border, startX, startY, x, y);
            } catch (NumberFormatException ignored) {
                canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
            }
        }

        private void drawPath(Canvas canvas, int ink, int border, float startX, float startY, float x, float y) {
            canvas.clipOutRect(startX - 42, startY - 42, startX + 42, startY + 42);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(32);
            paint.setColor(ink);
            canvas.drawPath(path, paint);
            paint.setStyle(Paint.Style.FILL);
            canvas.drawCircle(x, y, 26, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(4);
            paint.setColor(border);
            canvas.drawCircle(x, y, 26, paint);
        }
    }

    private void mountStroke(int generation) {
        FrameLayout root = findViewById(android.R.id.content);
        if (strokeSurface != null) {
            root.removeView(strokeSurface);
            strokeSurface = null;
        }
        if (android.os.Build.VERSION.SDK_INT < 31 || drawingBounds.isEmpty() || generation < 1) return;
        int[] origin = new int[2];
        root.getLocationOnScreen(origin);
        getBridge().getWebView().getLocationOnScreen(webViewPosition);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(
            Math.round(drawingBounds.width()), Math.round(drawingBounds.height()));
        params.gravity = android.view.Gravity.TOP | android.view.Gravity.LEFT;
        params.leftMargin = Math.round(drawingBounds.left) + webViewPosition[0] - origin[0];
        params.topMargin = Math.round(drawingBounds.top) + webViewPosition[1] - origin[1];
        strokeSurface = new StrokeSurface(generation);
        root.addView(strokeSurface, params);
    }

    boolean requestedUnbufferedInput() {
        return unbuffered;
    }

    @CapacitorPlugin(name = "DrawingInput")
    public static class DrawingInputPlugin extends Plugin {
        @PluginMethod
        public void setBounds(PluginCall call) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> {
                activity.drawingBounds.set(
                    (float) call.getData().optDouble("left", 0),
                    (float) call.getData().optDouble("top", 0),
                    (float) call.getData().optDouble("right", 0),
                    (float) call.getData().optDouble("bottom", 0));
                activity.mountStroke(call.getData().optInt("generation", 0));
                call.resolve();
            });
        }

        @PluginMethod
        public void beginStroke(PluginCall call) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(() -> {
                activity.drawing = true;
                call.resolve();
            });
        }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_CANCEL
                || action == MotionEvent.ACTION_UP) {
            if (android.os.Build.VERSION.SDK_INT >= 31 && strokeSurface != null) strokeSurface.clearStroke();
            drawing = false;
            unbuffered = false;
        }
        if (action == MotionEvent.ACTION_DOWN && !drawingBounds.isEmpty()) {
            getBridge().getWebView().getLocationOnScreen(webViewPosition);
            drawing = drawingBounds.contains(event.getRawX() - webViewPosition[0],
                event.getRawY() - webViewPosition[1]);
        }
        if ((action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE)
                && drawing && !unbuffered) {
            getBridge().getWebView().requestUnbufferedDispatch(event);
            unbuffered = true;
        }
        return super.dispatchTouchEvent(event);
    }

    @CapacitorPlugin(name = "SystemChrome")
    public static class SystemChromePlugin extends Plugin {

        @PluginMethod
        public void setBackgroundColor(PluginCall call) {
            String hex = call.getString("color");
            if (hex == null || hex.isEmpty()) {
                call.reject("color is required");
                return;
            }
            final int parsed;
            try {
                parsed = Color.parseColor(hex);
            } catch (IllegalArgumentException error) {
                call.reject("Invalid color value");
                return;
            }
            getActivity().runOnUiThread(() -> {
                getActivity().getWindow().getDecorView().setBackgroundColor(parsed);
                call.resolve();
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DrawingInputPlugin.class);
        registerPlugin(StoreBillingPlugin.class);
        registerPlugin(SystemChromePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
