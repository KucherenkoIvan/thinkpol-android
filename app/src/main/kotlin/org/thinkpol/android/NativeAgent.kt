package org.thinkpol.android

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import android.os.RemoteException
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import java.util.concurrent.atomic.AtomicInteger
import org.json.JSONObject
import org.thinkpol.window.NativeAgentSpec
import org.thinkpol.window.NativePhoneSpec

/** The app's native modules, each by its name. */
class Modules : BaseReactPackage() {
    private val all = mapOf<String, (ReactApplicationContext) -> NativeModule>(NativeAgentSpec.NAME to ::NativeAgent, NativePhoneSpec.NAME to ::Phone)

    override fun getModule(name: String, reactContext: ReactApplicationContext) = all[name]?.invoke(reactContext)

    override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
        all.keys.associateWith { ReactModuleInfo(it, it, false, false, false, true) }
    }
}

/** The window's way to the core. What it asks before the core is there waits for it. */
class NativeAgent(context: ReactApplicationContext) : NativeAgentSpec(context) {
    private companion object { const val NOT_RUNNING = "not_running" }

    private val ids = AtomicInteger()
    private var core: ICore? = null
    /** What was asked and isn't over, and those of them that wait for the core. */
    private val open = LinkedHashMap<String, Reply>()
    private val waiting = ArrayList<Pair<String, (ICore, IReply) -> Unit>>()

    private inner class Reply(val id: String, val onNext: (String) -> Unit, val onEnd: (String) -> Unit) : IReply.Stub() {
        override fun next(message: String) { if (synchronized(open) { id in open }) onNext(message) }
        override fun end(error: String) { if (synchronized(open) { open.remove(id) } != null) onEnd(error) }
    }

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {
            val c = ICore.Stub.asInterface(service)
            val asked = synchronized(open) {
                core = c
                waiting.toList().also { waiting.clear() }
            }
            for ((id, ask) in asked) send(c, id, ask)
        }

        override fun onServiceDisconnected(name: ComponentName) {
            val cut = synchronized(open) {
                core = null
                open.values.toList()
            }
            for (r in cut) r.end(JSONObject().put("code", NOT_RUNNING).put("message", "the agent ended").toString())
        }
    }

    init { context.bindService(Intent(context, Core::class.java), connection, Context.BIND_AUTO_CREATE) }

    override fun invalidate() {
        reactApplicationContext.unbindService(connection)
        super.invalidate()
    }

    private fun ask(reply: Reply, what: (ICore, IReply) -> Unit) {
        val c = synchronized(open) {
            open[reply.id] = reply
            core.also { if (it == null) waiting += reply.id to what }
        }
        if (c != null) send(c, reply.id, what)
    }

    private fun send(c: ICore, id: String, what: (ICore, IReply) -> Unit) {
        val reply = synchronized(open) { open[id] } ?: return
        try { what(c, reply) } catch (_: RemoteException) { /* onServiceDisconnected ends it */ }
    }

    override fun call(method: String, request: String, promise: Promise) {
        lateinit var reply: Reply
        reply = Reply(ids.incrementAndGet().toString(), {
            synchronized(open) { open.remove(reply.id) }
            promise.resolve(it)
        }, {
            val e = JSONObject(it)
            val details = Arguments.createMap()
            e.optJSONObject("details")?.let { d -> for (k in d.keys()) details.putString(k, d.getString(k)) }
            promise.reject(e.getString("code"), e.getString("message"), details)
        })
        ask(reply) { c, to -> c.call(method, request, to) }
    }

    override fun watch(method: String, request: String, promise: Promise) {
        val id = ids.incrementAndGet().toString()
        fun event(key: String, value: String) = emitOnMessage(Arguments.createMap().apply { putString("id", id); putString(key, value) })
        promise.resolve(id)
        ask(Reply(id, { event("message", it) }, { event("error", if (it.isEmpty()) "" else JSONObject(it).getString("code")) })) { c, to ->
            c.watch(method, request, to)
        }
    }

    override fun unwatch(id: String) {
        val (c, reply) = synchronized(open) { core to open.remove(id) }
        try { if (reply != null) c?.unwatch(reply) } catch (_: RemoteException) { }
    }
}
