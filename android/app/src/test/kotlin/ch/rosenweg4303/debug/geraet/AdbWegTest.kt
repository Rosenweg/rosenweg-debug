package ch.rosenweg4303.debug.geraet

import org.junit.Assert.assertEquals
import org.junit.Test

class AdbWegTest {
    @Test
    fun androidElfUndNeuerDrahtlos() {
        assertEquals(AdbWeg.DRAHTLOS, AdbWeg.fuer(30))
        assertEquals(AdbWeg.DRAHTLOS, AdbWeg.fuer(36))
    }

    @Test
    fun androidAchtBisZehnUeber5555() {
        assertEquals(AdbWeg.TCP_5555, AdbWeg.fuer(26))
        assertEquals(AdbWeg.TCP_5555, AdbWeg.fuer(29))
    }
}
