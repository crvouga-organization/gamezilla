package app.product.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import com.getcapacitor.PluginCall;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.junit.Test;

public class StoreBillingPluginTest {
    private static final class Call extends PluginCall {
        String failure;
        int rejections;

        Call() {
            super(null, "StoreBilling", "id", "purchase", null);
        }

        @Override
        public String getString(String key) {
            return "productId".equals(key) ? "subscription" : "account";
        }

        @Override
        public void reject(String message) {
            failure = message;
            rejections++;
        }
    }

    private static final class DelayedStore extends StoreBillingPlugin {
        final List<Consumer<String>> failures = new ArrayList<>();
        boolean unavailable;

        @Override
        void startPurchase(PluginCall call, String productId, String accountId, Consumer<String> onError) {
            if (unavailable) throw new IllegalStateException();
            failures.add(onError);
        }
    }

    @Test
    public void aSlowLookupReservesTheCallerAndStaleErrorsCannotReleaseTheNextCaller() {
        DelayedStore store = new DelayedStore();
        Call first = new Call();
        Call second = new Call();
        store.purchase(first);
        store.purchase(second);
        assertEquals(1, store.failures.size());
        assertNull(first.failure);
        assertEquals("A Play Billing purchase is already in progress", second.failure);
        store.failures.get(0).accept("offline");
        assertEquals("offline", first.failure);
        Call retry = new Call();
        store.purchase(retry);
        store.failures.get(0).accept("late");
        assertEquals(1, first.rejections);
        assertNull(retry.failure);
        store.purchase(new Call());
        assertEquals(2, store.failures.size());
        store.failures.get(1).accept("no offer");
        assertEquals("no offer", retry.failure);
    }

    @Test
    public void failedSetupReleasesTheCallerForARetry() {
        DelayedStore store = new DelayedStore();
        store.unavailable = true;
        Call call = new Call();
        store.purchase(call);
        assertEquals(1, call.rejections);
        store.unavailable = false;
        store.purchase(new Call());
        assertEquals(1, store.failures.size());
    }
}
