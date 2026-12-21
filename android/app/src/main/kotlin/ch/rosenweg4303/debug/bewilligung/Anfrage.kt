package ch.rosenweg4303.debug.bewilligung

import org.json.JSONObject

/** Eine Bewilligungsanfrage des Servers (docs/architektur.md, «Bewilligung am Gerät»). */
data class Anfrage(
    val sitzung: Long,
    val art: Art,
    val quelle: String,
    val fingerabdruck: String?,
    val benutzer: String?,
    val fristSekunden: Int,
    val ankunft: Long,
) {
    enum class Art { ADB, BILDSCHIRM }

    val ablauf: Long get() = ankunft + fristSekunden * 1000L

    companion object {
        private const val FRIST_VORGABE = 30
        private const val FRIST_MAX = 120

        fun aus(sitzung: Long, json: String, jetzt: Long): Anfrage {
            val o = JSONObject(json)
            return Anfrage(
                sitzung = sitzung,
                art = if (o.optString("art") == "bildschirm") Art.BILDSCHIRM else Art.ADB,
                quelle = o.optString("quelle", "?"),
                fingerabdruck = o.optString("fingerabdruck").takeIf { it.isNotEmpty() && !o.isNull("fingerabdruck") },
                benutzer = o.optString("benutzer").takeIf { it.isNotEmpty() && !o.isNull("benutzer") },
                fristSekunden = o.optInt("frist", FRIST_VORGABE).coerceIn(1, FRIST_MAX),
                ankunft = jetzt,
            )
        }
    }
}
