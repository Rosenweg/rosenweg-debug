package ch.rosenweg4303.debug.adb

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings

/**
 * WRITE_SECURE_SETTINGS ueber die eigene ADB-Verbindung (docs/architektur.md, «Selbst einschalten»):
 * damit schaltet die App das Drahtlos-Debugging beim Einschalten und nach einem WLAN-Wechsel selbst
 * wieder ein. Ohne das Recht zeigt sie nur den Weg in die Entwickleroptionen.
 */
object Selbstrechte {
    private const val ADB_WIFI = "adb_wifi_enabled"

    fun hat(c: Context): Boolean =
        c.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    /** Einmal nach dem ersten Verbinden: Recht ueber `pm grant` holen. Blockierend. */
    fun holen(c: Context, adb: AdbVerbindung) {
        if (hat(c)) return
        runCatching { adb.shell("pm grant ${c.packageName} ${Manifest.permission.WRITE_SECURE_SETTINGS}") }
            .onFailure { android.util.Log.w("Selbstrechte", "pm grant fehlgeschlagen", it) }
    }

    /** Drahtlos-Debugging einschalten (Android 11+), wenn die App das Recht hat. true = eingeschaltet. */
    fun drahtlosEinschalten(c: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !hat(c)) return false
        return runCatching {
            Settings.Global.getInt(c.contentResolver, ADB_WIFI, 0) == 1 ||
                Settings.Global.putInt(c.contentResolver, ADB_WIFI, 1)
        }.getOrDefault(false)
    }

    fun drahtlosAn(c: Context): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Settings.Global.getInt(c.contentResolver, ADB_WIFI, 0) == 1
}
