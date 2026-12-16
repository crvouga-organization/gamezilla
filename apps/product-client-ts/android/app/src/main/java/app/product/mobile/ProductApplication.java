package app.product.mobile;

import android.app.Application;
import android.content.Context;
import androidx.appcompat.app.AppCompatDelegate;

public class ProductApplication extends Application {
    static final String PREFS = "ui.theme";
    static final String PREFERENCE = "preference";

    @Override
    public void onCreate() {
        applyStoredTheme(this);
        super.onCreate();
    }

    static void applyStoredTheme(Context context) {
        AppCompatDelegate.setDefaultNightMode(nightMode(read(context)));
    }

    static void save(Context context, String preference) {
        String value =
            "light".equals(preference) || "dark".equals(preference)
                ? preference
                : "system";
        context
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(PREFERENCE, value)
            .apply();
    }

    private static String read(Context context) {
        return context
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(PREFERENCE, "system");
    }

    private static int nightMode(String preference) {
        if ("light".equals(preference)) return AppCompatDelegate.MODE_NIGHT_NO;
        if ("dark".equals(preference)) return AppCompatDelegate.MODE_NIGHT_YES;
        return AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM;
    }
}
