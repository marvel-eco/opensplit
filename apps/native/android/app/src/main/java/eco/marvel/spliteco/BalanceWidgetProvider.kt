package eco.marvel.spliteco

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import eco.marvel.spliteco.core.*
import kotlin.math.abs
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** What the widget shows, kept apart from the app's own copy so it is there before the app has opened. */
@Serializable data class Standing(val balances: List<Money>, val currency: String, val savedAt: Long = 0) {
    data class Line(val label: String, val amount: String, val cents: Long)
    /** The balance to lead with, then the others, largest first. Empty when you're settled up. */
    val lines get() = balances.filter { it.amountCents != 0L }.sortedWith(compareBy({ it.currency != currency }, { -abs(it.amountCents) }))
        .map { Line(if (it.amountCents > 0) "You are owed" else "You owe", it.amountCents.moneyExact(it.currency), it.amountCents) }
    fun says(other: Standing?) = balances == other?.balances && currency == other.currency
}

/**
 * Your overall balance on the home screen. It reads, never writes: the app
 * redraws it when your balance changes, and every 30 minutes it asks the server
 * itself. The class name is the released app's, so a widget already on
 * someone's home screen carries on.
 */
class BalanceWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        draw(context)
        val s = Prefs.standing ?: return; val token = Prefs.token ?: return; val org = Prefs.org ?: return
        // What the app has only just left needs no second look.
        if (abs(System.currentTimeMillis() - s.savedAt) < 60_000) return
        val pending = goAsync()
        (context.applicationContext as App).store.scope.launch {
            try {
                val now = Api().also { it.token = token; it.org = org }.get<Balances>("/splits/balances").overallBalances
                // Signed out, or changed by the app, while this was on its way: that wins.
                if (Prefs.standing == s) show(context, s.copy(balances = now, savedAt = System.currentTimeMillis()))
            } catch (e: ApiError) { if (e.status == 401 && Prefs.standing == s) show(context, null) } catch (_: Exception) {} finally { pending.finish() }
        }
    }

    companion object {
        /** Null is signed out. */
        fun show(context: Context, standing: Standing?) {
            val old = Prefs.standing
            Prefs.standing = standing
            if (standing?.says(old) ?: (old == null)) return
            draw(context)
        }

        private fun draw(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, BalanceWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val v = RemoteViews(context.packageName, R.layout.widget_balance)
            fun put(id: Int, text: String?) { v.setViewVisibility(id, if (text == null) View.GONE else View.VISIBLE); v.setTextViewText(id, text ?: "") }
            val lines = Prefs.standing?.lines; val first = lines?.firstOrNull()
            put(R.id.widget_note, if (lines == null) "Sign in to see your balance" else if (first == null) "You're all settled up" else null)
            put(R.id.widget_label, first?.label)
            put(R.id.widget_owed, first?.takeIf { it.cents > 0 }?.amount)
            put(R.id.widget_owe, first?.takeIf { it.cents < 0 }?.amount)
            put(R.id.widget_more, lines?.getOrNull(1)?.let { "${it.label} ${it.amount}" })
            val open = Intent(context, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            manager.updateAppWidget(ids, v)
        }
    }
}
