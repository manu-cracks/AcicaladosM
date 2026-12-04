import { sanitizeDni, isValidDni } from './validators';
import { supabase } from './supabase/client';
import { getCachedDni, saveDniToCache } from './dniCache';

export interface ConsultaDniReservasResponse {
  success: boolean;
  dni?: string;
  nombres?: string;
  apellidos?: string;
  cached?: boolean;
  message?: string;
}

/**
 * Consulta de datos de DNI exclusiva para el módulo de Reservas (Spa/Barbería)
 * mediante la Supabase Edge Function `consulta-dni-reservas`, respaldada por
 * caché de 2 niveles (localStorage + tabla `public.dni_cache` en Supabase)
 * para evitar consultas duplicadas a APIS PERU.
 */
export async function consultarDniReservasApi(dni: string): Promise<ConsultaDniReservasResponse> {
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

  // 2. Consultar Edge Function (que también valida dni_cache en servidor antes de llamar a APIS PERU)
  try {
    const { data, error } = await supabase.functions.invoke<ConsultaDniReservasResponse>(
      'consulta-dni-reservas',
      {
        body: { dni: cleanDni },
      }
    );

    if (error) {
      let errMsg = 'No se encontraron datos para el DNI ingresado.';
      try {
        const ctxBody = await (error as any)?.context?.json?.();
        if (ctxBody?.message) errMsg = ctxBody.message;
      } catch {}
      return {
        success: false,
        message: errMsg,
      };
    }

    if (!data || !data.success || !data.nombres) {
      return {
        success: false,
        message: data?.message || 'No se encontraron datos para el DNI ingresado.',
      };
    }

    const result = {
      dni: data.dni || cleanDni,
      nombres: (data.nombres || '').trim(),
      apellidos: (data.apellidos || '').trim(),
    };

    // 3. Guardar en caché local (la Edge Function ya persistió en Supabase `dni_cache`)
    void saveDniToCache(result, 'apisperu_reservas', false);

    return {
      success: true,
      ...result,
      cached: Boolean(data.cached),
    };
  } catch (error: any) {
    console.error('Error en consultarDniReservasApi:', error);
    return {
      success: false,
      message: 'Error de conexión al consultar el DNI. Puedes ingresar los datos manualmente.',
    };
  }
}
