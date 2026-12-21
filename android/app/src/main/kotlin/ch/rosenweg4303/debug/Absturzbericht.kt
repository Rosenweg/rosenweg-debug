package ch.rosenweg4303.debug

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.os.Build
import android.widget.Toast
import ch.rosenweg4303.cloud.Problembericht
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Merkt sich einen Absturz (Fehlerart und Codestellen, ohne Meldungstext) und bietet beim naechsten
 * Start an, ihn ueber «Problem melden» (Rosenweg-Cloud-Problembericht) an die Technik zu senden.
 * Anlass: Absturz auf dem Xoro-Tablet 21.12.2026, bei dem es kein Log gab.
 */
object Absturzbericht {
    private const val DATEI = "absturz.txt"
    private const val ZEILEN_MAX = 40
    private const val TEXT_MAX = 4000

    fun einrichten(c: Context) {
        val app = c.applicationContext
        val vorher = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, fehler ->
            try {
                datei(app).writeText(text(fehler))
            } catch (e: java.io.IOException) {
                android.util.Log.w("Absturzbericht", "nicht gespeichert", e)
            }
            vorher?.uncaughtException(thread, fehler)
        }
    }

    /** Ohne getMessage(): die kann Adressen oder Antworten enthalten. Nur Klassen und Codestellen. */
    internal fun text(fehler: Throwable): String = buildString {
        val zeit = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT).format(Date())
        append("Absturz Rosenweg Debug ").append(BuildConfig.VERSION_NAME)
        append(", Android ").append(Build.VERSION.RELEASE).append(", ").append(zeit).append('\n')
        var f: Throwable? = fehler
        var zeilen = 0
        while (f != null && zeilen < ZEILEN_MAX) {
            if (f !== fehler) append("Ursache: ")
            append(f.javaClass.name).append('\n')
            for (s in f.stackTrace) {
                if (zeilen++ >= ZEILEN_MAX) break
                append("  at ").append(s.toString()).append('\n')
            }
            f = f.cause?.takeIf { it !== f }
        }
    }.take(TEXT_MAX)

    /** Beim Start der Haupt-Activity: gab es einen Absturz, fragen, ob er gemeldet werden soll. */
    fun anbietenFallsNoetig(a: Activity) {
        val d = datei(a)
        if (!d.exists()) return
        val text = runCatching { d.readText() }.getOrDefault("")
        d.delete()
        if (text.isBlank()) return
        AlertDialog.Builder(a)
            .setTitle(R.string.absturz_titel)
            .setMessage(R.string.absturz_text)
            .setPositiveButton(R.string.absturz_melden) { _, _ -> senden(a.applicationContext, text) }
            .setNegativeButton(R.string.absturz_nicht, null)
            .show()
    }

    private fun senden(c: Context, text: String) {
        Thread {
            val ergebnis = Problembericht.senden(c, text)
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                Toast.makeText(c, ergebnis.text, Toast.LENGTH_LONG).show()
            }
        }.start()
    }

    private fun datei(c: Context) = File(c.noBackupFilesDir, DATEI)
}
