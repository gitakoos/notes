package eu.akoos.notes

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.SpannableString
import android.text.style.StrikethroughSpan
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import androidx.core.graphics.PathParser
import org.json.JSONArray
import org.json.JSONObject

/** Under this height a widget has only its head. */
private const val LIST_DP = 110
/** Under this width the head of a note has no pencil. */
private const val PENCIL_DP = 180
private const val TILE_DP = 32
private const val TILE_RADIUS_DP = 10f
private const val GLYPH_DP = 18f
/** The icons of the vaults are drawn on a square of this size. */
private const val GLYPH_BOX = 16f
/** How strong the colour of a vault is under its icon, of 255. */
private const val TINT_ALPHA = 41

/** What a widget can have on it. The name is also the word of the page for it. */
enum class Content(val word: String, val provider: Class<out ContentWidget>, val choose: Errand, val open: Errand, val label: Int, val empty: Int) {
  NOTE("note", OneNoteWidget::class.java, Errand.CHOOSE_NOTE, Errand.NOTE, R.string.widget_note_name, R.string.widget_choose_note),
  VAULT("vault", VaultWidget::class.java, Errand.CHOOSE_VAULT, Errand.VAULT, R.string.widget_vault_name, R.string.widget_choose_vault);

  companion object {
    fun of(context: Context, widget: Int): Content? {
      val provider = AppWidgetManager.getInstance(context).getAppWidgetInfo(widget)?.provider ?: return null
      return entries.find { ComponentName(context, it.provider) == provider }
    }
  }
}

/** A widget with something of the notes on it. What it shows comes from the page; until then, and after signing out, it asks what to show. */
abstract class ContentWidget : AppWidgetProvider() {
  /** (Android calls it after a restart too, which forgets the jobs) */
  override fun onUpdate(context: Context, manager: AppWidgetManager, widgets: IntArray) {
    widgets.forEach { draw(context, it) }
    TickJob.resume(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, widget: Int, options: Bundle) = draw(context, widget)

  override fun onDeleted(context: Context, widgets: IntArray) {
    WidgetStore.drop(context, widgets)
    NoteWidget.forgetAge(context, widgets)
  }

  companion object {
    fun placed(context: Context): List<Pair<Int, Content>> =
      Content.entries.flatMap { content -> AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, content.provider)).map { it to content } }

    fun drawAll(context: Context) = placed(context).forEach { (widget) -> draw(context, widget) }

