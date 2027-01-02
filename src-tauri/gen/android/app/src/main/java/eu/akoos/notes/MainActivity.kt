package eu.akoos.notes

import android.app.AlertDialog
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** The lock is on. Before Android 13 only a window that allows no pictures at all stays out of the recent apps, so it is one while it is left. */
  @Volatile var hidesPreview = false
  private var page: WebView? = null
  private val showPage = Runnable { page?.alpha = 1f }
  private var wasStopped = false
  /** The question for the owner stands over the app, which is not leaving it. */
  @Volatile var isAskingOwner = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    // (made again by Android: what it was opened for is done)
    if (savedInstanceState != null) intent = Intent(Intent.ACTION_MAIN)
    super.onCreate(savedInstanceState)
    // (the picture for the list of recent apps would lie on the phone with the open note in it)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
    keepClearOfBars(findViewById(android.R.id.content))
  }

  /** Two fingers would enlarge the whole window, bars and all, and leave it so. */
  override fun onWebViewCreate(webView: WebView) {
    webView.settings.setSupportZoom(false)
    page = webView
    if (isTooOld(webView)) tellTooOld()
  }

  private fun tellTooOld() {
    val told = AlertDialog.Builder(this).setMessage(R.string.old_webview).setPositiveButton(android.R.string.ok, null).show()
    // (the colour of the theme for it is the one of the window)
    told.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(getColor(R.color.widget_ink))
  }

  private fun isTooOld(webView: WebView) = Regex("Chrome/(\\d+)").find(webView.settings.userAgentString)?.let { it.groupValues[1].toInt() < OLDEST_CHROME } == true

  override fun onPause() {
    if (!isAskingOwner) hidePage()
    if (hidesPreview && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    // (after a stop the page says when it has drawn itself; one that does not answer must not stay hidden for good)
    if (wasStopped) page?.postDelayed(showPage, HIDDEN_MS) else showPage.run()
    wasStopped = false
  }

  override fun onStop() {
    wasStopped = true
    hidePage()
    super.onStop()
  }

  /**
   * When the locked app comes back, Android first shows the last picture of the page, with the open note in it. So the page is seen through while it is away.
   * It is not made invisible: then it would not be told that it is back. A view over it would not do, Android can put the picture of a page on top.
   */
  private fun hidePage() {
    if (!hidesPreview) return
    page?.removeCallbacks(showPage)
    page?.alpha = SEEN_THROUGH
  }

  /** Shows the page as soon as what it holds now has been drawn, and tells when that is on the screen. */
  fun showDrawnPage(onSeen: () -> Unit) {
    page?.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
      override fun onComplete(requestId: Long) {
        // (the first pictures the web view draws after this are still the old ones)
        afterFrames(FRESH_FRAMES) {
          page?.removeCallbacks(showPage)
          showPage.run()
          afterFrames(FRESH_FRAMES, onSeen)
        }
      }
    })
  }

  private fun afterFrames(count: Int, then: () -> Unit) {
    if (count == 0) return then()
    page?.invalidate()
    page?.postOnAnimation { afterFrames(count - 1, then) }
  }

  /** Android can bring the window back with something new to do before the page is there to be told: it finds that here. */
  override fun onNewIntent(intent: Intent) {
    this.intent = intent
    super.onNewIntent(intent)
  }

  /** The page gets the room between the system's bars, and above the keyboard while it is open. */
  private fun keepClearOfBars(content: View) {
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  private companion object {
    /** The page needs what Chrome knows since this version; an older one leaves it empty. */
    const val OLDEST_CHROME = 111
    const val HIDDEN_MS = 3_000L
    const val FRESH_FRAMES = 4
    const val SEEN_THROUGH = 0.004f
  }
}
