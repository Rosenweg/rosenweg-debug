package ch.rosenweg4303.debug.dienst

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import ch.rosenweg4303.debug.geraet.AdbWeg
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Zustand der Freigabe fuer Oberflaeche und Benachrichtigung. Der grosse Schalter startet bzw. stoppt
 * den [FreigabeDienst]; es gibt kein automatisches Ausschalten (Auftrag Stefan 20.12.2026).
 */
object Freigabe {

    enum class Tunnel { AUS, VERBINDE, VERBUNDEN, GETRENNT }

    data class Zustand(
        val an: Boolean = false,
        val tunnel: Tunnel = Tunnel.AUS,
        /** Vom Server fest zugeteilter Port, sobald bekannt. */
        val port: Int? = null,
        val adbWeg: AdbWeg = AdbWeg.diesesGeraet(),
    )

    private val _zustand = MutableStateFlow(Zustand())
    val zustand: StateFlow<Zustand> = _zustand.asStateFlow()

    fun einschalten(c: Context) {
        ContextCompat.startForegroundService(c, Intent(c, FreigabeDienst::class.java))
    }

    fun ausschalten(c: Context) {
        c.stopService(Intent(c, FreigabeDienst::class.java))
    }

    internal fun setzen(f: (Zustand) -> Zustand) = _zustand.update(f)
}
