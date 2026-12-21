package ch.rosenweg4303.debug.ui

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ch.rosenweg4303.debug.BuildConfig
import ch.rosenweg4303.debug.R
import org.fossify.commons.compose.extensions.enableEdgeToEdgeSimple
import org.fossify.commons.compose.lists.SimpleColumnScaffold
import org.fossify.commons.compose.settings.RosenwegAbschnitt
import org.fossify.commons.compose.theme.AppThemeSurface
import org.fossify.commons.helpers.RosenwegUeber

/**
 * Einstellungen wie in den anderen Rosenweg-Apps: Rosenweg-Abschnitt (Konto, Updates, Über) oben,
 * darunter die Angaben dieser App.
 */
class EinstellungenActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdgeSimple()
        setContent {
            AppThemeSurface {
                EinstellungenSchirm(zurueck = ::finish, ueber = { RosenwegUeber.oeffnen(this) })
            }
        }
    }
}

@Composable
private fun EinstellungenSchirm(zurueck: () -> Unit, ueber: () -> Unit) {
    SimpleColumnScaffold(title = stringResource(R.string.einstellungen), goBack = zurueck) {
        RosenwegAbschnitt(onUeber = ueber)
        Text(
            stringResource(R.string.einstellungen_app),
            color = MaterialTheme.colorScheme.primary,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp),
        )
        Angabe(stringResource(R.string.einstellung_server), BuildConfig.TUNNEL_URL)
        Angabe(stringResource(R.string.einstellung_geraet), "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
    }
}

@Composable
private fun Angabe(titel: String, wert: String) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(titel, style = MaterialTheme.typography.bodyLarge)
        Text(wert, style = MaterialTheme.typography.bodyMedium)
    }
}
