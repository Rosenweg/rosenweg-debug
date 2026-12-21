package ch.rosenweg4303.debug.geraet

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.provider.Settings
import ch.rosenweg4303.debug.dienst.FreigabeDienst

/**
 * «Bitte nicht stoeren» unterdrueckt das Pop-up der Verbindungsanfrage, wenn die App im Hintergrund
 * ist (Xoro-Tablet, Stefan 21.12.2026): Die Anfrage liegt dann nur still in der Leiste und verfaellt
 * nach 30 s. Ausweg: Der Nutzer erlaubt dem Kanal «Verbindungsanfragen», «Nicht stoeren» zu
 * uebergehen. Das darf nur er selbst einschalten, die App zeigt nur den Weg dorthin.
 */
object NichtStoeren {

    /** true = «Nicht stoeren» ist an und Verbindungsanfragen duerfen es nicht uebergehen. */
    fun blockiertAnfragen(c: Context): Boolean {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return false
        if (nm.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL ||
            nm.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_UNKNOWN
        ) return false
        FreigabeDienst.kanaeleAnlegen(c)
        val kanal = nm.getNotificationChannel(FreigabeDienst.KANAL_ANFRAGEN) ?: return false
        return !kanal.canBypassDnd()
    }

    /** Einstellungen des Kanals «Verbindungsanfragen» (dort: «Bitte nicht stoeren» ignorieren). */
    fun einstellungen(c: Context): Intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName)
        .putExtra(Settings.EXTRA_CHANNEL_ID, FreigabeDienst.KANAL_ANFRAGEN)
}
