package ch.rosenweg4303.debug.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import ch.rosenweg4303.cloud.RosenwegAnmeldeSchirm
import ch.rosenweg4303.debug.Absturzbericht
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.adb.Kopplung
import ch.rosenweg4303.debug.bewilligung.Bewilligungen
import ch.rosenweg4303.debug.dienst.Freigabe
import org.fossify.commons.compose.extensions.enableEdgeToEdgeSimple
import org.fossify.commons.compose.theme.AppThemeSurface

/** Hauptschirm: der grosse Ein/Aus-Schalter, Stand und die Grenzen der Freigabe. */
class HauptActivity : ComponentActivity() {

    private val benachrichtigungsRecht = registerForActivityResult(ActivityResultContracts.RequestPermission()) { erteilt ->
        if (erteilt) {
            Freigabe.einschalten(this)
        } else {
            Toast.makeText(this, R.string.benachrichtigungen_noetig, Toast.LENGTH_LONG).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdgeSimple()
        if (savedInstanceState == null) Absturzbericht.anbietenFallsNoetig(this)
        setContent {
            AppThemeSurface {
                HauptSchirm(
                    umschalten = ::umschalten,
                    einstellungen = { startActivity(Intent(this, EinstellungenActivity::class.java)) },
                    koppeln = ::koppeln,
                    entwickleroptionen = ::entwickleroptionen,
                    entscheiden = { sitzung, ja -> Bewilligungen.entscheiden(this, sitzung, ja) },
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Freigeben darf nur, wer mit dem Rosenweg-Konto oder der Rosenweg-Karte angemeldet ist
        RosenwegAnmeldeSchirm.zeigenFallsNoetig(this)
    }

    /** Kopplung (Android 11+): Benachrichtigung mit Codefeld zeigen und die Entwickleroptionen oeffnen. */
    private fun koppeln() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Kopplung.starten(this)
            entwickleroptionen()
        }
    }

    private fun entwickleroptionen() {
        runCatching { startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)) }
            .onFailure { startActivity(Intent(Settings.ACTION_SETTINGS)) }
    }

    private fun umschalten() {
        if (Freigabe.zustand.value.an) {
            Freigabe.ausschalten(this)
            return
        }
        val rechtFehlt = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        if (rechtFehlt) {
            benachrichtigungsRecht.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            Freigabe.einschalten(this)
        }
    }
}
