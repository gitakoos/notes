package eu.akoos.notes

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject

private const val KEPT = "content-widgets"
private const val TICKS = "ticks"
private const val WANTED = "wanted"
private const val LAST = "last"
/** So often a tick is tried with the network there before it is given up. */
private const val MAX_TRIES = 6

/** How a tick ended, as `tick.rs` tells it. */
object Ticked {
  const val SAVED = 0
  /** The note does not have this task any more. */
  const val GONE = 1
}

private fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }

/** What the widgets of a note and of a vault show, as the page decided it, and the tasks ticked on them. All of it lies sealed on the phone. */
object WidgetStore {
  private fun file(context: Context) = context.getSharedPreferences(KEPT, Context.MODE_PRIVATE)

  /** Null for what this phone cannot open: the page hands it over again when the app starts. */
  private fun read(context: Context, key: String): JSONObject? =
    file(context).getString(key, null)?.let { kept -> runCatching { Sealing.open(Base64.decode(kept, Base64.NO_WRAP))?.decodeToString()?.let(::JSONObject) }.getOrNull() }

  private fun write(context: Context, key: String, value: JSONObject) =
    file(context).edit().putString(key, Base64.encodeToString(Sealing.seal(value.toString().toByteArray()), Base64.NO_WRAP)).commit()

  private fun ticks(context: Context): List<JSONObject> = read(context, TICKS)?.getJSONArray(TICKS)?.objects() ?: emptyList()

  private fun keepTicks(context: Context, ticks: List<JSONObject>) {
    if (ticks.isEmpty()) file(context).edit().remove(TICKS).commit() else write(context, TICKS, JSONObject().put(TICKS, JSONArray(ticks)))
  }

  private fun isSameTask(tick: JSONObject, itemId: String, line: JSONObject) = tick.getString("itemId") == itemId && tick.getString("line") == line.optString("line") && tick.getInt("nth") == line.optInt("nth")

  /** What a widget shows, with the ticks the page does not know of yet; null until something was chosen for it. */
  @Synchronized
  fun view(context: Context, widget: Int): JSONObject? {
    val view = read(context, widget.toString()) ?: return null
    val lines = view.optJSONArray("lines") ?: return view
    val ticks = ticks(context)
    for (line in lines.objects()) ticks.find { line.getString("kind") == "task" && isSameTask(it, view.getString("itemId"), line) }?.let { line.put("isDone", it.getBoolean("isDone")) }
    return view
  }

  /** Takes over what a widget shows from now on. */
  @Synchronized
  fun show(context: Context, widget: Int, view: JSONObject) {
    write(context, widget.toString(), view.put("version", next(context)))
  }

  private fun next(context: Context): Int = (file(context).getInt(LAST, 0) + 1).also { file(context).edit().putInt(LAST, it).commit() }

  /** The page has read the notes again since this tick and the ones before it. */
  @Synchronized
  fun forgetTicks(context: Context, seen: Int) = keepTicks(context, ticks(context).filterNot { it.getBoolean("isSaved") && it.getInt("number") <= seen })

  @Synchronized
  fun ticksForPage(context: Context): JSONArray = JSONArray(ticks(context).map { JSONObject().put("number", it.getInt("number")).put("shareId", it.getString("shareId")).put("isSaved", it.getBoolean("isSaved")) })

  /** Turns the box of a task over. False when the widget shows something else by now. */
  @Synchronized
  fun turn(context: Context, widget: Int, version: Int, at: Int): Boolean {
    val view = view(context, widget) ?: return false
    val line = view.optJSONArray("lines")?.optJSONObject(at)
    if (view.getInt("version") != version || !view.optBoolean("canTick") || line?.optString("kind") != "task") return false
    val itemId = view.getString("itemId")
    val tick = JSONObject()
      .put("number", next(context))
      .put("shareId", view.getString("shareId"))
      .put("itemId", itemId)
      .put("line", line.getString("line"))
      .put("boxAt", line.getInt("boxAt"))
      .put("nth", line.getInt("nth"))
      .put("isDone", !line.getBoolean("isDone"))
      .put("isSaved", false)
      .put("tries", 0)
    keepTicks(context, ticks(context).filterNot { isSameTask(it, itemId, line) } + tick)
    return true
  }

  /** The next tick Proton does not have. */
  @Synchronized
  fun waiting(context: Context): JSONObject? = ticks(context).find { !it.getBoolean("isSaved") }

  /** Takes over how it went. One that cannot be saved is taken back, and its widgets say so. True when it has to be tried again. */
  @Synchronized
  fun ended(context: Context, tick: JSONObject, how: Int): Boolean {
    val all = ticks(context)
    val one = all.find { it.getInt("number") == tick.getInt("number") } ?: return false
    if (how == Ticked.SAVED) one.put("isSaved", true)
    else one.put("tries", one.getInt("tries") + 1)
    val isLost = how == Ticked.GONE || one.getInt("tries") >= MAX_TRIES
    keepTicks(context, if (isLost) all - one else all)
    if (isLost) placed(context).forEach { (widget, view) -> if (view.optString("itemId") == one.getString("itemId")) write(context, widget.toString(), view.put("isStale", true)) }
    return how != Ticked.SAVED && !isLost
  }

  /** The widgets something was chosen for, without the ticks. */
  @Synchronized
  fun placed(context: Context): List<Pair<Int, JSONObject>> = file(context).all.keys.mapNotNull { key -> key.toIntOrNull()?.let { widget -> read(context, key)?.let { widget to it } } }

  /** What the app asked the launcher to put on the screen, until it is there. */
  @Synchronized
  fun want(context: Context, view: JSONObject) {
    write(context, WANTED, view)
  }

  @Synchronized
  fun takeWanted(context: Context): JSONObject? = read(context, WANTED).also { file(context).edit().remove(WANTED).commit() }

  @Synchronized
  fun drop(context: Context, widgets: IntArray) {
    file(context).edit().apply { widgets.forEach { remove(it.toString()) } }.commit()
  }

  @Synchronized
  fun clear(context: Context) {
    file(context).edit().clear().commit()
  }
}
