package eu.akoos.notes

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.appwidget.AppWidgetManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

private const val MAX_STEM_CHARS = 100
/** What can be the ending of a file's name; a date or a number after a dot is not one. */
private val ENDING = Regex("[A-Za-z][A-Za-z0-9]{0,9}")
private const val MAX_OPENED_BYTES = 100_000_000L
private const val SIGN_IN_HOST = "account.proton.me"
private const val NOTIFICATIONS = "notifications"
/** What the page of `reminders.ts` hears when a notification was tapped. */
private const val TELL_PAGE = "window.dispatchEvent(new Event('reminder-opened'))"

@InvokeArg
class PageArgs {
  lateinit var url: String
}

@InvokeArg
class AwakeArgs {
  var isSaving: Boolean = false
  /** At the end of the saving, when the app is not on the screen: whether all of it is in Proton. */
  var isSaved: Boolean? = null
}

@InvokeArg
class PlaceArgs {
  lateinit var name: String
}

@InvokeArg
class PickArgs {
  var many: Boolean = false
}

@InvokeArg
class CopyArgs {
  lateinit var file: String
}

@InvokeArg
class DropArgs {
  lateinit var place: String
}

@InvokeArg
class WidgetArgs {
  var widget: Int = AppWidgetManager.INVALID_APPWIDGET_ID
  lateinit var shareId: String
  var folderId: String? = null
  lateinit var name: String
}

@InvokeArg
class SecretArgs {
  lateinit var text: String
}

@InvokeArg
class ReasonArgs {
  lateinit var reason: String
}

@InvokeArg
class PreviewArgs {
  var on: Boolean = false
}

@InvokeArg
class LookArgs {
  lateinit var background: String
  var isDark: Boolean = false
}

@InvokeArg
class RemindersArgs {
  /** A JSON list. */
  lateinit var reminders: String
  lateinit var soon: String
}

@InvokeArg
class WidgetsArgs {
  /** A JSON list of what each widget shows. */
  lateinit var views: String
  /** The last tick the page has read the notes after. */
  var seen: Int = 0
}

@InvokeArg
class PinArgs {
  lateinit var view: String
}

/** What the Rust host (`phone.rs`) asks of Android. The page cannot call it. */
@TauriPlugin(permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = NOTIFICATIONS)])
class PhonePlugin(private val activity: Activity) : Plugin(activity) {
  private val clipboard get() = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
  private val pickedFolder get() = File(activity.cacheDir, "picked")

  init {
    pickedFolder.deleteRecursively()
  }

  @Command
  fun places(invoke: Invoke) {
    invoke.resolve(
      JSObject().apply {
        put("programs", activity.applicationInfo.nativeLibraryDir)
        put("files", activity.filesDir.path)
        put("cache", activity.cacheDir.path)
      },
    )
  }

  @Command
  fun keys(invoke: Invoke) = answer(invoke) {
    val keys = PhoneKeys.get(activity)
    JSObject().apply {
      put("store", keys.store)
      put("cli", keys.cli)
    }
  }

  @Command
  fun signInOver(invoke: Invoke) {
    AwakeService.stop(activity, Work.SIGN_IN)
    invoke.resolve()
  }

