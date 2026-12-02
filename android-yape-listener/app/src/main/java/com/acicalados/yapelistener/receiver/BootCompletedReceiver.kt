package com.acicalados.yapelistener.receiver

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.notification.NotificationListenerService
import com.acicalados.yapelistener.data.YapePrefs
import com.acicalados.yapelistener.network.YapeApiClient
import com.acicalados.yapelistener.service.YapeNotificationListenerService
import java.util.concurrent.Executors

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            YapeNotificationListenerService.refreshStatusNotification(context)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                runCatching {
                    NotificationListenerService.requestRebind(
                        ComponentName(context, YapeNotificationListenerService::class.java)
                    )
                }
            }

            if (YapePrefs.isListeningEnabled(context)) {
                val pendingResult = goAsync()
                Executors.newSingleThreadExecutor().execute {
                    try {
                        YapeApiClient.flushPendingQueue(context)
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
        }
    }
}
