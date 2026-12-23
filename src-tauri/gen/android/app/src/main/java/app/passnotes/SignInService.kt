package app.passnotes

import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat

private const val CHANNEL = "sign-in"
private const val NOTIFICATION = 1

/**
 * Runs while the user signs in in the browser. Without it Android cuts the network of the app in the background within
 * seconds, and the CLI that waits for the browser gives up.
 */
class SignInService : Service() {
  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val channel = NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW).setName(getString(R.string.sign_in)).build()
    NotificationManagerCompat.from(this).createNotificationChannel(channel)
    val back = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.ic_note)
      .setContentTitle(getString(R.string.sign_in_waits))
      .setContentText(getString(R.string.sign_in_back))
      .setContentIntent(back)
      .setOngoing(true)
      .build()
    ServiceCompat.startForeground(this, NOTIFICATION, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    return START_NOT_STICKY
  }
}
