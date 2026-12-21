package ch.rosenweg4303.debug.adb

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.dienst.Freigabe
import ch.rosenweg4303.debug.dienst.FreigabeDienst
import io.github.muntashirakon.adb.android.AdbMdns
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Einmalige Kopplung mit dem Drahtlos-Debugging (Android 11+), wie Shizuku/LADB: Die App sucht den
 * Kopplungsdienst per mDNS und zeigt eine Benachrichtigung mit Antwortfeld. Dort tippt man den
 * sechsstelligen Code aus «Geraet ueber Kopplungscode koppeln» ein, ohne die Einstellungen zu verlassen
 * (sonst schliesst Android den Kopplungsdialog).
 */
object Kopplung {
    private const val BENACHRICHTIGUNG = 2
    private const val CODE = "code"
    private const val AKTION = "ch.rosenweg4303.debug.KOPPELN"

    private val bereich = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var port: Int = 0

    // haelt nur den Application-Context (kein Leck einer Activity)
    @SuppressLint("StaticFieldLeak")
    private var mdns: AdbMdns? = null

    /** Suche starten und Benachrichtigung zeigen. */
    @RequiresApi(Build.VERSION_CODES.R)
    @Synchronized
    fun starten(c: Context) {
        val app = c.applicationContext
        FreigabeDienst.kanaeleAnlegen(app)
        if (mdns == null) {
            mdns = AdbMdns(app, AdbMdns.SERVICE_TYPE_TLS_PAIRING) { _, p ->
                port = p
                // Nach [beenden] keine spaete Meldung mehr (sonst bleibt die Benachrichtigung nach der Kopplung stehen)
                if (p > 0 && mdns != null) zeigen(app, app.getString(R.string.kopplung_bereit))
            }.also { it.start() }
        }
        zeigen(app, app.getString(R.string.kopplung_suche))
    }

    @Synchronized
    fun beenden(c: Context) {
        mdns?.stop()
        mdns = null
        c.getSystemService(NotificationManager::class.java)?.cancel(BENACHRICHTIGUNG)
    }

    private fun zeigen(c: Context, text: String) {
        val eingabe = RemoteInput.Builder(CODE).setLabel(c.getString(R.string.kopplung_code)).build()
        val antwort = PendingIntent.getBroadcast(
            c, 0, Intent(c, Empfaenger::class.java).setAction(AKTION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
        val aktion = NotificationCompat.Action.Builder(0, c.getString(R.string.kopplung_eingeben), antwort)
            .addRemoteInput(eingabe)
            .setAllowGeneratedReplies(false)
            .build()
        val n = NotificationCompat.Builder(c, FreigabeDienst.KANAL_ANFRAGEN)
            .setSmallIcon(R.mipmap.ic_launcher_monochrome)
            .setContentTitle(c.getString(R.string.kopplung_titel))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .addAction(aktion)
            .build()
        c.getSystemService(NotificationManager::class.java)?.notify(BENACHRICHTIGUNG, n)
    }

    @RequiresApi(Build.VERSION_CODES.R)
    internal fun codeErhalten(c: Context, code: String) {
        val app = c.applicationContext
        val p = port
        if (p <= 0) {
            zeigen(app, app.getString(R.string.kopplung_kein_dienst))
            return
        }
        zeigen(app, app.getString(R.string.kopplung_laeuft))
        bereich.launch {
            val ok = runCatching { AdbVerbindung.von(app).koppeln(p, code.trim()) }
                .onFailure { android.util.Log.w("Kopplung", "Kopplung fehlgeschlagen", it) }
                .getOrDefault(false)
            if (ok) {
                beenden(app)
                Freigabe.adbNeuPruefen()
            } else {
                zeigen(app, app.getString(R.string.kopplung_fehler))
            }
        }
    }

    /** Antwort aus der Benachrichtigung (nicht exportiert). */
    class Empfaenger : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != AKTION) return
            val code = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(CODE)?.toString() ?: return
            if (code.isNotBlank() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) codeErhalten(context, code)
        }
    }
}
