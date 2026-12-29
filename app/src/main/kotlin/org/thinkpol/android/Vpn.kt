package org.thinkpol.android

import android.app.AppOpsManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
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
import android.os.PowerManager
import android.os.Process
import android.os.RemoteException
import android.os.SystemClock
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import org.json.JSONArray
import org.json.JSONObject

/**
 * The holder: Android's VPN, in a process that has nothing else in it to fail. While the core
 * is away the TUN stays open, so traffic waits for the next one and doesn't go around.
 */
class Vpn : VpnService() {
    companion object {
        /** What the notification and the tile say, null while no VPN is asked for. */
        @Volatile var shown: Look? = null
            private set

        /** The window has come into sight, or is out of it. */
        const val WINDOW = "org.thinkpol.android.WINDOW"

        /** Google's push keeps one connection open for the whole phone, and drops it with every VPN. */
        private const val GOOGLE_PUSH = "com.google.android.gms"
        /**
         * Downloads for the other apps, each over the network of the one that asked. So it is in
         * every VPN for some apps, also where none of them is on the phone: Android takes no app
         * at all for every one.
         */
        private const val DOWNLOADS = "com.android.providers.downloads"
        private const val SHORT_LIFE_MS = 5_000L
        private const val LONGEST_WAIT_MS = 30_000L
        /** Android doesn't say when a process it was only just starting has died, nor start it again. */
        private const val LATEST_START_MS = 15_000L
        /** In case the core dies meanwhile: it has a minute at most. */
        private const val AWAKE_MS = 65_000L
        /** A VPN just made has this long until a missing answer counts, as in window/src/model.ts. */
        private const val FIRST_ANSWER_MS = 10_000L
        private const val FOLLOW_AGAIN_MS = 1_000L
    }

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var core: ICore? = null
    private var tun: ParcelFileDescriptor? = null
    private var vpn = ""
    /** Whom Android made it for: not one of its apps that is installed later. */
    private var made: Map<String, Int>? = null
    /** When it was last made, or began to be. */
    private var newSince = 0L
    private var follows: IReply? = null
    /** Tells a core of the phone's network, once Android has said it. */
    private var network: ((ICore) -> Unit)? = null
    /** Whether Android was told that the VPN has no network under it: metered then, and no Wi-Fi. */
    private var withoutNetwork = false
    /** The same, when the window last came or went: another app was in sight then. */
    private var withoutNetworkBefore = false
    private var bound = false
    private var boundAt = 0L
    private var wait = 0L

    private val holder = object : IHolder.Stub() {
        override fun setUp(vpn: String): ParcelFileDescriptor = synchronized(this@Vpn) {
            val isForAll = covered(vpn).orEmpty().all { (app, uid) -> made?.get(app) == uid }
            if (tun == null || vpn != this@Vpn.vpn || !isForAll) establish(vpn)
            tun!!.dup()
        }

        /** Done when it returns: the core may ask for the next VPN right after. */
        override fun takeDown() = stop()

        /**
         * Android has no call for this. But where a VPN has a network under it no more, or has
         * one again, Chrome drops its names and its connections by TCP. It looks only while it
         * is visible, so it has to find another state than it left, however many changes there
         * were in the window meanwhile. Not with the screen off: nobody would end it till morning.
         */
        override fun sitesChanged(): Unit = synchronized(this@Vpn) {
            if (tun == null || !isUsed()) return
            tell(withoutNetworkBefore)
            tell(!withoutNetworkBefore)
        }
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {
            val c = ICore.Stub.asInterface(service)
            core = c
            main.removeCallbacks(late)
            try {
                synchronized(this@Vpn) {
                    // The VPN there was before this process: another one in its place would
                    // let some traffic out.
                    if (tun == null) c.tun()?.let { tun = it; vpn = c.vpn(); made = covered(vpn) }
                    asUsual()
                }
                // First: a call that the core still answers may be waiting for a holder.
                c.attach(holder)
                network?.invoke(c)
                if (!isUsed()) rest(true)
                follow(isUsed())
            } catch (_: RemoteException) { /* onServiceDisconnected comes */ }
        }

        override fun onServiceDisconnected(name: ComponentName) = again()
        override fun onBindingDied(name: ComponentName) = again()
    }

