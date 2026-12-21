package ch.rosenweg4303.debug.tunnel

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** Gemeinsame Testvektoren mit server/src/tunnel/rahmen.test.ts – beide muessen gleich bleiben. */
class RahmenTest {

    private fun hex(s: String) = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun oeffnenWieImServer() {
        val r = Rahmen.oeffnen(7, 2, "shell:id")
        assertArrayEquals(hex("0100000007" + "00000002" + "7368656c6c3a6964"), r.kodieren())
        assertEquals(2L to "shell:id", Rahmen.dekodieren(r.kodieren()).oeffnenLesen())
    }

    @Test
    fun neueTypen() {
        assertEquals(Rahmen.Typ.SITZUNG_ENDE, Rahmen.dekodieren(hex("1200000004")).typ)
        assertEquals(Rahmen.Typ.HERAUSFORDERUNG, Rahmen.dekodieren(hex("2300000000")).typ)
    }

    @Test
    fun guthabenWieImServer() {
        val r = Rahmen.guthaben(0xFFFF_FFFEL, Rahmen.START_GUTHABEN)
        assertArrayEquals(hex("04fffffffe00100000"), r.kodieren())
        assertEquals(Rahmen.START_GUTHABEN, Rahmen.dekodieren(r.kodieren()).guthaben())
    }

    @Test
    fun hinUndZurueck() {
        val daten = ByteArray(1000) { it.toByte() }
        val r = Rahmen.dekodieren(Rahmen(Rahmen.Typ.DATEN, 0x8000_0001L, daten).kodieren())
        assertEquals(Rahmen.Typ.DATEN, r.typ)
        assertEquals(0x8000_0001L, r.kanal)
        assertArrayEquals(daten, r.daten)
    }

    @Test
    fun leererZuRahmen() {
        val r = Rahmen.dekodieren(hex("0500000003"))
        assertEquals(Rahmen.Typ.ZU, r.typ)
        assertEquals(3L, r.kanal)
        assertEquals(0, r.daten.size)
    }

    @Test
    fun fehler() {
        assertThrows(RahmenFehler::class.java) { Rahmen.dekodieren(hex("01000000")) }
        assertThrows(RahmenFehler::class.java) { Rahmen.dekodieren(hex("7f00000001")) }
        assertThrows(RahmenFehler::class.java) { Rahmen(Rahmen.Typ.DATEN, 1, ByteArray(Rahmen.MAX_DATEN + 1)) }
    }
}
