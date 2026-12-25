package eu.akoos.notes

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  /** The lock is on. Before Android 13 only a window that allows no pictures at all stays out of the recent apps, so it is one while it is left. */
  @Volatile var hidesPreview = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    // (made again by Android: what it was opened for is done)
    if (savedInstanceState != null) intent = Intent(Intent.ACTION_MAIN)
    super.onCreate(savedInstanceState)
    // (the picture for the list of recent apps would lie on the phone with the open note in it)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
    keepClearOfBars(findViewById(android.R.id.content))
  }

  override fun onPause() {
    if (hidesPreview && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    super.onPause()
  }

  override fun onResume() {
    super.onResume()
    window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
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
}
