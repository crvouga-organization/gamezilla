package app.product.mobile;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ObjectAnimator;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.net.Uri;
import android.os.Looper;
import android.util.Base64;
import android.view.PixelCopy;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityManager;
import android.view.Surface;
import android.view.SurfaceControl;
import java.io.ByteArrayOutputStream;
import java.util.function.Consumer;
import android.view.MotionEvent;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {

    private static final long SPLASH_FALLBACK_MS = 4000L;
    private static final long SPLASH_EXIT_MS = 180L;

    private volatile boolean appRevealed;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable revealFallback = () -> appRevealed = true;

    private volatile boolean drawing;
    private boolean fingerDown, unbuffered;
    private final RectF drawingBounds = new RectF();
    private final int[] webViewPosition = new int[2];

    void revealApp() {
        appRevealed = true;
        mainHandler.removeCallbacks(revealFallback);
    }

    volatile StrokeSurface strokeSurface;
    interface StrokeObserver {
        void observe(SurfaceControl.Transaction t, long offset, long received, long started, long ready);
    }
    volatile StrokeObserver onStrokePosted;

    @androidx.annotation.RequiresApi(33)
    final class StrokeSurface extends SurfaceView implements SurfaceHolder.Callback {
        private final Object stateLock = new Object();
        private final Object paintLock = new Object();
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private WebMessagePort channel;
        private final AccessibilityManager accessibility = getSystemService(AccessibilityManager.class);
        private final AccessibilityManager.AccessibilityStateChangeListener labels = enabled -> {
            final WebMessagePort port;
            synchronized (stateLock) {
                port = channel;
            }
            if (port == null) return;
            try {
                port.postMessage(new WebMessage(enabled ? "live-labels" : "defer-labels"));
            } catch (IllegalStateException ignored) {}
        };
        private HandlerThread inkThread;
        private SurfaceControl.Transaction motion;
        private final int[] segmentPoints = new int[4];
        private static final int STRIP = 2048;
        private Layer prefix, horizontal, vertical, originRing, targetRing, visibleStrip;
        private int ringColor, lastInk, lastBorder;
        private boolean highlighted, paused;
        volatile boolean reusedInk, inkWorker;
        private String lastPrefix, style, origin;

        private final int generation;

        StrokeSurface(int generation) {
            super(MainActivity.this);
            this.generation = generation;
            setZOrderOnTop(true);
            getHolder().setFormat(PixelFormat.TRANSLUCENT);
            getHolder().addCallback(this);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public void surfaceCreated(SurfaceHolder holder) {}

        @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {
            synchronized (paintLock) {
                synchronized (stateLock) {
                    boolean resized = surfaceWidth != w || surfaceHeight != h;
                    surfaceWidth = w;
                    surfaceHeight = h;
                    if (strokeSurface != this) return;
                    if (channel != null) {
                        if (resized && prefix != null && w > 0 && h > 0) {
                            prefix.close();
                            prefix = new Layer("Path", w, h, 0);
                            lastPrefix = null;
                        }
                        return;
                    }
            motion = new SurfaceControl.Transaction();
            prefix = new Layer("Path", w, h, 0);
            horizontal = new Layer("Horizontal", STRIP, 128, 1);
            vertical = new Layer("Vertical", 128, STRIP, 1);
            originRing = new Layer("Origin", 112, 112, 3);
            targetRing = new Layer("Target", 112, 112, 3);
            WebView web = getBridge().getWebView();
            WebMessagePort[] pair = web.createWebMessageChannel();
            inkThread = new HandlerThread("NumberlinkInk", android.os.Process.THREAD_PRIORITY_DISPLAY);
            inkThread.start();
            channel = pair[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    receive(port, message.getData());
                }
            }, new Handler(inkThread.getLooper()));
            web.postWebMessage(new WebMessage("drawing-surface-" + generation,
                new WebMessagePort[]{pair[1]}), Uri.parse("https://localhost"));
            accessibility.addAccessibilityStateChangeListener(labels);
            labels.onAccessibilityStateChanged(accessibility.isEnabled());
                }
            }
        }

        private final java.util.TreeMap<Long, String> awaiting = new java.util.TreeMap<>();
        // Build confirmations once on the ink worker. The UI thread only looks up
        // the validated straight segment when a finger enters or revisits a cell.
        private final java.util.HashMap<Integer, String> segments = new java.util.HashMap<>();
        private float touchX, touchY;
        private int cols, rows, previous, start, surfaceWidth, surfaceHeight;
        volatile int confirmed, submitted;

        private String point(int cell) {
            return (cell % cols * 100 + 50) + "," + (cell / cols * 100 + 50);
        }

        private void plan(String data, int columns, int height, String cells) {
            if (columns > STRIP / 100 || height > STRIP / 100) return;
            cols = columns;
            rows = height;
            previous = start = Integer.parseInt(cells.substring(0, cells.indexOf(',')));
            origin = point(start);
            segmentPoints[0] = start % cols * 100 + 50;
            segmentPoints[1] = start / cols * 100 + 50;
            style = data.substring(0, data.lastIndexOf(';') + 1);
            segments.clear();
            for (String value : cells.split(",")) {
                int cell = Integer.parseInt(value);
                if (cell >= 0 && cell < cols * rows) segments.put(cell, segment(cell));
            }
        }

        private int touchedCell() {
            float x = touchX * cols, y = touchY * rows;
            int col = (int) Math.floor(x), row = (int) Math.floor(y);
            if (col < 0 || row < 0 || col >= cols || row >= rows
                    || Math.abs(x - col - .5f) > .28f || Math.abs(y - row - .5f) > .28f) return -1;
            return row * cols + col;
        }

        private String segment(int cell) {
            return style + origin + (cell == start ? "" : " " + point(cell));
        }

        // Resume only when the validated stroke exactly matches the latest native sample.
        private void reconcile(String data) {
            paused = true;
            if (style == null) return;
            int cell = touchedCell();
            if (!data.equals(segments.get(cell))) return;
            previous = cell;
            paused = false;
        }

        private Long matchingAwaitingOffset(long offset) {
            if (awaiting.containsKey(offset)) return offset;
            if (awaiting.containsKey(offset - 1)) return offset - 1;
            if (awaiting.containsKey(offset + 1)) return offset + 1;
            return null;
        }

        void move(MotionEvent event) {
            synchronized (stateLock) {
                touchX = (event.getRawX() - webViewPosition[0] - drawingBounds.left) / drawingBounds.width();
                touchY = (event.getRawY() - webViewPosition[1] - drawingBounds.top) / drawingBounds.height();
                paused |= style == null || event.getPointerCount() != 1 || event.getHistorySize() != 0 || awaiting.size() >= 8;
                if (paused) return;
                int cell = touchedCell();
                if (cell == previous) return;
                String expected = segments.get(cell);
                if (expected == null || Math.abs(cell % cols - previous % cols)
                        + Math.abs(cell / cols - previous / cols) != 1) {
                    paused = true;
                    return;
                }
                previous = cell;
                long received = SystemClock.uptimeMillis();
                long offset = event.getEventTime() - event.getDownTime();
                segmentPoints[2] = cell % cols * 100 + 50;
                segmentPoints[3] = cell / cols * 100 + 50;
                if (cell == start) hide(motion);
                else position(motion, segmentPoints, surfaceWidth / (100f * cols), surfaceHeight / (100f * rows));
                submit(motion, offset, received, received);
                awaiting.put(offset, expected);
            }
        }

        private void receive(WebMessagePort port, String data) {
            boolean shouldPrepare = false;
            synchronized (stateLock) {
                if (port != channel || strokeSurface != this) return;
                if (!drawing) {
                    shouldPrepare = data != null && data.startsWith("prepare;");
                    if (!shouldPrepare) return;
                }
            }
            if (shouldPrepare) {
                prepare(data);
                return;
            }
            if (data == null || data.isEmpty()) { clearStroke(); return; }
            inkWorker = Thread.currentThread() == inkThread;
            int separator = data.indexOf(':');
            if (separator < 0) { render(data, 0); return; }
            int vertices = data.lastIndexOf(';') + 1;
            long offset;
            try {
                if (separator <= vertices) return;
                offset = Long.parseLong(data.substring(vertices, separator));
            } catch (NumberFormatException invalid) { return; }
            data = data.substring(0, vertices) + data.substring(separator + 1);
            synchronized (stateLock) {
                Long matched = matchingAwaitingOffset(offset);
                String direct = matched != null ? awaiting.get(matched) : null;
                awaiting.headMap(matched != null ? matched : offset, true).clear();
                if (data.equals(direct)) { confirmed++; return; }
                awaiting.clear();
                reconcile(data);
            }
            render(data, offset);
        }

        private void fallback() {
            final WebMessagePort port;
            synchronized (stateLock) {
                port = channel;
            }
            runOnUiThread(() -> {
                final WebMessagePort current;
                synchronized (stateLock) {
                    current = channel;
                }
                if (port != null && port == current) {
                    try {
                        port.postMessage(new WebMessage("fallback"));
                    } catch (IllegalStateException ignored) {}
                }
            });
        }

        @Override public void surfaceDestroyed(SurfaceHolder holder) {
            synchronized (paintLock) {
                synchronized (stateLock) {
                    accessibility.removeAccessibilityStateChangeListener(labels);
                    if (channel != null) channel.close();
                    channel = null;
                    style = lastPrefix = null;
                    if (inkThread != null) inkThread.quit();
                    inkThread = null;
                    if (prefix != null) {
                        motion.close();
                        for (Layer layer : new Layer[]{prefix, horizontal, vertical, originRing, targetRing}) layer.close();
                        prefix = visibleStrip = horizontal = vertical = originRing = targetRing = null;
                        highlighted = false;
                        ringColor = 0;
                    }
                    lastInk = lastBorder = 0;
                }
            }
        }

        private final class Layer {
            final SurfaceControl control;
            final Surface surface;

            Layer(String name, int width, int height, int z) {
                control = new SurfaceControl.Builder().setName("Numberlink " + name)
                    .setParent(getSurfaceControl()).setBufferSize(width, height)
                    .setFormat(PixelFormat.RGBA_8888).build();
                surface = new Surface(control);
                try (SurfaceControl.Transaction t = new SurfaceControl.Transaction()) {
                    t.setLayer(control, z).setVisibility(control, false).apply();
                }
            }

            void paintLayer(Consumer<Canvas> draw) {
                Canvas canvas = surface.lockCanvas(null);
                try {
                    canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
                    draw.accept(canvas);
                } finally {
                    surface.unlockCanvasAndPost(canvas);
                }
            }

            void close() {
                try (SurfaceControl.Transaction t = new SurfaceControl.Transaction()) {
                    t.reparent(control, null).apply();
                }
                surface.release();
                control.release();
            }
        }

        void clearStroke() {
            synchronized (stateLock) {
                awaiting.clear();
                style = null;
                confirmed = submitted = 0;
                paused = false;
                reusedInk = inkWorker = false;
                if ((visibleStrip == null && !highlighted) || prefix == null) return;
                hide(motion);
                motion.setVisibility(originRing.control, false).setVisibility(targetRing.control, false);
                highlighted = false;
                motion.apply();
            }
        }

        private void hide(SurfaceControl.Transaction t) {
            t.setVisibility(prefix.control, false);
            if (visibleStrip != null) t.setVisibility(visibleStrip.control, false);
            visibleStrip = null;
        }

        private void prepare(String data) {
            if (data.length() > 32) return;
            String[] colors = data.split(";");
            if (colors.length != 3) return;
            synchronized (paintLock) {
                synchronized (stateLock) {
                    if (prefix == null) return;
                }
                try {
                    int border = Color.BLACK | Integer.parseInt(colors[2]);
                    prepareInk(Color.BLACK | Integer.parseInt(colors[1]), border);
                    prepareRings(border);
                } catch (IllegalArgumentException | Surface.OutOfResourcesException error) {
                    fallback();
                }
            }
        }

        private void prepareRings(int color) {
            if (ringColor == color) return;
            Consumer<Canvas> ring = canvas -> {
                paint.setColor(color);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(6);
                canvas.drawCircle(56, 56, 49, paint);
            };
            originRing.paintLayer(ring);
            targetRing.paintLayer(ring);
            ringColor = color;
        }

        private void highlight(SurfaceControl.Transaction t, int columns, int rows, int color, String pair) {
            String[] cells = pair.split(",");
            if (cells.length != 3) return;
            prepareRings(color);
            float sx = surfaceWidth / (100f * columns), sy = surfaceHeight / (100f * rows);
            for (int i = 1; i <= 2; i++) {
                int cell = Integer.parseInt(cells[i]);
                SurfaceControl layer = i == 1 ? originRing.control : targetRing.control;
                t.setScale(layer, sx, sy).setPosition(layer, ((cell % columns) * 100 - 6) * sx,
                    ((cell / columns) * 100 - 6) * sy).setVisibility(layer, true);
            }
            highlighted = true;
        }

        // Each lane contains a line ending in a tip. Crop the other end as the finger moves.
        private void paintStrip(Canvas canvas, boolean upright, int ink, int border) {
            if (upright) {
                canvas.rotate(90);
                canvas.scale(1, -1);
            }
            for (int lane = 0; lane < 2; lane++) {
                float x = lane == 0 ? STRIP - 32 : 32;
                float y = 32 + 64 * lane;
                paint.setStyle(Paint.Style.FILL);
                paint.setColor(ink);
                canvas.drawRect(lane == 0 ? 0 : x, y - 16, lane == 0 ? x : STRIP, y + 16, paint);
                canvas.drawCircle(x, y, 26, paint);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(4);
                paint.setColor(border);
                canvas.drawCircle(x, y, 26, paint);
            }
        }

        private void prepareInk(int ink, int border) {
            if (lastInk == ink && lastBorder == border) return;
            horizontal.paintLayer(canvas -> paintStrip(canvas, false, ink, border));
            vertical.paintLayer(canvas -> paintStrip(canvas, true, ink, border));
            lastInk = ink;
            lastBorder = border;
            lastPrefix = null;
        }

        private void paintPrefix(Canvas canvas, int[] points, float sx, float sy) {
            canvas.scale(sx, sy);
            int x = points[0], y = points[1];
            canvas.clipOutRect(x - 42, y - 42, x + 42, y + 42);
            Path path = new Path();
            path.moveTo(x, y);
            for (int i = 2; i < points.length - 2; i += 2) path.lineTo(points[i], points[i + 1]);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(32);
            paint.setColor(lastInk);
            canvas.drawPath(path, paint);
        }

        private final Rect stripCrop = new Rect();
        private float stripScaleX, stripScaleY;

        // Called under stateLock. SurfaceControl copies the crop into the transaction.
        private void position(SurfaceControl.Transaction t, int[] points, float sx, float sy) {
            int n = points.length;
            int x = points[n - 2], y = points[n - 1];
            boolean upright = y != points[n - 3];
            int delta = upright ? y - points[n - 3] : x - points[n - 4];
            int length = Math.abs(delta) - (n == 4 ? 42 : 0);
            if (length < 0 || length > STRIP - 32) throw new IllegalArgumentException("Invalid segment");
            int tip = delta > 0 ? STRIP - 32 : 32, lane = delta > 0 ? 0 : 64;
            int start = delta > 0 ? tip - length : 0, end = delta > 0 ? STRIP : tip + length;
            if (upright) stripCrop.set(lane, start, lane + 64, end);
            else stripCrop.set(start, lane, end, lane + 64);
            Layer strip = upright ? vertical : horizontal;
            if (t != motion || visibleStrip != strip) t.setVisibility(prefix.control, n > 4);
            if (visibleStrip != strip || sx != stripScaleX || sy != stripScaleY) {
                t.setScale(strip.control, sx, sy);
                stripScaleX = sx;
                stripScaleY = sy;
            }
            if (visibleStrip != strip) {
                if (visibleStrip != null) t.setVisibility(visibleStrip.control, false);
                t.setVisibility(strip.control, true);
                visibleStrip = strip;
            }
            t.setCrop(strip.control, stripCrop)
                .setPosition(strip.control, (x - (upright ? lane + 32 : tip)) * sx,
                    (y - (upright ? tip : lane + 32)) * sy);
        }

        private void submit(SurfaceControl.Transaction t, long offset, long received, long started) {
            StrokeObserver observer = onStrokePosted;
            if (observer != null) {
                submitted++;
                observer.observe(t, offset, received, started, SystemClock.uptimeMillis());
            }
            t.apply();
        }

        void render(String data, long offset) {
            long received = SystemClock.uptimeMillis();
            if (data.length() > 65536) return;
            String[] fields = data.split(";", 5);
            if (fields.length != 5) return;
            synchronized (paintLock) {
                final int w;
                final int h;
                synchronized (stateLock) {
                    if (prefix == null) return;
                    w = surfaceWidth;
                    h = surfaceHeight;
                }
                try (SurfaceControl.Transaction t = new SurfaceControl.Transaction()) {
                    int columns = Integer.parseInt(fields[0]), rows = Integer.parseInt(fields[1]);
                    if (columns < 1 || rows < 1) return;
                    if (fields[4].startsWith("pair,")) {
                        int border = Color.BLACK | Integer.parseInt(fields[3]);
                        int ink = Color.BLACK | Integer.parseInt(fields[2]);
                        boolean wasReused = lastInk == ink && lastBorder == border && ringColor == border;
                        prepareInk(ink, border);
                        prepareRings(border);
                        String[] pair = fields[4].split("[|]", 2);
                        synchronized (stateLock) {
                            if (prefix == null) return;
                            reusedInk = wasReused;
                            highlight(t, columns, rows, border, pair[0]);
                            awaiting.clear();
                            style = null;
                            if (pair.length == 2 && pair[1].contains(",")) plan(data, columns, rows, pair[1]);
                            t.apply();
                        }
                        return;
                    }
                    String[] coords = fields[4].split("[, ]");
                    if (coords.length < 2 || coords.length % 2 != 0) return;
                    int[] points = new int[coords.length];
                    for (int i = 0; i < coords.length; i++) points[i] = Integer.parseInt(coords[i]);
                    long started = SystemClock.uptimeMillis();
                    float sx = w / (100f * columns), sy = h / (100f * rows);
                    Layer pendingPrefix = null;
                    String pendingPrefixKey = null;
                    if (points.length > 2) {
                        prepareInk(Color.BLACK | Integer.parseInt(fields[2]), Color.BLACK | Integer.parseInt(fields[3]));
                        if (points.length > 4) {
                            String key = data.substring(0, data.lastIndexOf(' '));
                            if (!key.equals(lastPrefix)) {
                                synchronized (stateLock) {
                                    pendingPrefix = prefix;
                                }
                                if (pendingPrefix == null) return;
                                pendingPrefixKey = key;
                            }
                        }
                    }
                    synchronized (stateLock) {
                        if (prefix == null) return;
                        if (points.length == 2) hide(t);
                        else position(t, points, sx, sy);
                        submit(t, offset, received, started);
                    }
                    if (pendingPrefix != null && pendingPrefixKey != null) {
                        pendingPrefix.paintLayer(canvas -> paintPrefix(canvas, points, sx, sy));
                        lastPrefix = pendingPrefixKey;
                    }
                } catch (IllegalArgumentException | Surface.OutOfResourcesException error) {
                    clearStroke();
                    fallback();
                }
            }
        }
    }

    private void mountStroke(int generation) {
        FrameLayout root = findViewById(android.R.id.content);
        if (strokeSurface != null) {
            root.removeView(strokeSurface);
            strokeSurface = null;
        }
        if (android.os.Build.VERSION.SDK_INT < 33 || drawingBounds.isEmpty() || generation < 1) return;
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

    boolean requestedUnbufferedInput() { return unbuffered; }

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
                activity.drawing = activity.fingerDown && !activity.drawingBounds.isEmpty();
                call.resolve();
            });
        }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN || action == MotionEvent.ACTION_CANCEL
                || action == MotionEvent.ACTION_UP) {
            fingerDown = action == MotionEvent.ACTION_DOWN;
            drawing = false;
            if (android.os.Build.VERSION.SDK_INT >= 33 && strokeSurface != null) strokeSurface.clearStroke();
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
        if (android.os.Build.VERSION.SDK_INT >= 33 && drawing && strokeSurface != null
                && action == MotionEvent.ACTION_MOVE) strokeSurface.move(event);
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
            final android.app.Activity activity = getActivity();
            if (activity == null) {
                call.reject("The activity is not available");
                return;
            }
            ProductApplication.save(activity, call.getString("preference"));
            final WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            activity.runOnUiThread(() -> {
                activity.getWindow().getDecorView().setBackgroundColor(parsed);
                if (webView != null) {
                    webView.setBackgroundColor(parsed);
                }
                call.resolve();
            });
        }

        @PluginMethod
        public void revealApp(PluginCall call) {
            final android.app.Activity activity = getActivity();
            if (activity instanceof MainActivity) {
                ((MainActivity) activity).revealApp();
            }
            call.resolve();
        }
    }

    @CapacitorPlugin(name = "FeedbackCapture")
    public static class FeedbackCapturePlugin extends Plugin {
        @PluginMethod
        public void captureScreen(PluginCall call) {
            final int maxWidth = call.getInt("maxWidth", 1280);
            final double qualityOpt = call.getDouble("quality", 0.82);
            final int quality = Math.max(30, Math.min(95, (int) Math.round(qualityOpt * 100)));
            final android.app.Activity activity = getActivity();
            final WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (activity == null || webView == null) {
                call.reject("WebView unavailable");
                return;
            }
            activity.runOnUiThread(() -> {
                final int width = webView.getWidth();
                final int height = webView.getHeight();
                if (width <= 0 || height <= 0) {
                    call.reject("WebView has zero size");
                    return;
                }
                final Bitmap raw = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                if (android.os.Build.VERSION.SDK_INT >= 26 && activity.getWindow() != null) {
                    final int[] loc = new int[2];
                    webView.getLocationInWindow(loc);
                    final Rect region = new Rect(loc[0], loc[1], loc[0] + width, loc[1] + height);
                    try {
                        PixelCopy.request(
                            activity.getWindow(),
                            region,
                            raw,
                            result -> {
                                if (result == PixelCopy.SUCCESS) {
                                    encodeAndResolve(raw, maxWidth, quality, call);
                                } else {
                                    drawFallback(webView, raw, maxWidth, quality, call);
                                }
                            },
                            new Handler(Looper.getMainLooper())
                        );
                    } catch (IllegalArgumentException error) {
                        drawFallback(webView, raw, maxWidth, quality, call);
                    }
                } else {
                    drawFallback(webView, raw, maxWidth, quality, call);
                }
            });
        }

        private void drawFallback(WebView webView, Bitmap raw, int maxWidth, int quality, PluginCall call) {
            try {
                final Canvas canvas = new Canvas(raw);
                webView.draw(canvas);
                encodeAndResolve(raw, maxWidth, quality, call);
            } catch (RuntimeException error) {
                raw.recycle();
                call.reject("Capture failed: " + error.getMessage());
            }
        }

        private void encodeAndResolve(Bitmap raw, int maxWidth, int quality, PluginCall call) {
            new Thread(() -> {
                Bitmap output = raw;
                try {
                    if (maxWidth > 0 && raw.getWidth() > maxWidth) {
                        final int scaledHeight = Math.max(1, (int) Math.round(raw.getHeight() * (maxWidth / (double) raw.getWidth())));
                        output = Bitmap.createScaledBitmap(raw, maxWidth, scaledHeight, true);
                    }
                    final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    output.compress(Bitmap.CompressFormat.JPEG, quality, bytes);
                    final JSObject payload = new JSObject();
                    payload.put("base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                    payload.put("contentType", "image/jpeg");
                    payload.put("width", output.getWidth());
                    payload.put("height", output.getHeight());
                    call.resolve(payload);
                } catch (RuntimeException error) {
                    call.reject("Encoding failed: " + error.getMessage());
                } finally {
                    if (output != raw) output.recycle();
                    raw.recycle();
                }
            }, "FeedbackCaptureEncode").start();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        final SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> !appRevealed);
        mainHandler.postDelayed(revealFallback, SPLASH_FALLBACK_MS);
        splashScreen.setOnExitAnimationListener(splashViewProvider -> {
            final View splashView = splashViewProvider.getView();
            final ObjectAnimator fadeOut = ObjectAnimator.ofFloat(splashView, View.ALPHA, 1f, 0f);
            fadeOut.setDuration(SPLASH_EXIT_MS);
            fadeOut.setInterpolator(new DecelerateInterpolator());
            fadeOut.addListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    splashViewProvider.remove();
                }
            });
            fadeOut.start();
        });

        registerPlugin(DrawingInputPlugin.class);
        registerPlugin(FeedbackCapturePlugin.class);
        registerPlugin(StoreBillingPlugin.class);
        registerPlugin(SystemChromePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        final int launchColor = ContextCompat.getColor(this, R.color.ic_launcher_background);
        getWindow().getDecorView().setBackgroundColor(launchColor);
        final WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.setBackgroundColor(launchColor);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.setVerticalScrollBarEnabled(false);
            webView.setHorizontalScrollBarEnabled(false);
        }
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(revealFallback);
        super.onDestroy();
    }
}
