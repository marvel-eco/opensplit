package eco.marvel.spliteco.core

import android.content.Context
import androidx.work.*
import eco.marvel.spliteco.App
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Sends what the outbox still holds when the app has been closed, as soon as there is a connection. */
class OutboxWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    // On the main thread, like everything that touches the store; the requests themselves run elsewhere.
    override suspend fun doWork(): Result = withContext(Dispatchers.Main) { if ((applicationContext as App).store.finishSending()) Result.success() else Result.retry() }

    companion object {
        /** A while from now, because the open app sends it at once. */
        fun ask(context: Context) {
            val work = OneTimeWorkRequestBuilder<OutboxWorker>().setInitialDelay(20, TimeUnit.SECONDS).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
            WorkManager.getInstance(context).enqueueUniqueWork("outbox", ExistingWorkPolicy.REPLACE, work)
        }
    }
}
