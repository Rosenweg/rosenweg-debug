package ch.rosenweg4303.debug.ui

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import ch.rosenweg4303.debug.R
import ch.rosenweg4303.debug.bewilligung.Anfrage
import ch.rosenweg4303.debug.bewilligung.Bewilligungen
import ch.rosenweg4303.debug.dienst.Freigabe
import ch.rosenweg4303.debug.geraet.AdbWeg
import ch.rosenweg4303.debug.geraet.Einrichtung
import ch.rosenweg4303.debug.geraet.Netz
import ch.rosenweg4303.debug.geraet.NichtStoeren
import kotlinx.coroutines.delay
import java.text.DateFormat
import java.util.Date

private val SCHALTER_GROESSE = 220.dp
private val INHALT_BREITE = 640.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HauptSchirm(
    umschalten: () -> Unit,
    einstellungen: () -> Unit,
    koppeln: () -> Unit,
    entwickleroptionen: () -> Unit,
    entscheiden: (sitzung: Long, erlaubt: Boolean) -> Unit,
) {
    val zustand by Freigabe.zustand.collectAsStateWithLifecycle()
    val offen by Bewilligungen.offen.collectAsStateWithLifecycle()
    val verlauf by Bewilligungen.verlauf.collectAsStateWithLifecycle()
    offen.firstOrNull()?.let { BewilligungsDialog(it, entscheiden) }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name)) },
                actions = { TextButton(onClick = einstellungen) { Text(stringResource(R.string.einstellungen)) } },
            )
        },
    ) { innen ->
        // Auf Tablets quer nicht ueber die ganze Breite ziehen: mittig, hoechstens INHALT_BREITE
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innen)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = INHALT_BREITE)
                    .fillMaxWidth()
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
                EinrichtungKarte(zustand.adb, koppeln, entwickleroptionen)
                StandKarte(zustand, koppeln, entwickleroptionen)
                if (verlauf.isNotEmpty()) VerlaufKarte(verlauf)
                GrenzenKarte(zustand.adbWeg, adb = zustand.adb)
            }
        }
    }
}

