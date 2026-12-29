package org.thinkpol.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon

/**
 * Keeps the holder's process: the notification that Android asks for, and a service that it
 * starts again if it kills the process, which it doesn't do for a VpnService itself.
 */
class Keep : Service() {
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(ON, notification(this, Vpn.shown ?: Status.STARTING, true), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        startService(Intent(this, Vpn::class.java))
        return START_STICKY
    }

    companion object {
        /** The service's own, which goes with it. */
        private const val ON = 1
        /** The one that stays after a disconnect. No process is there for it. */
        private const val OFF = 2

        fun say(context: Context, status: Status) = manager(context).notify(ON, notification(context, status, true))
        fun sayOff(context: Context, status: Status) = manager(context).notify(OFF, notification(context, status, false))
        fun sayNothing(context: Context) = manager(context).cancel(OFF)
        fun saysOff(context: Context) = manager(context).activeNotifications.any { it.id == OFF }

        private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

        private fun notification(context: Context, status: Status, isOn: Boolean): Notification {
            manager(context).createNotificationChannel(NotificationChannel("vpn", context.getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
            val window = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val method = if (isOn) "Disconnect" else "Connect"
            val isAllowed = isOn || isVpnAllowed(context)
            val button = if (isAllowed) PendingIntent.getService(context, 0, Core.asking(context, method), PendingIntent.FLAG_IMMUTABLE) else window
            return Notification.Builder(context, "vpn")
                .setSmallIcon(R.drawable.vpn).setContentTitle(status.space.ifEmpty { context.getString(R.string.app_name) })
                .setContentText(if (isAllowed) status.says else "VPN not allowed")
                .setOngoing(isOn).setShowWhen(false).setContentIntent(window)
                .addAction(Notification.Action.Builder(Icon.createWithResource(context, R.drawable.vpn), method, button).setAuthenticationRequired(isOn).build())
                .build()
        }
    }
}

/**
 * After the phone has started, and after an update, which ends the app's processes and the VPN
 * with them. The agent then decides whether it connects, and lets the holder go if not.
 */
class Began : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)) return
        Keep.sayNothing(context)
        context.startForegroundService(Intent(context, Keep::class.java))
    }
}
