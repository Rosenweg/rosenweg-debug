package ch.rosenweg4303.debug.tunnel

import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Ein Rahmen des Tunnels App ↔ Server (docs/architektur.md, «Tunnel App ↔ Server»): eine binaere
 * WebSocket-Nachricht `Typ u8 | Kanal u32 (BE) | Nutzdaten`. Muss gleich bleiben wie
 * server/src/tunnel/rahmen.ts (gemeinsame Testvektoren in beiden Tests).
 */
class Rahmen(val typ: Typ, val kanal: Long, val daten: ByteArray = ByteArray(0)) {

    enum class Typ(val code: Int) {
        OEFFNEN(0x01),
        OFFEN(0x02),
        DATEN(0x03),
        GUTHABEN(0x04),
        ZU(0x05),
        ANFRAGE(0x10),
        ANTWORT(0x11),
        SITZUNG_ENDE(0x12),
        HALLO(0x20),
        WILLKOMMEN(0x21),
        ZUSTAND(0x22),
        HERAUSFORDERUNG(0x23),
        ;

        companion object {
            private val nachCode = entries.associateBy { it.code }
            fun aus(code: Int): Typ = nachCode[code] ?: throw RahmenFehler("unbekannter Typ 0x%02x".format(code))
        }
    }

    init {
        if (kanal !in 0..MAX_KANAL) throw RahmenFehler("Kanal ausserhalb u32: $kanal")
        if (daten.size > MAX_DATEN) throw RahmenFehler("Nutzdaten zu gross: ${daten.size}")
    }

    fun kodieren(): ByteArray = ByteBuffer.allocate(KOPF + daten.size).order(ByteOrder.BIG_ENDIAN).apply {
        put(typ.code.toByte())
        putInt(kanal.toInt())
        put(daten)
    }.array()

    /** Sitzung und Dienstname eines OEFFNEN-Rahmens. */
    fun oeffnenLesen(): Pair<Long, String> {
        if (typ != Typ.OEFFNEN || daten.size < 5) throw RahmenFehler("kein OEFFNEN-Rahmen")
        val sitzung = ByteBuffer.wrap(daten).order(ByteOrder.BIG_ENDIAN).int.toLong() and MAX_KANAL
        return sitzung to String(daten, 4, daten.size - 4, Charsets.UTF_8)
    }

    /** u32-Wert eines GUTHABEN-Rahmens. */
    fun guthaben(): Long {
        if (typ != Typ.GUTHABEN || daten.size != 4) throw RahmenFehler("kein GUTHABEN-Rahmen")
        return ByteBuffer.wrap(daten).order(ByteOrder.BIG_ENDIAN).int.toLong() and MAX_KANAL
    }

    companion object {
        const val KOPF = 5
        /** Hoechstens 256 KiB Nutzdaten je Rahmen. */
        const val MAX_DATEN = 256 * 1024
        /** Start-Guthaben je Kanal und Richtung. */
        const val START_GUTHABEN = 1024L * 1024L
        const val MAX_KANAL = 0xFFFF_FFFFL
        /** Kanal 0 ist fuer Steuerrahmen (HALLO, WILLKOMMEN, ZUSTAND). */
        const val STEUERUNG = 0L

        fun dekodieren(b: ByteArray): Rahmen {
            if (b.size < KOPF) throw RahmenFehler("Rahmen zu kurz: ${b.size}")
            val puffer = ByteBuffer.wrap(b).order(ByteOrder.BIG_ENDIAN)
            val typ = Typ.aus(puffer.get().toInt() and 0xFF)
            val kanal = puffer.int.toLong() and MAX_KANAL
            return Rahmen(typ, kanal, b.copyOfRange(KOPF, b.size))
        }

        fun guthaben(kanal: Long, bytes: Long): Rahmen {
            require(bytes in 0..MAX_KANAL) { "Guthaben ausserhalb u32" }
            val d = ByteBuffer.allocate(4).order(ByteOrder.BIG_ENDIAN).putInt(bytes.toInt()).array()
            return Rahmen(Typ.GUTHABEN, kanal, d)
        }

        fun text(typ: Typ, kanal: Long, s: String) = Rahmen(typ, kanal, s.toByteArray(Charsets.UTF_8))

        /** OEFFNEN: u32 Sitzung + UTF-8-Dienstname. */
        fun oeffnen(kanal: Long, sitzung: Long, dienst: String): Rahmen {
            require(sitzung in 1..MAX_KANAL) { "Sitzung ausserhalb u32" }
            val d = dienst.toByteArray(Charsets.UTF_8)
            val b = ByteBuffer.allocate(4 + d.size).order(ByteOrder.BIG_ENDIAN).putInt(sitzung.toInt()).put(d).array()
            return Rahmen(Typ.OEFFNEN, kanal, b)
        }
    }
}

class RahmenFehler(meldung: String) : IllegalArgumentException(meldung)
