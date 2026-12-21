package ch.rosenweg4303.debug.tunnel

import org.junit.Assert.assertEquals
import org.junit.Test

class GeraeteSchluesselTest {
    @Test
    fun base32NachRfc4648() {
        val v = mapOf("" to "", "f" to "my", "fo" to "mzxq", "foo" to "mzxw6", "foob" to "mzxw6yq", "fooba" to "mzxw6ytb", "foobar" to "mzxw6ytboi")
        v.forEach { (ein, aus) -> assertEquals(aus, GeraeteSchluessel.base32(ein.toByteArray())) }
    }

    @Test
    fun idSindSechzehnZeichenAusDemHash() {
        // gleicher Vektor im Server: SHA-256 von "rosenweg" → Base32 → 16 Zeichen
        assertEquals("vae657ehk7bujxwo", GeraeteSchluessel.idAus("rosenweg".toByteArray()))
    }
}
