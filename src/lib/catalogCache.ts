import { Service, Product, WardrobeItem, Employee } from '../types';

interface CatalogSnapshot {
  updatedAt: number;
  services?: Service[];
  products?: Product[];
  employees?: Employee[];
  wardrobe?: WardrobeItem[];
}

const CATALOG_CACHE_KEY = 'acicalados_catalog_swr_v1';
const CATALOG_TTL_MS = 30 * 60 * 1000; // 30 minutos para hidratación instantánea (siempre revalida en background)

let cachedSnapshotMem: CatalogSnapshot | null | undefined = undefined;

export function readCatalogCache(): CatalogSnapshot | null {
  if (cachedSnapshotMem !== undefined) return cachedSnapshotMem;
  if (typeof window === 'undefined') {
    cachedSnapshotMem = null;
    return null;
  }
  try {
    const raw = window.localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) {
      cachedSnapshotMem = null;
      return null;
    }
    const parsed = JSON.parse(raw) as CatalogSnapshot;
    if (!parsed || typeof parsed.updatedAt !== 'number') {
      cachedSnapshotMem = null;
      return null;
    }
    if (Date.now() - parsed.updatedAt > CATALOG_TTL_MS) {
      window.localStorage.removeItem(CATALOG_CACHE_KEY);
      cachedSnapshotMem = null;
      return null;
    }
    cachedSnapshotMem = parsed;
    return parsed;
  } catch {
    cachedSnapshotMem = null;
    return null;
  }
}

export function writeCatalogCache(partial: Partial<Omit<CatalogSnapshot, 'updatedAt'>>): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = readCatalogCache() || { updatedAt: Date.now() };
    const next: CatalogSnapshot = {
      ...prev,
      ...partial,
      updatedAt: Date.now(),
    };
    cachedSnapshotMem = next;
    window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Si localStorage excede cuota (ej. 1,300+ vestidos), guardar al menos los catálogos ligeros
    try {
      const prev = cachedSnapshotMem || { updatedAt: Date.now() };
      const lightweight: CatalogSnapshot = {
        updatedAt: Date.now(),
        services: partial.services ?? prev.services,
        products: partial.products ?? prev.products,
        employees: partial.employees ?? prev.employees,
      };
      cachedSnapshotMem = lightweight;
      window.localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(lightweight));
    } catch {
      // Ignorar si el navegador bloquea storage
    }
  }
}
