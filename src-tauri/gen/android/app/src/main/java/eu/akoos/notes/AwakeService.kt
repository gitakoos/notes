package eu.akoos.notes

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

private const val NOTIFICATION = 1
private const val OUTCOME = 3
private const val SAVED_MS = 8_000L

/** What the app does while it is not on the screen; the name of each is its notification channel. */
enum class Work(val title: Int, val text: Int?, val channel: Int) {
  SIGN_IN(R.string.sign_in_waits, R.string.sign_in_back, R.string.sign_in),
  SAVING(R.string.saving_notes, null, R.string.saving),
}

/**
 * Runs while the user signs in in the browser, and while the last changes are on their way to Proton. Without it Android
 * cuts the network of the app in the background within seconds, and stops it soon after.
 */
class AwakeService : Service() {
  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val work = Work.entries.find { it.name == intent?.action } ?: Work.SAVING
    forgetOutcome(this)
    // (Android would show it only after ten seconds, when most of the work is over)
    val notification = notification(this, work, work.title, work.text).setOngoing(true).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build()
    try {
      ServiceCompat.startForeground(this, NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } catch (_: IllegalStateException) {
      // (Android had already put the app in the background: what is unsaved goes at the next start)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() = works.clear()

  companion object {
    /** What it runs for now, the latest last; one that ends must not stop it under another. */
    private val works = LinkedHashSet<Work>()

    private fun notification(context: Context, work: Work, title: Int, text: Int?): NotificationCompat.Builder {
      val channel = NotificationChannelCompat.Builder(work.name, NotificationManagerCompat.IMPORTANCE_LOW).setName(context.getString(work.channel)).build()
      NotificationManagerCompat.from(context).createNotificationChannel(channel)
      val back = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
      return NotificationCompat.Builder(context, work.name)
        .setSmallIcon(R.drawable.ic_note)
        .setContentTitle(context.getString(title))
        .setContentText(text?.let(context::getString))
        .setContentIntent(back)
    }

    /** Tells how the saving ended while the app was away. That all is saved goes away by itself. */
    @SuppressLint("MissingPermission")
    fun tellOutcome(context: Context, isSaved: Boolean) {
      if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
      val notification = if (isSaved) notification(context, Work.SAVING, R.string.saved_notes, null).setTimeoutAfter(SAVED_MS) else notification(context, Work.SAVING, R.string.unsaved_notes, R.string.unsaved_back)
      NotificationManagerCompat.from(context).notify(OUTCOME, notification.setAutoCancel(true).build())
    }

    fun forgetOutcome(context: Context) = NotificationManagerCompat.from(context).cancel(OUTCOME)

    fun start(context: Context, work: Work) {
      works.remove(work)
      works.add(work)
      context.startService(Intent(context, AwakeService::class.java).setAction(work.name))
    }

    fun stop(context: Context, work: Work) {
      works.remove(work)
      val other = works.lastOrNull()
      if (other == null) {
        context.stopService(Intent(context, AwakeService::class.java))
        return
      }
      try {
        start(context, other)
      } catch (_: IllegalStateException) {
        // (it runs on, only its notification still names what has ended)
      }
    }
  }
}
