package ch.rosenweg4303.debug.adb

import android.content.Context
import android.os.Build
import ch.rosenweg4303.debug.geraet.AdbWeg
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import io.github.muntashirakon.adb.AdbPairingRequiredException
import io.github.muntashirakon.adb.AdbStream
import java.io.IOException
import java.security.PrivateKey
import java.security.cert.Certificate
import java.util.concurrent.TimeUnit

/**
 * Die eine ADB-Verbindung der App zum eigenen adbd (docs/architektur.md, «Die App terminiert ADB»).
 * Android 11+: Drahtlos-Debugging per TLS (Port per mDNS), sonst bzw. als Rueckfall localhost:5555.
 * Alle Aufrufe blockieren: nur aus Dispatchers.IO.
 */
class AdbVerbindung private constructor(private val schluessel: AdbSchluessel) : AbsAdbConnectionManager() {

    enum class Ergebnis { VERBUNDEN, KOPPLUNG_NOETIG, NICHT_ERREICHBAR }

    init {
        api = Build.VERSION.SDK_INT
        setTimeout(ZEIT_MS, TimeUnit.MILLISECONDS)
    }

    override fun getPrivateKey(): PrivateKey = schluessel.privat

    override fun getCertificate(): Certificate = schluessel.zertifikat

    override fun getDeviceName(): String = "Rosenweg Debug"

    /**
     * Verbindet, falls noch nicht verbunden. Ueber welchen Weg, steht danach in [weg]. Wirft nie: jeder
     * Fehler von libadb (auch InterruptedException und Laufzeitfehler) wird zu einem [Ergebnis], sonst
     * stuerzt der Dienst ab (Xoro-Tablet, 21.12.2026).
     */
    @Synchronized
    fun verbinden(c: Context): Ergebnis {
        if (isConnected) return Ergebnis.VERBUNDEN
        // Haelt adbd schon Port 5555 offen (LAN-Weg, siehe [lanWegEinschalten]), geht das ohne WLAN und sofort
        if (portOffen(AdbWeg.PORT_5555) && versuchen(AdbWeg.PORT_5555) == Ergebnis.VERBUNDEN) {
            weg = AdbWeg.TCP_5555
            return Ergebnis.VERBUNDEN
        }
        if (AdbWeg.diesesGeraet() == AdbWeg.DRAHTLOS) {
            val port = AdbSuche.port(c, SUCHE_MS)
            if (port > 0) {
                when (val e = versuchen(port)) {
                    Ergebnis.VERBUNDEN -> {
                        weg = AdbWeg.DRAHTLOS
                        return e
                    }
                    Ergebnis.KOPPLUNG_NOETIG -> return e
                    Ergebnis.NICHT_ERREICHBAR -> Unit
                }
            } else {
                android.util.Log.i(TAG, "Drahtlos-Debugging: kein Port per mDNS gefunden")
            }
        }
        return versuchen(AdbWeg.PORT_5555).also { if (it == Ergebnis.VERBUNDEN) weg = AdbWeg.TCP_5555 }
    }

    /**
     * LAN-Weg (Android 11+, Stefan 21.12.2026): Drahtlos-Debugging gibt es nur im WLAN. Ist die App
     * einmal per Drahtlos-Debugging verbunden, schaltet sie adbd zusaetzlich auf Port 5555 (wie
     * «adb tcpip 5555»); der bleibt bis zum Neustart offen, auch ueber LAN und ohne WLAN. adbd startet
     * dabei neu, die Verbindung bricht ab: danach neu [verbinden]. true = umgeschaltet.
     */
    @Synchronized
    fun lanWegEinschalten(): Boolean {
        if (weg != AdbWeg.DRAHTLOS || portOffen(AdbWeg.PORT_5555)) return false
        // adbd startet nach «tcpip» neu und reisst die Verbindung ab; libadb merkt das nicht immer und
        // wartet dann ewig (Samsung, Android 17, 21.12.2026: Dienst hing nach der Kopplung). Darum in
        // eigenem Faden mit Frist, danach die ganze Verbindung verwerfen statt darauf zu warten.
        val faden = Thread({
            try {
                oeffnen("tcpip:${AdbWeg.PORT_5555}").use { allesLesen(it.openInputStream().bufferedReader()) }
            } catch (e: IOException) {
                android.util.Log.d(TAG, "tcpip", e)
            }
        }, "adb-tcpip").apply {
            isDaemon = true
            start()
        }
        faden.join(TCPIP_MS)
        var offen = false
        val bis = System.currentTimeMillis() + TCPIP_MS
        while (!offen && System.currentTimeMillis() < bis) {
            offen = portOffen(AdbWeg.PORT_5555)
            if (!offen) Thread.sleep(PORT_PRUEFEN_MS.toLong())
        }
        android.util.Log.i(TAG, if (offen) "adbd auf Port ${AdbWeg.PORT_5555} geschaltet" else "Port ${AdbWeg.PORT_5555} bleibt zu")
        verwerfen(this)
        return offen
    }

