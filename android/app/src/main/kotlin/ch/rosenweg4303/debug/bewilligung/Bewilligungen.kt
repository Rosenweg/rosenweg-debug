package ch.rosenweg4303.debug.bewilligung

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.dienst.FreigabeDienst
import ch.rosenweg4303.debug.ui.HauptActivity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Offene und erledigte Bewilligungen. Nur Sitzungen in [erlaubt] duerfen Streams zu adbd oeffnen
 * (zweite Sicherung neben dem Server, docs/architektur.md «Doppelte Sicherung»).
 */
object Bewilligungen {

    data class Eintrag(val anfrage: Anfrage, val erlaubt: Boolean?, val zeit: Long)

    private val _offen = MutableStateFlow<List<Anfrage>>(emptyList())
    val offen: StateFlow<List<Anfrage>> = _offen.asStateFlow()

    private val _verlauf = MutableStateFlow<List<Eintrag>>(emptyList())
    val verlauf: StateFlow<List<Eintrag>> = _verlauf.asStateFlow()

    private val erlaubt = java.util.concurrent.ConcurrentHashMap.newKeySet<Long>()

    /** Erlaubte Sitzungen, die noch laufen: solange steht es fest in der Leiste ([laufendZeigen]). */
    private val laufend = java.util.concurrent.ConcurrentHashMap<Long, Anfrage>()

    /** Antwort an den Server (setzt der Tunnel). */
    @Volatile var antworten: ((sitzung: Long, erlaubt: Boolean) -> Unit)? = null

    private const val VERLAUF_MAX = 20
    private const val BENACHRICHTIGUNG_BASIS = 1000
    private const val BENACHRICHTIGUNG_LAUFEND = 900
    private const val AKTION_ERLAUBEN = "ch.rosenweg4303.debug.ERLAUBEN"
    private const val AKTION_ABLEHNEN = "ch.rosenweg4303.debug.ABLEHNEN"
    private const val EXTRA_SITZUNG = "sitzung"

    fun istErlaubt(sitzung: Long) = sitzung in erlaubt

    fun neu(c: Context, a: Anfrage) {
        _offen.update { liste -> liste.filter { it.sitzung != a.sitzung } + a }
        benachrichtigen(c.applicationContext, a)
    }

    /** Entscheid am Geraet (Dialog oder Benachrichtigung). Nach Ablauf der Frist zaehlt nichts mehr. */
    fun entscheiden(c: Context, sitzung: Long, ja: Boolean) {
        val a = _offen.value.firstOrNull { it.sitzung == sitzung } ?: return
        entfernen(c, sitzung)
        val gueltig = System.currentTimeMillis() <= a.ablauf
        val ergebnis = ja && gueltig
        if (ergebnis) {
            erlaubt.add(sitzung)
            laufend[sitzung] = a
        }
        merken(a, if (gueltig) ergebnis else null)
        antworten?.invoke(sitzung, ergebnis)
        if (ergebnis) laufendZeigen(c.applicationContext)
    }

    /** Server meldet: Sitzung vorbei (Verbindung zu Ende oder Frist abgelaufen). */
    fun beendet(c: Context, sitzung: Long) {
        erlaubt.remove(sitzung)
        if (laufend.remove(sitzung) != null) laufendZeigen(c.applicationContext)
        val a = _offen.value.firstOrNull { it.sitzung == sitzung }
        if (a != null) {
            entfernen(c, sitzung)
            merken(a, null)
        }
    }

    /** Tunnel weg oder Freigabe aus: alles verfaellt. */
    fun alleBeenden(c: Context) {
        erlaubt.clear()
        laufend.clear()
        laufendZeigen(c.applicationContext)
        _offen.value.forEach { beendet(c, it.sitzung) }
    }