/** Gefuehrte Einrichtung: offene Schritte mit Knopf, erledigte mit Haekchen; weg, wenn alles erledigt ist. */
@Composable
private fun EinrichtungKarte(adb: Freigabe.Adb, koppeln: () -> Unit, entwickleroptionen: () -> Unit) {
    val context = LocalContext.current
    var stand by remember { mutableStateOf(emptyList<Einrichtung.Stand>()) }
    // Beim Zurueckkommen aus den Einstellungen und bei jedem neuen ADB-Stand neu pruefen
    LifecycleResumeEffect(adb) {
        stand = Einrichtung.stand(context, adb)
        onPauseOrDispose { }
    }
    if (stand.isEmpty() || stand.all { it.erledigt }) return
    fun oeffnen(i: Intent) {
        runCatching { context.startActivity(i) }.onFailure { context.startActivity(Intent(Settings.ACTION_SETTINGS)) }
    }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                stringResource(R.string.einrichtung_titel, stand.count { it.erledigt }, stand.size),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
            )
            stand.forEachIndexed { i, st ->
                val (titel, text) = when (st.schritt) {
                    Einrichtung.Schritt.ENTWICKLER -> R.string.einrichtung_entwickler to R.string.einrichtung_entwickler_text
                    Einrichtung.Schritt.USB -> R.string.einrichtung_usb to R.string.einrichtung_usb_text
                    Einrichtung.Schritt.DRAHTLOS -> R.string.einrichtung_drahtlos to R.string.einrichtung_drahtlos_text
                    Einrichtung.Schritt.KOPPELN -> R.string.einrichtung_koppeln to R.string.kopplung_anleitung
                    Einrichtung.Schritt.ZEITLIMIT -> R.string.einrichtung_zeitlimit to R.string.einrichtung_zeitlimit_text
                    Einrichtung.Schritt.NICHT_STOEREN -> R.string.einrichtung_nicht_stoeren to R.string.nicht_stoeren_text
                }
                Text(
                    (if (st.erledigt) "✓ " else "${i + 1}. ") + stringResource(titel),
                    fontWeight = if (st.erledigt) FontWeight.Normal else FontWeight.Bold,
                    color = if (st.erledigt) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
                )
                if (!st.erledigt) {
                    Text(stringResource(text), style = MaterialTheme.typography.bodySmall)
                    when (st.schritt) {
                        Einrichtung.Schritt.ENTWICKLER -> OutlinedButton(onClick = { oeffnen(Intent(Settings.ACTION_DEVICE_INFO_SETTINGS)) }) {
                            Text(stringResource(R.string.einrichtung_info_oeffnen))
                        }
                        Einrichtung.Schritt.KOPPELN -> Button(onClick = koppeln) { Text(stringResource(R.string.kopplung_starten)) }
                        Einrichtung.Schritt.ZEITLIMIT -> Button(onClick = {
                            if (!Einrichtung.zeitlimitAusschalten(context)) entwickleroptionen()
                            stand = Einrichtung.stand(context, adb)
                        }) { Text(stringResource(R.string.einrichtung_zeitlimit_knopf)) }
                        Einrichtung.Schritt.NICHT_STOEREN -> OutlinedButton(onClick = { oeffnen(NichtStoeren.einstellungen(context)) }) {
                            Text(stringResource(R.string.nicht_stoeren_knopf))
                        }
                        Einrichtung.Schritt.USB, Einrichtung.Schritt.DRAHTLOS ->
                            OutlinedButton(onClick = entwickleroptionen) { Text(stringResource(R.string.entwickleroptionen)) }
                    }
                }
            }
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
            .border(2.dp, if (an) farbe else MaterialTheme.colorScheme.outline, CircleShape)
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
private fun StandKarte(zustand: Freigabe.Zustand, koppeln: () -> Unit, entwickleroptionen: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.stand_titel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            val tunnel = when (zustand.tunnel) {
                Freigabe.Tunnel.AUS -> R.string.tunnel_aus
                Freigabe.Tunnel.VERBINDE -> R.string.tunnel_verbinde
                Freigabe.Tunnel.VERBUNDEN -> R.string.tunnel_verbunden
                Freigabe.Tunnel.GETRENNT -> R.string.tunnel_getrennt
                Freigabe.Tunnel.NICHT_ANGEMELDET -> R.string.tunnel_nicht_angemeldet
            }
            Zeile(stringResource(R.string.stand_tunnel), stringResource(tunnel))
            Zeile(stringResource(R.string.stand_port), zustand.port?.toString() ?: stringResource(R.string.port_noch_keiner))
            val weg = when {
                zustand.adbWeg == AdbWeg.TCP_5555 -> R.string.adb_5555
                // Android 11+ mit offenem Port 5555 (LAN-Weg): geht auch ohne WLAN
                zustand.adb == Freigabe.Adb.BEREIT_5555 -> R.string.adb_lan
                else -> R.string.adb_drahtlos
            }
            Zeile(stringResource(R.string.stand_weg), stringResource(weg))
            val adb = when (zustand.adb) {
                Freigabe.Adb.UNBEKANNT -> R.string.adb_unbekannt
                Freigabe.Adb.VERBINDE -> R.string.adb_verbinde
                Freigabe.Adb.BEREIT_DRAHTLOS, Freigabe.Adb.BEREIT_5555 -> R.string.adb_bereit
                Freigabe.Adb.KOPPLUNG_NOETIG -> R.string.adb_kopplung_noetig
                Freigabe.Adb.DRAHTLOS_AUS -> R.string.adb_drahtlos_aus
                Freigabe.Adb.NICHT_ERREICHBAR ->
                    if (zustand.adbWeg == AdbWeg.TCP_5555) R.string.adb_5555_zu else R.string.adb_nicht_erreichbar
            }
            Zeile(stringResource(R.string.stand_adb), stringResource(adb))
            when (zustand.adb) {
                Freigabe.Adb.KOPPLUNG_NOETIG -> {
                    Text(stringResource(R.string.kopplung_anleitung), style = MaterialTheme.typography.bodySmall)
                    Button(onClick = koppeln) { Text(stringResource(R.string.kopplung_starten)) }
                }
                Freigabe.Adb.DRAHTLOS_AUS, Freigabe.Adb.NICHT_ERREICHBAR ->
                    OutlinedButton(onClick = entwickleroptionen) { Text(stringResource(R.string.entwickleroptionen)) }
                else -> Unit
            }
        }
    }
}

