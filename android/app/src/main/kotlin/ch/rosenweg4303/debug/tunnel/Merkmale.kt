package ch.rosenweg4303.debug.tunnel

import android.os.Build

/**
 * Merkmale (`features`) fuer das CNXN-Banner, das der Server dem adb der Technik zeigt. libadb gibt
 * das Banner von adbd nicht heraus; darum nach Android-Version wie in adbd (transport.cpp). Ohne
 * `delayed_ack` (eigene Flusssteuerung je Strecke).
 */
object Merkmale {
    fun fuer(sdk: Int): List<String> = buildList {
        if (sdk >= Build.VERSION_CODES.N) addAll(listOf("shell_v2", "cmd"))
        if (sdk >= Build.VERSION_CODES.P) addAll(listOf("stat_v2", "ls_v2", "fixed_push_mkdir"))
        if (sdk >= Build.VERSION_CODES.Q) addAll(listOf("apex", "abb", "fixed_push_symlink_timestamp"))
        if (sdk >= Build.VERSION_CODES.R) addAll(listOf("abb_exec", "remount_shell"))
        if (sdk >= Build.VERSION_CODES.S) {
            addAll(listOf("track_app", "sendrecv_v2", "sendrecv_v2_brotli", "sendrecv_v2_lz4", "sendrecv_v2_zstd", "sendrecv_v2_dry_run_send"))
        }
    }
}
