package com.acicalados.yapelistener.network

import android.content.Context
import com.acicalados.yapelistener.data.YapeLogItem
import com.acicalados.yapelistener.data.YapePrefs
import org.json.JSONObject
import java.io.BufferedReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

sealed class SendOutcome {
    data object Success : SendOutcome()
    data class RetryableError(val message: String) : SendOutcome()
    data class PermanentError(val message: String) : SendOutcome()
}

data class ConnectionCheckResult(
    val ok: Boolean,
    val message: String
)

object YapeApiClient {
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 15_000

    fun sendYapeo(urlString: String, apiKey: String, payload: JSONObject): SendOutcome {
        if (urlString.isBlank() || apiKey.isBlank()) {
            return SendOutcome.PermanentError("URL o clave del receptor no configurada.")
        }

        var conn: HttpURLConnection? = null
        return try {
            val url = URL(urlString)
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("x-yape-key", apiKey)
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload.toString())
                writer.flush()
            }

            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use(BufferedReader::readText).orEmpty()

            when {
                status in 200..299 -> SendOutcome.Success
                status == 401 || status == 403 || status == 400 -> {
                    val errText = runCatching { JSONObject(body).optString("error") }.getOrNull()
                    SendOutcome.PermanentError(errText?.takeIf { it.isNotBlank() } ?: "Error HTTP $status")
                }
                else -> SendOutcome.RetryableError("HTTP $status")
            }
        } catch (ex: Exception) {
            SendOutcome.RetryableError(ex.message ?: "Error de red")
        } finally {
            conn?.disconnect()
        }
    }

    fun testConnection(urlString: String, apiKey: String): ConnectionCheckResult {
        if (urlString.isBlank() || apiKey.isBlank()) {
            return ConnectionCheckResult(false, "Ingresa la URL del endpoint y la clave del dispositivo.")
        }

        var conn: HttpURLConnection? = null
        return try {
            val url = URL(urlString)
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("Accept", "application/json")
                setRequestProperty("x-yape-key", apiKey)
            }

            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use(BufferedReader::readText).orEmpty()
            val json = runCatching { JSONObject(body) }.getOrNull()

            if (status in 200..299 && json?.optBoolean("ok") == true) {
                val deviceLabel = json.optJSONObject("device")?.optString("label").orEmpty()
                val labelSuffix = if (deviceLabel.isNotBlank()) " · $deviceLabel" else ""
                ConnectionCheckResult(true, "Conexión verificada$labelSuffix")
            } else {
                val err = json?.optString("error")?.takeIf { it.isNotBlank() } ?: "Error HTTP $status"
                ConnectionCheckResult(false, err)
            }
        } catch (ex: Exception) {
            ConnectionCheckResult(false, "Sin conexión: ${ex.message ?: "error de red"}")
        } finally {
            conn?.disconnect()
        }
    }

    fun flushPendingQueue(context: Context): Int {
        val pending = YapePrefs.getPendingQueue(context)
        if (pending.isEmpty()) return 0

        val url = YapePrefs.getIngestUrl(context)
        val apiKey = YapePrefs.getApiKey(context)
        val remaining = mutableListOf<JSONObject>()
        var sentCount = 0

        for (payload in pending) {
            when (val outcome = sendYapeo(url, apiKey, payload)) {
                is SendOutcome.Success -> {
                    sentCount++
                    YapePrefs.upsertHistory(
                        context,
                        YapeLogItem(
                            id = payload.optString("dedupe_key"),
                            pagador = payload.optString("pagador"),
                            monto = payload.optDouble("monto", 0.0),
                            codigoSeguridad = payload.optString("codigo_seguridad"),
                            celularReceptor = payload.optString("celular_receptor"),
                            fechaHoraIso = payload.optString("fecha_hora"),
                            status = "enviado"
                        )
                    )
                }
                is SendOutcome.RetryableError -> {
                    remaining.add(payload)
                }
                is SendOutcome.PermanentError -> {
                    YapePrefs.upsertHistory(
                        context,
                        YapeLogItem(
                            id = payload.optString("dedupe_key"),
                            pagador = payload.optString("pagador"),
                            monto = payload.optDouble("monto", 0.0),
                            codigoSeguridad = payload.optString("codigo_seguridad"),
                            celularReceptor = payload.optString("celular_receptor"),
                            fechaHoraIso = payload.optString("fecha_hora"),
                            status = "error",
                            errorMsg = outcome.message
                        )
                    )
                }
            }
        }

        YapePrefs.replacePendingQueue(context, remaining)
        return sentCount
    }
}
