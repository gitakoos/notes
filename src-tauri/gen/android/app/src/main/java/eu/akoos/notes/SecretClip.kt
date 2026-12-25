package eu.akoos.notes

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock

/** Takes a copied secret off the clipboard. The app counts the time too, but Android may stop it as soon as another app is open. */
class SecretClip : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = forget(context)

  companion object {
    const val LABEL = "Notes"
    private const val STAYS_MS = 60_000L

    private fun alarms(context: Context) = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun reminder(context: Context) = PendingIntent.getBroadcast(context, 0, Intent(context, SecretClip::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun forgetLater(context: Context) = alarms(context).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + STAYS_MS, reminder(context))

    /** In the background Android does not tell what is on the clipboard: then the promise to take the secret off counts more. */
    fun forget(context: Context) {
      alarms(context).cancel(reminder(context))
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val seen = clipboard.primaryClipDescription
      if (seen != null && seen.label != LABEL) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip() else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
    }
  }
}
