package org.thinkpol.android

import android.app.AppOpsManager
import android.content.Context
import android.os.Process
import org.json.JSONObject

/** What the notification and the tile show: the space's name and its state, in the words of window/src/model.ts and words.ts. */
data class Status(val space: String, val says: String) {
    companion object {
        const val CONNECTING = "Connecting…"
        const val NOT_CONNECTED = "Not connected"

        /** Before the agent has said anything. */
        val STARTING = Status("", "Starting…")

        private const val EXIT_SILENT = "exit_node_no_handshake"
        private const val NO_SPLIT_TUNNEL = "split_tunnel_unavailable"
        private val WORDS = mapOf(EXIT_SILENT to "The exit node doesn’t answer", NO_SPLIT_TUNNEL to "The space can’t do this split tunnel")

        /** From an answer of the agent's; `isNew` is a VPN that is being made or just was, so its links had no time to answer. Null in no space. */
        fun of(answer: String, isNew: Boolean = false): Status? {
            val s = JSONObject(answer).optJSONObject("status") ?: JSONObject()
            return if (s.optString("spaceId").isEmpty()) null else Status(clean(s.optString("spaceName")), says(s, isNew))
        }

        private fun says(s: JSONObject, isNew: Boolean): String {
            when (s.optString("connection")) {
                // It says so until a start is over.
                "CONNECTION_STATE_STOPPED" -> return if (isNew) CONNECTING else NOT_CONNECTED
                "CONNECTION_STATE_REMOVED" -> return "Removed from the space"
                "CONNECTION_STATE_STARTING" -> return CONNECTING
                "CONNECTION_STATE_RETRYING" -> return "Can’t connect"
                "CONNECTION_STATE_RUNNING" -> {}
                else -> return "Unknown state"
            }
            val isLan = s.optString("mode") == "MODE_LAN"
            val health = s.optJSONObject("health")
            val isDown = health?.optString("level") == "HEALTH_LEVEL_DOWN"
            val all = health?.optJSONArray("problems")
            val problems = (0 until (all?.length() ?: 0)).map { all!!.getString(it) }
            val reach = s.optJSONObject("reach")
            val isSilent = "no_link_up" in problems || (reach != null && reach.optInt("entryNodes") > 0 && reach.optInt("entryNodesUp") == 0)
            val worst = problems.firstOrNull { isDown || (it == NO_SPLIT_TUNNEL && !isLan) }
            val exit = clean(s.optString("exit"))
            return when {
                isNew && (isSilent || worst != null) -> CONNECTING
                isSilent -> "No server answers"
                worst != null -> WORDS[worst] ?: worst.replace('_', ' ').replaceFirstChar(Char::uppercase)
                isLan -> "LAN"
                exit.isNotEmpty() -> "Internet through $exit"
                else -> "Connected"
            }
        }

        /** Without what hides or turns other characters around. */
        private fun clean(text: String) = text.filterNot { it.category in setOf(CharCategory.CONTROL, CharCategory.FORMAT) }.trim().take(100)
    }
}

/** Whether Android would let the app be the VPN. VpnService.prepare() would end another app's by asking. */
fun isVpnAllowed(context: Context) = context.getSystemService(AppOpsManager::class.java)
    .checkOpNoThrow("android:activate_vpn", Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED
