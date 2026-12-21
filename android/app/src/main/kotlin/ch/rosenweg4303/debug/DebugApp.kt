package ch.rosenweg4303.debug

import org.fossify.commons.FossifyApp

/** Application: wie Fossify, dazu der [Absturzbericht] (Absturz merken, beim naechsten Start melden). */
class DebugApp : FossifyApp() {
    override fun onCreate() {
        super.onCreate()
        Absturzbericht.einrichten(this)
    }
}
