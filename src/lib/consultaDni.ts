import { sanitizeDni, isValidDni } from './validators';
import { getCachedDni, saveDniToCache } from './dniCache';

export interface ConsultaDniResponse {
  success: boolean;
  dni?: string;
  nombres?: string;
  apellidos?: string;
  cached?: boolean;
  message?: string;
}

/**
 * Consulta de datos de DNI mediante el endpoint proxy seguro (/api/consulta-dni),
 * respaldado por caché de 2 niveles (localStorage + tabla `public.dni_cache` en Supabase)
 * para evitar consultas duplicadas a APIS PERU.
 */
export async function consultarDniApi(dni: string): Promise<ConsultaDniResponse> {
  const cleanDni = sanitizeDni(dni);

  if (!isValidDni(cleanDni)) {
    return {
      success: false,
      message: 'El DNI debe contener exactamente 8 dígitos numéricos.',
    };
  }

  // 1. Revisar caché (localStorage -> Supabase dni_cache)
  const cached = await getCachedDni(cleanDni);
  if (cached) {
    return {
      success: true,
      dni: cached.dni,
      nombres: cached.nombres,
      apellidos: cached.apellidos,
      cached: true,
    };
  }

  // 2. Consultar APIS PERU solo si no existía en caché
  try {
    const response = await fetch(`/api/consulta-dni?dni=${encodeURIComponent(cleanDni)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
    });

    const data: ConsultaDniResponse = await response.json().catch(() => ({
      success: false,
      message: 'Respuesta inválida del servidor.',
    }));

    if (!response.ok || !data.success) {
      return {
        success: false,
        message: data.message || 'No se encontraron datos para el DNI ingresado.',
      };
    }

    const result = {
      dni: data.dni || cleanDni,
      nombres: (data.nombres || '').trim(),
      apellidos: (data.apellidos || '').trim(),
    };

    // 3. Guardar en caché local + remota para futuras búsquedas en cualquier módulo/equipo
    void saveDniToCache(result, 'apisperu_vestuario', true);

    return {
      success: true,
      ...result,
      cached: false,
    };
  } catch (error: any) {
    console.error('Error en consultarDniApi:', error);
    return {
      success: false,
      message: 'Error de conexión al consultar el DNI. Puedes ingresar los datos manualmente.',
    };
  }
}
