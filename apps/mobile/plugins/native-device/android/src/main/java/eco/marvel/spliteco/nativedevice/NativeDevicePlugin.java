package eco.marvel.spliteco.nativedevice;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.ContactsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.google.android.gms.auth.api.phone.SmsRetriever;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Status;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.PermissionState;
import java.util.LinkedHashMap;
import java.util.Map;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * SplitEco's device features (epic mobile-apps, MB-4, design §2).
 *
 * haptic: a haptic on the web view, through the system's own feedback
 * constants, so it follows the phone's "touch feedback" setting.
 *
 * upiApps / openUpi: the apps installed on this phone that answer upi://pay
 * (the manifest's queries element makes them visible on Android 11+), and
 * opening a payment link in one of them directly.
 *
 * pickContact: the system contacts picker for phone numbers. It grants read
 * access to the one row the person picks, so no READ_CONTACTS permission is
 * asked for. Resolves { name, phone }; backing out rejects with "cancelled".
 *
 * readSmsCode (MB-28): waits for the text with a sign-in code. Android shows its
 * own "Allow SplitEco to read this message?" sheet for that one text, so the app
 * needs no SMS permission, and only the six digits reach the page.
 *
 * setBackLayers (MB-22): the page says how many sheets and pages it has open.
 * While that is above zero the system Back goes to the page as history.back(),
 * which closes the top one; at zero Back is the system's own, and leaves the
 * app. A page load starts again from zero.
 *
 * takeSharedImage (MB-6, design §6): an image shared to SplitEco from another
 * app arrives as an ACTION_SEND intent, at launch or while running. The plugin
 * keeps it until the page takes it, and fires "sharedImage" so a page that is
 * already open knows to ask.
 */
@CapacitorPlugin(
    name = "NativeDevice",
    permissions = {
        // MB-12: read contacts' numbers to find which friends are on SplitEco.
        @Permission(alias = "contacts", strings = { android.Manifest.permission.READ_CONTACTS })
    }
)
public class NativeDevicePlugin extends Plugin {

    /** Larger shares are ignored: the scanner shrinks photos to a few hundred KB anyway. */
    private static final int MAX_SHARE_BYTES = 20 * 1024 * 1024;

    private static final String TAG = "NativeDevice";

    private JSObject pendingShare;

    /** MB-22: on only while the page has something for Back to close. */
    private OnBackPressedCallback backCallback;

    @Override
    public void load() {
        super.load();
        backCallback =
            new OnBackPressedCallback(false) {
                @Override
                public void handleOnBackPressed() {
                    WebView web = getBridge().getWebView();
                    if (web != null) web.evaluateJavascript("window.history.back()", null);
                }
            };
        getActivity().runOnUiThread(() -> getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), backCallback));
        // A new page has no layers until it says so: never leave Back pointing
        // at a page that is gone.
        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public void onPageStarted(WebView webView) {
                        backCallback.setEnabled(false);
                    }
                }
            );
        Intent launch = getActivity().getIntent();
        if (keepShare(launch)) getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        // MB-5: a notification tap that launched the app. FCM puts the message's
        // data fields in the launch intent's extras; later taps reach the page
        // through the FirebaseMessaging plugin instead.
        if (launch != null && launch.getExtras() != null && launch.getExtras().containsKey("google.message_id")) {
            pendingPushUrl = launch.getStringExtra("url");
        }
    }

    private String pendingPushUrl;

    /** MB-5: the in-app path of the notification that launched the app, once. */
    // ── MB-21: the native bottom navigation bar (the iPhone's is MB-10) ────────

    private NativeTabBar tabBar;

    private NativeTabBar.Tab tabFrom(JSObject o) {
        if (o == null) return null;
        String id = o.getString("id");
        if (id == null) return null;
        String title = o.getString("title", id);
        return new NativeTabBar.Tab(id, title, o.getString("label", title));
    }

    @PluginMethod
    public void showTabBar(PluginCall call) {
        JSArray raw = call.getArray("tabs", new JSArray());
        java.util.List<NativeTabBar.Tab> tabs = new java.util.ArrayList<>();
        for (int i = 0; i < raw.length(); i++) {
            try {
                NativeTabBar.Tab t = tabFrom(JSObject.fromJSONObject(raw.getJSONObject(i)));
                if (t != null) tabs.add(t);
            } catch (Exception ignored) {
                // skip a malformed tab
            }
        }
        String selected = call.getString("selected");
        NativeTabBar.Tab action = tabFrom(call.getObject("action"));
        getActivity().runOnUiThread(() -> {
            if (tabBar == null) {
                tabBar = new NativeTabBar(getActivity(), id -> {
                    JSObject e = new JSObject();
                    e.put("id", id);
                    notifyListeners("tabSelected", e);
                });
            }
            int height = tabBar.show(tabs, selected, action);
            JSObject r = new JSObject();
            r.put("height", height);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void setTabBar(PluginCall call) {
        String selected = call.getString("selected");
        Boolean hidden = call.getBoolean("hidden");
        Boolean compact = call.getBoolean("compact");
        getActivity().runOnUiThread(() -> {
            if (tabBar != null) {
                if (selected != null) tabBar.select(selected);
                if (hidden != null) tabBar.setHidden(hidden);
                if (compact != null) tabBar.setCompact(compact);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void hideTabBar(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (tabBar != null) tabBar.remove();
            call.resolve();
        });
    }

    /** MB-22: { count } layers are open in the page; Back closes them before it leaves the app. */
    @PluginMethod
    public void setBackLayers(PluginCall call) {
        final int count = call.getInt("count", 0);
        getActivity().runOnUiThread(() -> {
            backCallback.setEnabled(count > 0);
            call.resolve();
        });
    }

    @PluginMethod
    public void takePushUrl(PluginCall call) {
        JSObject out = new JSObject();
        out.put("url", pendingPushUrl);
        pendingPushUrl = null;
        call.resolve(out);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (keepShare(intent)) notifyListeners("sharedImage", new JSObject(), true);
    }

    /** Read a shared image into pendingShare; true when the intent was one. */
    private boolean keepShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String type = intent.getType();
        if (type == null || !type.startsWith("image/")) return false;
        Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri == null) {
            Log.w(TAG, "Shared image had no EXTRA_STREAM");
            return false;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) return false;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > MAX_SHARE_BYTES) {
                    Log.w(TAG, "Shared image is over 20 MB; ignored");
                    return false;
                }
            }
            String name = displayName(uri);
            JSObject share = new JSObject();
            share.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            share.put("mimeType", type);
            share.put("name", name == null || name.isEmpty() ? "shared" : name);
            pendingShare = share;
            return true;
        } catch (Exception ex) {
            Log.w(TAG, "Could not read the shared image", ex);
            return false;
        }
    }

    /** The file's own name from its provider; else the URI's last part ("primary:Download/x.jpg" → "x.jpg"). */
    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) {
            // fall back to the URI
        }
        String last = uri.getLastPathSegment();
        return last == null ? null : last.substring(Math.max(last.lastIndexOf('/'), last.lastIndexOf(':')) + 1);
    }

    /** Shared with the app's BalanceWidgetProvider (MB-7). */
    public static final String WIDGET_PREFS = "spliteco_widget";
    public static final String WIDGET_REFRESH = "eco.marvel.spliteco.WIDGET_REFRESH";

    /**
     * MB-7: keep what the widget shows ({ apiBase, orgId, lines } or { signedOut })
     * and ask the app's widget to redraw. The widget refetches from apiBase itself
     * every 30 minutes with the session NativeAuth keeps.
     */
    @PluginMethod
    public void updateWidget(PluginCall call) {
        getContext()
            .getSharedPreferences(WIDGET_PREFS, android.content.Context.MODE_PRIVATE)
            .edit()
            .putString("snapshot", call.getData().toString())
            .apply();
        Intent refresh = new Intent(WIDGET_REFRESH);
        refresh.setPackage(getContext().getPackageName());
        getContext().sendBroadcast(refresh);
        call.resolve();
    }

    @PluginMethod
    public void takeSharedImage(PluginCall call) {
        JSObject share = pendingShare;
        pendingShare = null;
        if (share == null) {
            JSObject none = new JSObject();
            none.put("data", JSObject.NULL);
            call.resolve(none);
        } else {
            call.resolve(share);
        }
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        String style = call.getString("style", "tap");
        final int constant;
        if ("success".equals(style)) {
            constant = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? HapticFeedbackConstants.CONFIRM
                : HapticFeedbackConstants.LONG_PRESS;
        } else if ("partial".equals(style)) {
            constant = HapticFeedbackConstants.CONTEXT_CLICK;
        } else {
            constant = HapticFeedbackConstants.KEYBOARD_TAP;
        }
        getActivity().runOnUiThread(() -> {
            View view = getBridge().getWebView();
            if (view != null) view.performHapticFeedback(constant);
            call.resolve();
        });
    }

    @PluginMethod
    public void upiApps(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"));
        List<ResolveInfo> found = pm.queryIntentActivities(probe, 0);
        JSArray apps = new JSArray();
        Set<String> seen = new HashSet<>();
        for (ResolveInfo info : found) {
            if (info.activityInfo == null) continue;
            String pkg = info.activityInfo.packageName;
            if (pkg == null || !seen.add(pkg)) continue;
            JSObject app = new JSObject();
            app.put("packageName", pkg);
            app.put("label", String.valueOf(info.loadLabel(pm)));
            apps.put(app);
        }
        JSObject ret = new JSObject();
        ret.put("apps", apps);
        call.resolve(ret);
    }

    @PluginMethod
    public void openUpi(PluginCall call) {
        String url = call.getString("url");
        String pkg = call.getString("packageName");
        if (url == null || !url.startsWith("upi://pay")) {
            call.reject("A upi://pay link is required");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        if (pkg != null && !pkg.isEmpty()) intent.setPackage(pkg);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException ex) {
            call.reject("That UPI app is no longer installed", "NOT_FOUND");
        }
    }

    @PluginMethod
    public void pickContact(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI);
        try {
            startActivityForResult(call, intent, "onContactPicked");
        } catch (ActivityNotFoundException ex) {
            call.reject("No contacts app on this phone", "UNAVAILABLE");
        }
    }

    @ActivityCallback
    private void onContactPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            call.reject("cancelled", "CANCELLED");
            return;
        }
        String[] columns = {
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        };
        try (Cursor c = getContext().getContentResolver().query(data.getData(), columns, null, null, null)) {
            if (c == null || !c.moveToFirst()) {
                call.reject("That contact could not be read");
                return;
            }
            String name = c.getString(0);
            String phone = c.getString(1);
            JSObject ret = new JSObject();
            ret.put("name", name == null ? "" : name);
            ret.put("phone", phone == null ? JSObject.NULL : phone);
            call.resolve(ret);
        } catch (Exception ex) {
            call.reject("That contact could not be read", ex);
        }
    }

    // ── MB-28: a texted code, read with the person's consent ──────────────────

    private static final Pattern SMS_CODE = Pattern.compile("(?<!\\d)\\d{6}(?!\\d)");

    private PluginCall smsCall;
    private BroadcastReceiver smsReceiver;

    /**
     * Waits (Google Play services gives it five minutes) for a text with a code.
     * Resolves { code }, or { code: null } when none came, the person said no,
     * or the page stopped waiting. Rejects only when the phone can't do it.
     */
    @PluginMethod
    public void readSmsCode(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            finishSms(null);
            smsCall = call;
            smsReceiver =
                new BroadcastReceiver() {
                    @Override
                    public void onReceive(Context context, Intent intent) {
                        if (smsCall == call) onSmsBroadcast(call, intent);
                    }
                };
            // Only Google Play services holds SEND_PERMISSION, so no other app can send this.
            ContextCompat.registerReceiver(
                getContext(),
                smsReceiver,
                new IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION),
                SmsRetriever.SEND_PERMISSION,
                null,
                ContextCompat.RECEIVER_EXPORTED
            );
            SmsRetriever.getClient(getActivity())
                .startSmsUserConsent(null)
                .addOnFailureListener(e -> {
                    if (smsCall != call) return;
                    smsCall = null;
                    dropSmsReceiver();
                    call.reject("This phone can't read the code", "UNAVAILABLE");
                });
        });
    }

    @PluginMethod
    public void stopSmsCode(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            finishSms(null);
            call.resolve();
        });
    }

    private void onSmsBroadcast(PluginCall call, Intent intent) {
        Bundle extras = intent.getExtras();
        Status status = extras == null ? null : (Status) extras.get(SmsRetriever.EXTRA_STATUS);
        Intent consent = null;
        if (status != null && status.getStatusCode() == CommonStatusCodes.SUCCESS) {
            consent = extras.getParcelable(SmsRetriever.EXTRA_CONSENT_INTENT);
        }
        if (consent == null) {
            finishSms(null);
            return;
        }
        dropSmsReceiver();
        try {
            startActivityForResult(call, consent, "onSmsConsent");
        } catch (ActivityNotFoundException ex) {
            finishSms(null);
        }
    }

    @ActivityCallback
    private void onSmsConsent(PluginCall call, ActivityResult result) {
        if (call == null || call != smsCall) return;
        Intent data = result.getData();
        String text = result.getResultCode() == Activity.RESULT_OK && data != null
            ? data.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE)
            : null;
        Matcher m = text == null ? null : SMS_CODE.matcher(text);
        finishSms(m != null && m.find() ? m.group() : null);
    }

    private void finishSms(String code) {
        dropSmsReceiver();
        PluginCall call = smsCall;
        smsCall = null;
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("code", code == null ? JSObject.NULL : code);
        call.resolve(ret);
    }

    private void dropSmsReceiver() {
        if (smsReceiver == null) return;
        try {
            getContext().unregisterReceiver(smsReceiver);
        } catch (IllegalArgumentException ignored) {
            // already gone
        }
        smsReceiver = null;
    }

    @Override
    protected void handleOnDestroy() {
        dropSmsReceiver();
        smsCall = null;
        super.handleOnDestroy();
    }

    /**
     * MB-12: every contact's name and phone numbers, after asking for the
     * Contacts permission. Resolves { permission, contacts: [{ name, phones }] };
     * a "no" resolves with permission "denied" and no contacts. The page hashes
     * the numbers before anything leaves the phone.
     */
    @PluginMethod
    public void readContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermissionCallback");
            return;
        }
        resolveContacts(call);
    }

    @PermissionCallback
    private void contactsPermissionCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            resolveContacts(call);
        } else {
            JSObject out = new JSObject();
            out.put("permission", "denied");
            out.put("contacts", new JSArray());
            call.resolve(out);
        }
    }

    private void resolveContacts(PluginCall call) {
        getBridge().execute(() -> {
            Map<String, JSObject> byId = new LinkedHashMap<>();
            Map<String, JSArray> phonesById = new LinkedHashMap<>();
            String[] projection = {
                ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                ContactsContract.CommonDataKinds.Phone.NUMBER
            };
            try (Cursor c = getContext().getContentResolver().query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI, projection, null, null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE NOCASE ASC")) {
                if (c != null) {
                    while (c.moveToNext()) {
                        String id = c.getString(0);
                        String name = c.getString(1);
                        String number = c.getString(2);
                        if (id == null || number == null || number.trim().isEmpty()) continue;
                        if (!byId.containsKey(id)) {
                            JSObject contact = new JSObject();
                            contact.put("name", name == null ? "" : name.trim());
                            byId.put(id, contact);
                            phonesById.put(id, new JSArray());
                        }
                        phonesById.get(id).put(number.trim());
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "readContacts failed", e);
                call.reject("Couldn't read contacts");
                return;
            }
            JSArray contacts = new JSArray();
            for (Map.Entry<String, JSObject> e : byId.entrySet()) {
                JSObject contact = e.getValue();
                contact.put("phones", phonesById.get(e.getKey()));
                contacts.put(contact);
            }
            JSObject out = new JSObject();
            out.put("permission", "granted");
            out.put("contacts", contacts);
            call.resolve(out);
        });
    }
}
