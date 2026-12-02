package com.acicalados.yapelistener

import com.acicalados.yapelistener.parser.YapeNotificationParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class YapeNotificationParserTest {

    @Test
    fun parsesStandardYapeWithSecurityCode() {
        val parsed = YapeNotificationParser.parse(
            packageName = YapeNotificationParser.YAPE_PACKAGE,
            title = "Confirmación de Pago",
            text = "Juan Carlos Perez Quispe te envió un pago por S/ 45.50. El cód. de seguridad es: 842",
            bigText = null,
            postTimeMillis = 1796190000000L,
            notificationKey = "k1"
        )
        assertNotNull(parsed)
        assertEquals("Juan Carlos Perez Quispe", parsed!!.pagador)
        assertEquals(45.50, parsed.monto, 0.001)
        assertEquals("842", parsed.codigoSeguridad)
    }

    @Test
    fun parsesYapePrefixAndThousandsComma() {
        val parsed = YapeNotificationParser.parse(
            packageName = YapeNotificationParser.YAPE_PACKAGE,
            title = "¡Yape!",
            text = "¡Yape! MARIA ELENA GOMEZ te envió un pago por S/ 1,250.50. El código de seguridad es: 459",
            bigText = null,
            postTimeMillis = 1796190000000L,
            notificationKey = "k2"
        )
        assertNotNull(parsed)
        assertEquals("MARIA ELENA GOMEZ", parsed!!.pagador)
        assertEquals(1250.50, parsed.monto, 0.001)
        assertEquals("459", parsed.codigoSeguridad)
    }

    @Test
    fun parsesRecibisteFormat() {
        val parsed = YapeNotificationParser.parse(
            packageName = YapeNotificationParser.YAPE_PACKAGE,
            title = "Yape",
            text = "Recibiste un pago de CARLOS MENDOZA por S/ 35.00. Código de seguridad: 714",
            bigText = null,
            postTimeMillis = 1796190000000L,
            notificationKey = "k3"
        )
        assertNotNull(parsed)
        assertEquals("CARLOS MENDOZA", parsed!!.pagador)
        assertEquals(35.00, parsed.monto, 0.001)
        assertEquals("714", parsed.codigoSeguridad)
    }

    @Test
    fun ignoresNonYapePackages() {
        val parsed = YapeNotificationParser.parse(
            packageName = "com.whatsapp",
            title = "WhatsApp",
            text = "Juan te envió un pago por S/ 50.00. El cód. de seguridad es: 123",
            bigText = null,
            postTimeMillis = 1796190000000L
        )
        assertNull(parsed)
    }

    @Test
    fun ignoresOutgoingAndPromoNotifications() {
        val outgoing = YapeNotificationParser.parse(
            packageName = YapeNotificationParser.YAPE_PACKAGE,
            title = "¡Yapeaste!",
            text = "Enviaste un pago de S/ 30.00 a Pedro",
            bigText = null,
            postTimeMillis = 1796190000000L
        )
        assertNull(outgoing)

        val promo = YapeNotificationParser.parse(
            packageName = YapeNotificationParser.YAPE_PACKAGE,
            title = "Promoción Yape",
            text = "Gana S/ 500 recargando tu celular hoy",
            bigText = null,
            postTimeMillis = 1796190000000L
        )
        assertNull(promo)
    }
}
