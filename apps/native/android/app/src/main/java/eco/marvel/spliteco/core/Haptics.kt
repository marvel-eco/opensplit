package eco.marvel.spliteco.core

import android.view.View
import androidx.core.view.HapticFeedbackConstantsCompat as H
import androidx.core.view.ViewCompat

/**
 * The app's touch vocabulary, all of it the system's own feedback, so a phone
 * plays what its maker tuned and follows the reader's vibration settings.
 */
object Haptics {
    private var view: View? = null
    fun attach(v: View) { view = v }
    private fun give(kind: Int) { view?.let { ViewCompat.performHapticFeedback(it, kind) } }

    /** A tab, a person ticked, a step, a filter, the scanner finding the edges. */
    fun tick() = give(H.SEGMENT_TICK)
    /** Each point along the spending graph. */
    fun point() = give(H.SEGMENT_FREQUENT_TICK)
    fun key() = give(H.KEYBOARD_TAP)
    /** Add expense opens. */
    fun add() = give(H.CONTEXT_CLICK)
    /** A swipe or a pull has gone far enough. Once per gesture. */
    fun ready() = give(H.GESTURE_THRESHOLD_ACTIVATE)
    fun success() = give(H.CONFIRM)
    fun delete() = give(H.CONFIRM)
    fun error() = give(H.REJECT)
    fun toggle(on: Boolean) = give(if (on) H.TOGGLE_ON else H.TOGGLE_OFF)
}
