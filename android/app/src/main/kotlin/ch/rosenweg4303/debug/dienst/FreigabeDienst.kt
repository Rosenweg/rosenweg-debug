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
import ch.rosenweg4303.debug.ui.HauptActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers

/**
 * Vordergrund-Dienst der Freigabe (Typ specialUse, docs/play-richtlinien.md). Laeuft, solange der
 * grosse Schalter an ist. Haelt spaeter den Tunnel zum Server und die ADB-Verbindung zu adbd
 * (Etappen 2 und 3); im Geruest nur Zustand und Dauer-Benachrichtigung.
 */
class FreigabeDienst : Service() {

    private val bereich = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var beobachter: Job? = null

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
        bereich.cancel()
        Freigabe.setzen { it.copy(an = false, tunnel = Freigabe.Tunnel.AUS) }
        super.onDestroy()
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
        const val KANAL_FREIGABE = "freigabe"
        const val KANAL_ANFRAGEN = "anfragen"
        private const val BENACHRICHTIGUNG = 1
        private const val AKTION_AUS = "ch.rosenweg4303.debug.AUS"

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
        }
    }
}
