package app.product.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.pm.ApplicationInfo;
import android.graphics.Bitmap;
import android.hardware.SyncFence;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Log;
import android.view.Choreographer;
import android.view.FrameMetrics;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.Window;
import android.webkit.WebView;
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
        long sampled = System.nanoTime();
        long eventTime = SystemClock.uptimeMillis();
        if (action == MotionEvent.ACTION_MOVE) samples.put(eventTime - start, sampled);
        MotionEvent event = MotionEvent.obtain(start, eventTime, action, 1,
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

    private final java.util.Map<Long, Long> samples = new java.util.concurrent.ConcurrentHashMap<>();
    private volatile java.util.List<Double> presentations;
    private final ArrayList<Long> commitNanos = new ArrayList<>();
    private final ArrayList<Long> inputs = new ArrayList<>();
    private final ArrayList<Long> posts = new ArrayList<>();
    private final ArrayList<Long> arrivals = new ArrayList<>();
    private final ArrayList<Long> drawStarts = new ArrayList<>();

    private final Object metricsLock = new Object();
    private final ArrayList<Long> readyTimes = new ArrayList<>();

    private void checkPixels(float x, float y, float pitch) {
        Bitmap pixels = input.takeScreenshot();
        assertTrue("Missing composited screen", pixels != null);
        try {
            int row = Math.round(y);
            int ink = pixels.getPixel(Math.round(x + pitch), row);
            int background = pixels.getPixel(Math.round(x + pitch), Math.round(y + .36f * pitch));
            assertTrue("No stroke contrast", ink != background);
            assertTrue("Endpoint obscured", pixels.getPixel(Math.round(x), Math.round(y + .24f * pitch)) != ink);
            for (int col = 1; col <= 18; col++) {
                assertEquals("Missing stroke at column " + col, ink,
                    pixels.getPixel(Math.round(x + col * pitch), row));
            }
            int tip = Math.round(x + 18 * pitch);
            assertEquals("Missing round tip", ink, pixels.getPixel(tip, Math.round(y + .19f * pitch)));
            assertTrue("Stroke past tip", pixels.getPixel(Math.round(x + 18.48f * pitch), row) != ink);
        } finally {
            pixels.recycle();
        }
    }

    private static Long findClosestSample(java.util.Map<Long, Long> samples, long offset) {
        Long exact = samples.get(offset);
        if (exact != null) return exact;
        Long before = samples.get(offset - 1);
        if (before != null) return before;
        return samples.get(offset + 1);
    }

    private static boolean removeClosestOffset(ArrayList<Long> unmatched, long target) {
        if (unmatched.remove(Long.valueOf(target))) return true;
        if (unmatched.remove(Long.valueOf(target - 1))) return true;
        return unmatched.remove(Long.valueOf(target + 1));
    }

    private void measurePosts(JSONObject metrics, long start) throws Exception {
        instrumentation.waitForIdleSync();
        org.json.JSONArray offsets = metrics.getJSONArray("offsets");
        metrics.remove("offsets");
        ArrayList<Double> displayed = new ArrayList<>(presentations);
        Collections.sort(displayed);
        metrics.put("presentations", displayed.size());
        if (!displayed.isEmpty()) metrics.put("p95InputToPresentMs", displayed.get((int) Math.ceil(.95 * displayed.size()) - 1));
        synchronized (metricsLock) {
            metrics.put("posts", posts.size());
            ArrayList<Long> unmatched = new ArrayList<>(inputs);
            int missing = 0;
            for (int i = 0; i < offsets.length(); i++) {
                if (!removeClosestOffset(unmatched, Math.round(offsets.getDouble(i)))) missing++;
            }
            metrics.put("missingCommits", missing);
            if (posts.isEmpty()) return;
            ArrayList<Double> elapsed = new ArrayList<>();
            ArrayList<Long> coarse = new ArrayList<>();
            ArrayList<Long> delivery = new ArrayList<>();
            ArrayList<Long> render = new ArrayList<>();
            ArrayList<Long> ready = new ArrayList<>();
            ArrayList<Long> wait = new ArrayList<>();
            ArrayList<Long> paint = new ArrayList<>();
            for (int i = 0; i < posts.size(); i++) {
                long offset = inputs.get(i);
                Long sample = findClosestSample(samples, offset);
                if (sample == null) throw new AssertionError("Unknown input offset " + offset);
                elapsed.add((commitNanos.get(i) - sample) / 1_000_000.0);
                coarse.add(posts.get(i) - start - offset);
                delivery.add(arrivals.get(i) - start - offset);
                render.add(posts.get(i) - arrivals.get(i));
                wait.add(drawStarts.get(i) - arrivals.get(i));
                paint.add(readyTimes.get(i) - drawStarts.get(i));
                ready.add(readyTimes.get(i) - start - offset);
            }
            metrics.put("firstPosts", new org.json.JSONArray(elapsed.subList(0, Math.min(5, elapsed.size()))));
            metrics.put("firstDrawMs", new org.json.JSONArray(render.subList(0, Math.min(5, render.size()))));
            Collections.sort(delivery);
            Collections.sort(render);
            Collections.sort(ready);
            Collections.sort(wait);
            Collections.sort(paint);
            Collections.sort(elapsed);
            Collections.sort(coarse);
            int index = (int) Math.ceil(elapsed.size() * .95) - 1;
            metrics.put("p95InputToCommitMs", elapsed.get(index));
            metrics.put("p95UptimeToCommitMs", coarse.get(index));
            metrics.put("p95InputToMessageMs", delivery.get(index));
            metrics.put("p95DrawMs", render.get(index));
            metrics.put("p95RenderWaitMs", wait.get(index));
            metrics.put("p95InputToReadyMs", ready.get(index));
            metrics.put("transactions", new java.util.HashSet<>(readyTimes).size());
            metrics.put("p95PaintMs", paint.get(index));
        }
    }

    private final InputTrace trace = new InputTrace();

    private static final class InputTrace implements View.OnTouchListener {
        private MainActivity activity;
        private final ArrayList<Long> delays = new ArrayList<>();
        private final ArrayList<Long> offsets = new ArrayList<>(5);
        private final ArrayList<Long> oldestOffsets = new ArrayList<>(5);

        @Override
        public boolean onTouch(View view, MotionEvent event) {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                Log.i("NumberlinkDrag", "Unbuffered at down: " + activity.requestedUnbufferedInput());
            }
            if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                delays.add(SystemClock.uptimeMillis() - event.getEventTime());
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
            Handler handler = new Handler(thread.getLooper());
            scenario.onActivity(activity -> activity.getWindow().addOnFrameMetricsAvailableListener(frames, handler));
            // Use a display clock independent of the app's main thread. A 17 ms sleep
            // drifts through every vsync phase and adds scheduler delay on each move.
            ArrayBlockingQueue<Choreographer> clocks = new ArrayBlockingQueue<>(1);
            handler.post(() -> clocks.offer(Choreographer.getInstance()));
            Choreographer clock = clocks.poll(5, TimeUnit.SECONDS);
            if (clock == null) throw new AssertionError("No display clock for touch injection");
            return stroke(clock, x, y, pitch, 162);
        } finally {
            scenario.onActivity(activity -> activity.getWindow().removeOnFrameMetricsAvailableListener(frames));
            thread.quitSafely();
            thread.join(1000);
            if (!thread.isAlive()) frames.report();
        }
    }

    private long stroke(Choreographer clock, float x, float y, float pitch, int moves)
            throws InterruptedException {
        ArrayBlockingQueue<Long> ticks = new ArrayBlockingQueue<>(1);
        Choreographer.FrameCallback tick = ticks::offer;
        long halfFrameNanos = Math.round(FRAME_MS * 500_000);
        samples.clear();
        long start = SystemClock.uptimeMillis();
        touch(start, MotionEvent.ACTION_DOWN, x, y);
        long first = SystemClock.uptimeMillis();
        // Repeated reversals exercise extension and backtracking without auto-finishing.
        for (int i = 1; i <= moves; i++) {
            int column = 18 - Math.abs(i % 36 - 18);
            clock.postFrameCallback(tick);
            Long frame = ticks.poll(1, TimeUnit.SECONDS);
            if (frame == null) throw new AssertionError("Display clock stalled");
            // Sample between display ticks so injection does not contend with every
            // frame callback. Use the frame timestamp to avoid accumulating wakeup lag.
            long remaining = frame + halfFrameNanos - System.nanoTime();
            if (remaining > 0) TimeUnit.NANOSECONDS.sleep(remaining);
            touch(start, MotionEvent.ACTION_MOVE, x + pitch * column, y);
        }
        long elapsed = SystemClock.uptimeMillis() - first;
        Log.i("NumberlinkDrag", "Injected " + moves + " moves in " + elapsed + " ms");
        assertTrue("Touch injection fell below dense stroke cadence", elapsed <= moves * FRAME_MS * 1.2);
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
            nativeControl(scenario, x, y, pitch);
            JSONObject input = control(scenario, trace, x, y, pitch, "input");
            nativeControl(scenario, x, y, pitch);
            JSONObject rawRepeat = control(scenario, trace, x, y, pitch, "raw");
            // Separate the SVG workload from the final board measurement. The
            // input-only control still measures dispatch while queued draws drain.
            JSONObject inputRepeat = control(scenario, trace, x, y, pitch, "input");
            JSONObject after = boardStroke(scenario, trace, x, y, pitch, "After controls ");
            scenario.onActivity(activity -> activity.getBridge().getWebView().setOnTouchListener(null));
            for (JSONObject sample : new JSONObject[]{baseline, rawRepeat, input, inputRepeat}) {
                assertTrue("Missing control moves", sample.getInt("moves") >= 100);
            }
            checkDirections(scenario, x, y, pitch);
            Log.i("NumberlinkDrag", "All four strip directions passed screen checks");
            assertStroke(metrics, baseline);
            assertStroke(second, baseline);
            assertStroke(after, rawRepeat);
        }
    }

    private void checkDirections(ActivityScenario<MainActivity> scenario, float x, float y, float pitch) {
        for (int[] direction : new int[][]{{1, 0}, {-1, 0}, {0, 1}, {0, -1}}) {
            int dx = direction[0], dy = direction[1];
            String end = (950 + 600 * dx) + "," + (950 + 600 * dy);
            scenario.onActivity(activity -> activity.strokeSurface.render("20;20;16711680;0;950,950 " + end, 0));
            SystemClock.sleep(200);
            Bitmap pixels = input.takeScreenshot();
            try {
                for (float step : new float[]{1, 3, 5, 6, 6.18f, 6.5f, -1}) {
                    int px = Math.round(x + pitch * (9 + dx * step));
                    int py = Math.round(y + pitch * (9 + dy * step));
                    assertEquals("Segment to " + end + " at " + step, step > 0 && step < 6.5f,
                        pixels.getPixel(px, py) == android.graphics.Color.RED);
                }
            } finally {
                pixels.recycle();
                scenario.onActivity(activity -> activity.strokeSurface.clearStroke());
            }
        }
    }

    private void observePosts(ActivityScenario<MainActivity> scenario) {
        synchronized (metricsLock) {
            inputs.clear();
            posts.clear();
            commitNanos.clear();
            arrivals.clear();
            drawStarts.clear();
            readyTimes.clear();
        }
        Handler events = new Handler(instrumentation.getTargetContext().getMainLooper());
        java.util.List<Double> displayed = Collections.synchronizedList(new ArrayList<>());
        presentations = displayed;
        scenario.onActivity(activity -> activity.onStrokePosted = (t, offset, received, started, ready) -> {
            if (android.os.Build.VERSION.SDK_INT >= 35) t.addTransactionCompletedListener(Runnable::run, stats -> {
                SyncFence fence = stats.getPresentFence();
                if (fence == null) return;
                events.postDelayed(() -> {
                    try (fence) {
                        if (displayed != presentations) return;
                        long signal = fence.getSignalTime();
                        Long sample = findClosestSample(samples, offset);
                        if (sample != null && signal >= sample && signal != SyncFence.SIGNAL_TIME_PENDING)
                            displayed.add((signal - sample) / 1_000_000.0);
                    }
                }, 50);
            });
            t.addTransactionCommittedListener(Runnable::run, () -> {
                long nanos = System.nanoTime();
                long committed = SystemClock.uptimeMillis();
                events.post(() -> {
                    synchronized (metricsLock) {
                        inputs.add(offset);
                        posts.add(committed);
                        commitNanos.add(nanos);
                        arrivals.add(received);
                        drawStarts.add(started);
                        readyTimes.add(ready);
                    }
                });
            });
        });
    }

    // Use the same layers and motion stream without a WebView round trip or puzzle logic.
    private void nativeControl(ActivityScenario<MainActivity> scenario, float x, float y, float pitch)
            throws Exception {
        read(scenario, "window.numberlinkProbe.startControl('input')");
        awaitPresentation(scenario);
        observePosts(scenario);
        org.json.JSONArray offsets = new org.json.JSONArray();
        scenario.onActivity(activity -> activity.getBridge().getWebView().setOnTouchListener((view, event) -> {
            trace.onTouch(view, event);
            String style = "20;20;16711680;0;";
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                activity.strokeSurface.render(style + "pair,0,19", 0);
            } else if (event.getActionMasked() == MotionEvent.ACTION_MOVE) {
                int col = Math.round((event.getRawX() - x) / pitch);
                offsets.put(event.getEventTime() - event.getDownTime());
                String vertices = col == 0 ? "50,50" : "50,50 " + (50 + 100 * col) + ",50";
                activity.strokeSurface.render(style + vertices, event.getEventTime() - event.getDownTime());
            }
            return false;
        }));
        long start = measuredStroke(scenario, x, y, pitch);
        scenario.onActivity(activity -> {
            activity.onStrokePosted = null;
            activity.getBridge().getWebView().setOnTouchListener(trace);
        });
        JSONObject metrics = read(scenario, "window.controlMetrics()");
        metrics.put("offsets", offsets);
        metrics.put("delivered", offsets.length());
        measurePosts(metrics, start);
        Log.i("NumberlinkDrag", "native control " + metrics);
        checkPixels(x, y, pitch);
        touch(start, MotionEvent.ACTION_UP, x + pitch * 18, y);
        scenario.onActivity(activity -> trace.report());
        assertTrue("Missing native control moves", offsets.length() >= 100);
        assertEquals("Missing native control commits", offsets.length(), posts.size());
    }

    private JSONObject boardStroke(ActivityScenario<MainActivity> scenario, InputTrace trace,
            float x, float y, float pitch, String label) throws Exception {
        if (!label.isEmpty()) {
            awaitPresentation(scenario);
            read(scenario, "window.numberlinkProbe.repeat()");
        }
        observePosts(scenario);
        long start = measuredStroke(scenario, x, y, pitch);
        AtomicBoolean unbuffered = new AtomicBoolean();
        AtomicBoolean reusedInk = new AtomicBoolean();
        AtomicBoolean inkWorker = new AtomicBoolean();
        int[] confirmed = new int[1], submitted = new int[1];
        scenario.onActivity(activity -> {
            unbuffered.set(activity.requestedUnbufferedInput());
            if (activity.strokeSurface != null) {
                confirmed[0] = activity.strokeSurface.confirmed;
                submitted[0] = activity.strokeSurface.submitted;
            }
            inkWorker.set(activity.strokeSurface != null && activity.strokeSurface.inkWorker);
            reusedInk.set(activity.strokeSurface != null && activity.strokeSurface.reusedInk);
        });
        JSONObject metrics = read(scenario, "window.numberlinkProbe.metrics()");
        scenario.onActivity(activity -> activity.onStrokePosted = null);
        measurePosts(metrics, start);
        metrics.put("unbuffered", unbuffered.get());
        metrics.put("reusedInk", reusedInk.get());
        metrics.put("inkWorker", inkWorker.get());
        metrics.put("confirmed", confirmed[0]);
        metrics.put("submitted", submitted[0]);
        Log.i("NumberlinkDrag", label + metrics);
        if (metrics.getBoolean("nativeStroke")) checkPixels(x, y, pitch);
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
        assertTrue("Native renderer inactive", metrics.getBoolean("nativeStroke"));
        assertEquals("Uncommitted native transactions", metrics.getInt("submitted"), metrics.getInt("posts"));
        assertEquals("Missing native posts", 0, metrics.getInt("missingCommits"));
        assertTrue("Input to surface commit exceeded one frame: " + metrics,
            metrics.getDouble("p95InputToCommitMs") <= FRAME_MS);
        for (int i = 0; i < 5; i++) {
            double delay = metrics.getJSONArray("firstPosts").getDouble(i);
            assertTrue("Initial surface commit stalled: " + delay, delay >= 0 && delay <= 3 * FRAME_MS);
        }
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
