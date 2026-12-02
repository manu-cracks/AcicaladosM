package com.acicalados.yapelistener.data

import android.content.Context
import com.acicalados.yapelistener.BuildConfig
import org.json.JSONArray
import org.json.JSONObject

data class YapeLogItem(
    val id: String,
    val pagador: String,
    val monto: Double,
    val codigoSeguridad: String,
    val celularReceptor: String,
    val fechaHoraIso: String,
    val status: String,
    val errorMsg: String = ""
)

object YapePrefs {
    private const val PREFS_NAME = "acicalados_yape_listener_prefs"
    private const val KEY_LISTENING_ENABLED = "listening_enabled"
    private const val KEY_CELULAR_RECEPTOR = "celular_receptor"
    private const val KEY_INGEST_URL = "ingest_url"
    private const val KEY_API_KEY = "api_key"
    private const val KEY_PENDING_QUEUE = "pending_queue_json"
    private const val KEY_HISTORY = "history_json"
    private const val KEY_SEEN_DEDUPE = "seen_dedupe_json"

    private const val MAX_HISTORY = 30
    private const val MAX_DEDUPE = 80

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @Synchronized
    fun isListeningEnabled(context: Context): Boolean {
        return prefs(context).getBoolean(KEY_LISTENING_ENABLED, true)
    }

    @Synchronized
    fun setListeningEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_LISTENING_ENABLED, enabled).apply()
    }

    @Synchronized
    fun getCelularReceptor(context: Context): String {
        val saved = prefs(context).getString(KEY_CELULAR_RECEPTOR, null)?.trim()
        return if (!saved.isNullOrEmpty()) saved else BuildConfig.DEFAULT_PHONE
    }

    @Synchronized
    fun setCelularReceptor(context: Context, phone: String) {
        val clean = phone.filter { it.isDigit() }.take(15)
        prefs(context).edit().putString(KEY_CELULAR_RECEPTOR, clean).apply()
    }

    @Synchronized
    fun getIngestUrl(context: Context): String {
        val saved = prefs(context).getString(KEY_INGEST_URL, null)?.trim()
        return if (!saved.isNullOrEmpty()) saved else BuildConfig.DEFAULT_INGEST_URL
    }

    @Synchronized
    fun setIngestUrl(context: Context, url: String) {
        prefs(context).edit().putString(KEY_INGEST_URL, url.trim()).apply()
    }

    @Synchronized
    fun getApiKey(context: Context): String {
        val saved = prefs(context).getString(KEY_API_KEY, null)?.trim()
        return if (!saved.isNullOrEmpty()) saved else BuildConfig.DEFAULT_API_KEY
    }

    @Synchronized
    fun setApiKey(context: Context, key: String) {
        prefs(context).edit().putString(KEY_API_KEY, key.trim()).apply()
    }

    @Synchronized
    fun markDedupeSeenIfNew(context: Context, dedupeKey: String): Boolean {
        val raw = prefs(context).getString(KEY_SEEN_DEDUPE, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        for (i in 0 until arr.length()) {
            if (arr.optString(i) == dedupeKey) {
                return false
            }
        }
        val updated = JSONArray()
        updated.put(dedupeKey)
        for (i in 0 until minOf(arr.length(), MAX_DEDUPE - 1)) {
            updated.put(arr.optString(i))
        }
        prefs(context).edit().putString(KEY_SEEN_DEDUPE, updated.toString()).apply()
        return true
    }

    @Synchronized
    fun enqueuePending(context: Context, payload: JSONObject) {
        val raw = prefs(context).getString(KEY_PENDING_QUEUE, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val dedupe = payload.optString("dedupe_key")
        for (i in 0 until arr.length()) {
            if (dedupe.isNotBlank() && arr.optJSONObject(i)?.optString("dedupe_key") == dedupe) {
                return
            }
        }
        arr.put(payload)
        prefs(context).edit().putString(KEY_PENDING_QUEUE, arr.toString()).apply()
    }

    @Synchronized
    fun getPendingQueue(context: Context): List<JSONObject> {
        val raw = prefs(context).getString(KEY_PENDING_QUEUE, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val result = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) {
            arr.optJSONObject(i)?.let { result.add(it) }
        }
        return result
    }

    @Synchronized
    fun replacePendingQueue(context: Context, items: List<JSONObject>) {
        val arr = JSONArray()
        items.forEach { arr.put(it) }
        prefs(context).edit().putString(KEY_PENDING_QUEUE, arr.toString()).apply()
    }

    @Synchronized
    fun upsertHistory(context: Context, item: YapeLogItem) {
        val raw = prefs(context).getString(KEY_HISTORY, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val updated = JSONArray()
        updated.put(
            JSONObject().apply {
                put("id", item.id)
                put("pagador", item.pagador)
                put("monto", item.monto)
                put("codigo_seguridad", item.codigoSeguridad)
                put("celular_receptor", item.celularReceptor)
                put("fecha_hora", item.fechaHoraIso)
                put("status", item.status)
                put("error_msg", item.errorMsg)
            }
        )
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            if (obj.optString("id") == item.id) continue
            if (updated.length() < MAX_HISTORY) {
                updated.put(obj)
            }
        }
        prefs(context).edit().putString(KEY_HISTORY, updated.toString()).apply()
    }

    @Synchronized
    fun getHistory(context: Context): List<YapeLogItem> {
        val raw = prefs(context).getString(KEY_HISTORY, "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
        val list = mutableListOf<YapeLogItem>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            list.add(
                YapeLogItem(
                    id = obj.optString("id"),
                    pagador = obj.optString("pagador"),
                    monto = obj.optDouble("monto", 0.0),
                    codigoSeguridad = obj.optString("codigo_seguridad"),
                    celularReceptor = obj.optString("celular_receptor"),
                    fechaHoraIso = obj.optString("fecha_hora"),
                    status = obj.optString("status", "enviado"),
                    errorMsg = obj.optString("error_msg")
                )
            )
        }
        return list
    }
}
