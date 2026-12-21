package ch.rosenweg4303.debug.dienst

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import ch.rosenweg4303.debug.geraet.AdbWeg
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Zustand der Freigabe fuer Oberflaeche und Benachrichtigung. Der grosse Schalter startet bzw. stoppt
 * den [FreigabeDienst]; es gibt kein automatisches Ausschalten (Auftrag Stefan 20.12.2026).
 */
object Freigabe {

    enum class Tunnel { AUS, VERBINDE, VERBUNDEN, GETRENNT, NICHT_ANGEMELDET }

    /** Stand der eigenen ADB-Verbindung zu adbd. */
    enum class Adb {
        UNBEKANNT,
        VERBINDE,
        BEREIT_DRAHTLOS,
        BEREIT_5555,

        /** Android 11+: noch nicht mit dem Drahtlos-Debugging gekoppelt. */
        KOPPLUNG_NOETIG,

        /** Android 11+: Drahtlos-Debugging ist aus (und die App darf es nicht selbst einschalten). */
        DRAHTLOS_AUS,

        /** Android 8–10: Port 5555 zu (nach Neustart: adb tcpip 5555 per USB). */
        NICHT_ERREICHBAR,
    }

    data class Zustand(
        val an: Boolean = false,
        val tunnel: Tunnel = Tunnel.AUS,
        /** Vom Server fest zugeteilter Port, sobald bekannt. */
        val port: Int? = null,
        val adbWeg: AdbWeg = AdbWeg.diesesGeraet(),
        val adb: Adb = Adb.UNBEKANNT,
    )

    private val _zustand = MutableStateFlow(Zustand())
    val zustand: StateFlow<Zustand> = _zustand.asStateFlow()

    /** Anstoss an den Dienst, die ADB-Verbindung jetzt neu zu pruefen (z. B. nach der Kopplung). */
    internal val neuPruefen = Channel<Unit>(Channel.CONFLATED)

    fun einschalten(c: Context) {
        ContextCompat.startForegroundService(c, Intent(c, FreigabeDienst::class.java))
    }

    fun ausschalten(c: Context) {
        c.stopService(Intent(c, FreigabeDienst::class.java))
    }

    fun adbNeuPruefen() {
        neuPruefen.trySend(Unit)
    }

    internal fun setzen(f: (Zustand) -> Zustand) = _zustand.update(f)
}
