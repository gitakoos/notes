package eu.akoos.notes

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Base64
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.text.ParseException
import java.text.SimpleDateFormat
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

private const val KEPT = "reminders"
private const val CHANNEL = "REMINDERS"
private const val NOTIFICATION = 2
private const val LATER = "eu.akoos.notes.LATER"
private const val ID = "id"
private const val SOON_MS = 600_000L

/** What the phone keeps of a reminder. The page decides what its notification may say. */
class Reminder(val id: String, val noteId: String, val at: String, val title: String, val text: String, val putOffTo: Long?) {
  /** Its time in the zone the phone is in now. */
  val ms: Long
    get() = putOffTo ?: try {
      SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).parse(at)!!.time
    } catch (_: ParseException) {
      Long.MAX_VALUE
    }

  fun putOff(until: Long?) = Reminder(id, noteId, at, title, text, until)

  fun saysAs(other: Reminder) = title == other.title && text == other.text

  fun toJson(): JSONObject = JSONObject().put("id", id).put("noteId", noteId).put("at", at).put("title", title).put("text", text).apply { putOffTo?.let { put("putOffTo", it) } }

  companion object {
    fun of(json: JSONObject) = Reminder(json.getString("id"), json.getString("noteId"), json.getString("at"), json.getString("title"), json.getString("text"), if (json.has("putOffTo")) json.getLong("putOffTo") else null)
  }
}

private fun listOf(json: JSONArray): List<Reminder> = List(json.length()) { Reminder.of(json.getJSONObject(it)) }

private fun List<Reminder>.toJson() = JSONArray(map { it.toJson() })

/** Shows the reminders of the notes when they are due. Android is only told when to wake the app for the next one; what it is about stays sealed. */
object Reminders {
  private class Kept(val soon: String, val waiting: List<Reminder>, val shown: List<Reminder>)

  private fun file(context: Context) = context.getSharedPreferences(KEPT, Context.MODE_PRIVATE)

  /** Empty for what this phone cannot open: the page hands them over again when the app starts. */
  private fun read(context: Context): Kept {
    val sealed = file(context).getString(KEPT, null)
    val text = sealed?.let { runCatching { Sealing.open(Base64.decode(it, Base64.NO_WRAP))?.decodeToString() }.getOrNull() }
    val json = text?.let { JSONObject(it) } ?: return Kept("", emptyList(), emptyList())
    return Kept(json.getString("soon"), listOf(json.getJSONArray("waiting")), listOf(json.getJSONArray("shown")))
  }

  private fun write(context: Context, kept: Kept) {
    val isEmpty = kept.waiting.isEmpty() && kept.shown.isEmpty()
    val text = JSONObject().put("soon", kept.soon).put("waiting", kept.waiting.toJson()).put("shown", kept.shown.toJson()).toString()
    val sealed = if (isEmpty) null else Base64.encodeToString(Sealing.seal(text.toByteArray()), Base64.NO_WRAP)
    file(context).edit().apply { if (sealed == null) remove(KEPT) else putString(KEPT, sealed) }.commit()
    wakeFor(context, kept.waiting.minOfOrNull { it.ms })
  }

  /** Turns to other reminders. What was due before rings first. One that is not among them any more was deleted or done: it goes, from the screen too. */
  @Synchronized
  fun replace(context: Context, sent: List<Reminder>, soon: String) {
    val now = System.currentTimeMillis()
    val byId = sent.associateBy { it.id }
    val old = read(context)
    val (shown, gone) = old.shown.partition { byId[it.id]?.saysAs(it) == true }
    gone.forEach { NotificationManagerCompat.from(context).cancel(it.id, NOTIFICATION) }
    val (due, waiting) = old.waiting.mapNotNull { byId[it.id]?.putOff(it.putOffTo) }.partition { it.ms <= now }
    show(context, due, soon)
    write(context, Kept(soon, sent.filter { it.ms > now } + waiting.filter { it.putOffTo != null }, shownAfter(shown, due)))
  }

  /** Shows what is due, and wakes for the next one. */
  @Synchronized
  fun ring(context: Context) {
    val now = System.currentTimeMillis()
    val kept = read(context)
    val (due, waiting) = kept.waiting.partition { it.ms <= now }
    show(context, due, kept.soon)
    if (due.isEmpty()) wakeFor(context, waiting.minOfOrNull { it.ms }) else write(context, Kept(kept.soon, waiting, shownAfter(kept.shown, due)))
  }

  @Synchronized
  fun putOff(context: Context, id: String) {
    NotificationManagerCompat.from(context).cancel(id, NOTIFICATION)
    val kept = read(context)
    val one = kept.shown.find { it.id == id } ?: return
    write(context, Kept(kept.soon, kept.waiting + one.putOff(System.currentTimeMillis() + SOON_MS), kept.shown - one))
  }

  private fun shownAfter(shown: List<Reminder>, due: List<Reminder>) = shown.filter { old -> due.none { it.id == old.id } } + due

  private fun wakeFor(context: Context, ms: Long?) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val wake = PendingIntent.getBroadcast(context, 0, Intent(context, ReminderAlarm::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    if (ms == null) return alarms.cancel(wake)
    // (without the right for an exact one Android can come some minutes late)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, wake)
    else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, wake)
  }

  /** The words are marked as private: on a locked phone Android hides them when the user wants that. */
  @SuppressLint("MissingPermission")
  private fun show(context: Context, due: List<Reminder>, soon: String) {
    val notifications = NotificationManagerCompat.from(context)
    if (due.isEmpty() || !notifications.areNotificationsEnabled()) return
    notifications.createNotificationChannel(NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH).setName(context.getString(R.string.reminders)).build())
    for (one in due) {
      val open = Intent(context, MainActivity::class.java).setAction(OPEN_REMINDER).putExtra(NOTE, one.noteId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val later = Intent(context, ReminderAlarm::class.java).setAction(LATER).putExtra(ID, one.id)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val notification = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_note)
        .setContentTitle(one.title)
        .setContentText(one.text)
        .setCategory(NotificationCompat.CATEGORY_REMINDER)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setContentIntent(PendingIntent.getActivity(context, one.id.hashCode(), open, flags))
        .addAction(0, soon, PendingIntent.getBroadcast(context, one.id.hashCode(), later, flags))
        .setAutoCancel(true)
        .build()
      notifications.notify(one.id, NOTIFICATION, notification)
    }
  }

  /** The action and the extra of the intent that opens the note of a notification. */
  const val OPEN_REMINDER = "eu.akoos.notes.REMINDER"
  const val NOTE = "note"
}

/** Wakes the app for a reminder. Android also calls it after a restart, which forgets what it was told, and when the clock is set. */
class ReminderAlarm : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(ID)
    if (intent.action == LATER && id != null) Reminders.putOff(context, id) else Reminders.ring(context)
  }
}
