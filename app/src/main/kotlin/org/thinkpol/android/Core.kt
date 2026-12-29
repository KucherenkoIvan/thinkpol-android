package org.thinkpol.android

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.RemoteException
import java.io.File
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.concurrent.thread
import org.thinkpol.agent.mobile.Mobile
import org.thinkpol.agent.mobile.Sink
import org.thinkpol.agent.mobile.Stream

/**
 * The agent, in a process of its own that ends with it: whoever is bound then starts another.
 * It keeps a copy of the TUN, so a holder that dies finds the VPN where it was.
 */
class Core : Service(), org.thinkpol.agent.mobile.Holder {
    companion object {
        /** Longer than Android takes to start a killed holder again, the second time in a minute too. */
        private const val HOLDER_WAIT_MS = 60_000L
        /** Longer than a VPN that is made anew is away. */
        private const val IDLE_MS = 10_000L
        private const val REPLY = "reply"

        /** Starts the agent if need be and calls `method`, for the notification and the tile: whoever asks needn't stay. */
        fun asking(context: Context, method: String, to: IReply? = null): Intent =
            Intent(context, Core::class.java).setAction(method).apply { if (to != null) putExtras(Bundle().apply { putBinder(REPLY, to.asBinder()) }) }
    }

    private lateinit var agent: org.thinkpol.agent.mobile.Core
    /** In their order, while the binder's own thread goes on: the agent may have to end something first. */
    private val networks = Executors.newSingleThreadExecutor()
    /** In their order too: the last tap counts. */
    private val asked = Executors.newSingleThreadExecutor()
    private val streams = ConcurrentHashMap<IBinder, Stream>()

    @Suppress("PLATFORM_CLASS_MAPPED_TO_KOTLIN") // for its wait
    private val lock = Object()
    private var holder: IHolder? = null
    private var tun: ParcelFileDescriptor? = null
    private var vpn = ""
    /** Whether the agent wants a VPN; null until it says. */
    private var wanted: Boolean? = null

    private val main = Handler(Looper.getMainLooper())
    private var started = false
    private val idle = Runnable { synchronized(lock) { if (wanted == false) { started = false; stopSelf() } } }

    /** From now, not from an earlier call. */
    private fun endLater() {
        main.removeCallbacks(idle)
        main.postDelayed(idle, IDLE_MS)
    }

    /** While a VPN is wanted this runs unbound: a holder that dies is the only one bound, with the window closed. */
    private fun keep() = synchronized(lock) {
        if (wanted != true) Keep.sayNothing(this)
        wanted = true
        main.removeCallbacks(idle)
        if (!started) startService(Intent(this, Core::class.java))
        started = true
    }