  @Command
  fun openSignIn(invoke: Invoke) {
    val page = Uri.parse(invoke.parseArgs(PageArgs::class.java).url)
    if (page.scheme != "https" || page.host != SIGN_IN_HOST) return invoke.reject("not a sign-in page")
    try {
      AwakeService.start(activity, Work.SIGN_IN)
      // (a full tab in the browser's own task stays while the user looks up a password or a code in another app)
      activity.startActivity(Intent(Intent.ACTION_VIEW, page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      invoke.resolve()
    } catch (_: ActivityNotFoundException) {
      invoke.reject("no browser")
    }
  }

  @Command
  fun openPage(invoke: Invoke) {
    val page = Uri.parse(invoke.parseArgs(PageArgs::class.java).url)
    if (page.scheme != "https" && page.scheme != "http") return invoke.reject("not a web page")
    try {
      activity.startActivity(Intent(Intent.ACTION_VIEW, page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      invoke.resolve()
    } catch (_: ActivityNotFoundException) {
      invoke.reject("no browser")
    }
  }

  /** While the last changes are on their way to Proton. */
  @Command
  fun stayAwake(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(AwakeArgs::class.java)
      if (args.isSaving) AwakeService.start(activity, Work.SAVING) else AwakeService.stop(activity, Work.SAVING)
      args.isSaved?.let { AwakeService.tellOutcome(activity, it) }
      invoke.resolve()
    } catch (_: IllegalStateException) {
      invoke.reject("already in the background")
    }
  }

  @Command
  fun pickFiles(invoke: Invoke) {
    val many = invoke.parseArgs(PickArgs::class.java).many
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many)
    startActivityForResult(invoke, intent, "filesPicked")
  }

  @ActivityCallback
  fun filesPicked(invoke: Invoke, result: ActivityResult) {
    // (several come as a clip, a single one as the data)
    val clip = result.data?.clipData
    val uris = if (clip != null) List(clip.itemCount) { clip.getItemAt(it).uri } else listOfNotNull(result.data?.data)
    answer(invoke) { JSObject().apply { put("value", JSONArray(copiesOf(uris))) } }
  }

  /** What another app asked to open here, until the page takes it. */
  @Volatile private var opened: Uri? = null

  /** What a widget asked for, with its number, until the page takes it. */
  @Volatile private var errand: Pair<Errand, Int>? = null
  /** The note of a list it was asked for. */
  @Volatile private var errandNote: String? = null
  private lateinit var page: WebView

  override fun onResume() = AwakeService.forgetOutcome(activity)

  override fun load(webView: WebView) {
    page = webView
    noteAsked(activity.intent)
  }

  /** The note of a notification that was tapped, until the page takes it. */
  @Volatile private var remindedOf: String? = null

  override fun onNewIntent(intent: Intent) {
    noteAsked(intent)
    // (the shade of the notifications covers the page without hiding it, so nothing else tells it)
    if (remindedOf != null) page.evaluateJavascript(TELL_PAGE, null)
  }

  private fun noteAsked(intent: Intent?) {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (intent.action == Intent.ACTION_VIEW) intent.data?.takeIf { it.scheme == "content" }?.let { opened = it }
    if (intent.action == Reminders.OPEN_REMINDER) remindedOf = intent.getStringExtra(Reminders.NOTE)
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    Errand.of(intent)?.takeIf { NoteWidget.isOurs(activity, widget) || Content.of(activity, widget) != null }?.let {
      errandNote = intent.getStringExtra(Errand.NOTE_ID)
      errand = it to widget
    }
  }

  @Command
  fun takeErrand(invoke: Invoke) {
    val (asked, widget) = errand ?: return invoke.resolve(value(null))
    errand = null
    activity.intent = Intent(Intent.ACTION_MAIN)
    val place = NoteWidget.placeOf(activity, widget)
    val view = WidgetStore.view(activity, widget)
    val answer = JSObject().apply {
      put("kind", asked.word)
      put("widget", widget)
      put("shareId", place?.shareId ?: view?.getString("shareId") ?: JSONObject.NULL)
      put("folderId", place?.folderId ?: JSONObject.NULL)
      put("noteId", errandNote ?: view?.optString("noteId")?.ifEmpty { null } ?: JSONObject.NULL)
    }
    invoke.resolve(JSObject().apply { put("value", answer) })
  }

  @Command
  fun takeReminder(invoke: Invoke) {
    val noteId = remindedOf
    if (noteId != null) activity.intent = Intent(Intent.ACTION_MAIN)
    remindedOf = null
    invoke.resolve(value(noteId))
  }

  @Command
  fun setReminders(invoke: Invoke) {
    val args = invoke.parseArgs(RemindersArgs::class.java)
    answer(invoke) {
      val list = JSONArray(args.reminders)
      Reminders.replace(activity, List(list.length()) { Reminder.of(list.getJSONObject(it)) }, args.soon)
      null
    }
  }

  @Command
  fun mayNotify(invoke: Invoke) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || NotificationManagerCompat.from(activity).areNotificationsEnabled()) return notifyingAnswered(invoke)
    requestPermissionForAlias(NOTIFICATIONS, invoke, "notifyingAnswered")
  }

  @PermissionCallback
  fun notifyingAnswered(invoke: Invoke) = invoke.resolve(JSObject().apply { put("value", NotificationManagerCompat.from(activity).areNotificationsEnabled()) })

  @Command
  fun setWidgetPlace(invoke: Invoke) {
    val args = invoke.parseArgs(WidgetArgs::class.java)
    if (!NoteWidget.isOurs(activity, args.widget)) return invoke.reject("the widget is gone")
    NoteWidget.setPlace(activity, args.widget, WidgetPlace(args.shareId, args.folderId, args.name))
    invoke.resolve()
  }

