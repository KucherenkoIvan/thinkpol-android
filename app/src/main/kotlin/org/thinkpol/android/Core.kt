package org.thinkpol.android

import android.app.Service
import android.content.Intent
import android.os.IBinder
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.RemoteException
import android.util.Log
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread
import org.thinkpol.agent.mobile.Mobile
import org.thinkpol.agent.mobile.Sink
import org.thinkpol.agent.mobile.Stream

/**
 * The agent, in a process of its own that ends with it: whoever is bound then starts another.
 * It keeps a copy of the TUN, so a holder that dies finds the VPN where it was.
 */
class Core : Service(), org.thinkpol.agent.mobile.Holder {
    private companion object {
        /** Longer than Android takes to start a killed holder again, the second time in a minute too. */
        const val HOLDER_WAIT_MS = 60_000L
    }

    private lateinit var agent: org.thinkpol.agent.mobile.Core
    private val streams = ConcurrentHashMap<IBinder, Stream>()

    @Suppress("PLATFORM_CLASS_MAPPED_TO_KOTLIN") // for its wait
    private val lock = Object()
    private var holder: IHolder? = null
    private var tun: ParcelFileDescriptor? = null
    private var vpn = ""
    /** Whether the agent wants a VPN; null until it says. */
    private var wanted: Boolean? = null

    override fun onCreate() {
        super.onCreate()
        // Not filesDir, which others may pass through; and dataDir is behind a symlink.
        val dir = File(dataDir.canonicalFile, "agent")
        dir.mkdir()
        agent = Mobile.newCore(dir.path, BuildConfig.VERSION_NAME, this)
        thread(name = "agent") {
            try { agent.run() } catch (e: Exception) { Log.e("agent", "the core ends: ${e.message}") }
            Process.killProcess(Process.myPid())
        }
    }

    /** Nobody is bound: there is no VPN, and no window. The process ends as the agent has. */
    override fun onDestroy() = agent.stop()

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
        wanted = true
        while (holder == null) {
            val left = (end - System.nanoTime()) / 1_000_000
            check(left > 0) { "the app's holder didn't start" }
            lock.wait(left)
        }
        holder!!
    }

    override fun takeDown() {
        val h = synchronized(lock) {
            wanted = false
            vpn = ""
            tun?.close()
            tun = null
            holder.also { holder = null }
        }
        try { h?.takeDown() } catch (_: RemoteException) { /* and its VPN with it */ }
    }

    private fun gone(h: IHolder) = synchronized(lock) { if (holder === h) holder = null }

    private val binder = object : ICore.Stub() {
        override fun call(method: String, request: String, to: IReply) {
            thread {
                val (answer, error) = try { agent.call(method, request) to null } catch (e: Exception) { null to e.message }
                try { if (answer != null) to.next(answer) else to.end(error) } catch (_: RemoteException) { }
            }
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

        override fun network(address: String, gateway: String, resolvers: String) = agent.setNetwork(address, gateway, resolvers)
    }

    override fun onBind(intent: Intent) = binder
}