    /** A VPN isn't for an app of its list that is installed after it was made: the next core has one made that is. */
    private val installed = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val isUpdate = intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)
            if (!isUpdate && intent.data?.schemeSpecificPart in synchronized(lock) { apps(vpn) }) Process.killProcess(Process.myPid())
        }
    }

    override fun onCreate() {
        super.onCreate()
        registerReceiver(installed, IntentFilter(Intent.ACTION_PACKAGE_ADDED).apply { addDataScheme("package") })
        // Not filesDir, which others may pass through; and dataDir is behind a symlink.
        val dir = File(dataDir.canonicalFile, "agent")
        dir.mkdir()
        agent = Mobile.newCore(dir.path, BuildConfig.VERSION_NAME, this)
        thread(name = "agent") {
            try { agent.run() } catch (_: Exception) { /* it has logged why */ }
            Process.killProcess(Process.myPid())
        }
    }

    /** There is no VPN, and no window is bound. The process ends as the agent has. */
    override fun onDestroy() {
        unregisterReceiver(installed)
        agent.stop()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val method = intent?.action ?: return START_NOT_STICKY
        synchronized(lock) { started = true }
        main.removeCallbacks(idle)
        asked.execute {
            answer(method, "{}", intent.extras?.getBinder(REPLY)?.let(IReply.Stub::asInterface))
            endLater()
        }
        return START_NOT_STICKY
    }

    private fun answer(method: String, request: String, to: IReply?) {
        val (answer, error) = try { agent.call(method, request) to null } catch (e: Exception) { null to e.message }
        try { if (answer != null) to?.next(answer) else to?.end(error) } catch (_: RemoteException) { }
    }

    override fun setUp(vpn: String): Long {
        val end = System.nanoTime() + HOLDER_WAIT_MS * 1_000_000
        while (true) {
            val h = awaitHolder(end)
            try {
                val made = h.setUp(vpn)
                synchronized(lock) {
                    tun?.close()
                    tun = made.dup()
                    this.vpn = vpn
                }
                return made.detachFd().toLong()
            } catch (_: RemoteException) {
                gone(h)
            }
        }
    }

    private fun awaitHolder(end: Long): IHolder = synchronized(lock) {
        if (holder == null && wanted != true) startForegroundService(Intent(this, Keep::class.java))
        keep()
        while (holder == null) {
            val left = (end - System.nanoTime()) / 1_000_000
            check(left > 0) { "the app's holder didn't start" }
            lock.wait(left)
        }
        holder!!
    }

    override fun takeDown() {
        val (h, wasWanted) = synchronized(lock) {
            val was = wanted == true
            wanted = false
            vpn = ""
            tun?.close()
            tun = null
            holder.also { holder = null } to was
        }
        try { h?.takeDown() } catch (_: RemoteException) { /* and its VPN with it */ }
        endLater()
        // One that is there already may be of a space that the phone has left or switched from.
        if (wasWanted || Keep.saysOff(this)) thread { sayOff() }
    }

    /** The notification that stays after a disconnect, once the agent has said for which space. */
    private fun sayOff() {
        val look = try { Look.of(agent.call("GetStatus", "{}")) } catch (_: Exception) {
            if (Keep.saysOff(this)) return // the agent ends
            Look("", Look.NOT_CONNECTED)
        }
        synchronized(lock) {
            if (wanted != false) return
            if (look == null) Keep.sayNothing(this) else Keep.sayOff(this, look)
        }
    }

    override fun sitesChanged() {
        try { synchronized(lock) { holder }?.sitesChanged() } catch (_: RemoteException) { /* its VPN goes on as it was */ }
    }

    /** Android tells a VPN's app whose a socket is only where the VPN is for that app. */
    override fun covers(protocol: Long, from: ByteArray, fromPort: Long, to: ByteArray, toPort: Long): Boolean {
        fun end(address: ByteArray, port: Long) = InetSocketAddress(InetAddress.getByAddress(address), port.toInt())
        val uid = getSystemService(ConnectivityManager::class.java).getConnectionOwnerUid(protocol.toInt(), end(from, fromPort), end(to, toPort))
        return uid != Process.INVALID_UID
    }

    private fun gone(h: IHolder) = synchronized(lock) { if (holder === h) holder = null }

    private val binder = object : ICore.Stub() {
        override fun call(method: String, request: String, to: IReply) {
            thread { answer(method, request, to) }
        }

        override fun watch(method: String, request: String, to: IReply) {
            val id = to.asBinder()
            try {
                val s = agent.watch(method, request, object : Sink {
                    override fun next(message: String) = try { to.next(message) } catch (_: RemoteException) { unwatch(to) }
                    override fun end(error: String) {
                        streams.remove(id)
                        try { to.end(error) } catch (_: RemoteException) { }
                    }
                })
                streams[id] = s
                id.linkToDeath({ unwatch(to) }, 0)
            } catch (_: RemoteException) {
                unwatch(to)
            } catch (e: Exception) {
                to.end(e.message)
            }
        }

        override fun unwatch(to: IReply) { streams.remove(to.asBinder())?.stop() }

        override fun vpn() = synchronized(lock) { vpn }
        override fun tun() = synchronized(lock) { tun?.dup() }

        override fun attach(h: IHolder) {
            val unwanted = synchronized(lock) {
                if (wanted != false) holder = h
                lock.notifyAll()
                wanted == false
            }
            if (unwanted) h.takeDown() else h.asBinder().linkToDeath({ gone(h) }, 0)
        }

        override fun network(name: String, address: String, gateway: String, resolvers: String) =
            networks.execute { agent.setNetwork(name, address, gateway, resolvers) }

        override fun rest(resting: Boolean, may: IReply) {
            thread {
                agent.rest(resting)
                try { may.end("") } catch (_: RemoteException) { }
            }
        }
    }

    override fun onBind(intent: Intent) = binder
}
