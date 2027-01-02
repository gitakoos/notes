package eu.akoos.notes

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import android.widget.RemoteViews
import java.security.GeneralSecurityException
import org.json.JSONObject

/** From this height the search and today's note stand under each other. */
private const val TALL_DP = 120
private const val PLACES = "widgets"
private const val SINCE = "since "
/** A widget younger than this is just being put on the screen. */
private const val NEW_MS = 5_000L

/** What a widget asks the window for: the end of the intent's action, and the word the page gets. */
enum class Errand(val word: String) {
  SEARCH("search"),
  DAILY("daily"),
  PLACE("place"),
  CHOOSE_NOTE("choose-note"),
  CHOOSE_VAULT("choose-vault"),
  NOTE("note"),
  VAULT("vault"),
  NEW("new");

  fun intent(context: Context, widget: Int): Intent =
    Intent(context, MainActivity::class.java)
      .setAction(ACTIONS + name)
      .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

  companion object {
    private const val ACTIONS = "eu.akoos.notes."
    /** The extra with the note that was tapped in a list. */
    const val NOTE_ID = "note"

    fun of(intent: Intent?): Errand? = entries.find { ACTIONS + it.name == intent?.action }
  }
}

/** Where a widget puts today's notes. It knows no more of the vaults than this. */
class WidgetPlace(val shareId: String, val folderId: String?, val name: String)

/** The widget of the home screen: the search and today's note, each opens the app. */
class NoteWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, widgets: IntArray) = widgets.forEach { draw(context, it) }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, widget: Int, options: Bundle) = draw(context, widget)

  override fun onDeleted(context: Context, widgets: IntArray) = places(context).edit().apply { widgets.forEach { remove(it.toString()).remove(SINCE + it) } }.apply()

  companion object {
    private fun places(context: Context) = context.getSharedPreferences(PLACES, Context.MODE_PRIVATE)

    fun isOurs(context: Context, widget: Int): Boolean = AppWidgetManager.getInstance(context).getAppWidgetInfo(widget)?.provider == ComponentName(context, NoteWidget::class.java)

    /** Remembers when a widget was first seen. */
    fun keepAge(context: Context, widget: Int) {
      if (!places(context).contains(SINCE + widget)) places(context).edit().putLong(SINCE + widget, System.currentTimeMillis()).apply()
    }

    fun forgetAge(context: Context, widgets: IntArray) = places(context).edit().apply { widgets.forEach { remove(SINCE + it) } }.apply()

    /** Whether the launcher is still putting the widget on the screen. */
    fun isNew(context: Context, widget: Int): Boolean = System.currentTimeMillis() - places(context).getLong(SINCE + widget, 0) in 0 until NEW_MS

    fun placeOf(context: Context, widget: Int): WidgetPlace? =
      places(context).getString(widget.toString(), null)?.let(::opened)?.let {
        val kept = JSONObject(it)
        WidgetPlace(kept.getString("shareId"), if (kept.isNull("folderId")) null else kept.getString("folderId"), kept.getString("name"))
      }

    private fun sealed(text: String): String = Base64.encodeToString(Sealing.seal(text.toByteArray()), Base64.NO_WRAP)

    /** Null for what this phone cannot open: the place is asked for again. */
    private fun opened(kept: String): String? =
      try {
        Sealing.open(Base64.decode(kept, Base64.NO_WRAP))?.decodeToString()
      } catch (_: IllegalArgumentException) {
        null
      } catch (_: GeneralSecurityException) {
        null
      }

    /** The first test builds kept a place as plain JSON. One that cannot be sealed is asked for again. */
    private fun sealOld(context: Context, widget: Int) {
      val kept = places(context).getString(widget.toString(), null)
      if (kept == null || !kept.startsWith("{")) return
      val place = runCatching { sealed(kept) }.getOrNull()
      places(context).edit().putString(widget.toString(), place).apply()
    }

    fun setPlace(context: Context, widget: Int, place: WidgetPlace) {
      val kept = JSONObject().put("shareId", place.shareId).put("folderId", place.folderId ?: JSONObject.NULL).put("name", place.name)
      places(context).edit().putString(widget.toString(), sealed(kept.toString())).apply()
      draw(context, widget)
    }

    fun forgetPlaces(context: Context) {
      places(context).edit().clear().apply()
      AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, NoteWidget::class.java)).forEach { draw(context, it) }
    }

    fun draw(context: Context, widget: Int) {
      keepAge(context, widget)
      sealOld(context, widget)
      val manager = AppWidgetManager.getInstance(context)
      val isTall = manager.getAppWidgetOptions(widget).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) >= TALL_DP
      val views = RemoteViews(context.packageName, if (isTall) R.layout.widget_tall else R.layout.widget_row)
      views.setTextViewText(R.id.widget_place, placeOf(context, widget)?.name ?: context.getString(R.string.widget_no_place))
      views.setOnClickPendingIntent(R.id.widget_search, opening(context, widget, Errand.SEARCH))
      views.setOnClickPendingIntent(R.id.widget_daily, opening(context, widget, Errand.DAILY))
      manager.updateAppWidget(widget, views)
    }

    /** The action tells the errands of a widget apart, the request code the widgets. */
    private fun opening(context: Context, widget: Int, errand: Errand): PendingIntent =
      PendingIntent.getActivity(context, widget, errand.intent(context, widget), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }
}
