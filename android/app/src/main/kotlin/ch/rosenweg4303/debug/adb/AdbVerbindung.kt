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

    /** Verbindet, falls noch nicht verbunden. Ueber welchen Weg, steht danach in [weg]. */
    @Synchronized
    fun verbinden(c: Context): Ergebnis {
        if (isConnected) return Ergebnis.VERBUNDEN
        if (AdbWeg.diesesGeraet() == AdbWeg.DRAHTLOS) {
            try {
                if (connectTls(c, ZEIT_MS)) {
                    weg = AdbWeg.DRAHTLOS
                    return Ergebnis.VERBUNDEN
                }
            } catch (e: AdbPairingRequiredException) {
                android.util.Log.i(TAG, "Kopplung noetig", e)
                return Ergebnis.KOPPLUNG_NOETIG
            } catch (e: IOException) {
                android.util.Log.i(TAG, "Drahtlos-Debugging nicht erreichbar", e)
            }
        }
        return try {
            if (connect(LOCALHOST, AdbWeg.PORT_5555)) {
                weg = AdbWeg.TCP_5555
                Ergebnis.VERBUNDEN
            } else {
                Ergebnis.NICHT_ERREICHBAR
            }
        } catch (e: IOException) {
            android.util.Log.i(TAG, "Port 5555 nicht erreichbar", e)
            Ergebnis.NICHT_ERREICHBAR
        }
    }

    /** Weg der aktuellen Verbindung (nur gueltig, solange verbunden). */
    @Volatile var weg: AdbWeg? = null
        private set

    fun koppeln(port: Int, code: String): Boolean = pair(LOCALHOST, port, code)

    fun oeffnen(dienst: String): AdbStream = openStream(dienst)

    /** Kurzer Shell-Befehl, Ausgabe als Text (fuer pm grant u. ae.). */
    fun shell(befehl: String): String = oeffnen("shell:$befehl").use { s ->
        s.openInputStream().bufferedReader().readText()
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

        @Volatile private var einzige: AdbVerbindung? = null

        @Synchronized
        fun von(c: Context): AdbVerbindung =
            einzige ?: AdbVerbindung(AdbSchluessel.laden(c.applicationContext)).also { einzige = it }
    }
}
