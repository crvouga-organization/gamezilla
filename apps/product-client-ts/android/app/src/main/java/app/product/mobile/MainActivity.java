package app.product.mobile;

import android.graphics.Color;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.View;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {

    private boolean drawing;
    private boolean unbuffered;
    private boolean ownsDrawingLayer;
    private final RectF drawingBounds = new RectF();
    private final int[] webViewPosition = new int[2];

    boolean requestedUnbufferedInput() {
        return unbuffered;
    }

    private void updateDrawingLayer() {
        View view = getBridge().getWebView();
        if (drawingBounds.isEmpty()) {
            if (ownsDrawingLayer && view.getLayerType() == View.LAYER_TYPE_HARDWARE) {
                view.setLayerType(View.LAYER_TYPE_NONE, null);
            }
            ownsDrawingLayer = false;
        } else if (view.isHardwareAccelerated() && view.getLayerType() == View.LAYER_TYPE_NONE) {
            view.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            ownsDrawingLayer = true;
        }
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
                activity.updateDrawingLayer();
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
