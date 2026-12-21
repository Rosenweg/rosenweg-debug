package ch.rosenweg4303.debug.geraet

import android.content.Context
import android.os.Build
import android.provider.Settings
import ch.rosenweg4303.debug.adb.Selbstrechte
import ch.rosenweg4303.debug.dienst.Freigabe

/**
 * Gefuehrte Einrichtung nach der Installation (Stefan 21.12.2026): welche Schritte am Geraet noch
 * fehlen. Jeder Schritt wird aus den Einstellungen erkannt, nichts wird ohne Knopfdruck geaendert.
 * Die Entwickleroptionen kann keine App selbst einschalten (7x auf «Build-Nummer»).
 */
object Einrichtung {

    enum class Schritt { ENTWICKLER, USB, DRAHTLOS, KOPPELN, ZEITLIMIT, NICHT_STOEREN }

    data class Stand(val schritt: Schritt, val erledigt: Boolean)

    private const val ADB_ZEITLIMIT = "adb_allowed_connection_time"

    fun stand(c: Context, adb: Freigabe.Adb): List<Stand> {
        val cr = c.contentResolver
        fun global(name: String, vorgabe: Long) = runCatching { Settings.Global.getLong(cr, name, vorgabe) }.getOrDefault(vorgabe)
        val bereit = adb == Freigabe.Adb.BEREIT_DRAHTLOS || adb == Freigabe.Adb.BEREIT_5555
        val gekoppelt = bereit || Selbstrechte.hat(c)
        val liste = mutableListOf(
            Stand(Schritt.ENTWICKLER, global(Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1L),
        )
        if (AdbWeg.diesesGeraet() == AdbWeg.DRAHTLOS) {
            // Mit dem Recht aus der ersten Kopplung schaltet die App das Drahtlos-Debugging selbst ein
            liste += Stand(Schritt.DRAHTLOS, Selbstrechte.drahtlosAn(c) || gekoppelt)
            liste += Stand(Schritt.KOPPELN, gekoppelt)
        } else {
            liste += Stand(Schritt.USB, global(Settings.Global.ADB_ENABLED, 0) == 1L || bereit)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            liste += Stand(Schritt.ZEITLIMIT, global(ADB_ZEITLIMIT, -1) == 0L)
        }
        // Nur ein Schritt, solange «Nicht stoeren» wirklich die Anfragen unterdrueckt
        liste += Stand(Schritt.NICHT_STOEREN, !NichtStoeren.blockiertAnfragen(c))
        return liste
    }

    /** Zeitlimit fuer die ADB-Autorisierung abschalten; nur mit WRITE_SECURE_SETTINGS (nach der Kopplung). */
    fun zeitlimitAusschalten(c: Context): Boolean =
        Selbstrechte.hat(c) && runCatching { Settings.Global.putLong(c.contentResolver, ADB_ZEITLIMIT, 0) }.getOrDefault(false)
}
