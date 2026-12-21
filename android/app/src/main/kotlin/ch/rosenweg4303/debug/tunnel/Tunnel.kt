package ch.rosenweg4303.debug.tunnel

import android.content.Context
import android.os.Build
import android.util.Base64
import ch.rosenweg4303.cloud.RosenwegAnmeldung
import ch.rosenweg4303.debug.Absturzschutz
import ch.rosenweg4303.debug.BuildConfig
import ch.rosenweg4303.debug.adb.AdbVerbindung
import ch.rosenweg4303.debug.bewilligung.Anfrage
import ch.rosenweg4303.debug.bewilligung.Bewilligungen
import ch.rosenweg4303.debug.dienst.Freigabe
import io.github.muntashirakon.adb.AdbStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlin.math.min

/**
 * Tunnel App ↔ Server (docs/architektur.md, «Tunnel App ↔ Server»). Laeuft im FreigabeDienst, solange
 * der Schalter an ist, und verbindet sich mit wachsender Pause neu. Streams zu adbd gibt es nur fuer
 * Sitzungen, die am Geraet erlaubt wurden ([Bewilligungen.istErlaubt]).
 */
class Tunnel(private val c: Context) {

    private val bereich = CoroutineScope(SupervisorJob() + Dispatchers.IO + Absturzschutz.handler(TAG))
    private val http = OkHttpClient.Builder()
        .pingInterval(PING_S, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    @Volatile private var ws: WebSocket? = null
    private val streams = ConcurrentHashMap<Long, Strom>()

    /** Ein Stream zu adbd mit Guthaben in beide Richtungen. */
    private inner class Strom(val kanal: Long, val sitzung: Long, val adb: AdbStream) {
        val guthaben = AtomicLong(Rahmen.START_GUTHABEN)
        val guthabenSignal = Channel<Unit>(Channel.CONFLATED)
        val eingang = Channel<ByteArray>(Channel.UNLIMITED)
        var jobs: List<Job> = emptyList()

        fun schliessen(melden: Boolean) {
            if (streams.remove(kanal) == null) return
            leise(adb)
            eingang.close()
            jobs.forEach { it.cancel() }
            if (melden) senden(Rahmen(Rahmen.Typ.ZU, kanal))
        }
    }

    fun starten() {
        Bewilligungen.antworten = { sitzung, ja ->
            val json = JSONObject().put("erlaubt", ja).toString()
            senden(Rahmen.text(Rahmen.Typ.ANTWORT, sitzung, json))
        }
        bereich.launch { schleife() }
    }

    fun beenden() {
        Bewilligungen.antworten = null
        ws?.close(NORMAL, "Freigabe aus")
        streamsSchliessen()
        Bewilligungen.alleBeenden(c)
        bereich.cancel()
        http.dispatcher.executorService.shutdown()
    }

    /** ADB-Weg hat sich geaendert (vom Dienst gemeldet). */
    fun adbZustandMelden(weg: String) {
        senden(Rahmen.text(Rahmen.Typ.ZUSTAND, Rahmen.STEUERUNG, JSONObject().put("adb", weg).toString()))
    }

    private suspend fun schleife() {
        var pause = PAUSE_START_MS
        while (bereich.isActive) {
            Freigabe.setzen { it.copy(tunnel = Freigabe.Tunnel.VERBINDE) }
            val token = runCatching { RosenwegAnmeldung.zugangsToken(c) }.getOrNull()
            val sauber = if (token == null) {
                Freigabe.setzen { it.copy(tunnel = Freigabe.Tunnel.NICHT_ANGEMELDET) }
                false
            } else {
                verbindenUndWarten(token)
            }
            streamsSchliessen()
            Bewilligungen.alleBeenden(c)
            Freigabe.setzen { it.copy(tunnel = if (it.tunnel == Freigabe.Tunnel.NICHT_ANGEMELDET) it.tunnel else Freigabe.Tunnel.GETRENNT) }
            pause = if (sauber) PAUSE_START_MS else min(pause * 2, PAUSE_MAX_MS)
            delay(pause)
        }
    }

    /** true = Verbindung stand (dann kurze Pause bis zum naechsten Versuch). */
    private suspend fun verbindenUndWarten(token: String): Boolean = suspendCancellableCoroutine { fertig ->
        var stand = false
        val anfrage = Request.Builder().url(BuildConfig.TUNNEL_URL).header("Authorization", "Bearer $token").build()
        val socket = http.newWebSocket(
            anfrage,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    stand = true
                }

                override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                    val r = runCatching { Rahmen.dekodieren(bytes.toByteArray()) }.getOrElse {
                        webSocket.close(PROTOKOLLFEHLER, "Rahmen")
                        return
                    }
                    behandeln(r)
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(NORMAL, null)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    ws = null
                    if (fertig.isActive) fertig.resume(stand)
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    android.util.Log.i(TAG, "Tunnel getrennt (${response?.code})", t)
                    ws = null
                    if (fertig.isActive) fertig.resume(stand)
                }
            },
        )
        ws = socket
        fertig.invokeOnCancellation { socket.cancel() }
    }

    private fun senden(r: Rahmen) {
        ws?.send(r.kodieren().toByteString())
    }

    private fun behandeln(r: Rahmen) {
        when (r.typ) {
            Rahmen.Typ.HERAUSFORDERUNG -> hallo(r.daten)
            Rahmen.Typ.WILLKOMMEN -> {
                val o = JSONObject(String(r.daten, Charsets.UTF_8))
                Freigabe.setzen { it.copy(tunnel = Freigabe.Tunnel.VERBUNDEN, port = o.optInt("port").takeIf { p -> p > 0 }) }
            }
            Rahmen.Typ.ANFRAGE ->
                Bewilligungen.neu(c, Anfrage.aus(r.kanal, String(r.daten, Charsets.UTF_8), System.currentTimeMillis()))
            Rahmen.Typ.SITZUNG_ENDE -> {
                Bewilligungen.beendet(c, r.kanal)
                streams.values.filter { it.sitzung == r.kanal }.forEach { it.schliessen(melden = true) }
            }
            Rahmen.Typ.OEFFNEN -> oeffnen(r)
            Rahmen.Typ.DATEN -> streams[r.kanal]?.eingang?.trySend(r.daten)
            Rahmen.Typ.GUTHABEN -> streams[r.kanal]?.let {
                it.guthaben.addAndGet(r.guthaben())
                it.guthabenSignal.trySend(Unit)
            }
            Rahmen.Typ.ZU -> streams[r.kanal]?.schliessen(melden = false)
            // nur App → Server
            Rahmen.Typ.OFFEN, Rahmen.Typ.ANTWORT, Rahmen.Typ.HALLO, Rahmen.Typ.ZUSTAND -> Unit
        }
    }

    private fun hallo(herausforderung: ByteArray) {
        bereich.launch {
            val adb = Freigabe.zustand.value.adb
            val o = JSONObject()
                .put("version", 1)
                .put("schluessel", Base64.encodeToString(GeraeteSchluessel.spki(), Base64.NO_WRAP))
                .put("signatur", Base64.encodeToString(GeraeteSchluessel.signieren(herausforderung), Base64.NO_WRAP))
                .put("app", BuildConfig.VERSION_NAME)
                .put("android", Build.VERSION.RELEASE)
                .put("sdk", Build.VERSION.SDK_INT)
                .put("hersteller", Build.MANUFACTURER)
                .put("modell", Build.MODEL)
                .put("produkt", Build.PRODUCT)
                .put("geraet", Build.DEVICE)
                .put("adb", adbText(adb))
                .put("merkmale", JSONArray(Merkmale.fuer(Build.VERSION.SDK_INT)))
            senden(Rahmen.text(Rahmen.Typ.HALLO, Rahmen.STEUERUNG, o.toString()))
        }
    }

    private fun oeffnen(r: Rahmen) {
        val (sitzung, dienst) = runCatching { r.oeffnenLesen() }.getOrElse {
            senden(Rahmen(Rahmen.Typ.ZU, r.kanal, "Rahmen".toByteArray()))
            return
        }
        // Zweite Sicherung: nur am Geraet erlaubte Sitzungen
        if (!Bewilligungen.istErlaubt(sitzung)) {
            senden(Rahmen(Rahmen.Typ.ZU, r.kanal, "nicht bewilligt".toByteArray()))
            return
        }
        bereich.launch {
            val adbStream = try {
                AdbVerbindung.von(c).oeffnen(dienst)
            } catch (e: IOException) {
                android.util.Log.i(TAG, "Stream $dienst abgelehnt", e)
                senden(Rahmen(Rahmen.Typ.ZU, r.kanal, (e.message ?: "adbd").toByteArray()))
                return@launch
            }
            if (!Bewilligungen.istErlaubt(sitzung)) {
                leise(adbStream)
                senden(Rahmen(Rahmen.Typ.ZU, r.kanal))
                return@launch
            }
            val s = Strom(r.kanal, sitzung, adbStream)
            streams[r.kanal] = s
            senden(Rahmen(Rahmen.Typ.OFFEN, r.kanal))
            s.jobs = listOf(bereich.launch { lesen(s) }, bereich.launch { schreiben(s) })
        }
    }

    /** adbd → Server, nur mit Guthaben. */
    private suspend fun lesen(s: Strom) {
        val ein = s.adb.openInputStream()
        val puffer = ByteArray(BLOCK)
        try {
            while (true) {
                while (s.guthaben.get() <= 0) s.guthabenSignal.receive()
                val max = min(BLOCK.toLong(), s.guthaben.get()).toInt()
                val n = ein.read(puffer, 0, max)
                if (n < 0) break
                if (n == 0) continue
                s.guthaben.addAndGet(-n.toLong())
                senden(Rahmen(Rahmen.Typ.DATEN, s.kanal, puffer.copyOf(n)))
            }
        } catch (e: IOException) {
            android.util.Log.d(TAG, "Stream ${s.kanal} zu", e)
        }
        s.schliessen(melden = true)
    }

    /** Server → adbd; verbrauchtes Guthaben zurueckgeben. */
    private suspend fun schreiben(s: Strom) {
        val aus = s.adb.openOutputStream()
        try {
            for (daten in s.eingang) {
                aus.write(daten)
                aus.flush()
                senden(Rahmen.guthaben(s.kanal, daten.size.toLong()))
            }
        } catch (e: IOException) {
            android.util.Log.d(TAG, "Stream ${s.kanal} Schreiben", e)
            s.schliessen(melden = true)
        }
    }

    private fun streamsSchliessen() {
        streams.values.toList().forEach { it.schliessen(melden = false) }
    }

    companion object {
        private const val TAG = "Tunnel"
        private const val PING_S = 20L
        private const val NORMAL = 1000
        private const val PROTOKOLLFEHLER = 1002
        private const val BLOCK = 64 * 1024
        private const val PAUSE_START_MS = 1_000L
        private const val PAUSE_MAX_MS = 60_000L

        /** Schliessen, Fehler dabei nur protokollieren. */
        private fun leise(c: java.io.Closeable) {
            try {
                c.close()
            } catch (e: IOException) {
                android.util.Log.d(TAG, "Schliessen", e)
            }
        }

        fun adbText(z: Freigabe.Adb): String = when (z) {
            Freigabe.Adb.BEREIT_DRAHTLOS -> "tls"
            Freigabe.Adb.BEREIT_5555 -> "5555"
            else -> "keiner"
        }
    }
}
