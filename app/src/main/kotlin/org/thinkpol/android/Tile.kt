package org.thinkpol.android

import android.app.PendingIntent
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Process
import android.service.quicksettings.Tile as State
import android.service.quicksettings.TileService

/** The tile in the quick settings. In the holder's process, whose state it shows while the menu is open. */
class Tile : TileService() {
    companion object {
        @Volatile private var open: Tile? = null

        /** The state is another one now. From any thread. */
        fun changed() { open?.run { mainExecutor.execute(::draw) } }
    }

    /** Connect was tapped and isn't answered. */
    private var isAsked = false

    override fun onStartListening() {
        open = this
        isAsked = false // a core that died never answered
        // A holder that was killed is started again by Android too, but up to 11 s later.
        if (Vpn.shown == null && hasVpn()) startForegroundService(Intent(this, Keep::class.java))
        draw()
    }

    override fun onStopListening() { open = null }

    /** Whether Android has a VPN of this app. */
    @Suppress("DEPRECATION") // the callbacks that replace it answer later
    private fun hasVpn(): Boolean {
        val phone = getSystemService(ConnectivityManager::class.java)
        return phone.allNetworks.any { n ->
            phone.getNetworkCapabilities(n)?.run { hasTransport(NetworkCapabilities.TRANSPORT_VPN) && ownerUid == Process.myUid() } ?: false
        }
    }

    private fun draw() {
        val tile = qsTile ?: return
        val look = Vpn.shown
        tile.state = if (look != null || isAsked) State.STATE_ACTIVE else State.STATE_INACTIVE
        tile.subtitle = look?.says ?: if (isAsked) Look.CONNECTING else Look.NOT_CONNECTED
        tile.updateTile()
    }

    /** Does what the tile showed when it was tapped. */
    override fun onClick() {
        if (qsTile.state == State.STATE_ACTIVE) return unlockAndRun {
            startService(Core.asking(this, "Disconnect"))
            answered()
        }
        if (!isVpnAllowed(this)) return openWindow()
        isAsked = true
        draw()
        startService(Core.asking(this, "Connect", object : IReply.Stub() {
            override fun next(message: String) = mainExecutor.execute { answered() }
            override fun end(error: String) = mainExecutor.execute {
                answered()
                if (Vpn.shown == null) openWindow() // in no space, say
            }
        }))
    }

    private fun answered() {
        isAsked = false
        draw()
    }

    private fun openWindow() {
        val window = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, window, PendingIntent.FLAG_IMMUTABLE))
        else @Suppress("DEPRECATION", "StartActivityAndCollapseDeprecated") startActivityAndCollapse(window)
    }
}