  /** The widgets on the screen with what was chosen for them, and the ticks the page has not seen yet. */
  @Command
  fun contentWidgets(invoke: Invoke) {
    answer(invoke) {
      TickJob.resume(activity)
      val chosen = WidgetStore.placed(activity).toMap()
      val widgets = ContentWidget.placed(activity).map { (widget, content) ->
        val view = chosen[widget]
        JSONObject().put("widget", widget).put("kind", content.word).put("shareId", view?.getString("shareId") ?: JSONObject.NULL).put("noteId", view?.optString("noteId")?.ifEmpty { null } ?: JSONObject.NULL).put("isStale", view?.optBoolean("isStale") == true)
      }
      JSObject().apply { put("value", JSONObject().put("widgets", JSONArray(widgets)).put("ticks", WidgetStore.ticksForPage(activity))) }
    }
  }

  @Command
  fun showWidgets(invoke: Invoke) {
    val args = invoke.parseArgs(WidgetsArgs::class.java)
    answer(invoke) {
      WidgetStore.forgetTicks(activity, args.seen)
      val views = JSONArray(args.views)
      for (at in 0 until views.length()) {
        val view = views.getJSONObject(at)
        val widget = view.getInt("widget")
        if (Content.of(activity, widget)?.word != view.getString("kind")) continue
        WidgetStore.show(activity, widget, view)
        ContentWidget.draw(activity, widget)
      }
      null
    }
  }

  @Command
  fun pinWidget(invoke: Invoke) {
    val view = invoke.parseArgs(PinArgs::class.java).view
    answer(invoke) { JSObject().apply { put("value", ContentWidget.pin(activity, JSONObject(view))) } }
  }

  @Command
  fun forgetKept(invoke: Invoke) {
    NoteWidget.forgetPlaces(activity)
    WidgetStore.clear(activity)
    ContentWidget.drawAll(activity)
    pickedFolder.deleteRecursively()
    invoke.resolve()
  }

  @Command
  fun showKeyboard(invoke: Invoke) {
    page.requestFocus()
    WindowCompat.getInsetsController(activity.window, page).show(WindowInsetsCompat.Type.ime())
    invoke.resolve()
  }

  @Command
  fun takeOpened(invoke: Invoke) {
    val uri = opened ?: return invoke.resolve(value(null))
    opened = null
    activity.intent = Intent(Intent.ACTION_MAIN)
    answer(invoke) { value(copyOf(uri, MAX_OPENED_BYTES).path) }
  }

  @Command
  fun dropCopy(invoke: Invoke) {
    val file = File(invoke.parseArgs(CopyArgs::class.java).file)
    if (file.parentFile?.parentFile == pickedFolder) file.parentFile?.deleteRecursively()
    invoke.resolve()
  }

