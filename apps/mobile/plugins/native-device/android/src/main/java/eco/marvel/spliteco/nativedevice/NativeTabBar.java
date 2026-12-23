package eco.marvel.spliteco.nativedevice;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import androidx.appcompat.view.ContextThemeWrapper;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.android.material.bottomnavigation.BottomNavigationView;
import com.google.android.material.floatingactionbutton.ExtendedFloatingActionButton;
import com.google.android.material.navigation.NavigationBarView;
import java.util.ArrayList;
import java.util.List;

/**
 * MB-21: the Android app's main navigation as a native Material 3 bottom
 * navigation bar, the counterpart of the iPhone's system tab bar (MB-10). The
 * page sends the tabs and the selected one, hides it while a sheet covers the
 * bottom edge, and hears each tap. Add is never a selected tab: it is an
 * extended floating action button above the bar's end, in the tonal style of
 * Google's own apps (icon and label, 16dp corners), that shrinks to its icon
 * while the page scrolls down and opens again on the way back up.
 */
final class NativeTabBar {
    interface Listener {
        void onTab(String id);
    }

    static final class Tab {
        final String id;
        final String title;
        final String label;

        Tab(String id, String title, String label) {
            this.id = id;
            this.title = title;
            this.label = label;
        }
    }

    private static final int AMBER = Color.parseColor("#F5A524");

    private final Activity activity;
    private final Listener listener;
    private FrameLayout root;
    private BottomNavigationView bar;
    private ExtendedFloatingActionButton fab;
    private final List<String> ids = new ArrayList<>();
    private boolean quiet;

    NativeTabBar(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
    }

    private static int iconFor(String id) {
        switch (id) {
            case "friends":
                return R.drawable.spliteco_tab_home;
            case "groups":
                return R.drawable.spliteco_tab_groups;
            case "activity":
                return R.drawable.spliteco_tab_activity;
            case "account":
                return R.drawable.spliteco_tab_account;
            default:
                return R.drawable.spliteco_tab_add;
        }
    }

    private int dp(float v) {
        return Math.round(v * activity.getResources().getDisplayMetrics().density);
    }

    private boolean dark() {
        int mode = activity.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    /** Show (or replace) the bar. Returns its height in dp. */
    int show(List<Tab> tabs, String selected, Tab action) {
        remove();
        ContextThemeWrapper ctx = new ContextThemeWrapper(activity, com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar);

        root = new FrameLayout(ctx);
        root.setClipChildren(false);
        root.setClipToPadding(false);

        bar = new BottomNavigationView(ctx);
        bar.setLabelVisibilityMode(NavigationBarView.LABEL_VISIBILITY_LABELED);
        bar.setItemIconTintList(null);
        int onSurface = dark() ? Color.parseColor("#E6E1E5") : Color.parseColor("#1C1B1F");
        int muted = dark() ? Color.parseColor("#A5A9AE") : Color.parseColor("#5F6368");
        ColorStateList tint = new ColorStateList(
            new int[][] { new int[] { android.R.attr.state_checked }, new int[] {} },
            new int[] { onSurface, muted }
        );
        bar.setItemIconTintList(tint);
        bar.setItemTextColor(tint);
        bar.setItemActiveIndicatorColor(ColorStateList.valueOf(dark() ? Color.parseColor("#4A3606") : Color.parseColor("#FFE2A8")));
        bar.setBackgroundColor(dark() ? Color.parseColor("#17191E") : Color.parseColor("#F4F5F7"));
        bar.setElevation(dp(8));

        Menu menu = bar.getMenu();
        ids.clear();
        for (int i = 0; i < tabs.size(); i++) {
            Tab t = tabs.get(i);
            MenuItem item = menu.add(Menu.NONE, i, i, t.title);
            item.setIcon(iconFor(t.id));
            ids.add(t.id);
        }
        select(selected);
        bar.setOnItemSelectedListener(item -> {
            if (!quiet && item.getItemId() < ids.size()) {
                bar.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
                listener.onTab(ids.get(item.getItemId()));
            }
            return true;
        });
        bar.setOnItemReselectedListener(item -> {});

        FrameLayout.LayoutParams barParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM
        );
        root.addView(bar, barParams);

        if (action != null) {
            String label = action.label != null ? action.label : action.title;
            fab = new ExtendedFloatingActionButton(ctx);
            fab.setText(label);
            fab.setIconResource(iconFor(action.id));
            // Tonal, as Material 3 asks of a main action: a tinted container with dark content on it.
            ColorStateList content = ColorStateList.valueOf(dark() ? Color.parseColor("#FFDFA0") : Color.parseColor("#3D2A00"));
            fab.setIconTint(content);
            fab.setTextColor(content);
            fab.setBackgroundTintList(ColorStateList.valueOf(dark() ? Color.parseColor("#4A3606") : Color.parseColor("#FFE2A8")));
            fab.setRippleColor(ColorStateList.valueOf((AMBER & 0x00FFFFFF) | 0x33000000));
            fab.setAllCaps(false);
            fab.setContentDescription(label);
            fab.setOnClickListener(v -> {
                v.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
                listener.onTab(action.id);
            });
            root.addView(fab, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END));
        }

        // Sit above the system navigation (gesture bar or buttons).
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
            bar.setPadding(0, 0, 0, nav.bottom);
            if (fab != null) {
                FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) fab.getLayoutParams();
                p.setMargins(0, 0, dp(16), nav.bottom + dp(80) + dp(16));
                fab.setLayoutParams(p);
            }
            return insets;
        });

        ViewGroup content = activity.findViewById(android.R.id.content);
        content.addView(root, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.setClickable(false);
        root.setFocusable(false);
        ViewCompat.requestApplyInsets(root);
        return 80;
    }

    void select(String id) {
        if (bar == null || id == null) return;
        int i = ids.indexOf(id);
        if (i < 0) return;
        quiet = true;
        bar.setSelectedItemId(i);
        quiet = false;
    }

    /** Icon only while the page scrolls down; icon and label again on the way up. */
    void setCompact(boolean compact) {
        if (fab == null) return;
        if (compact) fab.shrink();
        else fab.extend();
    }

    void setHidden(boolean hidden) {
        if (root == null) return;
        root.animate().cancel();
        if (hidden) {
            root.animate().alpha(0f).translationY(dp(24)).setDuration(150).withEndAction(() -> {
                if (root != null) root.setVisibility(View.GONE);
            });
        } else {
            root.setVisibility(View.VISIBLE);
            root.animate().alpha(1f).translationY(0f).setDuration(180);
        }
    }

    void remove() {
        if (root != null && root.getParent() instanceof ViewGroup) {
            ((ViewGroup) root.getParent()).removeView(root);
        }
        root = null;
        bar = null;
        fab = null;
    }
}
