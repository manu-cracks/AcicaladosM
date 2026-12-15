import { supabase } from './supabase/client';
import { sanitizeDni, isValidDni } from './validators';

export interface CachedDniEntry {
  dni: string;
  nombres: string;
  apellidos: string;
}

const STORAGE_KEY = 'acicalados_dni_cache_v1';
const MAX_LOCAL_ENTRIES = 1000;
const SEQUENTIAL_DUMMY_DNIS = new Set(['12345678', '87654321', '01234567', '76543210']);

export function isPlaceholderDni(dni: string): boolean {
  const clean = sanitizeDni(dni);
  if (!isValidDni(clean)) return true;
  if (/^(\d)\1{7}$/.test(clean)) return true;
  if (SEQUENTIAL_DUMMY_DNIS.has(clean)) return true;
  return false;
}

const memoryCache = new Map<string, CachedDniEntry>();
let localLoaded = false;

function loadLocalStorageCache(): void {
  if (localLoaded) return;
  localLoaded = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedDniEntry>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        if (val && typeof val.nombres === 'string' && val.nombres.trim()) {
          memoryCache.set(key, {
            dni: val.dni || key,
            nombres: val.nombres.trim(),
            apellidos: (val.apellidos || '').trim(),
          });
        }
      }
    }
  } catch {
    // Ignore storage corruption
  }
}

function persistLocalStorageCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(memoryCache.entries());
    const trimmed = entries.length > MAX_LOCAL_ENTRIES ? entries.slice(-MAX_LOCAL_ENTRIES) : entries;
    const obj: Record<string, CachedDniEntry> = {};
    for (const [k, v] of trimmed) {
      obj[k] = v;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Busca un DNI en la caché de 2 niveles:
 * 1) Memoria / localStorage (0 ms, sin red)
 * 2) Tabla compartida `public.dni_cache` en Supabase (sin consumir cuota de APIS PERU)
 */
export async function getCachedDni(dni: string): Promise<CachedDniEntry | null> {
  const cleanDni = sanitizeDni(dni);
  if (!isValidDni(cleanDni)) return null;

  loadLocalStorageCache();
  const localHit = memoryCache.get(cleanDni);
  if (localHit) return localHit;

  try {
    const { data, error } = await (supabase as any)
      .from('dni_cache')
      .select('dni, nombres, apellidos')
      .eq('dni', cleanDni)
      .maybeSingle();

    if (!error && data && data.nombres) {
      const entry: CachedDniEntry = {
        dni: String(data.dni || cleanDni),
        nombres: String(data.nombres || '').trim(),
        apellidos: String(data.apellidos || '').trim(),
      };
      memoryCache.set(cleanDni, entry);
      persistLocalStorageCache();
      return entry;
    }
  } catch {
    // Graceful fallback to upstream API
  }

  return null;
}

/**
 * Guarda un DNI recién consultado en ambos niveles de caché
 * (localStorage + tabla compartida `public.dni_cache` en Supabase).
 */
export async function saveDniToCache(
  entry: CachedDniEntry,
  source: string = 'apisperu',
  syncRemote: boolean = true
): Promise<void> {
  const cleanDni = sanitizeDni(entry.dni);
  if (!isValidDni(cleanDni) || !entry.nombres?.trim()) return;

  const normalized: CachedDniEntry = {
    dni: cleanDni,
    nombres: entry.nombres.trim(),
    apellidos: (entry.apellidos || '').trim(),
  };

  loadLocalStorageCache();
  memoryCache.set(cleanDni, normalized);
  persistLocalStorageCache();

  if (!syncRemote) return;

  try {
    await (supabase as any).from('dni_cache').upsert(
      {
        dni: normalized.dni,
        nombres: normalized.nombres,
        apellidos: normalized.apellidos,
        source,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'dni' }
    );
  } catch {
    // Ignore RLS/network errors on background remote cache write
  }
}

/**
 * Auto-guarda un DNI ingresado manualmente en Reservas solo si:
 * - No es un DNI ficticio/relleno (ej. 99999999, 88888888, 12345678)
 * - Tiene nombres y apellidos reales (>= 2 caracteres cada uno)
 * - No sobrescribe registros oficiales existentes en `public.dni_cache` (ignoreDuplicates: true)
 */
export async function saveManualDniToCacheIfMissing(
  entry: CachedDniEntry,
  source: string = 'manual_reservas'
): Promise<void> {
  const cleanDni = sanitizeDni(entry.dni);
  const nombres = (entry.nombres || '').trim();
  const apellidos = (entry.apellidos || '').trim();

  if (isPlaceholderDni(cleanDni) || nombres.length < 2 || apellidos.length < 2) {
    return;
  }

  loadLocalStorageCache();
  if (!memoryCache.has(cleanDni)) {
    memoryCache.set(cleanDni, { dni: cleanDni, nombres, apellidos });
    persistLocalStorageCache();
  }

  try {
    await (supabase as any).from('dni_cache').upsert(
      {
        dni: cleanDni,
        nombres,
        apellidos,
        source,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'dni', ignoreDuplicates: true }
    );
  } catch {
    // Non-blocking background cache write
  }
}
