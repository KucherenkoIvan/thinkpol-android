package org.thinkpol.android

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.VpnService
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.Arguments
import kotlin.concurrent.thread
import org.thinkpol.window.NativePhoneSpec

/** What the window asks Android itself. */
class Phone(context: ReactApplicationContext) : NativePhoneSpec(context), ActivityEventListener {
    private companion object {
        const val VPN = 1
        const val ASKED = "asked for the local network"
    }

    private var asked: Promise? = null

    init { context.addActivityEventListener(this) }

    override fun invalidate() {
        reactApplicationContext.removeActivityEventListener(this)
        super.invalidate()
    }

    override fun askForVpn(promise: Promise) = reactApplicationContext.runOnUiQueueThread {
        val question = VpnService.prepare(reactApplicationContext)
        val activity = reactApplicationContext.currentActivity
        if (question == null || activity == null) return@runOnUiQueueThread promise.resolve(question == null)
        asked?.resolve(false)
        asked = promise
        activity.startActivityForResult(question, VPN)
    }

    override fun takeFirstAskForLocalNetwork(promise: Promise) {
        val kept = reactApplicationContext.getSharedPreferences("window", Context.MODE_PRIVATE)
        promise.resolve(!kept.contains(ASKED))
        kept.edit().putBoolean(ASKED, true).apply()
    }

    override fun wasLocalNetworkRefusedOnce(promise: Promise) =
        promise.resolve(reactApplicationContext.currentActivity?.shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_LOCAL_NETWORK) == true)

    /** Those of the system that the member can't open are there without a name. */
    override fun installedApps(promise: Promise) {
        thread {
            val phone = reactApplicationContext.packageManager
            val opened = phone.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.activityInfo.packageName }.toSet()
            val all = Arguments.createArray()
            for (app in phone.getInstalledApplications(0)) if (app.packageName != reactApplicationContext.packageName) all.pushMap(Arguments.createMap().apply {
                putString("app", app.packageName)
                putString("name", if (app.packageName in opened) app.loadLabel(phone).toString() else "")
            })
            promise.resolve(all)
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != VPN) return
        asked?.resolve(resultCode == Activity.RESULT_OK)
        asked = null
    }

    override fun onNewIntent(intent: Intent) {}
}
