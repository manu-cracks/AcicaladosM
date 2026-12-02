package com.acicalados.yapelistener.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import com.acicalados.yapelistener.MainActivity
import com.acicalados.yapelistener.R
import com.acicalados.yapelistener.data.YapeLogItem
import com.acicalados.yapelistener.data.YapePrefs
import com.acicalados.yapelistener.network.SendOutcome
import com.acicalados.yapelistener.network.YapeApiClient
import com.acicalados.yapelistener.parser.YapeNotificationParser
import org.json.JSONObject
import java.util.concurrent.Executors

class YapeNotificationListenerService : NotificationListenerService() {

    private val executor = Executors.newSingleThreadExecutor()

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
        refreshStatusNotification(this)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        refreshStatusNotification(this)
        executor.execute {
            if (YapePrefs.isListeningEnabled(this)) {
                YapeApiClient.flushPendingQueue(this)
                sendBroadcast(Intent(ACTION_YAPE_UPDATED).setPackage(packageName))
            }
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            runCatching {
                requestRebind(ComponentName(this, YapeNotificationListenerService::class.java))
            }
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!YapePrefs.isListeningEnabled(this)) return
        if (sbn.packageName != YapeNotificationParser.YAPE_PACKAGE) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()

        val parsed = YapeNotificationParser.parse(
            packageName = sbn.packageName,
            title = title,
            text = text,
            bigText = bigText,
            postTimeMillis = sbn.postTime,
            notificationKey = sbn.key
        ) ?: return

        if (!YapePrefs.markDedupeSeenIfNew(this, parsed.dedupeKey)) {
            return
        }

        val celularReceptor = YapePrefs.getCelularReceptor(this)
        val payload = JSONObject().apply {
            put("fecha_hora", parsed.fechaHoraIso)
            put("pagador", parsed.pagador)
            put("monto", parsed.monto)
            put("codigo_seguridad", parsed.codigoSeguridad)
            put("celular_receptor", celularReceptor)
            put("dedupe_key", parsed.dedupeKey)
            put("mensaje_original", parsed.mensajeOriginal)
        }

        executor.execute {
            val url = YapePrefs.getIngestUrl(this)
            val apiKey = YapePrefs.getApiKey(this)
            when (val outcome = YapeApiClient.sendYapeo(url, apiKey, payload)) {
                is SendOutcome.Success -> {
                    YapePrefs.upsertHistory(
                        this,
                        YapeLogItem(
                            id = parsed.dedupeKey,
                            pagador = parsed.pagador,
                            monto = parsed.monto,
                            codigoSeguridad = parsed.codigoSeguridad,
                            celularReceptor = celularReceptor,
                            fechaHoraIso = parsed.fechaHoraIso,
                            status = "enviado"
                        )
                    )
                    YapeApiClient.flushPendingQueue(this)
                }
                is SendOutcome.RetryableError -> {
                    YapePrefs.enqueuePending(this, payload)
                    YapePrefs.upsertHistory(
                        this,
                        YapeLogItem(
                            id = parsed.dedupeKey,
                            pagador = parsed.pagador,
                            monto = parsed.monto,
                            codigoSeguridad = parsed.codigoSeguridad,
                            celularReceptor = celularReceptor,
                            fechaHoraIso = parsed.fechaHoraIso,
                            status = "pendiente",
                            errorMsg = outcome.message
                        )
                    )
                }
                is SendOutcome.PermanentError -> {
                    YapePrefs.upsertHistory(
                        this,
                        YapeLogItem(
                            id = parsed.dedupeKey,
                            pagador = parsed.pagador,
                            monto = parsed.monto,
                            codigoSeguridad = parsed.codigoSeguridad,
                            celularReceptor = celularReceptor,
                            fechaHoraIso = parsed.fechaHoraIso,
                            status = "error",
                            errorMsg = outcome.message
                        )
                    )
                }
            }
            sendBroadcast(Intent(ACTION_YAPE_UPDATED).setPackage(packageName))
        }
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun ensureChannel() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notification_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.notification_channel_desc)
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    companion object {
        const val ACTION_YAPE_UPDATED = "com.acicalados.yapelistener.ACTION_YAPE_UPDATED"
        private const val CHANNEL_ID = "acicalados_yape_listener_status"
        private const val STATUS_NOTIFICATION_ID = 1001

        fun refreshStatusNotification(context: Context) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (!YapePrefs.isListeningEnabled(context)) {
                manager.cancel(STATUS_NOTIFICATION_ID)
                return
            }

            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = context.getString(R.string.notification_channel_desc)
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)

            val openIntent = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Acicalados · Escucha Yape Activa")
                .setContentText("Receptor ${YapePrefs.getCelularReceptor(context)} reportando yapeos en tiempo real")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openIntent)
                .build()

            runCatching {
                manager.notify(STATUS_NOTIFICATION_ID, notification)
            }
        }
    }
}
