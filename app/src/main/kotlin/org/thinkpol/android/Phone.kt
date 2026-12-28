package org.thinkpol.android

import android.app.Activity
import android.content.Intent
import android.net.VpnService
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import org.thinkpol.window.NativePhoneSpec

/** What the window asks Android itself. */
class Phone(context: ReactApplicationContext) : NativePhoneSpec(context), ActivityEventListener {
    private companion object {
        const val VPN = 1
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

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != VPN) return
        asked?.resolve(resultCode == Activity.RESULT_OK)
        asked = null
    }

    override fun onNewIntent(intent: Intent) {}
}