@Composable
private fun VerlaufKarte(verlauf: List<Bewilligungen.Eintrag>) {
    val format = remember { DateFormat.getTimeInstance(DateFormat.SHORT) }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.verlauf_titel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            verlauf.forEach { e ->
                val was = when (e.erlaubt) {
                    true -> R.string.verlauf_erlaubt
                    false -> R.string.verlauf_abgelehnt
                    null -> R.string.verlauf_verfallen
                }
                val wer = e.anfrage.benutzer ?: e.anfrage.quelle
                Zeile("${format.format(Date(e.zeit))} · $wer", stringResource(was))
            }
        }
    }
}

@Composable
private fun BewilligungsDialog(a: Anfrage, entscheiden: (Long, Boolean) -> Unit) {
    val context = LocalContext.current
    var rest by remember(a.sitzung) { mutableLongStateOf(restSekunden(a)) }
    LaunchedEffect(a.sitzung) {
        while (rest > 0) {
            delay(SEKUNDE_MS)
            rest = restSekunden(a)
        }
    }
    AlertDialog(
        onDismissRequest = {},
        title = { Text(stringResource(R.string.anfrage_titel)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(Bewilligungen.beschreibung(context, a))
                Text(stringResource(R.string.anfrage_rest, rest), style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = { Button(onClick = { entscheiden(a.sitzung, true) }) { Text(stringResource(R.string.erlauben)) } },
        dismissButton = { TextButton(onClick = { entscheiden(a.sitzung, false) }) { Text(stringResource(R.string.ablehnen)) } },
    )
}

private const val SEKUNDE_MS = 1000L

private fun restSekunden(a: Anfrage) = ((a.ablauf - System.currentTimeMillis()) / SEKUNDE_MS).coerceAtLeast(0)

@Composable
private fun GrenzenKarte(weg: AdbWeg, adb: Freigabe.Adb) {
    val context = LocalContext.current
    // null = noch unbekannt (kein Hinweis, bis Android geantwortet hat)
    val imWlan by remember { Netz.wlan(context.applicationContext) }.collectAsStateWithLifecycle(initialValue = null)
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.grenzen_titel), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            if (weg == AdbWeg.DRAHTLOS) {
                Text(stringResource(R.string.grenze_wlan))
                Text(stringResource(R.string.grenze_lan))
                // Nur wenn ADB wirklich nicht geht: ueber LAN (Port 5555) verbunden oder noch am Verbinden ist kein Fehler
                val adbOffen = adb in setOf(
                    Freigabe.Adb.BEREIT_5555, Freigabe.Adb.BEREIT_DRAHTLOS, Freigabe.Adb.UNBEKANNT, Freigabe.Adb.VERBINDE,
                )
                if (imWlan == false && !adbOffen) Text(stringResource(R.string.grenze_kein_wlan), color = MaterialTheme.colorScheme.error)
            } else {
                Text(stringResource(R.string.grenze_5555))
            }
            Text(stringResource(R.string.grenze_bewilligen))
            Text(stringResource(R.string.grenze_entwickler))
            if (weg == AdbWeg.DRAHTLOS) Text(stringResource(R.string.grenze_zeitlimit))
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
