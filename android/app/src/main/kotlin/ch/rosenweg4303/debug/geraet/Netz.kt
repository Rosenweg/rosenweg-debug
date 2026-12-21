package ch.rosenweg4303.debug.geraet

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged

/** Netz-Zustand fuer die Hinweise auf dem Hauptschirm. */
object Netz {
    private const val ANTWORT_MS = 1_500L

    /**
     * Ist das Geraet in einem WLAN? (Drahtlos-Debugging geht nur dort.) Laufend aktualisiert.
     *
     * Bewusst nicht `activeNetwork`: das ist bei VPN oder LAN nicht das WLAN, und direkt nach dem
     * Start einer App liefert Android dafuer kurz null, solange das Netz fuer die App noch gesperrt
     * ist (so zeigte das Xoro-Tablet am 21.12.2026 «kein WLAN», obwohl es im WLAN war). Hier zaehlt
     * jedes verbundene WLAN.
     */
    fun wlan(c: Context): Flow<Boolean> = callbackFlow {
        val cm = c.applicationContext.getSystemService(ConnectivityManager::class.java)
        if (cm == null) {
            trySend(false)
            awaitClose()
            return@callbackFlow
        }
        val netze = java.util.concurrent.ConcurrentHashMap.newKeySet<Network>()
        val rueckruf = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                netze.add(network)
                trySend(true)
            }

            override fun onLost(network: Network) {
                netze.remove(network)
                trySend(netze.isNotEmpty())
            }
        }
        val anfrage = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            // auch WLAN ohne Internet zaehlt (Drahtlos-Debugging braucht nur das lokale Netz)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()
        cm.registerNetworkCallback(anfrage, rueckruf)
        // Bestehende WLANs meldet Android sofort; erst wenn keins kommt, gilt «kein WLAN» (kein Flackern)
        launch {
            delay(ANTWORT_MS)
            if (netze.isEmpty()) trySend(false)
        }
        awaitClose {
            try {
                cm.unregisterNetworkCallback(rueckruf)
            } catch (e: IllegalArgumentException) {
                android.util.Log.d("Netz", "Abmelden", e)
            }
        }
    }.distinctUntilChanged()
}
