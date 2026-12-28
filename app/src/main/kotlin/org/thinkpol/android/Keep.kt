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
import android.net.VpnService

/**
 * Keeps the holder's process: the notification that Android asks for, and a service that it
 * starts again if it kills the process, which it doesn't do for a VpnService itself.
 */
class Keep : Service() {
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
        val window = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        startForeground(1, Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.vpn).setContentTitle(getString(R.string.running))
            .setContentIntent(window).setOngoing(true).build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        startService(Intent(this, Vpn::class.java))
        return START_STICKY
    }

    private companion object { const val CHANNEL = "vpn" }
}

/**
 * After the phone has started, and after an update, which ends the app's processes and the VPN
 * with them. The agent then decides whether it connects, and lets the holder go if not.
 */
class Began : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action in setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED) && VpnService.prepare(context) == null)
            context.startForegroundService(Intent(context, Keep::class.java))
    }
}
