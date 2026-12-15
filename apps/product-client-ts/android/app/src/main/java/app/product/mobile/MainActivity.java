package app.product.mobile;

import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.view.MotionEvent;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {

    private boolean drawing;

    @CapacitorPlugin(name = "DrawingInput")
    public static class DrawingInputPlugin extends Plugin {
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
        if (action == MotionEvent.ACTION_MOVE && drawing) {
            getBridge().getWebView().requestUnbufferedDispatch(event);
            if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                Log.d("DrawingInput", "Requested unbuffered stroke delivery");
            }
            drawing = false;
        } else if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_CANCEL
                || action == MotionEvent.ACTION_UP) {
            drawing = false;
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