    private val late = Runnable { again() }

    /** Starts another core at once, unlike Android itself, but not one that ends at once over and over. */
    private fun again() {
        core = null
        main.removeCallbacks(late)
        unbind()
        wait = if (SystemClock.elapsedRealtime() - boundAt > SHORT_LIFE_MS) 0 else (wait * 2).coerceIn(200, LONGEST_WAIT_MS)
        if (wait > 0) shown?.let { show(it.copy(says = "Not running")) }
        main.postDelayed(::bind, wait)
    }

    private fun bind() {
        if (bound) return
        boundAt = SystemClock.elapsedRealtime()
        main.postDelayed(late, LATEST_START_MS)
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
        val covered = covered(json)
        if (covered == null) uids(setOf(packageName, GOOGLE_PUSH)).keys.forEach(b::addDisallowedApplication)
        else covered.keys.forEach(b::addAllowedApplication)
        // After a start of the phone it's allowed only once asked. Another app's VPN ends by
        // this, so not before the agent wants one.
        val opened = if (tun == null && prepare(this) != null) null else b.establish()
        if (opened == null) {
            main.post { stop() }
            throw IllegalStateException("Android gives this app no VPN")
        }
        tun?.close()
        tun = opened
        vpn = json
        made = covered
        newSince = SystemClock.elapsedRealtime()
        asUsual() // Android may have changed the last one, and what it was told of that stays
    }

    private fun tell(withoutNetwork: Boolean) {
        setUnderlyingNetworks(if (withoutNetwork) emptyArray() else null) // null: the phone's own, whichever that is
        this.withoutNetwork = withoutNetwork
    }

    private fun asUsual() {
        tell(false)
        withoutNetworkBefore = false
    }

    /** The apps on this phone that the VPN is for, null for every app. This one and Google's push stay outside. */
    private fun covered(vpn: String): Map<String, Int>? {
        val listed = apps(vpn)
        return if (listed.isEmpty()) null else uids(listed - packageName - GOOGLE_PUSH + DOWNLOADS)
    }

