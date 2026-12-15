package eco.marvel.spliteco.nativedevice;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.view.HapticFeedbackConstants;
import android.view.View;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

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
 */
@CapacitorPlugin(name = "NativeDevice")
public class NativeDevicePlugin extends Plugin {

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
}
