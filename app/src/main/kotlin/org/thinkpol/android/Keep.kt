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

/**
 * Keeps the holder's process: the notification that Android asks for, and a service that it
 * starts again if it kills the process, which it doesn't do for a VpnService itself.
 */
class Keep : Service() {
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
        startForeground(ID, notification(this, R.string.running), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        startService(Intent(this, Vpn::class.java))
        return START_STICKY
    }

    companion object {
        private const val CHANNEL = "vpn"
        private const val ID = 1

        fun say(context: Context, text: Int) =
            context.getSystemService(NotificationManager::class.java).notify(ID, notification(context, text))

        private fun notification(context: Context, text: Int) = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.vpn).setContentTitle(context.getString(text)).setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
    }
}

/**
 * After the phone has started, and after an update, which ends the app's processes and the VPN
 * with them. The agent then decides whether it connects, and lets the holder go if not.
 */
class Began : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED))
            context.startForegroundService(Intent(context, Keep::class.java))
    }
}
