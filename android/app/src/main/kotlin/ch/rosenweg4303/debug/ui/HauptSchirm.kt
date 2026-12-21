package ch.rosenweg4303.debug.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.dienst.Freigabe
import ch.rosenweg4303.debug.geraet.AdbWeg
import ch.rosenweg4303.debug.geraet.Netz

private val SCHALTER_GROESSE = 220.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HauptSchirm(umschalten: () -> Unit, einstellungen: () -> Unit) {
    val zustand by Freigabe.zustand.collectAsStateWithLifecycle()
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name)) },
                actions = { TextButton(onClick = einstellungen) { Text(stringResource(R.string.einstellungen)) } },
            )
        },
    ) { innen ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innen)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            GrosserSchalter(an = zustand.an, umschalten = umschalten)
            Text(
                text = stringResource(if (zustand.an) R.string.schalter_hinweis_an else R.string.schalter_hinweis_aus),
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.bodyLarge,
            )
            StandKarte(zustand)
            GrenzenKarte(zustand.adbWeg)
        }
    }
}

@Composable
private fun GrosserSchalter(an: Boolean, umschalten: () -> Unit) {
    val beschreibung = stringResource(R.string.schalter_beschreibung)
    val farbe = if (an) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant
    val schrift = if (an) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .padding(top = 24.dp)
            .size(SCHALTER_GROESSE)
            .clip(CircleShape)
            .background(farbe)
            .toggleable(value = an, role = Role.Switch, onValueChange = { umschalten() })
            .semantics { contentDescription = beschreibung },
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(if (an) "EIN" else "AUS", color = schrift, fontSize = 56.sp, fontWeight = FontWeight.Bold)
            Text(stringResource(if (an) R.string.schalter_an else R.string.schalter_aus), color = schrift)
        }
    }
}

@Composable
private fun StandKarte(zustand: Freigabe.Zustand) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.stand_titel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            val tunnel = when (zustand.tunnel) {
                Freigabe.Tunnel.AUS -> R.string.tunnel_aus
                Freigabe.Tunnel.VERBINDE -> R.string.tunnel_verbinde
                Freigabe.Tunnel.VERBUNDEN -> R.string.tunnel_verbunden
                Freigabe.Tunnel.GETRENNT -> R.string.tunnel_getrennt
            }
            Zeile(stringResource(R.string.stand_tunnel), stringResource(tunnel))
            Zeile(stringResource(R.string.stand_port), zustand.port?.toString() ?: stringResource(R.string.port_noch_keiner))
            val weg = if (zustand.adbWeg == AdbWeg.DRAHTLOS) R.string.adb_drahtlos else R.string.adb_5555
            Zeile(stringResource(R.string.stand_adb), stringResource(weg))
            Text(stringResource(R.string.geruest_hinweis), style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun GrenzenKarte(weg: AdbWeg) {
    val context = LocalContext.current
    val imWlan = remember { Netz.imWlan(context) }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.grenzen_titel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (weg == AdbWeg.DRAHTLOS) {
                Text(stringResource(R.string.grenze_wlan))
                if (!imWlan) Text(stringResource(R.string.grenze_kein_wlan), color = MaterialTheme.colorScheme.error)
            } else {
                Text(stringResource(R.string.grenze_5555))
            }
            Text(stringResource(R.string.grenze_bewilligen))
            Text(stringResource(R.string.grenze_entwickler))
            Spacer(Modifier.height(4.dp))
        }
    }
}

@Composable
private fun Zeile(titel: String, wert: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(titel)
        Text(wert, fontWeight = FontWeight.Medium, textAlign = TextAlign.End)
    }
}
