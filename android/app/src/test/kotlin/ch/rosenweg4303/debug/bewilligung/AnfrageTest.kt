package ch.rosenweg4303.debug.bewilligung

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AnfrageTest {
    @Test
    fun adbAnfrage() {
        val a = Anfrage.aus(5, """{"art":"adb","quelle":"[2001:db8::12]:53122","fingerabdruck":"a1:b2","benutzer":null,"frist":30}""", 1000)
        assertEquals(Anfrage.Art.ADB, a.art)
        assertEquals("[2001:db8::12]:53122", a.quelle)
        assertEquals("a1:b2", a.fingerabdruck)
        assertNull(a.benutzer)
        assertEquals(31_000L, a.ablauf)
    }

    @Test
    fun bildschirmMitPerson() {
        val a = Anfrage.aus(6, """{"art":"bildschirm","quelle":"10.0.20.15","fingerabdruck":null,"benutzer":"Erika (technik)","frist":30}""", 0)
        assertEquals(Anfrage.Art.BILDSCHIRM, a.art)
        assertNull(a.fingerabdruck)
        assertEquals("Erika (technik)", a.benutzer)
    }

    @Test
    fun werAnfragt() {
        val a = Anfrage.aus(7, """{"quelle":"10.0.0.1:5","schluesselName":"Claude (th1)","schluesselKommentar":"claude@th1"}""", 0)
        assertEquals("Claude (th1)", a.schluesselName)
        assertEquals("claude@th1", a.schluesselKommentar)
        assertEquals("Claude (th1)", a.wer)
        // nur selbst genannt: zaehlt nicht als Name; aelterer Server ohne die Felder
        val b = Anfrage.aus(8, """{"quelle":"10.0.0.1:5","schluesselName":null,"schluesselKommentar":"claude@th1"}""", 0)
        assertNull(b.schluesselName)
        assertEquals("10.0.0.1:5", b.wer)
        assertNull(Anfrage.aus(9, """{"quelle":"x"}""", 0).schluesselKommentar)
    }

    @Test
    fun fristBegrenzt() {
        assertEquals(120, Anfrage.aus(1, """{"frist":100000}""", 0).fristSekunden)
        assertEquals(1, Anfrage.aus(1, """{"frist":-5}""", 0).fristSekunden)
    }
}
