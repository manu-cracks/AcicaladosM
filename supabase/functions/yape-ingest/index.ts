import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-yape-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ ok: false, error: 'Configuración de servidor incompleta.' }, 500);
    }

    const headerKey = req.headers.get('x-yape-key')?.trim() ?? '';
    const authHeader = req.headers.get('authorization')?.trim() ?? '';
    const bearerKey = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const apiKey = headerKey || bearerKey;

    if (!apiKey) {
      return jsonResponse({ ok: false, error: 'Falta clave de dispositivo (x-yape-key).' }, 401);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: device, error: deviceError } = await supabase
      .from('yape_devices')
      .select('id, label, celular_receptor, active')
      .eq('api_key', apiKey)
      .maybeSingle();

    if (deviceError || !device) {
      return jsonResponse({ ok: false, error: 'Dispositivo no autorizado.' }, 401);
    }

    if (!device.active) {
      return jsonResponse({ ok: false, error: 'Este dispositivo receptor está desactivado.' }, 403);
    }

    const nowIso = new Date().toISOString();

    if (req.method === 'GET') {
      await supabase
        .from('yape_devices')
        .update({ last_seen_at: nowIso })
        .eq('id', device.id);

      return jsonResponse({
        ok: true,
        status: 'online',
        device: {
          id: device.id,
          label: device.label,
          celular_receptor: device.celular_receptor,
        },
        server_time: nowIso,
      });
    }

    if (req.method !== 'POST') {
      return jsonResponse({ ok: false, error: 'Método no permitido.' }, 405);
    }

    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object') {
      return jsonResponse({ ok: false, error: 'Cuerpo JSON inválido.' }, 400);
    }

    const pagador = typeof payload.pagador === 'string' ? payload.pagador.trim() : '';
    const rawMonto = typeof payload.monto === 'string'
      ? Number(payload.monto.replace(',', '.'))
      : Number(payload.monto);
    const monto = Number.isFinite(rawMonto) ? Math.round(rawMonto * 100) / 100 : NaN;
    const codigoSeguridad =
      typeof payload.codigo_seguridad === 'string' ? payload.codigo_seguridad.trim() : '';
    const celularReceptorRaw =
      typeof payload.celular_receptor === 'string' ? payload.celular_receptor.trim() : '';
    const celularReceptor = celularReceptorRaw || device.celular_receptor;
    const mensajeOriginal =
      typeof payload.mensaje_original === 'string' ? payload.mensaje_original.trim() : null;
    const dedupeKey =
      typeof payload.dedupe_key === 'string' && payload.dedupe_key.trim().length > 0
        ? payload.dedupe_key.trim()
        : null;

    let fechaHoraIso = nowIso;
    if (typeof payload.fecha_hora === 'string' && payload.fecha_hora.trim()) {
      const parsed = new Date(payload.fecha_hora.trim());
      if (!Number.isNaN(parsed.getTime())) {
        fechaHoraIso = parsed.toISOString();
      }
    }

    if (!pagador) {
      return jsonResponse({ ok: false, error: 'El campo pagador es obligatorio.' }, 400);
    }
    if (!Number.isFinite(monto) || monto <= 0) {
      return jsonResponse({ ok: false, error: 'El monto debe ser mayor a 0.' }, 400);
    }
    if (!celularReceptor) {
      return jsonResponse({ ok: false, error: 'El campo celular_receptor es obligatorio.' }, 400);
    }

    // Actualizar última actividad del receptor
    await supabase
      .from('yape_devices')
      .update({
        last_seen_at: nowIso,
        celular_receptor: celularReceptor,
      })
      .eq('id', device.id);

    if (dedupeKey) {
      const { data: existing } = await supabase
        .from('yapeos')
        .select('id, fecha_hora, fecha_lima, pagador, monto, codigo_seguridad, celular_receptor')
        .eq('dedupe_key', dedupeKey)
        .maybeSingle();

      if (existing) {
        return jsonResponse({ ok: true, duplicate: true, yapeo: existing }, 200);
      }
    }

    const { data: inserted, error: insertError } = await supabase
      .from('yapeos')
      .insert({
        fecha_hora: fechaHoraIso,
        pagador,
        monto,
        codigo_seguridad: codigoSeguridad,
        celular_receptor: celularReceptor,
        dedupe_key: dedupeKey,
        mensaje_original: mensajeOriginal,
      })
      .select('id, fecha_hora, fecha_lima, pagador, monto, codigo_seguridad, celular_receptor')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        return jsonResponse({ ok: true, duplicate: true }, 200);
      }
      console.error('[yape-ingest] Error al insertar yapeo:', insertError);
      return jsonResponse({ ok: false, error: 'Error al registrar el yapeo.' }, 500);
    }

    return jsonResponse({ ok: true, duplicate: false, yapeo: inserted }, 201);
  } catch (err) {
    console.error('[yape-ingest] Error inesperado:', err);
    return jsonResponse({ ok: false, error: 'Error interno del servidor.' }, 500);
  }
});