    /**
     * Solange jemand zugreift, steht es fest in der Benachrichtigungsleiste (Stefan 21.12.2026: am
     * Geraet soll man sehen, dass es gerade angesehen oder bedient wird). Nicht wegwischbar; verschwindet,
     * sobald der Server das Ende der letzten Sitzung meldet oder der Tunnel weg ist.
     */
    private fun laufendZeigen(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        val alle = laufend.values.toList()
        if (alle.isEmpty()) {
            nm.cancel(BENACHRICHTIGUNG_LAUFEND)
            return
        }
        FreigabeDienst.kanaeleAnlegen(c)
        val bildschirm = alle.any { it.art == Anfrage.Art.BILDSCHIRM }
        val zeilen = alle.map { a ->
            val was = c.getString(if (a.art == Anfrage.Art.BILDSCHIRM) R.string.laufend_art_bildschirm else R.string.laufend_art_adb)
            "$was: ${a.wer}"
        }
        val oeffnen = PendingIntent.getActivity(
            c, BENACHRICHTIGUNG_LAUFEND, Intent(c, HauptActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(c, FreigabeDienst.KANAL_ZUGRIFF)
            .setSmallIcon(R.mipmap.ic_launcher_monochrome)
            .setContentTitle(c.getString(if (bildschirm) R.string.laufend_titel_bildschirm else R.string.laufend_titel_adb))
            .setContentText(zeilen.first())
            .setStyle(NotificationCompat.BigTextStyle().bigText(zeilen.joinToString("\n")))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setContentIntent(oeffnen)
            .build()
        nm.notify(BENACHRICHTIGUNG_LAUFEND, n)
    }

    private fun entfernen(c: Context, sitzung: Long) {
        _offen.update { liste -> liste.filter { it.sitzung != sitzung } }
        c.getSystemService(NotificationManager::class.java)?.cancel(benachrichtigungsId(sitzung))
    }

    private fun merken(a: Anfrage, erlaubt: Boolean?) {
        _verlauf.update { (listOf(Eintrag(a, erlaubt, System.currentTimeMillis())) + it).take(VERLAUF_MAX) }
    }

    private fun benachrichtigungsId(sitzung: Long) = BENACHRICHTIGUNG_BASIS + (sitzung % 100_000).toInt()

    fun beschreibung(c: Context, a: Anfrage): String = buildString {
        append(c.getString(if (a.art == Anfrage.Art.BILDSCHIRM) R.string.anfrage_art_bildschirm else R.string.anfrage_art_adb))
        a.schluesselName?.let { append('\n').append(c.getString(R.string.anfrage_name, it)) }
        if (a.schluesselName == null) {
            a.schluesselKommentar?.let { append('\n').append(c.getString(R.string.anfrage_kommentar, it)) }
        }
        append('\n').append(c.getString(R.string.anfrage_quelle, a.quelle))
        a.benutzer?.let { append('\n').append(c.getString(R.string.anfrage_benutzer, it)) }
        a.fingerabdruck?.let { append('\n').append(c.getString(R.string.anfrage_fingerabdruck, it)) }
    }

    private fun benachrichtigen(c: Context, a: Anfrage) {
        FreigabeDienst.kanaeleAnlegen(c)
        val id = benachrichtigungsId(a.sitzung)
        fun aktion(aktion: String, code: Int) = PendingIntent.getBroadcast(
            c, id * 2 + code,
            Intent(c, Empfaenger::class.java).setAction(aktion).putExtra(EXTRA_SITZUNG, a.sitzung),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val oeffnen = PendingIntent.getActivity(
            c, id, Intent(c, HauptActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val erlauben = NotificationCompat.Action.Builder(0, c.getString(R.string.erlauben), aktion(AKTION_ERLAUBEN, 0))
            // Erlauben nur entsperrt (Android 12+): niemand soll am gesperrten Geraet zustimmen koennen
            .setAuthenticationRequired(true)
            .build()
        val ablehnen = NotificationCompat.Action.Builder(0, c.getString(R.string.ablehnen), aktion(AKTION_ABLEHNEN, 1)).build()
        val text = beschreibung(c, a)
        val n = NotificationCompat.Builder(c, FreigabeDienst.KANAL_ANFRAGEN)
            .setSmallIcon(R.mipmap.ic_launcher_monochrome)
            .setContentTitle(c.getString(R.string.anfrage_titel))
            .setContentText(a.schluesselName ?: a.benutzer ?: text.lineSequence().first())
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setTimeoutAfter(a.fristSekunden * 1000L)
            .setContentIntent(oeffnen)
            .addAction(ablehnen)
            .addAction(erlauben)
            .build()
        c.getSystemService(NotificationManager::class.java)?.notify(id, n)
    }

    /** Knoepfe der Benachrichtigung (nicht exportiert). */
    class Empfaenger : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val sitzung = intent.getLongExtra(EXTRA_SITZUNG, -1)
            if (sitzung < 0) return
            when (intent.action) {
                AKTION_ERLAUBEN -> entscheiden(context, sitzung, true)
                AKTION_ABLEHNEN -> entscheiden(context, sitzung, false)
            }
        }
    }
}
