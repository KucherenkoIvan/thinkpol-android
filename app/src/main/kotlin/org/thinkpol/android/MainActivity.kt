package org.thinkpol.android

import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import com.facebook.react.ReactActivity
import com.facebook.react.defaults.DefaultReactActivityDelegate
import kotlin.system.exitProcess

/** The window: closed, it takes its process with it, and the VPN doesn't notice. */
class MainActivity : ReactActivity() {
    override fun getMainComponentName() = "thinkpol"

    override fun createReactActivityDelegate() = DefaultReactActivityDelegate(this, mainComponentName)

    override fun onCreate(state: Bundle?) {
        super.onCreate(null)
        findViewById<View>(android.R.id.content).setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
    }

    /** Android would keep the first activity, and React Native in memory with it. */
    override fun invokeDefaultOnBackPressed() = finishAndRemoveTask()

    override fun onDestroy() {
        super.onDestroy()
        if (isFinishing) exitProcess(0)
    }
}
