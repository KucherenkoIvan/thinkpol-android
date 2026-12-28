package org.thinkpol.android

import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import com.facebook.drawee.backends.pipeline.Fresco
import com.facebook.imagepipeline.cache.MemoryCacheParams
import com.facebook.imagepipeline.core.ImagePipelineConfig
import com.facebook.react.ReactActivity
import com.facebook.react.defaults.DefaultReactActivityDelegate
import kotlin.system.exitProcess

/** The window: closed, it takes its process with it, and the VPN doesn't notice. */
class MainActivity : ReactActivity() {
    private companion object {
        var newest: MainActivity? = null
        const val ICONS_KEPT = 8 shl 20
    }

    override fun getMainComponentName() = "thinkpol"

    override fun createReactActivityDelegate() = DefaultReactActivityDelegate(this, mainComponentName)

    override fun onCreate(state: Bundle?) {
        newest = this
        // Opened again, by Android or from the recents, it gets the intent of the first time, whose link had its turn.
        if (state != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) intent.data = null
        // React Native does this on a thread of its own, now and then only after the first icon: a crash.
        if (!Fresco.hasBeenInitialized()) {
            Fresco.initialize(this, ImagePipelineConfig.newBuilder(this).apply {
                experiment().setBinaryXmlEnabled(true)
                // The apps' icons, some hundred of them: by itself it would keep a quarter of the heap.
                setBitmapMemoryCacheParamsSupplier { MemoryCacheParams(ICONS_KEPT, Int.MAX_VALUE, ICONS_KEPT, Int.MAX_VALUE, Int.MAX_VALUE) }
            }.build())
        }
        super.onCreate(null)
        findViewById<View>(android.R.id.content).setOnApplyWindowInsetsListener { v, insets ->
            val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsets.CONSUMED
        }
    }

    /** Light or dark: React Native draws itself again and leaves out what is behind the system's bars. */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        window.setBackgroundDrawableResource(R.color.window)
        val light = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(if (newConfig.isNightModeActive) 0 else light, light)
    }

    /** Android would keep the first activity, and React Native in memory with it. */
    override fun invokeDefaultOnBackPressed() = finishAndRemoveTask()

    override fun onDestroy() {
        super.onDestroy()
        // Opened again at once, a new one may be there already.
        if (isFinishing && newest === this) exitProcess(0)
    }
}
