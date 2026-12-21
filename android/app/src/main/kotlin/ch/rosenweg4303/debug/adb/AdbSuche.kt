package ch.rosenweg4303.debug.adb

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Sucht per mDNS den Port des eigenen Drahtlos-Debuggings (`_adb-tls-connect._tcp`, Android 11+).
 *
 * Ersetzt `connectTls` von libadb: dessen Suche wirft nach kurzer Frist eine InterruptedException
 * (Absturz auf dem Xoro-Tablet mit Android 13, 21.12.2026) und vergleicht Adressen als Text. Hier
 * zaehlt ein Dienst als «eigener», wenn eine seiner Adressen zu einer eigenen Netzschnittstelle gehoert.
 * Blockiert bis zum Fund oder [frist]; nur aus Dispatchers.IO. Ergebnis 0 = nichts gefunden.
 */
object AdbSuche {
    private const val TAG = "AdbSuche"
    const val DIENST_VERBINDEN = "_adb-tls-connect._tcp"
    private const val AUFLOESEN_MS = 5_000L

    fun port(c: Context, frist: Long, dienst: String = DIENST_VERBINDEN): Int {
        val nsd = c.getSystemService(NsdManager::class.java) ?: return 0
        val eigene = eigeneAdressen()
        val gefunden = AtomicInteger(0)
        val fertig = CountDownLatch(1)
        val ausfuehrer = Executors.newSingleThreadExecutor()
        val suche = object : NsdManager.DiscoveryListener {
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                android.util.Log.i(TAG, "Suche nicht gestartet ($errorCode)")
                fertig.countDown()
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onDiscoveryStarted(serviceType: String) {
                android.util.Log.d(TAG, "Suche $serviceType")
            }
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                android.util.Log.d(TAG, "Gefunden: ${serviceInfo.serviceName}")
                aufloesen(nsd, serviceInfo, ausfuehrer) { adressen, port ->
                    val eigen = adressen.any { it in eigene || it.isLoopbackAddress }
                    val wo = adressen.map { it.hostAddress }
                    android.util.Log.i(TAG, "${serviceInfo.serviceName}: $wo Port $port eigen=$eigen")
                    if (eigen && port > 0 && gefunden.compareAndSet(0, port)) fertig.countDown()
                }
            }
        }
        return try {
            nsd.discoverServices(dienst, NsdManager.PROTOCOL_DNS_SD, suche)
            fertig.await(frist, TimeUnit.MILLISECONDS)
            gefunden.get()
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            android.util.Log.d(TAG, "Suche unterbrochen", e)
            gefunden.get()
        } catch (e: IllegalArgumentException) {
            android.util.Log.w(TAG, "Suche", e)
            0
        } finally {
            leise { nsd.stopServiceDiscovery(suche) }
            ausfuehrer.shutdown()
        }
    }

    private fun aufloesen(
        nsd: NsdManager,
        info: NsdServiceInfo,
        ausfuehrer: java.util.concurrent.Executor,
        ergebnis: (List<InetAddress>, Int) -> Unit,
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            aufloesen34(nsd, info, ausfuehrer, ergebnis)
        } else {
            // Vor Android 14 nur eine Aufloesung gleichzeitig (sonst FAILURE_ALREADY_ACTIVE): nacheinander
            ausfuehrer.execute { aufloesenAlt(nsd, info, ergebnis) }
        }
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun aufloesen34(
        nsd: NsdManager,
        info: NsdServiceInfo,
        ausfuehrer: java.util.concurrent.Executor,
        ergebnis: (List<InetAddress>, Int) -> Unit,
    ) {
        val rueckruf = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                android.util.Log.i(TAG, "Aufloesen fehlgeschlagen ($errorCode)")
            }

            override fun onServiceUpdated(serviceInfo: NsdServiceInfo) {
                ergebnis(serviceInfo.hostAddresses, serviceInfo.port)
                leise { nsd.unregisterServiceInfoCallback(this) }
            }

            override fun onServiceLost() = Unit
            override fun onServiceInfoCallbackUnregistered() = Unit
        }
        runCatching { nsd.registerServiceInfoCallback(info, ausfuehrer, rueckruf) }
            .onFailure { android.util.Log.i(TAG, "Aufloesen", it) }
    }

    /**
     * Android 11–13, blockiert bis zur Antwort (hoechstens [AUFLOESEN_MS]). resolveService ist erst ab
     * Android 14 veraltet, dort nimmt [aufloesen34] den neuen Weg.
     */
    @Suppress("DEPRECATION")
    private fun aufloesenAlt(nsd: NsdManager, info: NsdServiceInfo, ergebnis: (List<InetAddress>, Int) -> Unit) {
        val fertig = CountDownLatch(1)
        val rueckruf = object : NsdManager.ResolveListener {
            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                android.util.Log.i(TAG, "Aufloesen fehlgeschlagen ($errorCode)")
                fertig.countDown()
            }

            override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                ergebnis(listOfNotNull(serviceInfo.host), serviceInfo.port)
                fertig.countDown()
            }
        }
        runCatching {
            nsd.resolveService(info, rueckruf)
            fertig.await(AUFLOESEN_MS, TimeUnit.MILLISECONDS)
        }.onFailure { android.util.Log.i(TAG, "Aufloesen", it) }
    }

    /** Abmelden eines schon abgemeldeten Rueckrufs wirft IllegalArgumentException: egal. */
    private inline fun leise(block: () -> Unit) {
        try {
            block()
        } catch (e: IllegalArgumentException) {
            android.util.Log.d(TAG, "Abmelden", e)
        }
    }

    private fun eigeneAdressen(): Set<InetAddress> = runCatching {
        NetworkInterface.getNetworkInterfaces().toList().flatMap { it.inetAddresses.toList() }.toSet()
    }.getOrDefault(emptySet())
}
