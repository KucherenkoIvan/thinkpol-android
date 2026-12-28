package org.thinkpol.android

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.IpPrefix
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.os.SystemClock
import java.net.Inet4Address
import java.net.InetAddress
import org.json.JSONArray
import org.json.JSONObject

/**
 * The holder: Android's VPN, in a process that has nothing else in it to fail. While the core
 * is away the TUN stays open, so traffic waits for the next one and doesn't go around.
 */
class Vpn : VpnService() {
    private companion object {
        /** Google's push keeps one connection open for the whole phone, and drops it with every VPN. */
        const val GOOGLE_PUSH = "com.google.android.gms"
        const val SHORT_LIFE_MS = 5_000L
        const val LONGEST_WAIT_MS = 30_000L
    }

    private val main = Handler(Looper.getMainLooper())
    private var core: ICore? = null
    private var tun: ParcelFileDescriptor? = null
    private var vpn = ""
    /** The phone's address, gateway and resolvers, once Android has said them. */
    private var network: Triple<String, String, String>? = null
    private var bound = false
    private var boundAt = 0L
    private var wait = 0L

    private val holder = object : IHolder.Stub() {
        override fun setUp(vpn: String): ParcelFileDescriptor = synchronized(this@Vpn) {
            if (tun == null || vpn != this@Vpn.vpn) establish(vpn)
            tun!!.dup()
        }

        /** Done when it returns: the core may ask for the next VPN right after. */
        override fun takeDown() = stop()
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {
            val c = ICore.Stub.asInterface(service)
            core = c
            try {
                synchronized(this@Vpn) {
                    // The VPN there was before this process: another one in its place would
                    // let some traffic out.
                    if (tun == null) c.tun()?.let { tun = it; vpn = c.vpn() }
                }
                network?.let { (address, gateway, resolvers) -> c.network(address, gateway, resolvers) }
                c.attach(holder)
            } catch (_: RemoteException) { /* onServiceDisconnected comes */ }
        }

        override fun onServiceDisconnected(name: ComponentName) = again()
        override fun onBindingDied(name: ComponentName) = again()
    }

    /** Starts another core at once, unlike Android itself, but not one that ends at once over and over. */
    private fun again() {
        core = null
        unbind()
        wait = if (SystemClock.elapsedRealtime() - boundAt > SHORT_LIFE_MS) 0 else (wait * 2).coerceIn(200, LONGEST_WAIT_MS)
        main.postDelayed(::bind, wait)
    }

    private fun bind() {
        if (bound) return
        boundAt = SystemClock.elapsedRealtime()
        bound = bindService(Intent(this, Core::class.java), connection, BIND_AUTO_CREATE or BIND_IMPORTANT)
    }

    private fun unbind() {
        if (bound) unbindService(connection)
        bound = false
    }

    private fun establish(json: String) {
        val v = JSONObject(json)
        val b = Builder().setSession(getString(R.string.app_name)).setMtu(v.getInt("mtu")).setMetered(false)
            .addDnsServer(v.getString("resolver"))
            .setConfigureIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
        v.strings("addresses") { b.addAddress(it.address, it.prefixLength) }
        v.strings("routes") { b.addRoute(it) }
        v.strings("excluded") { b.excludeRoute(it) }
        v.optJSONArray("search")?.let { for (i in 0 until it.length()) b.addSearchDomain(it.getString(i)) }
        for (app in listOf(packageName, GOOGLE_PUSH)) try {
            b.addDisallowedApplication(app)
        } catch (_: PackageManager.NameNotFoundException) { /* not on this phone */ }
        val made = b.establish()
        if (made == null) {
            main.post { stop() }
            throw IllegalStateException("Android gives this app no VPN")
        }
        tun?.close()
        tun = made
        vpn = json
    }

    private inline fun JSONObject.strings(name: String, each: (IpPrefix) -> Unit) {
        val all = optJSONArray(name) ?: JSONArray()
        for (i in 0 until all.length()) {
            val (address, bits) = all.getString(i).split("/")
            each(IpPrefix(InetAddress.getByName(address), bits.toInt()))
        }
    }

    /**
     * The best network that isn't a VPN. The default network's callback can't be used: for
     * the VPN's owner that is always the VPN itself, though the app is outside of it.
     */
    private val networks = object : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(n: Network, p: LinkProperties) {
            val own = p.linkAddresses.firstOrNull { it.address is Inet4Address }
            val gateway = p.routes.firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }?.gateway
            tell(if (own == null) "" else "${own.address.hostAddress}/${own.prefixLength}", gateway?.hostAddress ?: "",
                p.dnsServers.joinToString(" ") { it.hostAddress!!.substringBefore('%') })
        }

        override fun onLost(n: Network) = tell("", "", "")

        private fun tell(address: String, gateway: String, resolvers: String) {
            network = Triple(address, gateway, resolvers)
            try { core?.network(address, gateway, resolvers) } catch (_: RemoteException) { }
        }
    }

    override fun onCreate() {
        super.onCreate()
        getSystemService(ConnectivityManager::class.java).registerBestMatchingNetworkCallback(
            NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), networks, main)
        bind()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Always-on VPN starts this one alone.
        if (intent?.action == SERVICE_INTERFACE) startForegroundService(Intent(this, Keep::class.java))
        // Android may keep this one after stop(), when the core has already let go of it.
        try { core?.attach(holder) } catch (_: RemoteException) { /* onServiceDisconnected comes */ }
        return START_NOT_STICKY
    }

    /** The user took the VPN away, in the settings or for another app: as Disconnect in the window. */
    override fun onRevoke() {
        val done = object : IReply.Stub() {
            override fun next(message: String) { main.post { stop() } }
            override fun end(error: String) { main.post { stop() } }
        }
        try { core?.call("Disconnect", "{}", done) ?: stop() } catch (_: RemoteException) { stop() }
    }

    private fun stop() {
        synchronized(this) {
            tun?.close()
            tun = null
            vpn = ""
        }
        stopService(Intent(this, Keep::class.java))
        stopSelf()
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        unbind()
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networks)
        super.onDestroy()
    }
}
