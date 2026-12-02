package com.acicalados.yapelistener.parser

import java.security.MessageDigest
import java.time.Instant
import java.util.Locale

data class ParsedYapeo(
    val pagador: String,
    val monto: Double,
    val codigoSeguridad: String,
    val fechaHoraIso: String,
    val mensajeOriginal: String,
    val dedupeKey: String
)

object YapeNotificationParser {
    const val YAPE_PACKAGE = "com.bcp.innovacxion.yapeapp"

    private val AMOUNT_REGEX = Regex(
        """(?:S/\s*\.?\s*|PEN\s*)([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)""",
        RegexOption.IGNORE_CASE
    )

    private val SECURITY_CODE_REGEX = Regex(
        """(?:c[oó]d(?:igo)?\.?\s*(?:de\s*)?seguridad\s*(?:es)?\s*[:\-]?\s*)([A-Za-z0-9]{3,8})""",
        RegexOption.IGNORE_CASE
    )

    private val SENDER_PATTERNS = listOf(
        // Ej: "¡Yape! Juan Carlos Perez te envió un pago por S/ 45.50..."
        Regex("""^(.+?)\s+te\s+envi[oó]\s+(?:un\s+)?(?:pago|yapeo)(?:\s+por)?\s+S/""", RegexOption.IGNORE_CASE),
        // Ej: "Juan Perez te yapeó S/ 25.00..."
        Regex("""^(.+?)\s+te\s+yape[oó](?:\s+por)?\s+S/""", RegexOption.IGNORE_CASE),
        // Ej: "Recibiste un pago de JUAN PEREZ por S/ 35.00..."
        Regex("""(?:recibiste\s+(?:un\s+)?(?:yapeo|pago)\s+de)\s+(.+?)\s+(?:por\s+)?S/""", RegexOption.IGNORE_CASE),
        // Fallback: "<Nombre> te envió S/ 20.00"
        Regex("""^(.+?)\s+te\s+envi[oó]\s+S/""", RegexOption.IGNORE_CASE)
    )

    private val INCOMING_HINT_REGEX = Regex(
        """te\s+envi[oó]|te\s+yape[oó]|recibiste\s+(?:un\s+)?(?:yapeo|pago)""",
        RegexOption.IGNORE_CASE
    )

    private val EXCLUDED_OUTGOING_OR_PROMO_REGEX = Regex(
        """\b(enviaste|yapeaste\s+a|pagaste|recargaste|compraste|pr[eé]stamo|promoci[oó]n|sorteo|gana)\b""",
        RegexOption.IGNORE_CASE
    )

    fun parse(
        packageName: String,
        title: String?,
        text: String?,
        bigText: String?,
        postTimeMillis: Long,
        notificationKey: String? = null
    ): ParsedYapeo? {
        if (packageName != YAPE_PACKAGE) return null

        val cleanTitle = normalizeSpaces(title.orEmpty())
        val preferredBody = normalizeSpaces(bigText?.takeIf { it.isNotBlank() } ?: text.orEmpty())
        val fallbackBody = normalizeSpaces(text.orEmpty())
        val body = preferredBody.ifBlank { fallbackBody }

        if (body.isBlank() && cleanTitle.isBlank()) return null

        val combined = normalizeSpaces(listOf(cleanTitle, body).filter { it.isNotBlank() }.joinToString(" · "))

        // Verificar que sea un abono entrante y no un envío propio o publicidad
        val hasIncomingHint = INCOMING_HINT_REGEX.containsMatchIn(body) || INCOMING_HINT_REGEX.containsMatchIn(combined)
        if (!hasIncomingHint) {
            return null
        }
        if (EXCLUDED_OUTGOING_OR_PROMO_REGEX.containsMatchIn(combined) && !INCOMING_HINT_REGEX.containsMatchIn(body)) {
            return null
        }

        val amountSource = if (AMOUNT_REGEX.containsMatchIn(body)) body else combined
        val amountMatch = AMOUNT_REGEX.find(amountSource) ?: return null
        val monto = parseAmount(amountMatch.groupValues[1]) ?: return null
        if (monto <= 0.0) return null

        val codeSource = if (SECURITY_CODE_REGEX.containsMatchIn(body)) body else combined
        val codigoSeguridad = SECURITY_CODE_REGEX.find(codeSource)?.groupValues?.getOrNull(1)?.trim().orEmpty()

        val pagador = extractSender(body)
            ?: extractSender(cleanTitle)
            ?: extractSender("$cleanTitle $body")
            ?: return null

        if (pagador.isBlank()) return null

        val effectivePostTime = if (postTimeMillis > 0L) postTimeMillis else System.currentTimeMillis()
        val fechaHoraIso = Instant.ofEpochMilli(effectivePostTime).toString()
        val montoFormatted = String.format(Locale.US, "%.2f", monto)
        val dedupeInput = "${notificationKey.orEmpty()}|$effectivePostTime|$pagador|$montoFormatted|$codigoSeguridad"
        val dedupeKey = sha256Hex(dedupeInput)

        return ParsedYapeo(
            pagador = pagador,
            monto = monto,
            codigoSeguridad = codigoSeguridad,
            fechaHoraIso = fechaHoraIso,
            mensajeOriginal = combined,
            dedupeKey = dedupeKey
        )
    }

    private fun extractSender(raw: String): String? {
        if (raw.isBlank()) return null
        val normalized = normalizeSpaces(raw)
        val candidates = listOf(normalized, stripNotificationPrefix(normalized)).distinct()
        for (input in candidates) {
            for (pattern in SENDER_PATTERNS) {
                val match = pattern.find(input)
                if (match != null) {
                    val sender = stripNotificationPrefix(match.groupValues[1])
                    if (sender.isNotBlank()) {
                        return sender
                    }
                }
            }
        }
        return null
    }

    private fun stripNotificationPrefix(input: String): String {
        var s = normalizeSpaces(input)
        val prefixes = listOf(
            Regex("""^[¡!]*\s*yape\s*[!¡:\-]*\s*""", RegexOption.IGNORE_CASE),
            Regex("""^confirmaci[oó]n\s+de\s+pago\s*[:\-·]*\s*""", RegexOption.IGNORE_CASE),
            Regex("""^nuevo\s+(?:yapeo|pago)\s*[:\-·]*\s*""", RegexOption.IGNORE_CASE),
            Regex("""^recibiste\s+un\s+(?:yapeo|pago)\s*(?:de)?\s*[:\-·]*\s*""", RegexOption.IGNORE_CASE)
        )
        var changed: Boolean
        do {
            changed = false
            for (rx in prefixes) {
                val updated = rx.replaceFirst(s, "").trim()
                if (updated != s) {
                    s = updated
                    changed = true
                }
            }
        } while (changed)

        return s.trim(' ', '-', ':', '·', '!', '¡', '.')
    }

    private fun parseAmount(rawNumber: String): Double? {
        val trimmed = rawNumber.trim()
        if (trimmed.isEmpty()) return null

        val normalized = when {
            trimmed.contains(",") && trimmed.contains(".") -> trimmed.replace(",", "")
            trimmed.contains(",") -> {
                val afterComma = trimmed.substringAfterLast(',')
                if (afterComma.length <= 2) {
                    trimmed.replace(",", ".")
                } else {
                    trimmed.replace(",", "")
                }
            }
            else -> trimmed
        }

        return normalized.toDoubleOrNull()?.let { Math.round(it * 100.0) / 100.0 }
    }

    private fun normalizeSpaces(value: String): String {
        return value.replace(Regex("""\s+"""), " ").trim()
    }

    private fun sha256Hex(input: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }
}
