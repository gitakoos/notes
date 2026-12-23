package eu.akoos.notes

import android.app.Activity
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
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.concurrent.thread

private const val KEY_STORE = "AndroidKeyStore"
private const val KEY_NAME = "notes"
private const val CIPHER = "AES/GCM/NoPadding"
private const val IV_BYTES = 12
private const val TAG_BITS = 128
private const val KEY_BYTES = 32
private const val SECRET_LABEL = "Notes"
/** Where `phone.rs` lets the CLI keep its session. */
private const val CLI_FOLDER = "pass"
private const val MAX_STEM_CHARS = 100
/** What can be the ending of a file's name; a date or a number after a dot is not one. */
private val ENDING = Regex("[A-Za-z][A-Za-z0-9]{0,9}")
private const val MAX_OPENED_BYTES = 100_000_000L
private const val SIGN_IN_HOST = "account.proton.me"

@InvokeArg
class PageArgs {
  lateinit var url: String
}

@InvokeArg
class AwakeArgs {
  var isSaving: Boolean = false
}

@InvokeArg
class PlaceArgs {
  lateinit var name: String
}

@InvokeArg
class SaveArgs {
  lateinit var from: String
  lateinit var place: String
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
class LookArgs {
  lateinit var background: String
  var isDark: Boolean = false
}

/** What the Rust host (`phone.rs`) asks of Android. The page cannot call it. */
@TauriPlugin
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
    val bytes = readKeys() ?: makeKeys()
    val hex = { from: Int -> bytes.copyOfRange(from, from + KEY_BYTES).joinToString("") { "%02x".format(it) } }
    JSObject().apply {
      put("store", hex(0))
      put("cli", hex(KEY_BYTES))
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
    if (page.scheme != "https") return invoke.reject("not a web page")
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
      if (invoke.parseArgs(AwakeArgs::class.java).isSaving) AwakeService.start(activity, Work.SAVING) else AwakeService.stop(activity, Work.SAVING)
      invoke.resolve()
    } catch (_: IllegalStateException) {
      invoke.reject("already in the background")
    }
  }

  @Command
  fun pickFile(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
    startActivityForResult(invoke, intent, "filePicked")
  }

  @ActivityCallback
  fun filePicked(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data ?: return invoke.resolve(value(null))
    answer(invoke) { value(copyOf(uri, Long.MAX_VALUE).path) }
  }

  /** What another app asked to open here, until the page takes it. */
  @Volatile private var opened: Uri? = null

  /** What a widget asked for, with its number, until the page takes it. */
  @Volatile private var errand: Pair<Errand, Int>? = null
  private lateinit var page: WebView

  override fun load(webView: WebView) {
    page = webView
    noteAsked(activity.intent)
  }

  override fun onNewIntent(intent: Intent) = noteAsked(intent)

  private fun noteAsked(intent: Intent?) {
    if (intent == null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    if (intent.action == Intent.ACTION_VIEW) intent.data?.takeIf { it.scheme == "content" }?.let { opened = it }
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    Errand.of(intent)?.takeIf { NoteWidget.isOurs(activity, widget) }?.let { errand = it to widget }
  }

  @Command
  fun takeErrand(invoke: Invoke) {
    val (asked, widget) = errand ?: return invoke.resolve(value(null))
    errand = null
    activity.intent = Intent(Intent.ACTION_MAIN)
    val place = NoteWidget.placeOf(activity, widget)
    val answer = JSObject().apply {
      put("kind", asked.word)
      put("widget", widget)
      put("shareId", place?.shareId ?: org.json.JSONObject.NULL)
      put("folderId", place?.folderId ?: org.json.JSONObject.NULL)
    }
    invoke.resolve(JSObject().apply { put("value", answer) })
  }

  @Command
  fun setWidgetPlace(invoke: Invoke) {
    val args = invoke.parseArgs(WidgetArgs::class.java)
    if (!NoteWidget.isOurs(activity, args.widget)) return invoke.reject("the widget is gone")
    NoteWidget.setPlace(activity, args.widget, WidgetPlace(args.shareId, args.folderId, args.name))
    invoke.resolve()
  }

  @Command
  fun forgetWidgetPlaces(invoke: Invoke) {
    NoteWidget.forgetPlaces(activity)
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
  fun saveFile(invoke: Invoke) {
    val args = invoke.parseArgs(SaveArgs::class.java)
    answer(invoke) {
      activity.contentResolver.openOutputStream(Uri.parse(args.place), "wt")!!.use { output -> File(args.from).inputStream().use { it.copyTo(output) } }
      null
    }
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
  fun copySecret(invoke: Invoke) {
    val clip = ClipData.newPlainText(SECRET_LABEL, invoke.parseArgs(SecretArgs::class.java).text)
    val sensitive = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE"
    clip.description.extras = PersistableBundle().apply { putBoolean(sensitive, true) }
    clipboard.setPrimaryClip(clip)
    invoke.resolve()
  }

  /** In the background Android does not tell what is on the clipboard: then the promise to take the secret off counts more. */
  @Command
  fun forgetSecret(invoke: Invoke) {
    val seen = clipboard.primaryClipDescription
    if (seen == null || seen.label == SECRET_LABEL) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip() else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
    }
    invoke.resolve()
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

  private val keysFile get() = File(activity.noBackupFilesDir, "keys.bin")

  private fun sealingKey(): SecretKey? = KeyStore.getInstance(KEY_STORE).apply { load(null) }.getKey(KEY_NAME, null) as SecretKey?

  /** The kept keys, or null when there are none yet, or when the key store has lost what opens them. */
  @Synchronized
  private fun readKeys(): ByteArray? {
    if (!keysFile.exists()) return null
    val key = sealingKey() ?: return null
    val sealed = keysFile.readBytes()
    return Cipher.getInstance(CIPHER).run {
      init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
      doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
    }
  }

  @Synchronized
  private fun makeKeys(): ByteArray {
    readKeys()?.let { return it }
    // (a session of the CLI encrypted with lost keys would only fail at every call)
    File(activity.filesDir, CLI_FOLDER).deleteRecursively()
    val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE)
    maker.init(
      KeyGenParameterSpec.Builder(KEY_NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(KEY_BYTES * 8)
        .build(),
    )
    val key = maker.generateKey()
    val bytes = ByteArray(2 * KEY_BYTES).also { SecureRandom().nextBytes(it) }
    val sealed = Cipher.getInstance(CIPHER).run {
      init(Cipher.ENCRYPT_MODE, key)
      iv + doFinal(bytes)
    }
    val fresh = File(keysFile.path + ".new")
    fresh.outputStream().use {
      it.write(sealed)
      it.fd.sync()
    }
    check(fresh.renameTo(keysFile)) { "the keys could not be kept" }
    return bytes
  }
}