    private fun uids(apps: Set<String>) = apps.mapNotNull {
        try { it to packageManager.getPackageUid(it, 0) } catch (_: PackageManager.NameNotFoundException) { null }
    }.toMap()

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
            tell(n.toString(), if (own == null) "" else "${own.address.hostAddress}/${own.prefixLength}", gateway?.hostAddress ?: "",
                p.dnsServers.joinToString(" ") { if (it is Inet6Address && it.scopeId != 0) it.hostAddress!!.substringBefore('%') + "%${it.scopeId}" else it.hostAddress!! })
        }

        override fun onLost(n: Network) = tell("", "", "", "")

        private fun tell(name: String, address: String, gateway: String, resolvers: String) {
            val now = { c: ICore -> c.network(name, address, gateway, resolvers) }
            network = now
            try { core?.let(now) } catch (_: RemoteException) { }
        }
    }

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == WINDOW) return synchronized(this@Vpn) { withoutNetworkBefore = withoutNetwork }
            val isOff = intent.action == Intent.ACTION_SCREEN_OFF
            if (isOff) synchronized(this@Vpn) { asUsual() }
            rest(isOff)
            follow(!isOff)
        }
    }

    private fun isUsed() = getSystemService(PowerManager::class.java).isInteractive

    /** Follows the agent's status while a VPN is asked for, and only with the screen on: nobody looks otherwise, and the phone may sleep. */
    private fun follow(on: Boolean): Unit = synchronized(this) {
        try { follows?.let { core?.unwatch(it) } } catch (_: RemoteException) { }
        follows = null
        val c = core
        if (!on || c == null || shown == null) return
        val to = object : IReply.Stub() {
            override fun next(message: String) = synchronized(this@Vpn) {
                val isNew = SystemClock.elapsedRealtime() - newSince < FIRST_ANSWER_MS
                if (follows === this) Look.of(message, isNew)?.let(::show)
            }
            /** The agent goes on in another space, say. */
            override fun end(error: String) { main.postDelayed({ if (follows === this) follow(true) }, FOLLOW_AGAIN_MS) }
        }
        follows = to
        try { c.watch("WatchStatus", "{}", to) } catch (_: RemoteException) { }
    }

    private fun begin() {
        newSince = SystemClock.elapsedRealtime()
        shown = Look.STARTING
        Tile.changed()
    }

    private fun show(look: Look) {
        if (look == shown) return
        shown = look
        Keep.say(this, look)
        Tile.changed()
    }

    /** Keeps the phone awake until its links are suspended: one that it falls asleep with is lost to it. */
    private val awake by lazy {
        getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "thinkpol:rest").apply { setReferenceCounted(false) }
    }
    private var rests: IBinder? = null

    private fun rest(resting: Boolean) {
        val may = object : IReply.Stub() {
            override fun next(message: String) {}
            override fun end(error: String) { main.post { if (rests === this) awake.release() } }
        }
        rests = may
        if (resting) awake.acquire(AWAKE_MS) else awake.release()
        try { core?.rest(resting, may) } catch (_: RemoteException) { }
    }

    override fun onCreate() {
        super.onCreate()
        begin()
        getSystemService(ConnectivityManager::class.java).registerBestMatchingNetworkCallback(
            NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), networks, main)
        registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_SCREEN_ON); addAction(WINDOW) }, RECEIVER_NOT_EXPORTED)
        bind()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Always-on VPN starts this one alone.
        if (intent?.action == SERVICE_INTERFACE) startForegroundService(Intent(this, Keep::class.java))
        // Android may keep this one after stop(), when the core has already let go of it.
        if (shown == null) begin()
        // A core that wants no VPN stops this one again.
        try { core?.attach(holder) } catch (_: RemoteException) { /* onServiceDisconnected comes */ }
        follow(isUsed())
        return START_NOT_STICKY
    }

    /** The user took the VPN away, in the settings or for another app: as Disconnect in the window. */
    override fun onRevoke() {
        val done = object : IReply.Stub() {
            override fun next(message: String) { main.post { stop() } }
            override fun end(error: String) { main.post(::ended) }
        }
        try { core?.call("Disconnect", "{}", done) ?: ended() } catch (_: RemoteException) { ended() }
    }

    /** Without the agent, which says so itself otherwise. */
    private fun ended() {
        val space = shown?.space
        stop()
        if (space != null) Keep.sayOff(this, Look(space, Look.NOT_CONNECTED))
    }

    private fun stop() {
        synchronized(this) {
            tun?.close()
            tun = null
            vpn = ""
            follow(false)
            shown = null
        }
        Tile.changed()
        stopService(Intent(this, Keep::class.java))
        stopSelf()
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        follow(false)
        unbind()
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networks)
        unregisterReceiver(screen)
        awake.release()
        super.onDestroy()
    }
}

/** Whether Android would let the app be the VPN. VpnService.prepare() would end another app's by asking. */
fun isVpnAllowed(context: Context) = context.getSystemService(AppOpsManager::class.java)
    .checkOpNoThrow("android:activate_vpn", Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED

/** The apps in a description of a VPN. */
fun apps(vpn: String): Set<String> {
    val all = if (vpn.isEmpty()) null else JSONObject(vpn).optJSONArray("apps")
    return (0 until (all?.length() ?: 0)).map { all!!.getString(it) }.toSet()
}
