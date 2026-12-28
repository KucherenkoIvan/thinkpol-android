package org.thinkpol.android

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class App : Application(), ReactApplication {
    override val reactHost: ReactHost by lazy {
        getDefaultReactHost(context = applicationContext, packageList = PackageList(this).packages.apply { add(Modules()) })
    }

    override fun onCreate() {
        super.onCreate()
        // Of the app's three processes only the window has a use for it.
        if (getProcessName() == packageName) loadReactNative(this)
    }
}
