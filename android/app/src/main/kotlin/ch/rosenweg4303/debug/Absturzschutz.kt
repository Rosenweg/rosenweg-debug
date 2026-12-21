package ch.rosenweg4303.debug

import kotlinx.coroutines.CoroutineExceptionHandler
import kotlin.coroutines.cancellation.CancellationException

/**
 * Fehler im Hintergrund (Dienst, Tunnel) protokollieren statt die App zu beenden. Auf dem Xoro-Tablet
 * (21.12.2026) beendete eine unerwartete Ausnahme aus libadb die ganze App, sobald man freigab.
 */
object Absturzschutz {

    /** Fuer CoroutineScopes: faengt, was in einem launch durchrutscht. */
    fun handler(tag: String) = CoroutineExceptionHandler { _, e ->
        android.util.Log.e(tag, "Unerwarteter Fehler (abgefangen)", e)
    }

    /** Fuehrt [block] aus; bei einem Fehler (ausser Abbruch) null. */
    @Suppress("TooGenericExceptionCaught") // gewollt: letzte Sicherung, Fehler wird protokolliert
    inline fun <T> versuchen(tag: String, block: () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        android.util.Log.e(tag, "Unerwarteter Fehler (abgefangen)", e)
        null
    }
}
