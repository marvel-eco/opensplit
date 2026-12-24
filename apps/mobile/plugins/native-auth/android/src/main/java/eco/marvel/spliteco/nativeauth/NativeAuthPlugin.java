package eco.marvel.spliteco.nativeauth;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.Locale;

/**
 * SplitEco's sign-in bridge (epic mobile-apps, MB-3, design §3).
 *
 * signIn opens the OAuth start URL in a Chrome Custom Tab (the system sheet
 * Google accepts). The server finishes by redirecting to spliteco://auth, which
 * the app's intent filter delivers back here through handleOnNewIntent. If the
 * person closes the tab instead, the app resumes with no link, and the call is
 * rejected with "cancelled".
 *
 * googleCard (MB-26) shows Google's own account card over the app instead, and
 * returns the ID token the server already checks for the website. signIn stays
 * the way in when the card can't be shown.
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

    /**
     * Google's account card, over the app. Resolves with {credential: ID token};
     * rejects with code CANCELLED when the person closed it, and UNAVAILABLE when
     * it can't be used here (no Google Play services, or this build's signing key
     * isn't registered with Google), so the page can fall back to signIn.
     */
    @PluginMethod
    public void googleCard(PluginCall call) {
        String clientId = call.getString("clientId");
        if (clientId == null || clientId.isEmpty()) {
            call.reject("A Google client id is required", "UNAVAILABLE");
            return;
        }
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build())
            .build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(),
            request,
            null,
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    try {
                        Credential c = response.getCredential();
                        if (!(c instanceof CustomCredential)
                            || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                            call.reject("Not a Google credential", "UNAVAILABLE");
                            return;
                        }
                        JSObject ret = new JSObject();
                        ret.put("credential", GoogleIdTokenCredential.createFrom(c.getData()).getIdToken());
                        call.resolve(ret);
                    } catch (Exception ex) {
                        call.reject("Google's answer could not be read", "UNAVAILABLE", ex);
                    }
                }

                @Override
                public void onError(GetCredentialException ex) {
                    boolean closed = ex instanceof GetCredentialCancellationException && !isReauthFailure(ex);
                    call.reject(String.valueOf(ex.getMessage()), closed ? "CANCELLED" : "UNAVAILABLE", ex);
                }
            }
        );
    }

    /** Play services reports a key it doesn't know as a cancellation, "[16] Account reauth failed". */
    private static boolean isReauthFailure(GetCredentialException ex) {
        String m = ex.getMessage();
        return m != null && m.toLowerCase(Locale.ROOT).contains("reauth");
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
