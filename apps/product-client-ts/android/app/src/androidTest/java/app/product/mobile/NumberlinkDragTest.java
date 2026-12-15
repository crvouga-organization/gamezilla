package app.product.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.pm.ApplicationInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.PorterDuff;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Log;
import android.view.FrameMetrics;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.PixelCopy;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.Window;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.Collections;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;
import org.junit.Test;

public class NumberlinkDragTest {
    private static final double FRAME_MS = 1000.0 / 60;

    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();

    private final UiAutomation input = instrumentation.getUiAutomation(
        UiAutomation.FLAG_DONT_USE_ACCESSIBILITY | UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES);

    private JSONObject read(ActivityScenario<MainActivity> scenario, String expression) throws Exception {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        scenario.onActivity(activity -> {
            WebView view = activity.getBridge().getWebView();
            view.evaluateJavascript(expression, result::offer);
        });
        String value = result.poll(5, TimeUnit.SECONDS);
        if (value == null) throw new AssertionError("WebView did not respond");
        return new JSONObject(value);
    }

    private void touch(long start, int action, float x, float y) {
        MotionEvent.PointerProperties finger = new MotionEvent.PointerProperties();
        finger.id = 0;
        finger.toolType = MotionEvent.TOOL_TYPE_FINGER;
        MotionEvent.PointerCoords point = new MotionEvent.PointerCoords();
        point.x = x;
        point.y = y;
        point.pressure = action == MotionEvent.ACTION_UP ? 0f : 1f;
        point.size = 0.1f;
        MotionEvent event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, 1,
            new MotionEvent.PointerProperties[] { finger }, new MotionEvent.PointerCoords[] { point },
            0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0);
        try {
            assertTrue("Touch injection failed", input.injectInputEvent(event, action != MotionEvent.ACTION_MOVE));
        } finally {
            event.recycle();
        }
    }

    private void awaitWindowFocus(ActivityScenario<MainActivity> scenario) {
        AtomicBoolean focused = new AtomicBoolean();
        for (int i = 0; i < 100 && !focused.get(); i++) {
            SystemClock.sleep(100);
            scenario.onActivity(activity -> focused.set(activity.hasWindowFocus()));
        }
        assertTrue("App window never took focus", focused.get());
    }

    private static final class DragSurface extends SurfaceView {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final ArrayList<Long> posted = new ArrayList<>();
        private final float pitch;
        private final float startX;
        private final FrameLayout parent;
        private WebMessagePort channel;
        private long downTime;
        private boolean partial;
        private float previousX = Float.NaN;
        private final Rect damage = new Rect();
        private final ArrayList<Long> locks = new ArrayList<>();
        private final ArrayList<Long> releases = new ArrayList<>();
        private final ArrayList<Long> received = new ArrayList<>();
        private final ArrayList<Long> drawing = new ArrayList<>();

        DragSurface(MainActivity activity, float x, float y, float pitch) {
            super(activity);
            this.pitch = pitch;
            startX = x - pitch / 2;
            parent = activity.findViewById(android.R.id.content);
            int[] origin = new int[2];
            parent.getLocationOnScreen(origin);
            int size = Math.round(20 * pitch);
            FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(size, size);
            params.leftMargin = Math.round(startX) - origin[0];
            params.topMargin = Math.round(y - pitch / 2) - origin[1];
            setZOrderOnTop(true);
            getHolder().setFormat(PixelFormat.TRANSLUCENT);
            parent.addView(this, params);
            paint.setStrokeWidth(pitch * 0.32f);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setColor(Color.BLUE);
        }

        void stroke(MotionEvent event) {
            if (channel == null && post(event.getRawX() - startX)) {
                posted.add(SystemClock.uptimeMillis() - event.getEventTime());
            }
        }

        void connect(WebView view, CountDownLatch ready) {
            WebMessagePort[] ports = view.createWebMessageChannel();
            channel = ports[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override
                public void onMessage(WebMessagePort port, WebMessage message) {
                    String data = message.getData();
                    if ("ready".equals(data)) {
                        ready.countDown();
                        return;
                    }
                    String[] fields = data.split(",");
                    if (fields.length != 3) return;
                    int column = Integer.parseInt(fields[1]);
                    if (column < 0 || column >= 20) return;
                    long inputTime = downTime + Long.parseLong(fields[2]);
                    received.add(SystemClock.uptimeMillis() - inputTime);
                    long begin = SystemClock.uptimeMillis();
                    if (!post((column + 0.5f) * pitch)) return;
                    long end = SystemClock.uptimeMillis();
                    posted.add(end - inputTime);
                    drawing.add(end - begin);
                    port.postMessage(new WebMessage(data));
                }
            });
            Uri url = Uri.parse(view.getUrl());
            Uri origin = new Uri.Builder().scheme(url.getScheme()).authority(url.getAuthority()).build();
            view.postWebMessage(new WebMessage("numberlink-surface", new WebMessagePort[]{ports[1]}), origin);
        }

        private boolean post(float x) {
            long begin = SystemClock.uptimeMillis();
            Canvas canvas;
            if (partial && Float.isFinite(previousX)) {
                int left = Math.max(0, (int) Math.floor(Math.min(x, previousX) - pitch / 2));
                int right = Math.min(getWidth(), (int) Math.ceil(Math.max(x, previousX) + pitch / 2));
                damage.set(left, 0, right, Math.min(getHeight(), (int) Math.ceil(pitch)));
                canvas = getHolder().lockCanvas(damage);
            } else {
                canvas = getHolder().lockCanvas();
            }
            locks.add(SystemClock.uptimeMillis() - begin);
            if (canvas == null) return false;
            try {
                if (partial && Float.isFinite(previousX)) canvas.clipRect(damage);
                canvas.drawColor(Color.TRANSPARENT, PorterDuff.Mode.CLEAR);
                canvas.drawLine(pitch / 2, pitch / 2, x, pitch / 2, paint);
                canvas.drawCircle(x, pitch / 2, pitch * 0.26f, paint);
            } finally {
                long release = SystemClock.uptimeMillis();
                getHolder().unlockCanvasAndPost(canvas);
                releases.add(SystemClock.uptimeMillis() - release);
                previousX = x;
            }
            return true;
        }

        private static long p95(ArrayList<Long> samples) {
            if (samples.isEmpty()) return -1;
            Collections.sort(samples);
            return samples.get((int) Math.ceil(samples.size() * .95) - 1);
        }

        void report() {
            Log.i("NumberlinkDrag", "Native surface posts=" + posted.size()
                + " validated=" + (channel != null) + " partial=" + partial
                + " p95LockMs=" + p95(locks) + " p95ReleaseMs=" + p95(releases)
                + " p95InputToPostMs=" + p95(posted)
                + " p95InputToMessageMs=" + p95(received) + " p95DrawMs=" + p95(drawing));
            posted.clear();
            received.clear();
            drawing.clear();
            locks.clear();
            releases.clear();
            previousX = Float.NaN;
        }

        void detach() {
            if (channel != null) channel.close();
            parent.removeView(this);
        }

        void checkVisibleStroke() throws InterruptedException {
            Bitmap pixels = Bitmap.createBitmap(getWidth(), getHeight(), Bitmap.Config.ARGB_8888);
            ArrayBlockingQueue<Integer> result = new ArrayBlockingQueue<>(1);
            PixelCopy.request(this, pixels, result::offer, new Handler(getContext().getMainLooper()));
            Integer status = result.poll(3, TimeUnit.SECONDS);
            assertEquals("Surface copy failed", Integer.valueOf(PixelCopy.SUCCESS), status);
            try {
                int y = Math.round(pitch / 2);
                for (int col = 0; col <= 18; col++) {
                    int x = Math.round((col + 0.5f) * pitch);
                    assertEquals("Missing stroke at column " + col, Color.BLUE, pixels.getPixel(x, y));
                }
                int tip = Math.round(18.5f * pitch);
                assertTrue("Missing round tip", Color.alpha(pixels.getPixel(tip, Math.round(.7f * pitch))) > 0);
                assertEquals("Stroke past endpoint", 0, Color.alpha(pixels.getPixel(Math.round(19.5f * pitch), y)));
            } finally {
                pixels.recycle();
            }
        }
    }

    private final InputTrace trace = new InputTrace();

    private static final class InputTrace implements View.OnTouchListener {
        private DragSurface trial;
        private volatile long lastDeliveryMs;
        private String blockedStack;

        void sampleGap(long now) {
            long last = lastDeliveryMs;
            if (last == 0 || now - last < 100 || blockedStack != null) return;
            Thread main = android.os.Looper.getMainLooper().getThread();
            blockedStack = "Native input gap " + (now - last) + "ms, UI thread "
                + main.getState() + " " + java.util.Arrays.toString(main.getStackTrace());
        }

        private MainActivity activity;
        private final ArrayList<Long> delays = new ArrayList<>();
        private final ArrayList<Long> offsets = new ArrayList<>(5);
        private final ArrayList<Long> oldestOffsets = new ArrayList<>(5);

        @Override
        public boolean onTouch(View view, MotionEvent event) {
            lastDeliveryMs = SystemClock.uptimeMillis();
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                if (trial != null) trial.downTime = event.getEventTime();
                Log.i("NumberlinkDrag", "Unbuffered at down: " + activity.requestedUnbufferedInput());
            }
            if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                delays.add(SystemClock.uptimeMillis() - event.getEventTime());
                if (trial != null) trial.stroke(event);
                if (offsets.size() < 5) {
                    offsets.add(event.getEventTime() - event.getDownTime());
                    long oldest = event.getHistorySize() == 0
                        ? event.getEventTime() : event.getHistoricalEventTime(0);
                    oldestOffsets.add(oldest - event.getDownTime());
                }
            }
            return false;
        }

        void report() {
            if (trial != null) trial.report();
            if (blockedStack != null) Log.i("NumberlinkDrag", blockedStack);
            blockedStack = null;
            lastDeliveryMs = 0;
            Log.i("NumberlinkDrag", "Native startup offsetsMs=" + offsets
                + " oldestOffsetsMs=" + oldestOffsets
                + " dispatchMs=" + delays.subList(0, offsets.size()));
            offsets.clear();
            oldestOffsets.clear();
            Collections.sort(delays);
            int n = delays.size();
            if (n > 0) {
                Log.i("NumberlinkDrag", "Input to native WebView: moves=" + n
                    + " medianMs=" + delays.get((n - 1) / 2)
                    + " p95Ms=" + delays.get((int) Math.ceil(0.95 * n) - 1));
            }
            delays.clear();
        }
    }

    private static final class FrameTrace implements Window.OnFrameMetricsAvailableListener {
        private final ArrayList<FrameMetrics> frames = new ArrayList<>();
        private int dropped;

        @Override
        public void onFrameMetricsAvailable(Window window, FrameMetrics metrics, int missed) {
            frames.add(new FrameMetrics(metrics));
            dropped += missed;
        }

        private double p95(int stage) {
            ArrayList<Long> durations = new ArrayList<>();
            for (FrameMetrics frame : frames) durations.add(frame.getMetric(stage));
            Collections.sort(durations);
            return durations.get((int) Math.ceil(0.95 * durations.size()) - 1) / 1_000_000.0;
        }

        void report() {
            if (frames.isEmpty()) return;
            Log.i("NumberlinkDrag", "Android frames=" + frames.size() + " missedReports=" + dropped
                + " p95Ms total=" + p95(FrameMetrics.TOTAL_DURATION)
                + " delay=" + p95(FrameMetrics.UNKNOWN_DELAY_DURATION)
                + " input=" + p95(FrameMetrics.INPUT_HANDLING_DURATION)
                + " draw=" + p95(FrameMetrics.DRAW_DURATION)
                + " sync=" + p95(FrameMetrics.SYNC_DURATION)
                + " commands=" + p95(FrameMetrics.COMMAND_ISSUE_DURATION)
                + " swap=" + p95(FrameMetrics.SWAP_BUFFERS_DURATION)
                + (android.os.Build.VERSION.SDK_INT >= 31 ? " gpu=" + p95(FrameMetrics.GPU_DURATION) : ""));
        }
    }

    private long measuredStroke(ActivityScenario<MainActivity> scenario, float x, float y, float pitch)
            throws InterruptedException {
        FrameTrace frames = new FrameTrace();
        HandlerThread thread = new HandlerThread("NumberlinkFrames");
        thread.start();
        try {
            scenario.onActivity(activity -> activity.getWindow().addOnFrameMetricsAvailableListener(
                frames, new Handler(thread.getLooper())));
            return stroke(x, y, pitch, 162);
        } finally {
            scenario.onActivity(activity -> activity.getWindow().removeOnFrameMetricsAvailableListener(frames));
            thread.quitSafely();
            thread.join(1000);
            if (!thread.isAlive()) frames.report();
        }
    }

    private long stroke(float x, float y, float pitch, int moves) {
        long start = SystemClock.uptimeMillis();
        touch(start, MotionEvent.ACTION_DOWN, x, y);
        long previous = SystemClock.uptimeMillis();
        long first = previous;
        // Repeated reversals exercise extension and backtracking without auto-finishing.
        for (int i = 1; i <= moves; i++) {
            int column = 18 - Math.abs(i % 36 - 18);
            long delay = previous + Math.round(FRAME_MS) - SystemClock.uptimeMillis();
            if (delay > 0) SystemClock.sleep(delay);
            previous = SystemClock.uptimeMillis();
            touch(start, MotionEvent.ACTION_MOVE, x + pitch * column, y);
            trace.sampleGap(previous);
        }
        Log.i("NumberlinkDrag", "Injected " + moves + " moves in " + (previous - first) + " ms");
        SystemClock.sleep(200);
        return start;
    }

    private void awaitPresentation(ActivityScenario<MainActivity> scenario) throws InterruptedException {
        CountDownLatch presented = new CountDownLatch(1);
        scenario.onActivity(activity -> {
            WebView view = activity.getBridge().getWebView();
            view.postVisualStateCallback(1, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    view.postOnAnimation(() -> view.postOnAnimation(presented::countDown));
                }
            });
        });
        assertTrue("WebView did not present the board", presented.await(5, TimeUnit.SECONDS));
        SystemClock.sleep(ViewConfiguration.getDoubleTapTimeout());
        instrumentation.waitForIdleSync();
    }

    private JSONObject awaitInput(ActivityScenario<MainActivity> scenario, int[] offset) throws Exception {
        awaitWindowFocus(scenario);
        for (int i = 0; i < 40; i++) {
            SystemClock.sleep(250);
            JSONObject board = read(scenario, "window.numberlinkProbe?.bounds() ?? {}");
            if (!board.has("pitch")) continue;
            scenario.onActivity(activity -> activity.getBridge().getWebView().getLocationOnScreen(offset));
            if (board.getBoolean("inputReady")) {
                awaitPresentation(scenario);
                scenario.onActivity(activity -> activity.getBridge().getWebView().getLocationOnScreen(offset));
                return read(scenario, "window.numberlinkProbe.bounds()");
            }
            float x = offset[0] + (float) board.getDouble("probeX");
            float y = offset[1] + (float) board.getDouble("probeY");
            long start = SystemClock.uptimeMillis();
            touch(start, MotionEvent.ACTION_DOWN, x, y);
            touch(start, MotionEvent.ACTION_UP, x, y);
        }
        throw new AssertionError("WebView did not receive a tap below the board");
    }

    private JSONObject control(ActivityScenario<MainActivity> scenario, InputTrace trace,
            float x, float y, float pitch, String mode) throws Exception {
        read(scenario, "window.numberlinkProbe.startControl('" + mode + "')");
        awaitPresentation(scenario);
        long start = measuredStroke(scenario, x, y, pitch);
        scenario.onActivity(activity -> Log.i("NumberlinkDrag",
            mode + " unbuffered: " + activity.requestedUnbufferedInput()));
        touch(start, MotionEvent.ACTION_UP, x + pitch * 18, y);
        scenario.onActivity(activity -> trace.report());
        JSONObject metrics = read(scenario, "window.controlMetrics()");
        Log.i("NumberlinkDrag", mode + " control " + metrics);
        return metrics;
    }

    @Test
    public void traceDenseBoard() throws Exception {
        int flags = instrumentation.getTargetContext().getApplicationInfo().flags;
        Log.i("NumberlinkDrag", "Debuggable app: " + ((flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0));
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            int[] offset = new int[2];
            JSONObject board = awaitInput(scenario, offset);
            Log.i("NumberlinkDrag", "Bounds " + board);
            float pitch = (float) board.getDouble("pitch");
            float x = offset[0] + (float) board.getDouble("x");
            float y = offset[1] + (float) board.getDouble("y");
            scenario.onActivity(activity -> trace.activity = activity);
            scenario.onActivity(activity -> activity.getBridge().getWebView().setOnTouchListener(trace));
            Log.i("NumberlinkDrag", "Bridge " + read(scenario,
                "({ platform: window.Capacitor?.getPlatform?.(), drawing: window.Capacitor?.isPluginAvailable?.('DrawingInput') })"));
            JSONObject metrics = boardStroke(scenario, trace, x, y, pitch, "");
            JSONObject second = boardStroke(scenario, trace, x, y, pitch, "Repeat ");
            JSONObject baseline = control(scenario, trace, x, y, pitch, "raw");
            JSONObject input = control(scenario, trace, x, y, pitch, "input");
            JSONObject inputRepeat = control(scenario, trace, x, y, pitch, "input");
            JSONObject rawRepeat = control(scenario, trace, x, y, pitch, "raw");
            JSONObject after = boardStroke(scenario, trace, x, y, pitch, "After controls ");
            scenario.onActivity(activity -> trace.trial = new DragSurface(activity, x, y, pitch));
            try {
                control(scenario, trace, x, y, pitch, "surface");
                control(scenario, trace, x, y, pitch, "surface");
                CountDownLatch ready = new CountDownLatch(1);
                scenario.onActivity(activity -> trace.trial.connect(activity.getBridge().getWebView(), ready));
                assertTrue("Surface channel unavailable", ready.await(5, TimeUnit.SECONDS));
                for (int i = 1; i <= 4; i++) {
                    boolean partial = i == 2 || i == 3;
                    scenario.onActivity(activity -> trace.trial.partial = partial);
                    JSONObject result = boardStroke(scenario, trace, x, y, pitch, "Validated surface " + i + " ");
                    assertEquals("Surface endpoint", 18, result.getInt("postedColumn"));
                    assertEquals("Unacknowledged draws", result.getInt("updates"), result.getInt("posts"));
                    assertTrue("Missing surface draws", result.getInt("posts") >= 100);
                    trace.trial.checkVisibleStroke();
                }
            } finally {
                scenario.onActivity(activity -> {
                    trace.trial.detach();
                    trace.trial = null;
                });
            }
            scenario.onActivity(activity -> activity.getBridge().getWebView().setOnTouchListener(null));
            for (JSONObject sample : new JSONObject[]{baseline, rawRepeat, input, inputRepeat}) {
                assertTrue("Missing control moves", sample.getInt("moves") >= 100);
            }
            assertStroke(metrics, baseline);
            assertStroke(second, baseline);
            assertStroke(after, rawRepeat);
        }
    }

    private JSONObject boardStroke(ActivityScenario<MainActivity> scenario, InputTrace trace,
            float x, float y, float pitch, String label) throws Exception {
        if (!label.isEmpty()) {
            awaitPresentation(scenario);
            read(scenario, "window.numberlinkProbe.repeat()");
        }
        long start = measuredStroke(scenario, x, y, pitch);
        AtomicBoolean unbuffered = new AtomicBoolean();
        scenario.onActivity(activity -> unbuffered.set(activity.requestedUnbufferedInput()));
        JSONObject metrics = read(scenario, "window.numberlinkProbe.metrics()");
        metrics.put("unbuffered", unbuffered.get());
        Log.i("NumberlinkDrag", label + metrics);
        touch(start, MotionEvent.ACTION_UP, x + pitch * 18, y);
        scenario.onActivity(activity -> trace.report());
        return metrics;
    }

    private void assertStroke(JSONObject metrics, JSONObject baseline) throws Exception {
        assertTrue("Drawing input bridge was not activated", metrics.getBoolean("unbuffered"));
        assertEquals("Android cancelled the stroke", 0, metrics.getInt("cancelled"));
        assertEquals("WebView pointer type", "touch", metrics.getString("pointerType"));
        assertEquals("Accepted touch strokes", 1, metrics.getInt("starts"));
        assertEquals("Last touched column", 18, metrics.getInt("column"));
        assertTrue("Stroke tip off the line", metrics.getBoolean("markerAligned"));
        assertTrue("Live renderer inactive", metrics.getBoolean("direct"));
        assertTrue("Canvas stroke or tip missing or misaligned", metrics.getBoolean("canvasAligned"));
        assertTrue("Missing stroke updates", metrics.getInt("updates") >= 100);
        assertTrue("p95 pointer handling to path exceeded a 60 Hz frame: " + metrics,
            metrics.getDouble("p95ProcessingMs") <= FRAME_MS);
        assertTrue("p95 animation frame missed 60 Hz: " + metrics,
            metrics.getDouble("p95FrameMs") <= 1.5 * FRAME_MS);
        assertTrue("p95 input-to-path exceeded a 60 Hz frame: " + metrics + " SVG control " + baseline,
            metrics.getDouble("p95Ms") <= FRAME_MS);
        JSONObject startup = metrics.getJSONArray("halfSeconds").getJSONObject(0);
        assertTrue("Stroke stalled in the first 500 ms: " + startup,
            startup.getInt("updates") > 0 && startup.getDouble("p95Ms") <= 3 * FRAME_MS);
        for (int i = 0; i < 5; i++) {
            JSONObject move = metrics.getJSONObject("startup").getJSONArray("moves").getJSONObject(i);
            assertTrue("Initial stroke update stalled: " + move,
                move.getDouble("dispatchMs") + move.getDouble("processingMs") <= 3 * FRAME_MS);
        }
    }
}