  @Command
  fun choosePlace(invoke: Invoke) {
    val name = invoke.parseArgs(PlaceArgs::class.java).name
    // (with its own type Android keeps the ending last when it numbers a name that is taken)
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name)
    startActivityForResult(invoke, intent, "placeChosen")
  }

  @ActivityCallback
  fun placeChosen(invoke: Invoke, result: ActivityResult) = invoke.resolve(value(result.data?.data?.toString()))

  @Command
  fun openPlace(invoke: Invoke) {
    val place = Uri.parse(invoke.parseArgs(DropArgs::class.java).place)
    answer(invoke) { JSObject().apply { put("value", activity.contentResolver.openFileDescriptor(place, "wt")!!.detachFd()) } }
  }

  @Command
  fun dropPlace(invoke: Invoke) {
    val place = Uri.parse(invoke.parseArgs(DropArgs::class.java).place)
    answer(invoke) {
      DocumentsContract.deleteDocument(activity.contentResolver, place)
      null
    }
  }

  @Command
  fun readClipboard(invoke: Invoke) {
    val clip = clipboard.primaryClip
    invoke.resolve(value(if (clip != null && clip.itemCount > 0) clip.getItemAt(0).coerceToText(activity).toString() else null))
  }

  @Command
  fun shareText(invoke: Invoke) {
    val text = invoke.parseArgs(SecretArgs::class.java).text
    activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    invoke.resolve()
  }

  @Command
  fun copySecret(invoke: Invoke) {
    val clip = ClipData.newPlainText(SecretClip.LABEL, invoke.parseArgs(SecretArgs::class.java).text)
    val sensitive = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE"
    clip.description.extras = PersistableBundle().apply { putBoolean(sensitive, true) }
    clipboard.setPrimaryClip(clip)
    SecretClip.forgetLater(activity)
    invoke.resolve()
  }

  @Command
  fun forgetSecret(invoke: Invoke) {
    SecretClip.forget(activity)
    invoke.resolve()
  }

  private val keyguard get() = activity.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager

  @Command
  fun hasScreenLock(invoke: Invoke) = invoke.resolve(JSObject().apply { put("value", keyguard.isDeviceSecure) })

  /** Android's own page for the screen lock, which also takes a fingerprint or a face. */
  @Command
  @Suppress("DEPRECATION")
  fun askOwner(invoke: Invoke) {
    val question = keyguard.createConfirmDeviceCredentialIntent(activity.getString(R.string.app_name), invoke.parseArgs(ReasonArgs::class.java).reason)
    if (question == null) return invoke.resolve(JSObject().apply { put("value", false) })
    (activity as MainActivity).isAskingOwner = true
    startActivityForResult(invoke, question, "ownerAnswered")
  }

  @ActivityCallback
  fun ownerAnswered(invoke: Invoke, result: ActivityResult) {
    (activity as MainActivity).isAskingOwner = false
    invoke.resolve(JSObject().apply { put("value", result.resultCode == Activity.RESULT_OK) })
  }

  @Command
  fun hidePreview(invoke: Invoke) {
    val on = invoke.parseArgs(PreviewArgs::class.java).on
    (activity as MainActivity).hidesPreview = on
    invoke.resolve()
  }

  @Command
  fun showPage(invoke: Invoke) {
    activity.runOnUiThread { (activity as MainActivity).showDrawnPage { invoke.resolve() } }
  }

  @Command
  fun setLook(invoke: Invoke) {
    val look = invoke.parseArgs(LookArgs::class.java)
    val window = activity.window
    window.decorView.setBackgroundColor(Color.parseColor(look.background))
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !look.isDark
      isAppearanceLightNavigationBars = !look.isDark
    }
    invoke.resolve()
  }

  @Command
  fun hide(invoke: Invoke) {
    activity.moveTaskToBack(true)
    invoke.resolve()
  }

  private fun value(text: String?) = JSObject().apply { put("value", text ?: org.json.JSONObject.NULL) }

  /** Does slow work beside the window's thread; what fails goes back as its message. `null` is an answer without a value: the host does not take an empty object for that. */
  private fun answer(invoke: Invoke, work: () -> JSObject?) {
    thread {
      try {
        val result = work()
        if (result == null) invoke.resolve() else invoke.resolve(result)
      } catch (error: Exception) {
        invoke.reject(error.message ?: error.javaClass.simpleName)
      }
    }
  }

  /** Copies of all the files, or of none when one of them cannot be read. */
  private fun copiesOf(uris: List<Uri>): List<String> {
    val made = mutableListOf<File>()
    try {
      uris.mapTo(made) { copyOf(it, Long.MAX_VALUE) }
    } catch (error: Exception) {
      made.forEach { it.parentFile?.deleteRecursively() }
      throw error
    }
    return made.map { it.path }
  }

  private fun copyOf(uri: Uri, limit: Long): File {
    val folder = File(pickedFolder, System.nanoTime().toString()).apply { mkdirs() }
    val file = File(folder, fileName(uri))
    try {
      (activity.contentResolver.openInputStream(uri) ?: throw IOException("the file cannot be read")).use { input ->
        file.outputStream().use { output ->
          val piece = ByteArray(1 shl 16)
          var size = 0L
          while (true) {
            val count = input.read(piece)
            if (count < 0) break
            size += count
            if (size > limit) throw IOException("the file is too big to show")
            output.write(piece, 0, count)
          }
        }
      }
    } catch (error: Exception) {
      folder.deleteRecursively()
      throw error
    }
    return file
  }

  /** The name the other app gives the file; one without an ending gets it from its type. */
  private fun fileName(uri: Uri): String {
    val given = activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    val clean = given.orEmpty().replace(Regex("[/\\p{Cntrl}]"), "_")
    val types = MimeTypeMap.getSingleton()
    val last = clean.substringAfterLast('.', "")
    val own = last.takeIf { types.hasExtension(it.lowercase()) || it.matches(ENDING) }
    val ending = own ?: types.getExtensionFromMimeType(activity.contentResolver.getType(uri))
    val stem = (if (own == null) clean else clean.dropLast(own.length + 1)).take(MAX_STEM_CHARS)
    val whole = if (ending == null) stem else "$stem.$ending"
    return if (whole.isBlank() || whole.all { it == '.' }) "file" else whole
  }
}
