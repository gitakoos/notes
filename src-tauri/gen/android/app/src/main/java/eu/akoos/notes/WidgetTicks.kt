package eu.akoos.notes

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import org.json.JSONObject

private const val JOB = 1
/** After a failure it is tried again this much later, and each time twice as late. */
private const val RETRY_MS = 15_000L
private const val MAX_DOUBLED = 6

/** A task was tapped on a widget: the box turns at once, Proton hears of it in the background. */
class WidgetTap : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val isTurned = WidgetStore.turn(context, widget, intent.getIntExtra(VERSION, -1), intent.getIntExtra(LINE, -1))
    ContentWidget.drawAll(context)
    if (isTurned) TickJob.start(context)
  }

  companion object {
    const val VERSION = "version"
    const val LINE = "line"
  }
}

/** Changes one box in a note with the CLI of the app (`tick.rs`), also when the app is closed. */
object TaskTicker {
  init {
    System.loadLibrary("notes_lib")
  }

  external fun tick(asked: String): Int

  fun send(context: Context, tick: JSONObject): Int {
    val keys = PhoneKeys.known(context) ?: return Ticked.GONE
    val asked = JSONObject(tick.toString())
      .put("programs", context.applicationInfo.nativeLibraryDir)
      .put("files", context.filesDir.path)
      .put("cache", context.cacheDir.path)
      .put("store", keys.store)
      .put("cli", keys.cli)
    return tick(asked.toString())
  }
}

/** Sends the ticks when there is a network. */
class TickJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    if (!isBusy.compareAndSet(false, true)) return false
    thread {
      val isLeft = try {
        sendAll()
      } finally {
        isBusy.set(false)
      }
      jobFinished(params, false)
      // (it starts itself again, also when Android had stopped it under this thread)
      resume(this, isLeft)
    }
    return true
  }

  /** What was being sent goes on; the rest is for the next time. */
  override fun onStopJob(params: JobParameters) = true

  private fun sendAll(): Boolean {
    while (true) {
      val tick = WidgetStore.waiting(this) ?: return false
      val isToTryAgain = WidgetStore.ended(this, tick, TaskTicker.send(this, tick))
      ContentWidget.drawAll(this)
      if (isToTryAgain) return true
    }
  }

  companion object {
    private val isBusy = AtomicBoolean(false)

    /** Goes on with what is left, for a while later when it just failed. Also after a restart of the phone or the app. */
    fun resume(context: Context, hasFailed: Boolean = false) {
      val tick = WidgetStore.waiting(context) ?: return
      start(context, if (hasFailed) RETRY_MS shl tick.getInt("tries").coerceAtMost(MAX_DOUBLED) else 0)
    }

    fun start(context: Context, delay: Long = 0) {
      if (isBusy.get()) return
      val job = JobInfo.Builder(JOB, ComponentName(context, TickJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      if (delay > 0) job.setMinimumLatency(delay)
      else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) job.setExpedited(true)
      (context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).schedule(job.build())
    }
  }
}
