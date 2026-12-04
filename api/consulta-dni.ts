/**
 * Vercel Serverless Function: GET /api/consulta-dni
 * Proxy seguro para APIS PERU sin exponer APIS_PERU_TOKEN al frontend,
 * con caché compartida en Supabase (`public.dni_cache`) cuando las variables están disponibles.
 */

async function readSupabaseDniCache(cleanDni: string) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;

  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/dni_cache?dni=eq.${encodeURIComponent(cleanDni)}&select=dni,nombres,apellidos&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) return null;
    const rows: any = await res.json();
    if (Array.isArray(rows) && rows.length > 0 && rows[0]?.nombres) {
      return {
        dni: String(rows[0].dni || cleanDni),
        nombres: String(rows[0].nombres || '').trim(),
        apellidos: String(rows[0].apellidos || '').trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function writeSupabaseDniCache(entry: { dni: string; nombres: string; apellidos: string }) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return;

  try {
    await fetch(`${supabaseUrl}/rest/v1/dni_cache?on_conflict=dni`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        dni: entry.dni,
        nombres: entry.nombres,
        apellidos: entry.apellidos,
        source: 'apisperu_vestuario',
        updated_at: new Date().toISOString(),
      }),
    });
  } catch {
    // Non-blocking cache write
  }
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({
      success: false,
      message: `Método ${req.method} no permitido.`,
    });
  }

  const { dni } = req.query || {};
  const cleanDni = typeof dni === 'string' ? dni.trim() : '';

  if (!/^\d{8}$/.test(cleanDni)) {
    return res.status(400).json({
      success: false,
      message: 'El DNI debe contener exactamente 8 dígitos numéricos.',
    });
  }

  // 1. Revisar caché compartida en servidor si está disponible
  const cached = await readSupabaseDniCache(cleanDni);
  if (cached) {
    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.status(200).json({
      success: true,
      ...cached,
      cached: true,
    });
  }

  const token = process.env.APIS_PERU_TOKEN;
  if (!token) {
    console.error('[consulta-dni] Variable de entorno APIS_PERU_TOKEN no configurada.');
    return res.status(500).json({
      success: false,
      message: 'Servicio de consulta no configurado en el servidor.',
    });
  }

  try {
    const apisResponse = await fetch(`https://dniruc.apisperu.com/api/v1/dni/${cleanDni}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!apisResponse.ok) {
      return res.status(apisResponse.status >= 500 ? 502 : 404).json({
        success: false,
        message: 'DNI no encontrado o error en el servicio de consulta.',
      });
    }

    const data: any = await apisResponse.json();

    if (!data || data.success === false || !data.nombres) {
      return res.status(404).json({
        success: false,
        message: data?.message || 'DNI no encontrado',
      });
    }

    const apellidos = `${data.apellidoPaterno || ''} ${data.apellidoMaterno || ''}`.trim();
    const result = {
      dni: data.dni || cleanDni,
      nombres: (data.nombres || '').trim(),
      apellidos,
    };

    await writeSupabaseDniCache(result);

    res.setHeader('Cache-Control', 'private, max-age=86400');
    return res.status(200).json({
      success: true,
      ...result,
      cached: false,
    });
  } catch (error: any) {
    console.error('[consulta-dni] Error inesperado en el proxy:', error);
    return res.status(500).json({
      success: false,
      message: 'Error interno al consultar el DNI',
    });
  }
}
