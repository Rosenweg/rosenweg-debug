package ch.rosenweg4303.debug.adb

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * ADB-Schluessel der App (RSA 2048 + selbst signiertes Zertifikat): damit koppelt sich die App mit dem
 * eigenen adbd (Drahtlos-Debugging) bzw. meldet sich auf Port 5555 an. libadb braucht den privaten
 * Schluessel als Software-Schluessel (Signatur fuer AUTH, TLS-Client-Zertifikat); er liegt darum mit
 * einem AES-Schluessel aus dem Android-Keystore verschluesselt im App-Speicher und verlaesst das
 * Geraet nie.
 */
class AdbSchluessel private constructor(val privat: PrivateKey, val zertifikat: Certificate) {

    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val HUELLE = "rw_debug_adb_huelle"
        private const val GCM_BITS = 128
        private const val RSA_BITS = 2048
        private const val GUELTIG_JAHRE = 30L
        private const val MS_PRO_JAHR = 365L * 24 * 60 * 60 * 1000

        @Volatile private var geladen: AdbSchluessel? = null

        @Synchronized
        fun laden(c: Context): AdbSchluessel {
            geladen?.let { return it }
            val ordner = File(c.noBackupFilesDir, "adb").apply { mkdirs() }
            val schluesselDatei = File(ordner, "schluessel.bin")
            val zertDatei = File(ordner, "zertifikat.der")
            val s = if (schluesselDatei.exists() && zertDatei.exists()) {
                runCatching { lesen(schluesselDatei, zertDatei) }.getOrNull()
            } else {
                null
            } ?: erzeugen(schluesselDatei, zertDatei)
            geladen = s
            return s
        }

        private fun lesen(schluesselDatei: File, zertDatei: File): AdbSchluessel {
            val roh = schluesselDatei.readBytes()
            val ivLaenge = roh[0].toInt()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, huelle(), GCMParameterSpec(GCM_BITS, roh, 1, ivLaenge))
            val pkcs8 = cipher.doFinal(roh, 1 + ivLaenge, roh.size - 1 - ivLaenge)
            val privat = KeyFactory.getInstance("RSA").generatePrivate(PKCS8EncodedKeySpec(pkcs8))
            val zert = zertDatei.inputStream().use { CertificateFactory.getInstance("X.509").generateCertificate(it) }
            return AdbSchluessel(privat, zert)
        }

        private fun erzeugen(schluesselDatei: File, zertDatei: File): AdbSchluessel {
            val paar = KeyPairGenerator.getInstance("RSA").apply { initialize(RSA_BITS, SecureRandom()) }.generateKeyPair()
            val jetzt = System.currentTimeMillis()
            val name = X500Name("CN=Rosenweg Debug")
            val builder = JcaX509v3CertificateBuilder(
                name,
                BigInteger(64, SecureRandom()),
                Date(jetzt - MS_PRO_JAHR / 365),
                Date(jetzt + GUELTIG_JAHRE * MS_PRO_JAHR),
                name,
                paar.public,
            )
            val signierer = JcaContentSignerBuilder("SHA256withRSA").build(paar.private)
            val zert = JcaX509CertificateConverter().getCertificate(builder.build(signierer))

            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, huelle())
            val iv = cipher.iv
            val verschluesselt = cipher.doFinal(paar.private.encoded)
            schluesselDatei.writeBytes(byteArrayOf(iv.size.toByte()) + iv + verschluesselt)
            zertDatei.writeBytes(zert.encoded)
            return AdbSchluessel(paar.private, zert)
        }

        private fun huelle(): SecretKey {
            val ks = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            (ks.getKey(HUELLE, null) as? SecretKey)?.let { return it }
            val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
            gen.init(
                KeyGenParameterSpec.Builder(HUELLE, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            return gen.generateKey()
        }
    }
}