    /** Lauscht adbd lokal auf [port]? (Kurzer Verbindungsversuch, ohne ADB-Anmeldung.) */
    private fun portOffen(port: Int): Boolean = try {
        java.net.Socket().use { it.connect(java.net.InetSocketAddress(LOCALHOST, port), PORT_PRUEFEN_MS) }
        true
    } catch (_: IOException) {
        false
    }

    @Suppress("TooGenericExceptionCaught") // libadb wirft auch Laufzeitfehler; die duerfen den Dienst nicht beenden
    private fun versuchen(port: Int): Ergebnis = try {
        if (connect(LOCALHOST, port)) Ergebnis.VERBUNDEN else Ergebnis.NICHT_ERREICHBAR
    } catch (e: AdbPairingRequiredException) {
        android.util.Log.i(TAG, "Kopplung noetig (Port $port)", e)
        Ergebnis.KOPPLUNG_NOETIG
    } catch (e: InterruptedException) {
        android.util.Log.i(TAG, "Port $port: Zeit abgelaufen", e)
        Ergebnis.NICHT_ERREICHBAR
    } catch (e: IOException) {
        android.util.Log.i(TAG, "Port $port nicht erreichbar", e)
        Ergebnis.NICHT_ERREICHBAR
    } catch (e: RuntimeException) {
        android.util.Log.w(TAG, "Port $port: Fehler in libadb", e)
        Ergebnis.NICHT_ERREICHBAR
    }

    /** Weg der aktuellen Verbindung (nur gueltig, solange verbunden). */
    @Volatile var weg: AdbWeg? = null
        private set

    fun koppeln(port: Int, code: String): Boolean = pair(LOCALHOST, port, code)

    /** Stream zu adbd; jeder Fehler kommt als IOException (die faengt der Tunnel). */
    @Suppress("TooGenericExceptionCaught")
    fun oeffnen(dienst: String): AdbStream = try {
        openStream(dienst)
    } catch (e: InterruptedException) {
        throw IOException("adbd antwortet nicht", e)
    } catch (e: RuntimeException) {
        throw IOException(e.message ?: "adbd", e)
    }

    /** Kurzer Shell-Befehl, Ausgabe als Text (fuer pm grant u. ae.). */
    fun shell(befehl: String): String = oeffnen("shell:$befehl").use { s ->
        allesLesen(s.openInputStream().bufferedReader())
    }

    /** Liest bis zum Ende; libadb meldet das Ende der Shell als «Stream closed» statt mit -1. */
    private fun allesLesen(leser: java.io.Reader): String {
        val aus = StringBuilder()
        val puffer = CharArray(PUFFER)
        try {
            var n = leser.read(puffer)
            while (n >= 0) {
                aus.appendRange(puffer, 0, n)
                n = leser.read(puffer)
            }
        } catch (e: IOException) {
            android.util.Log.d(TAG, "Shell zu", e)
        }
        return aus.toString()
    }

    fun trennen() {
        try {
            disconnect()
        } catch (e: IOException) {
            android.util.Log.d(TAG, "Trennen", e)
        }
        weg = null
    }

    companion object {
        private const val TAG = "AdbVerbindung"
        private const val LOCALHOST = "127.0.0.1"
        private const val ZEIT_MS = 10_000L
        private const val SUCHE_MS = 15_000L
        private const val PUFFER = 4096
        private const val PORT_PRUEFEN_MS = 500
        private const val TCPIP_MS = 3_000L

        @Volatile private var einzige: AdbVerbindung? = null

        @Synchronized
        fun von(c: Context): AdbVerbindung =
            einzige ?: AdbVerbindung(AdbSchluessel.laden(c.applicationContext)).also { einzige = it }

        /**
         * Verbindung wegwerfen, die vielleicht in libadb haengt: Der naechste [von] baut eine neue.
         * Das Trennen der alten laeuft in eigenem Faden, damit ein Haenger niemanden aufhaelt.
         */
        @Synchronized
        fun verwerfen(alt: AdbVerbindung) {
            if (einzige === alt) einzige = null
            Thread({ alt.trennen() }, "adb-trennen").apply {
                isDaemon = true
                start()
            }
        }
    }
}
