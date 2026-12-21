package ch.rosenweg4303.debug.geraet

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities

/** Netz-Zustand fuer die Hinweise auf dem Hauptschirm. */
object Netz {
    /** Ist das Geraet gerade in einem WLAN? (Drahtlos-Debugging geht nur dort.) */
    fun imWlan(c: Context): Boolean {
        val cm = c.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }
}
