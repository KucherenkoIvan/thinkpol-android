package org.thinkpol.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The cases and their words are those of window/tests/model.test.ts. */
class LookTest {
    private fun of(fields: String, isNew: Boolean = false) = Look.of("""{"status": {"spaceId": "a1", "spaceName": "home", $fields}}""", isNew)
    private fun says(fields: String, isNew: Boolean = false, mode: String = "TUNNEL") = of(""""mode": "MODE_$mode", "connection": "CONNECTION_STATE_RUNNING", $fields""", isNew)!!.says
    private fun health(level: String, vararg problems: String) =
        """"health": {"level": "HEALTH_LEVEL_$level", "problems": [${problems.joinToString { "\"$it\"" }}]}, "exit": "relay""""

    @Test fun notUp() = mapOf("STOPPED" to "Not connected", "STARTING" to "Connecting…", "RETRYING" to "Can’t connect", "REMOVED" to "Removed from the space", "NEW" to "Unknown state")
        .forEach { (state, words) -> assertEquals(Look("home", words), of(""""connection": "CONNECTION_STATE_$state"""")) }

    @Test fun onItsWayUp() = assertEquals("Connecting…", of(""""connection": "CONNECTION_STATE_STOPPED"""", isNew = true)!!.says)

    @Test fun up() {
        assertEquals("Connected", says(""""reach": {"entryNodes": 2, "entryNodesUp": 1}"""))
        assertEquals("Internet through relay", says(health("DEGRADED", "neighbor_down")))
        assertEquals("LAN", says(health("DEGRADED", "split_tunnel_unavailable"), mode = "LAN"))
    }

    @Test fun upWithNoWayOut() {
        val silent = listOf(health("DOWN", "no_link_up"), """"reach": {"entryNodes": 2}""")
        silent.forEach { assertEquals("No answer from the space", says(it)) }
        val exit = health("DOWN", "exit_node_no_handshake")
        assertEquals("The exit node doesn’t answer", says(exit))
        assertEquals("The space can’t do this split tunnel", says(health("DEGRADED", "a_small_one", "split_tunnel_unavailable")))
        assertEquals("Traffic may go around the tunnel", says(health("DOWN", "route_table_not_enforced")))
        assertEquals("A new one", says(health("DOWN", "a_new_one")))
        // It just had no time to answer.
        (silent + exit).forEach { assertEquals("Connecting…", says(it, isNew = true)) }
        assertEquals("Connected", says(""""reach": {"entryNodes": 1, "entryNodesUp": 1}""", isNew = true))
    }

    @Test fun inNoSpace() = assertNull(Look.of("""{"status": {"mode": "MODE_TUNNEL", "connection": "CONNECTION_STATE_STOPPED"}}"""))

    @Test fun aNameThatHidesSomething() =
        assertEquals("home", Look.of("""{"status": {"spaceId": "a1", "spaceName": "\u202eho\u200bme\n"}}""")!!.space)
}