    fun draw(context: Context, widget: Int) {
      val content = Content.of(context, widget) ?: return
      NoteWidget.keepAge(context, widget)
      val manager = AppWidgetManager.getInstance(context)
      val size = manager.getAppWidgetOptions(widget)
      val isTall = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, LIST_DP) >= LIST_DP
      val isWide = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, PENCIL_DP) >= PENCIL_DP
      manager.updateAppWidget(widget, viewsOf(context, widget, content, isTall, isWide))
      @Suppress("DEPRECATION")
      if (isTall && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) manager.notifyAppWidgetViewDataChanged(widget, R.id.widget_list)
    }

    private fun viewsOf(context: Context, widget: Int, content: Content, isTall: Boolean, isWide: Boolean): RemoteViews {
      val view = WidgetStore.view(context, widget)
      val state = view?.getString("state")
      val isShown = state == "shown"
      val isChosen = isShown || state == "covered"
      val message = when {
        view == null -> content.empty
        state == "gone" -> content.empty
        !isShown -> R.string.widget_covered
        view.optBoolean("isStale") -> R.string.widget_stale
        else -> null
      }
      val open = opening(context, widget, if (isChosen) content.open else content.choose)
      return RemoteViews(context.packageName, if (content == Content.NOTE) R.layout.widget_note else R.layout.widget_vault).apply {
        setTextViewText(R.id.widget_title, if (isChosen) view.getString("title") else context.getString(content.label))
        setViewVisibility(R.id.widget_message, if (message != null && isTall) View.VISIBLE else View.GONE)
        setTextViewText(R.id.widget_message, message?.let(context::getString))
        // (hidden it still holds its place, so the head stays at the top)
        setViewVisibility(R.id.widget_list, if (!isTall) View.GONE else if (isShown) View.VISIBLE else View.INVISIBLE)
        setOnClickPendingIntent(android.R.id.background, open)
        if (content == Content.NOTE) {
          setViewVisibility(R.id.widget_button, if (isChosen && isWide) View.VISIBLE else View.GONE)
          setOnClickPendingIntent(R.id.widget_button, open)
        } else {
          setViewVisibility(R.id.widget_button, if (isChosen && view.optBoolean("canWrite")) View.VISIBLE else View.GONE)
          setOnClickPendingIntent(R.id.widget_button, opening(context, widget, Errand.NEW))
          setViewVisibility(R.id.widget_icon, if (isChosen) View.VISIBLE else View.GONE)
          if (isChosen) setTile(this, context, view.getJSONObject("icon"))
        }
        if (isShown) {
          setRows(this, context, widget, view)
          setPendingIntentTemplate(R.id.widget_list, if (content == Content.NOTE) tapping(context, widget) else opening(context, widget, Errand.NOTE, PendingIntent.FLAG_MUTABLE))
        }
      }
    }

    private fun setRows(views: RemoteViews, context: Context, widget: Int, view: JSONObject) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
        @Suppress("DEPRECATION")
        return views.setRemoteAdapter(R.id.widget_list, Intent(context, WidgetRows::class.java).setData(Uri.parse("widget:$widget")))
      }
      val rows = Rows(context, view)
      val items = RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(Rows.LAYOUTS)
      for (at in 0 until rows.count) items.addItem(at.toLong(), rows.at(at))
      views.setRemoteAdapter(R.id.widget_list, items.build())
    }

    private fun opening(context: Context, widget: Int, errand: Errand, kind: Int = PendingIntent.FLAG_IMMUTABLE): PendingIntent =
      PendingIntent.getActivity(context, widget, errand.intent(context, widget), kind or PendingIntent.FLAG_UPDATE_CURRENT)

    /** (a row adds which one it is, so the intent can be filled in; it names its receiver, nothing else can be put there) */
    private fun tapping(context: Context, widget: Int): PendingIntent =
      PendingIntent.getBroadcast(context, widget, Intent(context, WidgetTap::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The icon of a vault in its colour. The launcher picks the one for its theme where Android can do that. */
    private fun setTile(views: RemoteViews, context: Context, icon: JSONObject) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return views.setImageViewBitmap(R.id.widget_icon, tileOf(context, icon))
      val themed = { night: Int -> Icon.createWithBitmap(tileOf(context.createConfigurationContext(Configuration(context.resources.configuration).apply { uiMode = uiMode and Configuration.UI_MODE_NIGHT_MASK.inv() or night }), icon)) }
      views.setIcon(R.id.widget_icon, "setImageIcon", themed(Configuration.UI_MODE_NIGHT_NO), themed(Configuration.UI_MODE_NIGHT_YES))
    }

    private fun tileOf(context: Context, icon: JSONObject): Bitmap {
      val dp = context.resources.displayMetrics.density
      val size = TILE_DP * dp
      val colors = context.resources.obtainTypedArray(R.array.widget_vault_colors)
      val color = icon.optInt("color") - 1
      val ink = if (color in 0 until colors.length()) colors.getColor(color, 0) else context.getColor(R.color.widget_ink)
      colors.recycle()
      val picture = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
      val canvas = Canvas(picture)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = ink
        alpha = TINT_ALPHA
      }
      canvas.drawRoundRect(0f, 0f, size, size, TILE_RADIUS_DP * dp, TILE_RADIUS_DP * dp, paint)
      paint.alpha = 255
      val letter = icon.optString("letter")
      if (letter.isNotEmpty()) {
        paint.textSize = GLYPH_DP * dp
        paint.textAlign = Paint.Align.CENTER
        paint.typeface = Typeface.DEFAULT_BOLD
        canvas.drawText(letter, size / 2, size / 2 - (paint.ascent() + paint.descent()) / 2, paint)
        return picture
      }
      canvas.translate((size - GLYPH_DP * dp) / 2, (size - GLYPH_DP * dp) / 2)
      canvas.scale(GLYPH_DP * dp / GLYPH_BOX, GLYPH_DP * dp / GLYPH_BOX)
      val paths = icon.optJSONArray("paths") ?: JSONArray()
      for (at in 0 until paths.length()) canvas.drawPath(PathParser.createPathFromPathData(paths.getString(at)).apply { fillType = Path.FillType.EVEN_ODD }, paint)
      return picture
    }

    /** Asks the launcher to put a widget on the screen. False when it cannot do that. */
    fun pin(context: Context, view: JSONObject): Boolean {
      val manager = AppWidgetManager.getInstance(context)
      if (!manager.isRequestPinAppWidgetSupported) return false
      val content = Content.entries.find { it.word == view.getString("kind") } ?: return false
      WidgetStore.want(context, view)
      val placed = PendingIntent.getBroadcast(context, 0, Intent(context, WidgetPinned::class.java), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      return manager.requestPinAppWidget(ComponentName(context, content.provider), null, placed)
    }
  }
}

class OneNoteWidget : ContentWidget()

class VaultWidget : ContentWidget()

/** The launcher has put the widget on the screen that the app asked for. */
class WidgetPinned : android.content.BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val view = WidgetStore.takeWanted(context) ?: return
    if (Content.of(context, widget)?.word != view.getString("kind")) return
    WidgetStore.show(context, widget, view)
    ContentWidget.draw(context, widget)
  }
}

/** The rows of a widget: the lines of a note, or the notes of a vault. */
private class Rows(private val context: Context, private val view: JSONObject?) {
  private val isShown = view?.getString("state") == "shown"
  private val rows = (if (isShown) view?.optJSONArray("lines") ?: view?.optJSONArray("notes") else null) ?: JSONArray()

  val count get() = rows.length()

  fun at(at: Int): RemoteViews {
    val row = rows.optJSONObject(at) ?: return views(R.layout.widget_text)
    return if (view!!.has("notes")) noteRow(row) else lineRow(row, at)
  }

  private fun noteRow(note: JSONObject) = views(R.layout.widget_vault_note).apply {
    setTextViewText(R.id.widget_row_title, note.getString("title"))
    setTextViewText(R.id.widget_row_words, note.getString("words"))
    setViewVisibility(R.id.widget_row_words, if (note.getString("words").isEmpty()) View.GONE else View.VISIBLE)
    setOnClickFillInIntent(R.id.widget_row, Intent().putExtra(Errand.NOTE_ID, note.getString("id")))
  }

  private fun lineRow(line: JSONObject, at: Int): RemoteViews {
    val isTask = line.getString("kind") == "task"
    val isDone = line.optBoolean("isDone")
    val layout = when {
      isTask -> if (isDone) R.layout.widget_task_done else R.layout.widget_task
      line.getString("kind") == "heading" -> R.layout.widget_heading
      else -> R.layout.widget_text
    }
    val words = line.getString("words")
    return views(layout).apply {
      setTextViewText(R.id.widget_row_title, if (isDone) SpannableString(words).apply { setSpan(StrikethroughSpan(), 0, length, 0) } else words)
      if (isTask && view!!.optBoolean("canTick")) setOnClickFillInIntent(R.id.widget_row, Intent().putExtra(WidgetTap.VERSION, view.getInt("version")).putExtra(WidgetTap.LINE, at))
    }
  }

  private fun views(layout: Int) = RemoteViews(context.packageName, layout)

  companion object {
    const val LAYOUTS = 5
  }
}

/** Gives the launcher the rows of a widget before Android 12, from where on they are sent with it. */
class WidgetRows : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Factory(applicationContext, intent.data?.schemeSpecificPart?.toIntOrNull() ?: AppWidgetManager.INVALID_APPWIDGET_ID)

  private class Factory(private val context: Context, private val widget: Int) : RemoteViewsFactory {
    private var rows = Rows(context, null)

    override fun onCreate() = Unit

    override fun onDestroy() = Unit

    override fun onDataSetChanged() {
      rows = Rows(context, WidgetStore.view(context, widget))
    }

    override fun getCount() = rows.count

    override fun getViewAt(at: Int): RemoteViews = rows.at(at)

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount() = Rows.LAYOUTS

    override fun getItemId(at: Int) = at.toLong()

    override fun hasStableIds() = false
  }
}
