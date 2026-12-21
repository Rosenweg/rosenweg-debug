package ch.rosenweg4303.debug.tunnel

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MerkmaleTest {
    @Test
    fun androidAchtNurGrundmerkmale() {
        val m = Merkmale.fuer(26)
        assertTrue("shell_v2" in m)
        assertFalse("stat_v2" in m)
    }

    @Test
    fun nieDelayedAck() {
        (26..37).forEach { assertFalse("delayed_ack" in Merkmale.fuer(it)) }
    }

    @Test
    fun androidZwoelfMitSendrecvV2() {
        assertTrue("sendrecv_v2" in Merkmale.fuer(31))
        assertFalse("sendrecv_v2" in Merkmale.fuer(30))
    }
}
