package com.acicalados.yapelistener

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.acicalados.yapelistener.data.YapePrefs
import com.acicalados.yapelistener.network.YapeApiClient
import com.acicalados.yapelistener.service.YapeNotificationListenerService
import com.google.android.material.button.MaterialButton
import com.google.android.material.switchmaterial.SwitchMaterial
import com.google.android.material.textfield.TextInputEditText
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private val executor = Executors.newSingleThreadExecutor()

    private lateinit var switchListening: SwitchMaterial
    private lateinit var tvStatusBadge: TextView
    private lateinit var tvStatusSubtitle: TextView
    private lateinit var cardPermissionWarning: View
    private lateinit var btnGrantNotificationPermission: MaterialButton
    private lateinit var btnBatteryOptimization: MaterialButton
    private lateinit var etCelularReceptor: TextInputEditText
    private lateinit var tvToggleAdvanced: TextView
    private lateinit var layoutAdvanced: LinearLayout
    private lateinit var etIngestUrl: TextInputEditText
    private lateinit var etApiKey: TextInputEditText
    private lateinit var btnSaveConfig: MaterialButton
    private lateinit var btnTestConnection: MaterialButton
    private lateinit var tvConnectionStatus: TextView
    private lateinit var tvPendingCount: TextView
    private lateinit var btnSyncPending: MaterialButton
    private lateinit var layoutHistoryContainer: LinearLayout
    private lateinit var tvEmptyHistory: TextView

    private val yapeUpdateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            runOnUiThread {
                renderHistoryAndPending()
            }
        }
    }

    private val requestNotifPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        YapeNotificationListenerService.refreshStatusNotification(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        bindViews()
        loadInitialConfig()
        setupListeners()
        requestPostNotificationsIfNeeded()
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionAndToggleUI()
        renderHistoryAndPending()
        YapeNotificationListenerService.refreshStatusNotification(this)

        val filter = IntentFilter(YapeNotificationListenerService.ACTION_YAPE_UPDATED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(yapeUpdateReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(yapeUpdateReceiver, filter)
        }
    }

    override fun onPause() {
        super.onPause()
        runCatching { unregisterReceiver(yapeUpdateReceiver) }
    }

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    private fun bindViews() {
        switchListening = findViewById(R.id.switchListening)
        tvStatusBadge = findViewById(R.id.tvStatusBadge)
        tvStatusSubtitle = findViewById(R.id.tvStatusSubtitle)
        cardPermissionWarning = findViewById(R.id.cardPermissionWarning)
        btnGrantNotificationPermission = findViewById(R.id.btnGrantNotificationPermission)
        btnBatteryOptimization = findViewById(R.id.btnBatteryOptimization)
        etCelularReceptor = findViewById(R.id.etCelularReceptor)
        tvToggleAdvanced = findViewById(R.id.tvToggleAdvanced)
        layoutAdvanced = findViewById(R.id.layoutAdvanced)
        etIngestUrl = findViewById(R.id.etIngestUrl)
        etApiKey = findViewById(R.id.etApiKey)
        btnSaveConfig = findViewById(R.id.btnSaveConfig)
        btnTestConnection = findViewById(R.id.btnTestConnection)
        tvConnectionStatus = findViewById(R.id.tvConnectionStatus)
        tvPendingCount = findViewById(R.id.tvPendingCount)
        btnSyncPending = findViewById(R.id.btnSyncPending)
        layoutHistoryContainer = findViewById(R.id.layoutHistoryContainer)
        tvEmptyHistory = findViewById(R.id.tvEmptyHistory)
    }

    private fun loadInitialConfig() {
        etCelularReceptor.setText(YapePrefs.getCelularReceptor(this))
        etIngestUrl.setText(YapePrefs.getIngestUrl(this))
        etApiKey.setText(YapePrefs.getApiKey(this))
        switchListening.isChecked = YapePrefs.isListeningEnabled(this)
    }

    private fun setupListeners() {
        switchListening.setOnCheckedChangeListener { _, isChecked ->
            YapePrefs.setListeningEnabled(this, isChecked)
            YapeNotificationListenerService.refreshStatusNotification(this)
            if (isChecked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                runCatching {
                    NotificationListenerService.requestRebind(
                        ComponentName(this, YapeNotificationListenerService::class.java)
                    )
                }
            }
            refreshPermissionAndToggleUI()
            Toast.makeText(
                this,
                if (isChecked) "Escucha de Yapeos ACTIVADA" else "Escucha de Yapeos DESACTIVADA",
                Toast.LENGTH_SHORT
            ).show()
        }

        btnGrantNotificationPermission.setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }

        btnBatteryOptimization.setOnClickListener {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                runCatching {
                    startActivity(
                        Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:$packageName")
                        )
                    )
                }.onFailure {
                    startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                }
            } else {
                Toast.makeText(this, "La app ya está excluida del ahorro de batería.", Toast.LENGTH_SHORT).show()
            }
        }

        tvToggleAdvanced.setOnClickListener {
            val showing = layoutAdvanced.visibility == View.VISIBLE
            layoutAdvanced.visibility = if (showing) View.GONE else View.VISIBLE
            tvToggleAdvanced.text = if (showing) {
                "Mostrar configuración avanzada (Endpoint / Clave)"
            } else {
                "Ocultar configuración avanzada"
            }
        }

        btnSaveConfig.setOnClickListener {
            val phone = etCelularReceptor.text?.toString()?.filter { it.isDigit() }.orEmpty()
            val url = etIngestUrl.text?.toString()?.trim().orEmpty()
            val apiKey = etApiKey.text?.toString()?.trim().orEmpty()

            if (phone.length < 9) {
                etCelularReceptor.error = "Ingresa un número celular válido (9 dígitos)"
                return@setOnClickListener
            }
            if (url.isBlank()) {
                etIngestUrl.error = "La URL del servidor es obligatoria"
                return@setOnClickListener
            }
            if (apiKey.isBlank()) {
                etApiKey.error = "La clave de dispositivo es obligatoria"
                return@setOnClickListener
            }

            YapePrefs.setCelularReceptor(this, phone)
            YapePrefs.setIngestUrl(this, url)
            YapePrefs.setApiKey(this, apiKey)
            YapeNotificationListenerService.refreshStatusNotification(this)

            Toast.makeText(this, "Configuración guardada correctamente", Toast.LENGTH_SHORT).show()
        }

        btnTestConnection.setOnClickListener {
            val url = etIngestUrl.text?.toString()?.trim().orEmpty()
            val apiKey = etApiKey.text?.toString()?.trim().orEmpty()
            tvConnectionStatus.visibility = View.VISIBLE
            tvConnectionStatus.text = "Probando conexión con el sistema web..."
            tvConnectionStatus.setTextColor(ContextCompat.getColor(this, R.color.gold_primary))

            executor.execute {
                val res = YapeApiClient.testConnection(url, apiKey)
                runOnUiThread {
                    tvConnectionStatus.text = res.message
                    tvConnectionStatus.setTextColor(
                        ContextCompat.getColor(
                            this,
                            if (res.ok) R.color.status_ok else R.color.status_err
                        )
                    )
                }
            }
        }

        btnSyncPending.setOnClickListener {
            btnSyncPending.isEnabled = false
            executor.execute {
                val sent = YapeApiClient.flushPendingQueue(this)
                runOnUiThread {
                    btnSyncPending.isEnabled = true
                    renderHistoryAndPending()
                    Toast.makeText(
                        this,
                        if (sent > 0) "Se enviaron $sent yapeos pendientes" else "No hay pendientes o sin red",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
    }

    private fun refreshPermissionAndToggleUI() {
        val enabled = YapePrefs.isListeningEnabled(this)
        val hasListenerPermission = NotificationManagerCompat
            .getEnabledListenerPackages(this)
            .contains(packageName)

        cardPermissionWarning.visibility = if (hasListenerPermission) View.GONE else View.VISIBLE

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        btnBatteryOptimization.visibility =
            if (pm.isIgnoringBatteryOptimizations(packageName)) View.GONE else View.VISIBLE

        if (!enabled) {
            tvStatusBadge.text = "DESACTIVADO"
            tvStatusBadge.setTextColor(ContextCompat.getColor(this, R.color.status_err))
            tvStatusBadge.setBackgroundResource(R.drawable.bg_badge_err)
            tvStatusSubtitle.text = "El escucha está pausado. Actívalo para reportar yapeos a la web."
        } else if (!hasListenerPermission) {
            tvStatusBadge.text = "FALTA PERMISO"
            tvStatusBadge.setTextColor(ContextCompat.getColor(this, R.color.status_warn))
            tvStatusBadge.setBackgroundResource(R.drawable.bg_badge_warn)
            tvStatusSubtitle.text = "Concede el permiso de lectura de notificaciones para escuchar a Yape."
        } else {
            tvStatusBadge.text = "ACTIVO · ESCUCHANDO"
            tvStatusBadge.setTextColor(ContextCompat.getColor(this, R.color.status_ok))
            tvStatusBadge.setBackgroundResource(R.drawable.bg_badge_ok)
            tvStatusSubtitle.text = "Escuchando notificaciones de Yape Perú para el celular ${YapePrefs.getCelularReceptor(this)}."
        }
    }

    private fun renderHistoryAndPending() {
        val pendingCount = YapePrefs.getPendingQueue(this).size
        tvPendingCount.text = "Cola pendiente: $pendingCount"
        btnSyncPending.visibility = if (pendingCount > 0) View.VISIBLE else View.GONE

        val history = YapePrefs.getHistory(this)
        layoutHistoryContainer.removeAllViews()

        if (history.isEmpty()) {
            tvEmptyHistory.visibility = View.VISIBLE
            return
        }

        tvEmptyHistory.visibility = View.GONE
        val limaFormatter = DateTimeFormatter.ofPattern("dd/MM HH:mm:ss")
            .withZone(ZoneId.of("America/Lima"))

        for (item in history) {
            val rowView = layoutInflater.inflate(R.layout.item_yape_log, layoutHistoryContainer, false)
            val tvPagador = rowView.findViewById<TextView>(R.id.tvItemPagador)
            val tvMonto = rowView.findViewById<TextView>(R.id.tvItemMonto)
            val tvMeta = rowView.findViewById<TextView>(R.id.tvItemMeta)
            val tvStatus = rowView.findViewById<TextView>(R.id.tvItemStatus)

            tvPagador.text = item.pagador
            tvMonto.text = String.format(Locale("es", "PE"), "S/ %.2f", item.monto)

            val timeText = runCatching {
                limaFormatter.format(Instant.parse(item.fechaHoraIso))
            }.getOrDefault(item.fechaHoraIso.take(16))

            val codLabel = if (item.codigoSeguridad.isNotBlank()) "Cód: ${item.codigoSeguridad}" else "Sin cód."
            tvMeta.text = "$timeText · $codLabel · Rec: ${item.celularReceptor}"

            when (item.status) {
                "enviado" -> {
                    tvStatus.text = "Enviado ✓"
                    tvStatus.setTextColor(ContextCompat.getColor(this, R.color.status_ok))
                }
                "pendiente" -> {
                    tvStatus.text = "Pendiente ⏳"
                    tvStatus.setTextColor(ContextCompat.getColor(this, R.color.status_warn))
                }
                else -> {
                    tvStatus.text = "Error"
                    tvStatus.setTextColor(ContextCompat.getColor(this, R.color.status_err))
                }
            }

            layoutHistoryContainer.addView(rowView)
        }
    }

    private fun requestPostNotificationsIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                requestNotifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }
}
