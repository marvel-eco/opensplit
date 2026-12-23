package eco.marvel.spliteco.nativeauth;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * SplitEco's sign-in bridge (epic mobile-apps, MB-3, design §3).
 *
 * signIn opens the OAuth start URL in a Chrome Custom Tab (the system sheet
 * Google accepts). The server finishes by redirecting to spliteco://auth, which
 * the app's intent filter delivers back here through handleOnNewIntent. If the
 * person closes the tab instead, the app resumes with no link, and the call is
 * rejected with "cancelled".
 *
 * setToken / getToken keep a copy of the session in EncryptedSharedPreferences,
 * so clearing the web view's storage does not sign the person out.
 */
@CapacitorPlugin(name = "NativeAuth")
public class NativeAuthPlugin extends Plugin {

    private static final String SCHEME = "spliteco";
    private static final String PREFS = "spliteco_session";
    private static final String KEY = "token";

    private String pendingCallId;

    @PluginMethod
    public void signIn(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("An https start URL is required");
            return;
        }
        rejectPending("superseded");
        bridge.saveCall(call);
        pendingCallId = call.getCallbackId();
        new CustomTabsIntent.Builder().build().launchUrl(getActivity(), Uri.parse(url));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !SCHEME.equals(data.getScheme()) || pendingCallId == null) return;
        PluginCall call = bridge.getSavedCall(pendingCallId);
        pendingCallId = null;
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("url", data.toString());
        call.resolve(ret);
        bridge.releaseCall(call);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (pendingCallId == null) return;
        // A returning spliteco:// link arrives as a new intent around the same
        // time as this resume; give it a moment before calling it a cancel.
        final String id = pendingCallId;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (id.equals(pendingCallId)) rejectPending("cancelled");
        }, 800);
    }

    private void rejectPending(String reason) {
        if (pendingCallId == null) return;
        PluginCall call = bridge.getSavedCall(pendingCallId);
        pendingCallId = null;
        if (call != null) {
            call.reject(reason, reason.toUpperCase());
            bridge.releaseCall(call);
        }
    }

    private SharedPreferences prefs() throws Exception {
        try {
            return open();
        } catch (Exception unreadable) {
            // MB-23: a copy restored from a backup or another phone was encrypted
            // with a key this phone doesn't have, and stays unreadable for good.
            // Start the storage again; the person signs in once more.
            getContext().deleteSharedPreferences(PREFS);
            return open();
        }
    }

    private SharedPreferences open() throws Exception {
        Context ctx = getContext();
        String master = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC);
        return EncryptedSharedPreferences.create(
            PREFS,
            master,
            ctx,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    @PluginMethod
    public void setToken(PluginCall call) {
        try {
            String token = call.getString("token");
            SharedPreferences.Editor e = prefs().edit();
            if (token == null || token.isEmpty()) e.remove(KEY);
            else e.putString(KEY, token);
            e.apply();
            call.resolve();
        } catch (Exception ex) {
            call.reject("Secure storage write failed", ex);
        }
    }

    @PluginMethod
    public void getToken(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            String token = prefs().getString(KEY, null);
            ret.put("token", token == null ? JSObject.NULL : token);
        } catch (Exception ex) {
            ret.put("token", JSObject.NULL);
        }
        call.resolve(ret);
    }
}
