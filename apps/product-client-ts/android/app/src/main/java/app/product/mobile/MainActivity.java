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
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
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
        void posted(long received, long locked, long posted);
    }
    volatile StrokeObserver onStrokePosted;

    private static final class StrokeFrame {
        final String data;
        final long received = SystemClock.uptimeMillis();

        StrokeFrame(String data) {
            this.data = data;
        }
    }

    final class StrokeSurface extends SurfaceView implements SurfaceHolder.Callback {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private WebMessagePort channel;
        private StrokeWorker worker;
        private boolean active;
        private final int generation;

        StrokeSurface(int generation) {
            super(MainActivity.this);
            this.generation = generation;
            setZOrderOnTop(true);
            getHolder().setFormat(PixelFormat.TRANSLUCENT);
            float longest = Math.max(drawingBounds.width(), drawingBounds.height());
            float density = getResources().getDisplayMetrics().density;
            float scale = Math.min(1f, Math.max(360f / longest, 1f / density));
            getHolder().setFixedSize(Math.max(1, Math.round(drawingBounds.width() * scale)),
                Math.max(1, Math.round(drawingBounds.height() * scale)));
            getHolder().addCallback(this);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public void surfaceCreated(SurfaceHolder holder) {}

        @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {
            if (strokeSurface != this || channel != null) return;
            worker = new StrokeWorker(holder);
            worker.start();
            worker.submit("");
            WebView web = getBridge().getWebView();
            WebMessagePort[] pair = web.createWebMessageChannel();
            channel = pair[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (port != channel || !drawing || strokeSurface != StrokeSurface.this) return;
                    String data = message.getData();
                    if (data == null || data.isEmpty()) clearStroke();
                    else {
                        active = true;
                        worker.submit(data);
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
            if (worker != null) worker.interrupt();
            worker = null;
        }

        void clearStroke() {
            if (active && worker != null) worker.submit("");
            active = false;
        }

        private final class StrokeWorker extends Thread {
            private final SurfaceHolder holder;
            private final ArrayBlockingQueue<StrokeFrame> frames = new ArrayBlockingQueue<>(3);

            StrokeWorker(SurfaceHolder holder) {
                super("NumberlinkStroke");
                this.holder = holder;
            }

            void submit(String data) {
                StrokeFrame frame = new StrokeFrame(data);
                if (data.isEmpty() || !frames.offer(frame)) {
                    frames.clear();
                    frames.offer(frame);
                }
            }

            @Override public void run() {
                try {
                    while (!isInterrupted()) {
                        drawSequence(frames.take());
                    }
                } catch (InterruptedException stopped) {
                    interrupt();
                }
            }

            private void drawSequence(StrokeFrame first) throws InterruptedException {
                StrokeFrame previous = first;
                StrokeFrame next = first;
                while (!isInterrupted() && holder.getSurface().isValid()) {
                    Canvas canvas = holder.lockCanvas();
                    if (canvas == null) return;
                    long locked = SystemClock.uptimeMillis();
                    try {
                        if (next == null) next = frames.poll(24, TimeUnit.MILLISECONDS);
                        StrokeFrame current = next == null ? previous : next;
                        canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
                        if (!current.data.isEmpty()) render(canvas, current.data);
                    } finally {
                        holder.unlockCanvasAndPost(canvas);
                    }
                    if (next == null || next.data.isEmpty()) return;
                    StrokeObserver observer = onStrokePosted;
                    if (observer != null) observer.posted(next.received, Math.max(locked, next.received),
                        SystemClock.uptimeMillis());
                    previous = next;
                    next = frames.poll();
                }
            }
        }

        private void render(Canvas canvas, String data) {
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
                float x = Integer.parseInt(coords[0]), y = Integer.parseInt(coords[1]);
                float startX = x, startY = y;
                path.rewind();
                path.moveTo(x, y);
                for (int i = 2; i < coords.length; i += 2) {
                    x = Integer.parseInt(coords[i]);
                    y = Integer.parseInt(coords[i + 1]);
                    path.lineTo(x, y);
                }
                canvas.scale(canvas.getWidth() / (100f * columns), canvas.getHeight() / (100f * rows));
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
        if (drawingBounds.isEmpty() || generation < 1) return;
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
            if (strokeSurface != null) strokeSurface.clearStroke();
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
