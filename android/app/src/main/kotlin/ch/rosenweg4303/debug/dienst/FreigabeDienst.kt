package ch.rosenweg4303.debug.dienst

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.adb.AdbVerbindung
import ch.rosenweg4303.debug.Absturzschutz
import ch.rosenweg4303.debug.adb.Selbstrechte
import ch.rosenweg4303.debug.geraet.AdbWeg
import ch.rosenweg4303.debug.tunnel.Tunnel
import ch.rosenweg4303.debug.ui.HauptActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Vordergrund-Dienst der Freigabe (Typ specialUse, docs/play-richtlinien.md). Laeuft, solange der
 * grosse Schalter an ist. Haelt den Tunnel zum Server und die ADB-Verbindung zu adbd; prueft diese
 * alle 30 s bzw. auf Anstoss und schaltet das Drahtlos-Debugging wieder ein, wenn die App es darf.
 */
class FreigabeDienst : Service() {

    // Ein Fehler in einer Pruefung darf nie die App beenden (Absturz Xoro-Tablet 21.12.2026)
    private val bereich = CoroutineScope(SupervisorJob() + Dispatchers.Main + Absturzschutz.handler(TAG))
    private var beobachter: Job? = null
    private var tunnel: Tunnel? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        kanaeleAnlegen(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == AKTION_AUS) {
            stopSelf()
            return START_NOT_STICKY
        }
        val typ = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        } else {
            0
        }
        ServiceCompat.startForeground(this, BENACHRICHTIGUNG, benachrichtigung(null), typ)
        Freigabe.setzen { it.copy(an = true, tunnel = Freigabe.Tunnel.VERBINDE) }
        if (tunnel == null) {
            tunnel = Tunnel(this).also { it.starten() }
            bereich.launch { adbPruefen() }
        }
        if (beobachter == null) {
            beobachter = bereich.launch {
                Freigabe.zustand.map { it.port }.distinctUntilChanged().collect { port ->
                    getSystemService(NotificationManager::class.java)
                        ?.notify(BENACHRICHTIGUNG, benachrichtigung(port))
                }
            }
        }
        // Kein Neustart durch Android nach einem Abbruch: die Freigabe soll nie ohne Wissen der
        // Nutzer:in wieder angehen.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        tunnel?.beenden()
        tunnel = null
        bereich.cancel()
        Absturzschutz.versuchen(TAG) { AdbVerbindung.von(this).trennen() }
        Freigabe.setzen { it.copy(an = false, tunnel = Freigabe.Tunnel.AUS, port = null) }
        super.onDestroy()
    }

    /** ADB-Verbindung herstellen und halten; Aenderungen an den Server melden. */
    private suspend fun adbPruefen() {
        val c = applicationContext
        var gemeldet: Freigabe.Adb? = null
        while (bereich.isActive) {
            val neu = withContext(Dispatchers.IO) {
                Absturzschutz.versuchen(TAG) { adbStand(c) } ?: Freigabe.Adb.NICHT_ERREICHBAR
            }
            Freigabe.setzen { it.copy(adb = neu) }
            if (neu != gemeldet) {
                tunnel?.adbZustandMelden(Tunnel.adbText(neu))
                gemeldet = neu
            }
            withTimeoutOrNull(PRUEFEN_MS) { Freigabe.neuPruefen.receive() }
        }
    }

    private suspend fun adbStand(c: Context): Freigabe.Adb {
        val adb = AdbVerbindung.von(c)
        if (adb.isConnected) return if (adb.weg == AdbWeg.DRAHTLOS) Freigabe.Adb.BEREIT_DRAHTLOS else Freigabe.Adb.BEREIT_5555
        if (Freigabe.zustand.value.adb == Freigabe.Adb.UNBEKANNT) Freigabe.setzen { it.copy(adb = Freigabe.Adb.VERBINDE) }
        if (Selbstrechte.drahtlosEinschalten(c)) delay(DRAHTLOS_START_MS)
        return when (adb.verbinden(c)) {
            AdbVerbindung.Ergebnis.VERBUNDEN -> {
                Selbstrechte.holen(c, adb)
                if (adb.lanWegEinschalten()) {
                    // adbd ist neu gestartet, die alte Verbindung verworfen: neu ueber Port 5555 (geht auch ohne WLAN)
                    delay(ADBD_NEUSTART_MS)
                    val neu = AdbVerbindung.von(c)
                    if (neu.verbinden(c) != AdbVerbindung.Ergebnis.VERBUNDEN) return Freigabe.Adb.VERBINDE
                    return if (neu.weg == AdbWeg.DRAHTLOS) Freigabe.Adb.BEREIT_DRAHTLOS else Freigabe.Adb.BEREIT_5555
                }
                if (adb.weg == AdbWeg.DRAHTLOS) Freigabe.Adb.BEREIT_DRAHTLOS else Freigabe.Adb.BEREIT_5555
            }
            AdbVerbindung.Ergebnis.KOPPLUNG_NOETIG -> Freigabe.Adb.KOPPLUNG_NOETIG
            AdbVerbindung.Ergebnis.NICHT_ERREICHBAR -> when {
                AdbWeg.diesesGeraet() == AdbWeg.TCP_5555 -> Freigabe.Adb.NICHT_ERREICHBAR
                !Selbstrechte.drahtlosAn(c) -> Freigabe.Adb.DRAHTLOS_AUS
                else -> Freigabe.Adb.NICHT_ERREICHBAR
            }
        }
    }

    private fun benachrichtigung(port: Int?): Notification {
        val oeffnen = PendingIntent.getActivity(
            this, 0, Intent(this, HauptActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val aus = PendingIntent.getService(
            this, 1, Intent(this, FreigabeDienst::class.java).setAction(AKTION_AUS), PendingIntent.FLAG_IMMUTABLE,
        )
        val text = if (port != null) getString(R.string.benachrichtigung_text_port, port) else getString(R.string.benachrichtigung_text)
        return NotificationCompat.Builder(this, KANAL_FREIGABE)
            .setSmallIcon(R.mipmap.ic_launcher_monochrome)
            .setContentTitle(getString(R.string.benachrichtigung_titel))
            .setContentText(text)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(oeffnen)
            .addAction(0, getString(R.string.ausschalten), aus)
            .build()
    }

    companion object {
        private const val TAG = "FreigabeDienst"
        const val KANAL_FREIGABE = "freigabe"
        const val KANAL_ANFRAGEN = "anfragen"
        const val KANAL_ZUGRIFF = "zugriff"
        private const val BENACHRICHTIGUNG = 1
        private const val AKTION_AUS = "ch.rosenweg4303.debug.AUS"
        private const val PRUEFEN_MS = 30_000L
        private const val DRAHTLOS_START_MS = 1_500L
        private const val ADBD_NEUSTART_MS = 2_000L

        fun kanaeleAnlegen(c: Context) {
            val nm = c.getSystemService(NotificationManager::class.java) ?: return
            nm.createNotificationChannel(
                NotificationChannel(KANAL_FREIGABE, c.getString(R.string.kanal_freigabe), NotificationManager.IMPORTANCE_LOW)
                    .apply { description = c.getString(R.string.kanal_freigabe_text) },
            )
            nm.createNotificationChannel(
                NotificationChannel(KANAL_ANFRAGEN, c.getString(R.string.kanal_anfragen), NotificationManager.IMPORTANCE_HIGH)
                    .apply { description = c.getString(R.string.kanal_anfragen_text) },
            )
            nm.createNotificationChannel(
                NotificationChannel(KANAL_ZUGRIFF, c.getString(R.string.kanal_zugriff), NotificationManager.IMPORTANCE_DEFAULT)
                    .apply { description = c.getString(R.string.kanal_zugriff_text) },
            )
        }
    }
}
