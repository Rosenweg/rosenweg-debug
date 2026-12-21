package ch.rosenweg4303.debug.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import ch.rosenweg4303.cloud.RosenwegAnmeldeSchirm
import ch.rosenweg4303.debug.R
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
        setContent {
            AppThemeSurface {
                HauptSchirm(
                    umschalten = ::umschalten,
                    einstellungen = { startActivity(Intent(this, EinstellungenActivity::class.java)) },
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Freigeben darf nur, wer mit dem Rosenweg-Konto oder der Rosenweg-Karte angemeldet ist
        RosenwegAnmeldeSchirm.zeigenFallsNoetig(this)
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
