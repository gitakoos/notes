package eu.akoos.notes

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle

/** Answers the launcher for a widget's settings and lets the app ask for the place, the note or the vault; not for a new widget, which some launchers drop when another window comes over them. */
class WidgetSetupActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val content = Content.of(this, widget)
    if (content != null || NoteWidget.isOurs(this, widget)) {
      if (content != null) ContentWidget.draw(this, widget) else NoteWidget.draw(this, widget)
      setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget))
      if (!NoteWidget.isNew(this, widget)) startActivity((content?.choose ?: Errand.PLACE).intent(this, widget))
    }
    finish()
  }
}
