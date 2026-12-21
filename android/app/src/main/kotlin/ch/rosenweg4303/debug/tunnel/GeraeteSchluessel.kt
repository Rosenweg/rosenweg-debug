package ch.rosenweg4303.debug.tunnel

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * Geraeteschluessel (ECDSA P-256, Android-Keystore, nicht exportierbar). Daraus die Geraete-ID; mit
 * ihm signiert die App die HERAUSFORDERUNG des Servers (docs/architektur.md, «Geräte-ID»).
 */
object GeraeteSchluessel {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val ALIAS = "rw_debug_geraet"
    const val ZUSATZ = "rosenweg-debug-hallo"

    private fun keystore() = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    @Synchronized
    private fun sicherstellen() {
        if (keystore().containsAlias(ALIAS)) return
        val gen = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE)
        gen.initialize(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build(),
        )
        gen.generateKeyPair()
    }

    /** Oeffentlicher Schluessel als SPKI (DER). */
    fun spki(): ByteArray {
        sicherstellen()
        return keystore().getCertificate(ALIAS).publicKey.encoded
    }

    fun id(): String = idAus(spki())

    /** Signatur (DER, SHA256withECDSA) ueber herausforderung ‖ ZUSATZ. */
    fun signieren(herausforderung: ByteArray): ByteArray {
        sicherstellen()
        val privat = keystore().getKey(ALIAS, null) as PrivateKey
        return Signature.getInstance("SHA256withECDSA").run {
            initSign(privat)
            update(herausforderung)
            update(ZUSATZ.toByteArray(Charsets.UTF_8))
            sign()
        }
    }

    /** Erste 16 Zeichen von Base32(SHA-256(spki)), klein, ohne '=' (gleich wie im Server). */
    fun idAus(spki: ByteArray): String = base32(MessageDigest.getInstance("SHA-256").digest(spki)).take(16)

    private const val ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"

    internal fun base32(b: ByteArray): String {
        val sb = StringBuilder()
        var puffer = 0
        var bits = 0
        for (x in b) {
            puffer = (puffer shl 8) or (x.toInt() and 0xFF)
            bits += 8
            while (bits >= 5) {
                sb.append(ALPHABET[(puffer shr (bits - 5)) and 0x1F])
                bits -= 5
            }
        }
        if (bits > 0) sb.append(ALPHABET[(puffer shl (5 - bits)) and 0x1F])
        return sb.toString()
    }
}
