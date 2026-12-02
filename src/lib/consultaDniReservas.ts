import { sanitizeDni, isValidDni } from './validators';
import { supabase } from './supabase/client';

export interface ConsultaDniReservasResponse {
  success: boolean;
  dni?: string;
  nombres?: string;
  apellidos?: string;
  message?: string;
}

/**
 * Consulta de datos de DNI exclusiva para el módulo de Reservas (Spa/Barbería)
 * mediante la Supabase Edge Function `consulta-dni-reservas`.
 * El token vive de forma segura en Supabase Secrets (APIS_PERU_TOKEN_RESERVAS).
 */
export async function consultarDniReservasApi(dni: string): Promise<ConsultaDniReservasResponse> {
  const cleanDni = sanitizeDni(dni);

  if (!isValidDni(cleanDni)) {
    return {
      success: false,
      message: 'El DNI debe contener exactamente 8 dígitos numéricos.',
    };
  }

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

    return {
      success: true,
      dni: data.dni || cleanDni,
      nombres: (data.nombres || '').trim(),
      apellidos: (data.apellidos || '').trim(),
    };
  } catch (error: any) {
    console.error('Error en consultarDniReservasApi:', error);
    return {
      success: false,
      message: 'Error de conexión al consultar el DNI. Puedes ingresar los datos manualmente.',
    };
  }
}
