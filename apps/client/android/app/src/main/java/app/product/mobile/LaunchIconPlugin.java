package app.product.mobile;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Switches between pre-bundled launcher aliases. Only the variants
// generated into res/mipmap-* can be selected; new artwork requires a
// native build. The target alias is enabled before the previous one is
// disabled, so the app never disappears from the launcher.
@CapacitorPlugin(name = "LaunchIcon")
public class LaunchIconPlugin extends Plugin {
    private static final String PREFS = "launch-icon";
    private static final String KEY_CURRENT = "current";
    private static final String DEFAULT = "violet";

    private static final java.util.Map<String, String> ALIASES =
        java.util.Map.of(
            "violet", "LaunchAliasViolet",
            "ink", "LaunchAliasInk",
            "paper", "LaunchAliasPaper");

    @PluginMethod
    public void set(PluginCall call) {
        String variant = call.getString("variant");
        if (variant == null || !ALIASES.containsKey(variant)) {
            call.reject("Unknown launch icon variant");
            return;
        }
        SharedPreferences prefs =
            getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String current = prefs.getString(KEY_CURRENT, DEFAULT);
        if (variant.equals(current)) {
            call.resolve();
            return;
        }
        PackageManager pm = getContext().getPackageManager();
        String packageName = getContext().getPackageName();
        try {
            pm.setComponentEnabledSetting(
                new ComponentName(packageName, packageName + "." + ALIASES.get(variant)),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP);
            pm.setComponentEnabledSetting(
                new ComponentName(packageName, packageName + "." + ALIASES.get(current)),
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP);
        } catch (RuntimeException error) {
            call.reject(error.getMessage());
            return;
        }
        prefs.edit().putString(KEY_CURRENT, variant).apply();
        call.resolve();
    }
}
