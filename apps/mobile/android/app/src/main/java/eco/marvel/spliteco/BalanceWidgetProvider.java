package eco.marvel.spliteco;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.content.ContextCompat;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKeys;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * SplitEco's home-screen widget (epic mobile-apps, MB-7, design §7).
 *
 * It reads, never writes: "Overall, you owe ₹X" in coral or "you are owed ₹X"
 * in teal, worded like the app's Overall line. The page hands it a snapshot
 * through NativeDevice.updateWidget after each balance change (and broadcasts
 * WIDGET_REFRESH); every 30 minutes the widget also refetches GET
 * …/splits/balances itself with the session NativeAuth keeps. Signed out, it
 * says "Sign in to SplitEco". A tap opens the app.
 */
public class BalanceWidgetProvider extends AppWidgetProvider {

    private static final String PREFS = "spliteco_widget";
    private static final String REFRESH = "eco.marvel.spliteco.WIDGET_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (REFRESH.equals(intent.getAction())) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, BalanceWidgetProvider.class));
            render(context, mgr, ids, readSnapshot(context));
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        JSONObject snapshot = readSnapshot(context);
        render(context, mgr, ids, snapshot);
        // The 30-minute refresh: refetch in the background, then redraw.
        final PendingResult pending = goAsync();
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                JSONObject fresh = refetch(app, snapshot);
                if (fresh != null) {
                    app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("snapshot", fresh.toString()).apply();
                    render(app, mgr, ids, fresh);
                }
            } finally {
                pending.finish();
            }
        }).start();
    }

    private static JSONObject readSnapshot(Context context) {
        String raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("snapshot", null);
        try {
            return raw == null ? null : new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }

    private static String sessionToken(Context context) {
        try {
            String master = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC);
            SharedPreferences prefs = EncryptedSharedPreferences.create(
                "spliteco_session",
                master,
                context,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            );
            return prefs.getString("token", null);
        } catch (Exception e) {
            return null;
        }
    }

    /** A new snapshot from the API; null to keep the one on screen (offline, or nothing to ask). */
    static JSONObject refetch(Context context, JSONObject snapshot) {
        if (snapshot == null || snapshot.optBoolean("signedOut")) return null;
        String apiBase = snapshot.optString("apiBase", "");
        String orgId = snapshot.optString("orgId", "");
        if (!apiBase.startsWith("https://") || orgId.isEmpty()) return null;
        String token = sessionToken(context);
        try {
            JSONObject next = new JSONObject();
            // No session to ask with: keep what the app last showed. Signing out
            // reaches the widget from the app as { signedOut }.
            if (token == null) return null;
            URL url = new URL(apiBase.replaceAll("/+$", "") + "/v1/organizations/" + URLEncoder.encode(orgId, "UTF-8") + "/splits/balances");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("authorization", "Bearer " + token);
            conn.setRequestProperty("accept", "application/json");
            int status = conn.getResponseCode();
            if (status == 401) return next.put("signedOut", true);
            if (status != 200) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            JSONObject body = new JSONObject(out.toString("UTF-8"));
            JSONObject data = body.optJSONObject("data");
            JSONArray overall = (data != null ? data : body).optJSONArray("overallBalances");
            if (overall == null) return null;
            return next.put("apiBase", apiBase).put("orgId", orgId).put("lines", lines(overall));
        } catch (Exception e) {
            return null;
        }
    }

    /** The app's Overall line (lib/native.ts widgetLines), one entry per direction. */
    static JSONArray lines(JSONArray overall) throws Exception {
        List<String> owed = new ArrayList<>();
        List<String> owe = new ArrayList<>();
        for (int i = 0; i < overall.length(); i++) {
            JSONObject b = overall.getJSONObject(i);
            long cents = b.optLong("amountCents");
            if (cents == 0) continue;
            String amount = money(Math.abs(cents), b.optString("currency", "INR"));
            if (cents > 0) owed.add(amount);
            else owe.add(amount);
        }
        JSONArray out = new JSONArray();
        if (owed.isEmpty() && owe.isEmpty()) {
            return out.put(new JSONObject().put("text", "You are all settled up!").put("tone", "settled"));
        }
        if (!owed.isEmpty()) out.put(new JSONObject().put("text", "Overall, you are owed " + join(owed)).put("tone", "owed"));
        if (!owe.isEmpty()) out.put(new JSONObject().put("text", "Overall, you owe " + join(owe)).put("tone", "owe"));
        return out;
    }

    private static String join(List<String> parts) {
        if (parts.size() == 1) return parts.get(0);
        return String.join(", ", parts.subList(0, parts.size() - 1)) + " and " + parts.get(parts.size() - 1);
    }

    private static String money(long cents, String currency) {
        try {
            NumberFormat f = NumberFormat.getCurrencyInstance();
            f.setCurrency(Currency.getInstance(currency));
            f.setMinimumFractionDigits(2);
            f.setMaximumFractionDigits(2);
            return f.format(cents / 100.0);
        } catch (Exception e) {
            return currency + " " + String.format(java.util.Locale.US, "%.2f", cents / 100.0);
        }
    }

    private static void render(Context context, AppWidgetManager mgr, int[] ids, JSONObject snapshot) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_balance);
        JSONArray lines = snapshot == null ? null : snapshot.optJSONArray("lines");
        boolean signedOut = snapshot == null || snapshot.optBoolean("signedOut") || lines == null || lines.length() == 0;
        if (signedOut) {
            views.setTextViewText(R.id.widget_line1, "Sign in to SplitEco");
            views.setTextColor(R.id.widget_line1, ContextCompat.getColor(context, R.color.widget_fg));
            views.setViewVisibility(R.id.widget_line2, View.GONE);
        } else {
            setLine(context, views, R.id.widget_line1, lines.optJSONObject(0));
            JSONObject second = lines.optJSONObject(1);
            if (second != null) {
                setLine(context, views, R.id.widget_line2, second);
                views.setViewVisibility(R.id.widget_line2, View.VISIBLE);
            } else {
                views.setViewVisibility(R.id.widget_line2, View.GONE);
            }
        }
        Intent open = new Intent(context, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        views.setOnClickPendingIntent(R.id.widget_root,
            PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        mgr.updateAppWidget(ids, views);
    }

    private static void setLine(Context context, RemoteViews views, int id, JSONObject line) {
        String tone = line == null ? "settled" : line.optString("tone");
        int color = "owed".equals(tone) ? R.color.widget_owed : "owe".equals(tone) ? R.color.widget_owe : R.color.widget_fg;
        views.setTextViewText(id, line == null ? "" : line.optString("text"));
        views.setTextColor(id, ContextCompat.getColor(context, color));
    }
}
