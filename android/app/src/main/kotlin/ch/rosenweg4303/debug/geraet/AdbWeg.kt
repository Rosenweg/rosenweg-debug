package ch.rosenweg4303.debug.geraet

import android.os.Build

/** Wie die App den lokalen adbd erreicht (docs/architektur.md, «Gerät: ADB ohne Root»). */
enum class AdbWeg {
    /** Android 11+: Drahtlos-Debugging, einmal gekoppelt, TLS auf localhost (Port per mDNS). */
    DRAHTLOS,

    /** Android 8–10: nach «adb tcpip 5555» per USB, RSA-Anmeldung auf localhost:5555. */
    TCP_5555,
    ;

    companion object {
        const val PORT_5555 = 5555

        fun fuer(sdk: Int): AdbWeg = if (sdk >= Build.VERSION_CODES.R) DRAHTLOS else TCP_5555

        fun diesesGeraet(): AdbWeg = fuer(Build.VERSION.SDK_INT)
    }
}
