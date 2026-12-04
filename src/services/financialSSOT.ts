import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import {
  Booking,
  VentaMostrador,
  Expense,
  Service,
  DressRental,
  DressRentalPaymentDetails,
  PaymentLog,
  BookingServiceItem,
  Employee,
  getBookingCollectedAmountCents,
  getBookingServicesWithCollectedCents,
  formatLimaDate,
} from '../types';
import { getTodayDateString, getLimaDateFromTimestamp } from '../data/initialData';

export type DateFilterType = 'hoy' | 'semana' | 'mes' | 'todo' | string;

export interface DateRangeLima {
  filterType: string;
  isExact: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  dateLabel: string;
  exactDate?: string;
}

export interface FinancialFilterOptions {
  employeeId?: string;
  employeeArea?: 'spa' | 'barberia' | 'todos';
  employeeName?: string;
}

export interface FinancialMetrics {
  // Configuración de la ventana temporal (UTC-5 America/Lima)
  dateRange: DateRangeLima;

  // Ingresos por Servicios y Desglose por Área (SSOT)
  totalIngresosCents: number;          // Total Cobrado Salón = Servicios + Ventas de Mostrador (Vestuario estrictamente aislado)
  ingresosServiciosCents: number;      // Barbería Cobrado + Spa Cobrado
  barberiaCents: number;               // Tarjeta "INGRESOS POR BARBERÍA"
  barberiaCount: number;
  spaCents: number;                    // Tarjeta "INGRESOS POR SPA"
  spaCount: number;

  // Ventas de Mostrador
  ventasMostradorCents: number;        // Tarjeta "INGRESOS POR VENTAS"
  ventasCount: number;

  // Vestuario (Aislado de forma estricta en su propio ecosistema de Modistería)
  vestuarioCents: number;
  vestuarioCount: number;

  // Egresos Operativos y Balance Neto
  totalEgresosCents: number;           // Tarjeta "TOTAL EGRESOS OPERATIVOS"
  egresosEfectivoCents: number;        // Egresos pagados en Efectivo
  egresosYapeCents: number;            // Egresos pagados por Yape / Transferencia
  egresosCount: number;
  balanceNetoCents: number;            // Tarjeta "GANANCIA NETA" / "BALANCE NETO"

  // Desglose Efectivo vs Digital (Yape / Transferencia / Porción digital de Mixtos)
  yapeDigitalCents: number;            // Ingresos brutos en YAPE (Servicios + Ventas + Vestuario)
  yapeNetoCents: number;               // yapeDigitalCents - egresosYapeCents
  yapeServiciosCents: number;          // Porción digital de Reservas (Spa + Barbería)
  yapeVentasCents: number;             // Porción digital de Ventas de Mostrador
  yapeVestuarioCents: number;          // Porción digital de Vestuario (solo alquileres, sin garantías)
  efectivoServiciosCents: number;      // Efectivo real de Reservas (Spa + Barbería)
  efectivoVentasCents: number;         // Efectivo real de Ventas de Mostrador
  efectivoVestuarioCents: number;      // Efectivo real de Vestuario (alquileres + retenciones confirmadas)
  totalIngresosEfectivoCents: number;  // Exclusivamente Efectivo (Servicios + Ventas + Vestuario)
  gananciaNetaEfectivoCents: number;   // totalIngresosEfectivoCents - egresosEfectivoCents

  // Control de Garantías (Custodia de Vestuario — aislado de ingresos y utilidad neta)
  garantiasRecibidasCents: number;     // Garantías recibidas en la fecha consultada (al entregar prenda)
  garantiasDevueltasCents: number;     // Garantías devueltas en la fecha consultada (al finalizar/devolver prenda)
  garantiasNetoDiaCents: number;       // garantiasRecibidasCents - garantiasDevueltasCents
  garantiasEnCustodiaTotalCents: number; // Fondo acumulado vigente de todas las prendas actualmente 'entregado'
  garantiasEnCustodiaCount: number;    // Cantidad de prendas en 'entregado' con garantía vigente

  // Citas y Auditoría
  citasCount: number;                  // Total citas activas en el periodo
  citasConfirmadasCount: number;       // Citas con confirmación de pago (100% o adelanto)
  saldosPorCobrarCents: number;        // Saldo pendiente por cobrar

  // Colecciones filtradas en el bloque de tiempo
  filteredBookings: Booking[];
  confirmedBookings: Booking[];        // Exclusivo para Calendario y citas con cobro confirmado
  filteredVentas: VentaMostrador[];
  filteredExpenses: Expense[];
  filteredDressRentals?: DressRental[];
}

/**
 * Determina si una reserva cuenta con confirmación financiera comprobada:
 * - No está cancelada ni expirada.
 * - Tiene pago total, parcial, adelanto mayor a cero, o estado completada/pagada.
 * Las citas 'pendientes' o 'sin_pago' (sin adelanto abonado) quedan estrictamente excluidas.
 */
export function isBookingConfirmedPayment(b: Booking): boolean {
  if (
    b.status === 'cancelada' ||
    b.status === 'cancelled' ||
    b.status === 'expirada' ||
    Boolean(b.cancelled_at) ||
    Boolean(b.expired_at)
  ) {
    return false;
  }

  // Si tiene saldo cobrado efectivo mayor a cero
  const collected = getBookingCollectedAmountCents(b);
  if (collected > 0) return true;

  // Si está confirmada/liquidada financieramente
  if (
    b.payment_status === 'total' ||
    b.payment_status === 'parcial' ||
    b.status === 'completada' ||
    b.status === 'pagado' ||
    (b.advance_amount_cents != null && b.advance_amount_cents > 0)
  ) {
    return true;
  }

  return false;
}

/**
 * Determina si un egreso está activo y es válido para cálculos contables
 * (excluye ANULADO, ELIMINADO, INACTIVO, VOIDED o voided_at).
 */
export function isExpenseActive(e: Expense): boolean {
  if (e.voided) return false;
  const statusUpper = (e.status || '').toUpperCase();
  const estadoUpper = (e.estado || '').toUpperCase();
  return (
    statusUpper !== 'ANULADO' &&
    statusUpper !== 'VOIDED' &&
    statusUpper !== 'ELIMINADO' &&
    statusUpper !== 'INACTIVO' &&
    estadoUpper !== 'ANULADO' &&
    estadoUpper !== 'ELIMINADO' &&
    estadoUpper !== 'INACTIVO'
  );
}

/**
 * Determina si una venta de mostrador está activa (no anulada)
 */
export function isVentaActive(v: VentaMostrador): boolean {
  return !v.voided;
}

/**
 * Resuelve la categoría del servicio ('barberia' | 'spa') evaluando:
 * 1. Catálogo oficial de servicios en base de datos.
 * 2. Heurística de palabras clave si no está en catálogo o fue registrado libremente.
 */
export function getServiceCategory(
  item: { service_id?: string; service_name: string },
  catalogServices: Service[]
): 'barberia' | 'spa' {
  if (item.service_id) {
    const foundById = catalogServices.find((s) => s.id === item.service_id);
    if (foundById?.category) return foundById.category;
  }

  const cleanName = (item.service_name || '').trim().toLowerCase();
  const foundByName = catalogServices.find((s) => s.name.toLowerCase().trim() === cleanName);
  if (foundByName?.category) return foundByName.category;

  const spaKeywords = [
    'spa',
    'facial',
    'masaje',
    'uña',
    'acrilic',
    'pedicure',
    'manicure',
    'manicura',
    'alisado',
    'botox',
    'maquillaje',
    'peinado',
    'pestaña',
    'ceja',
    'depil',
    'cera',
    'hilo',
    'exfolia',
    'delineado',
    'microblading',
    'microshading',
    'blanqueamiento',
    'tinte',
    'mechas',
    'balayage',
    'laceado',
    'ondulaci',
    'acripie',
    'yelitip',
    'planchado',
  ];

  if (spaKeywords.some((kw) => cleanName.includes(kw))) {
    return 'spa';
  }

  return 'barberia';
}

/**
 * Homologa la resolución de fechas en la zona horaria oficial America/Lima (UTC-5)
 */
export function resolveDateRangeLima(filter: string = 'hoy'): DateRangeLima {
  const todayStr = getTodayDateString();

  if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
    return {
      filterType: 'exact',
      isExact: true,
      startDate: filter,
      endDate: filter,
      dateLabel: filter === todayStr ? 'Hoy' : formatLimaDate(filter),
      exactDate: filter,
    };
  }

  if (filter === 'hoy') {
    return {
      filterType: 'hoy',
      isExact: true,
      startDate: todayStr,
      endDate: todayStr,
      dateLabel: 'Hoy',
      exactDate: todayStr,
    };
  }

  if (filter === 'semana') {
    const d = new Date(todayStr + 'T12:00:00');
    d.setDate(d.getDate() - 7);
    const startDate = d.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    return {
      filterType: 'semana',
      isExact: false,
      startDate,
      endDate: todayStr,
      dateLabel: 'Semana',
    };
  }

  if (filter === 'mes') {
    const d = new Date(todayStr + 'T12:00:00');
    d.setDate(d.getDate() - 30);
    const startDate = d.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    return {
      filterType: 'mes',
      isExact: false,
      startDate,
      endDate: todayStr,
      dateLabel: 'Mes',
    };
  }

  return {
    filterType: 'todo',
    isExact: false,
    startDate: '1970-01-01',
    endDate: '2099-12-31',
    dateLabel: 'Todo el Historial',
  };
}

/**
 * Desglosa el monto cobrado de una reserva en Efectivo vs Digital (Yape / Transferencia).
 * - Prioriza los registros activos de `payment_logs` vinculados a la reserva (soporta múltiples pagos y Mixto).
 * - En pagos Mixto, `cash_cents` almacena exactamente la porción en efectivo; el resto (`amount_cents - cash_cents`)
 *   corresponde a la porción digital (Yape y/o Transferencia), cubriendo los 3 casos mixtos sin error de redondeo.
 */
function splitBookingCashAndDigitalCents(
  booking: Booking,
  bookingCollectedCents: number,
  bookingLogs: PaymentLog[]
): { cashCents: number; digitalCents: number } {
  if (bookingCollectedCents <= 0) {
    return { cashCents: 0, digitalCents: 0 };
  }

  const activeLogs = bookingLogs.filter((l) => !l.voided && (l.amount_cents || 0) > 0);
  if (activeLogs.length > 0) {
    let logsCash = 0;
    let logsDigital = 0;

    for (const log of activeLogs) {
      const amt = Math.max(0, Math.round(log.amount_cents || 0));
      const method = (log.payment_method || '').trim().toLowerCase();

      if (method === 'yape' || method === 'transferencia') {
        logsDigital += amt;
      } else if (method === 'mixto') {
        const cashPart = Math.max(0, Math.min(amt, Math.round(log.cash_cents || 0)));
        const digitalPart = Math.max(0, amt - cashPart);
        logsCash += cashPart;
        logsDigital += digitalPart;
      } else {
        logsCash += amt;
      }
    }

    const logsTotal = logsCash + logsDigital;
    if (logsTotal > 0) {
      if (logsTotal === bookingCollectedCents) {
        return { cashCents: logsCash, digitalCents: logsDigital };
      }
      const proratedCash = Math.round((bookingCollectedCents * logsCash) / logsTotal);
      const clampedCash = Math.max(0, Math.min(bookingCollectedCents, proratedCash));
      return { cashCents: clampedCash, digitalCents: bookingCollectedCents - clampedCash };
    }
  }

  // Fallback directo desde las columnas de la reserva cuando no existen logs en memoria
  const method = (booking.payment_method || '').trim().toLowerCase();
  if (method === 'yape' || method === 'transferencia') {
    return { cashCents: 0, digitalCents: bookingCollectedCents };
  }
  if (method === 'mixto') {
    const cashPart = Math.max(0, Math.min(bookingCollectedCents, Math.round(booking.cash_cents || 0)));
    return { cashCents: cashPart, digitalCents: bookingCollectedCents - cashPart };
  }
  return { cashCents: bookingCollectedCents, digitalCents: 0 };
}

/**
 * Desglosa una Venta de Mostrador en Efectivo vs Digital (Yape / Transferencia / Mixto).
 */
function splitVentaCashAndDigitalCents(v: VentaMostrador): { cashCents: number; digitalCents: number } {
  const totalCents = Math.max(0, Math.round(v.total_price_cents || 0));
  if (totalCents <= 0) return { cashCents: 0, digitalCents: 0 };

  const method = (v.payment_method || '').trim().toLowerCase();
  if (method === 'yape' || method === 'transferencia') {
    return { cashCents: 0, digitalCents: totalCents };
  }
  if (method === 'mixto') {
    let rawCashCents = 0;
    if (v.cash_cents != null) {
      rawCashCents = Math.round(v.cash_cents);
    } else if (v.monto_efectivo != null) {
      rawCashCents = Math.round(Number(v.monto_efectivo) * 100);
    } else if (v.detalles_pago && typeof v.detalles_pago === 'object' && v.detalles_pago.efectivo != null) {
      rawCashCents = Math.round(Number(v.detalles_pago.efectivo) * 100);
    }
    const cashPart = Math.max(0, Math.min(totalCents, rawCashCents));
    return { cashCents: cashPart, digitalCents: totalCents - cashPart };
  }
  return { cashCents: totalCents, digitalCents: 0 };
}

/**
 * Extrae el monto digital (Yape / Transferencia / porción digital de Mixto) de un alquiler de Vestuario.
 * - Respeta la separación temporal (Adelanto en `created_at` y Saldo en `fecha_entrega`).
 * - Contabiliza exclusivamente ingresos de alquiler (nunca garantías reembolsables ni retenciones).
 */
function parseDressPaymentDetails(raw: unknown): DressRentalPaymentDetails | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as DressRentalPaymentDetails) : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? (raw as DressRentalPaymentDetails) : null;
}

function extractDigitalFromDressDetails(
  amountCents: number,
  details: DressRentalPaymentDetails | null,
  fallbackIsDigital: boolean
): number {
  if (amountCents <= 0) return 0;
  if (!details || !details.metodo) {
    return fallbackIsDigital ? amountCents : 0;
  }

  const metodo = String(details.metodo).trim().toLowerCase();
  if (metodo === 'yape' || metodo === 'transferencia') {
    return amountCents;
  }
  if (metodo === 'mixto') {
    const yapeSoles = Number(details.monto_yape || 0);
    const transfSoles = Number((details as any).monto_transferencia || 0);
    const efecSoles = Number(details.monto_efectivo || 0);

    if (yapeSoles + transfSoles > 0) {
      return Math.max(0, Math.min(amountCents, Math.round((yapeSoles + transfSoles) * 100)));
    }
    if (efecSoles > 0) {
      return Math.max(0, amountCents - Math.round(efecSoles * 100));
    }
    return 0;
  }
  return 0;
}

function getDressRentalDigitalCents(
  r: DressRental,
  adelantoCobradoCents: number,
  saldoCobradoCents: number
): number {
  let digital = 0;

  if (adelantoCobradoCents > 0) {
    const dp = parseDressPaymentDetails(r.detalles_pago);
    digital += extractDigitalFromDressDetails(adelantoCobradoCents, dp, r.origin === 'web');
  }

  if (saldoCobradoCents > 0) {
    const dpSaldo = parseDressPaymentDetails((r as any).detalles_pago_saldo);
    digital += extractDigitalFromDressDetails(saldoCobradoCents, dpSaldo, false);
  }

  return digital;
}

/**
 * MOTOR FINANCIERO CENTRALIZADO (Single Source of Truth - SSOT)
 *
 * Implementa de manera unificada:
 * 1. Filtrado riguroso por fecha (00:00:00 a 23:59:59 America/Lima UTC-5).
 * 2. Exclusión de citas no confirmadas para calendarios y cálculos.
 * 3. Desglose estricto por área (Spa vs Barbería) leyendo el detalle de cada ítem de ticket:
 *    - Si una cita contiene servicios de ambas áreas, el pago cobrado se prorratea
 *      internamente asignando el valor exacto a cada tarjeta sin inflar el total.
 * 4. Integridad contable: Ganancia Neta = Total Ingresos - Total Egresos Activos.
 */
export function calculateFinancialMetrics(params: {
  dateFilter: string;
  bookings: Booking[];
  ventasMostrador: VentaMostrador[];
  expenses: Expense[];
  services: Service[];
  dressRentals?: DressRental[];
  paymentLogs?: PaymentLog[];
  options?: FinancialFilterOptions;
}): FinancialMetrics {
  const {
    dateFilter,
    bookings,
    ventasMostrador,
    expenses,
    services,
    dressRentals = [],
    paymentLogs = [],
    options = {},
  } = params;

  const dateRange = resolveDateRangeLima(dateFilter);
  const { isExact, startDate, endDate, exactDate } = dateRange;
  const { employeeId, employeeArea, employeeName } = options;

  // 1. Filtrado de Citas en el bloque de tiempo (excluyendo canceladas y expiradas)
  const validBookings = bookings.filter((b) => {
    if (
      b.status === 'cancelada' ||
      b.status === 'cancelled' ||
      b.status === 'expirada' ||
      Boolean(b.cancelled_at) ||
      Boolean(b.expired_at)
    ) {
      return false;
    }

    const bDate = getLimaDateFromTimestamp(b.date);
    if (isExact && exactDate) {
      return bDate === exactDate;
    }
    return bDate >= startDate && bDate <= endDate;
  });

  // Citas con confirmación financiera efectiva
  const confirmedBookings = validBookings.filter((b) => isBookingConfirmedPayment(b));

  // Índice rápido de logs de pago por booking_id para desglose exacto Efectivo vs Digital
  const logsByBookingId = new Map<string, PaymentLog[]>();
  for (const log of paymentLogs) {
    if (!log.booking_id || log.voided) continue;
    const existing = logsByBookingId.get(log.booking_id);
    if (existing) {
      existing.push(log);
    } else {
      logsByBookingId.set(log.booking_id, [log]);
    }
  }

  // 2. Desglose de Ingresos por Servicios a Nivel de Ítems (Regla de Citas Mixtas)
  let barberiaCents = 0;
  let spaCents = 0;
  let barberiaCount = 0;
  let spaCount = 0;
  let efectivoServiciosCents = 0;
  let yapeServiciosCents = 0;

  validBookings.forEach((b) => {
    // REGLA DE PAGOS CONFIRMADOS:
    // Solo computar servicios de citas cuya reserva padre tenga pago confirmado
    // (estado de pago "total" / "parcial", o adelanto abonado mayor a cero).
    if (!isBookingConfirmedPayment(b)) {
      return;
    }

    const servicesWithCollected = getBookingServicesWithCollectedCents(b);
    let bookingTotalCollected = 0;
    let bookingMatchedCollected = 0;

    servicesWithCollected.forEach((srv) => {
      // Ignorar servicios sin recaudación efectiva cobrada
      if ((srv.collected_cents || 0) <= 0) {
        return;
      }

      bookingTotalCollected += srv.collected_cents;

      // FILTRADO A NIVEL DE ÍTEM (Detalle de Reserva):
      // En reservas mixtas, cada ítem puede pertenecer a un colaborador distinto.
      // Cuando haya un employeeId seleccionado, computar EXCLUSIVAMENTE los ítems de ese empleado.
      if (employeeId) {
        const srvEmployeeId =
          srv.employee_id ||
          (b.services && b.services.length === 1 ? (b as any).assigned_employee_id : undefined);

        const matchesId = Boolean(employeeId) && srvEmployeeId === employeeId;
        const matchesName =
          Boolean(employeeName) &&
          Boolean(srv.employee_name) &&
          srv.employee_name.trim().toLowerCase() === employeeName.trim().toLowerCase();

        if (!matchesId && !matchesName) {
          return;
        }
      }

      bookingMatchedCollected += srv.collected_cents;

      const itemCategory = getServiceCategory(
        { service_id: srv.service_id, service_name: srv.service_name },
        services
      );

      // Si se fuerza un área específica por el perfil del colaborador
      if (employeeArea === 'spa') {
        spaCents += srv.collected_cents;
        spaCount += 1;
      } else if (employeeArea === 'barberia') {
        barberiaCents += srv.collected_cents;
        barberiaCount += 1;
      } else if (itemCategory === 'spa') {
        spaCents += srv.collected_cents;
        spaCount += 1;
      } else {
        barberiaCents += srv.collected_cents;
        barberiaCount += 1;
      }
    });

    // Desglose Efectivo vs Digital (Yape / Transferencia) para Servicios:
    // - Si hay filtro por empleado: prorratea sobre los ítems atendidos del día (booking_date).
    // - Si es vista global (caja diaria): usa la fecha real de pago (payment_logs.created_at) abajo,
    //   y aquí solo aplica fallback para reservas históricas sin ningún registro en payment_logs.
    if (bookingMatchedCollected > 0 && bookingTotalCollected > 0) {
      const bookingLogs = logsByBookingId.get(b.id) || [];
      if (employeeId) {
        const { cashCents, digitalCents } = splitBookingCashAndDigitalCents(
          b,
          bookingTotalCollected,
          bookingLogs
        );
        if (bookingMatchedCollected === bookingTotalCollected) {
          efectivoServiciosCents += cashCents;
          yapeServiciosCents += digitalCents;
        } else {
          const empCash = Math.round((bookingMatchedCollected * cashCents) / bookingTotalCollected);
          const clampedEmpCash = Math.max(0, Math.min(bookingMatchedCollected, empCash));
          efectivoServiciosCents += clampedEmpCash;
          yapeServiciosCents += bookingMatchedCollected - clampedEmpCash;
        }
      } else if (bookingLogs.length === 0) {
        const { cashCents, digitalCents } = splitBookingCashAndDigitalCents(
          b,
          bookingTotalCollected,
          []
        );
        efectivoServiciosCents += cashCents;
        yapeServiciosCents += digitalCents;
      }
    }
  });

  // Flujo de Caja Real para Servicios (vista global): contabiliza Efectivo y YAPE
  // según la fecha exacta en que ingresó cada pago (payment_logs.created_at en America/Lima),
  // incluyendo adelantos recibidos hoy para citas futuras y saldos cobrados hoy.
  if (!employeeId) {
    const cancelledOrExpiredBookingIds = new Set<string>();
    for (const b of bookings) {
      if (
        b.status === 'cancelada' ||
        b.status === 'cancelled' ||
        b.status === 'expirada' ||
        Boolean(b.cancelled_at) ||
        Boolean(b.expired_at)
      ) {
        cancelledOrExpiredBookingIds.add(b.id);
      }
    }

    for (const log of paymentLogs) {
      if (log.voided || (log.amount_cents || 0) <= 0) continue;
      if (log.booking_id && cancelledOrExpiredBookingIds.has(log.booking_id)) continue;

      const payDate = getLimaDateFromTimestamp(log.created_at);
      const isPayInRange = isExact && exactDate
        ? payDate === exactDate
        : Boolean(startDate && endDate && payDate >= startDate && payDate <= endDate);

      if (!isPayInRange) continue;

      const amt = Math.max(0, Math.round(log.amount_cents || 0));
      const method = (log.payment_method || '').trim().toLowerCase();

      if (method === 'yape' || method === 'transferencia') {
        yapeServiciosCents += amt;
      } else if (method === 'mixto') {
        const cashPart = Math.max(0, Math.min(amt, Math.round(log.cash_cents || 0)));
        efectivoServiciosCents += cashPart;
        yapeServiciosCents += Math.max(0, amt - cashPart);
      } else {
        efectivoServiciosCents += amt;
      }
    }
  }

  const ingresosServiciosCents = barberiaCents + spaCents;

  // 3. Ventas de Mostrador (Solo aplican globalmente; 0 si se filtra por colaborador específico)
  const filteredVentas = ventasMostrador.filter((v) => {
    if (!isVentaActive(v)) return false;
    const vDate = getLimaDateFromTimestamp(v.created_at || v.fecha);
    if (isExact && exactDate) {
      return vDate === exactDate;
    }
    return vDate >= startDate && vDate <= endDate;
  });

  let ventasMostradorCents = 0;
  let efectivoVentasCents = 0;
  let yapeVentasCents = 0;

  if (!employeeId) {
    filteredVentas.forEach((v) => {
      ventasMostradorCents += v.total_price_cents || 0;
      const { cashCents, digitalCents } = splitVentaCashAndDigitalCents(v);
      efectivoVentasCents += cashCents;
      yapeVentasCents += digitalCents;
    });
  }

  // 4. Módulo de Vestuario (AISLAMIENTO FINANCIERO ESTRICTO)
  // Las finanzas de Vestuario cuentan con su propio ecosistema independiente
  // y bajo ninguna circunstancia se mezclan con los ingresos generales del salón ni con la Ganancia Neta.
  // Reglas de Negocio SSOT:
  // - Cobros base: recaudación efectiva por alquileres registrados en la fecha consultada (excluye anulados).
  // - Regla estricta para la Garantía: Los fondos de "Garantías en Custodia" NO deben considerarse ingresos de forma predeterminada.
  // - El monto de una garantía solo debe sumarse única y exclusivamente cuando el proceso de la orden
  //   cambie su estado a "finalizado" (o culminado) Y se confirme que dicha garantía se retiene a favor del local
  //   (no devuelta al cliente por daños/retrasos).
  let vestuarioCents = 0;
  let vestuarioCount = 0;
  let efectivoVestuarioCents = 0;
  let yapeVestuarioCents = 0;
  let garantiasRecibidasCents = 0;
  let garantiasDevueltasCents = 0;
  let garantiasEnCustodiaTotalCents = 0;
  let garantiasEnCustodiaCount = 0;
  const filteredDressRentals: DressRental[] = [];

  if (!employeeId) {
    dressRentals.forEach((r) => {
      if (r.status === 'anulado') return;

      // Control de Garantías (Custodia independiente por fecha real de ingreso/devolución)
      const gCents = Math.max(0, r.guarantee_cents || 0);
      if (r.status === 'entregado' && gCents > 0) {
        garantiasEnCustodiaTotalCents += gCents;
        garantiasEnCustodiaCount += 1;
      }

      if ((r.status === 'entregado' || r.status === 'finalizado') && gCents > 0) {
        const guaranteeInTimestamp =
          r.fecha_entrega || r.delivery_date || (r.is_immediate_delivery ? r.created_at : '');
        if (guaranteeInTimestamp) {
          const guaranteeInDate = getLimaDateFromTimestamp(guaranteeInTimestamp);
          const isGuaranteeInRange = isExact && exactDate
            ? guaranteeInDate === exactDate
            : Boolean(startDate && endDate && guaranteeInDate >= startDate && guaranteeInDate <= endDate);
          if (isGuaranteeInRange) {
            garantiasRecibidasCents += gCents;
          }
        }
      }

      if (r.status === 'finalizado' && gCents > 0) {
        const returnedCents =
          r.guarantee_returned_cents != null
            ? Math.max(0, r.guarantee_returned_cents)
            : r.garantia_devuelta != null
              ? Math.max(0, Math.round(Number(r.garantia_devuelta) * 100))
              : Math.max(0, gCents - (r.penalty_cents || 0));

        if (returnedCents > 0) {
          const returnTimestamp =
            r.fecha_devolucion || r.actual_return_date || r.updated_at || '';
          if (returnTimestamp) {
            const returnDate = getLimaDateFromTimestamp(returnTimestamp);
            const isReturnInRange = isExact && exactDate
              ? returnDate === exactDate
              : Boolean(startDate && endDate && returnDate >= startDate && returnDate <= endDate);
            if (isReturnInRange) {
              garantiasDevueltasCents += returnedCents;
            }
          }
        }
      }

      // a) Separación temporal de ingresos: Adelanto (día de reserva) vs. Saldo (día de entrega/recojo)
      // 1. Ingreso de Adelanto: Se computa en la fecha en que se creó la reserva
      const creationDate = getLimaDateFromTimestamp(r.created_at || r.fecha_emision_ticket || '');
      const isCreationInRange = isExact && exactDate
        ? creationDate === exactDate
        : Boolean(startDate && endDate && creationDate >= startDate && creationDate <= endDate);

      let adelantoCobrado = 0;
      if (isCreationInRange) {
        if (r.is_immediate_delivery) {
          adelantoCobrado = r.rental_price_cents || 0;
        } else {
          adelantoCobrado = r.advance_cents || 0;
        }
      }

      // 2. Ingreso de Saldo restante: Se computa en la fecha de entrega / recojo (fecha_entrega)
      let saldoCobrado = 0;
      const isDeliveredOrFinalized = r.status === 'entregado' || r.status === 'finalizado';
      const pickupTimestamp = r.fecha_entrega || r.delivery_date;

      if (isDeliveredOrFinalized && pickupTimestamp && !r.is_immediate_delivery) {
        const pickupDate = getLimaDateFromTimestamp(pickupTimestamp);
        const isPickupInRange = isExact && exactDate
          ? pickupDate === exactDate
          : Boolean(startDate && endDate && pickupDate >= startDate && pickupDate <= endDate);

        if (isPickupInRange) {
          const totalAlquiler = r.rental_price_cents || 0;
          const adelantoInicial = r.advance_cents || 0;
          saldoCobrado = Math.max(0, totalAlquiler - adelantoInicial);
        }
      }

      const cobradoBase = adelantoCobrado + saldoCobrado;

      // Porción digital (Yape / Transferencia / Mixto) exclusiva de ingresos de alquiler (sin garantías)
      const digitalVestuarioItem = cobradoBase > 0
        ? getDressRentalDigitalCents(r, adelantoCobrado, saldoCobrado)
        : 0;
      yapeVestuarioCents += digitalVestuarioItem;

      // b) Garantías Retenidas (Regla estricta de exclusión de custodia):
      // Las garantías en custodia (ej. guarantee_cents mientras está reservado/entregado) NO se consideran ingresos.
      // ÚNICA Y EXCLUSIVAMENTE cuando el proceso cambie a 'finalizado' y se confirme retención (penalidad por daños/mora).
      let retencionCobrada = 0;
      if (r.status === 'finalizado') {
        const retencionCents = (r.penalty_cents != null && r.penalty_cents > 0)
          ? r.penalty_cents
          : (r.garantia_retenida != null && r.garantia_retenida > 0)
            ? Math.round(r.garantia_retenida * 100)
            : 0;

        if (retencionCents > 0) {
          const finalizedDate = getLimaDateFromTimestamp(
            r.actual_return_date || r.updated_at || r.created_at || ''
          );
          const isFinalizedInRange = isExact && exactDate
            ? finalizedDate === exactDate
            : Boolean(startDate && endDate && finalizedDate >= startDate && finalizedDate <= endDate);

          if (isFinalizedInRange) {
            retencionCobrada = retencionCents;
          }
        }
      }

      // Efectivo real de Vestuario = porción en efectivo del alquiler + retenciones confirmadas por daños/mora
      efectivoVestuarioCents += Math.max(0, cobradoBase - digitalVestuarioItem) + retencionCobrada;

      const totalItemCents = cobradoBase + retencionCobrada;
      if (totalItemCents > 0 || isCreationInRange) {
        vestuarioCents += totalItemCents;
        vestuarioCount += 1;
        filteredDressRentals.push(r);
      }
    });
  }

  // 5. Total Ingresos Cobrados de Salón (Servicios Spa/Barbería + Ventas Mostrador)
  // AISLAMIENTO ESTRICTO: Vestuario NO se suma ni cruza con finanzas del salón
  const totalIngresosCents = ingresosServiciosCents + ventasMostradorCents;

  // Consolidado Digital Total (YAPE: Servicios + Ventas + Vestuario)
  const yapeDigitalCents = yapeServiciosCents + yapeVentasCents + yapeVestuarioCents;

  // Total Ingresos Cobrados Exclusivamente en Efectivo (Servicios + Ventas + Vestuario)
  const totalIngresosEfectivoCents =
    efectivoServiciosCents + efectivoVentasCents + efectivoVestuarioCents;

  // 6. Egresos Operativos Activos (excluye estrictamente ANULADOS)
  const filteredExpenses = expenses.filter((e) => {
    if (!isExpenseActive(e)) return false;
    const eDate = getLimaDateFromTimestamp(e.date || e.created_at);
    if (isExact && exactDate) {
      return eDate === exactDate;
    }
    return eDate >= startDate && eDate <= endDate;
  });

  let egresosEfectivoCents = 0;
  let egresosYapeCents = 0;
  if (!employeeId) {
    filteredExpenses.forEach((e) => {
      const amt = e.amount_cents || 0;
      const pm = (e.payment_method || 'efectivo').toLowerCase();
      if (pm === 'yape' || pm === 'transferencia') {
        egresosYapeCents += amt;
      } else {
        egresosEfectivoCents += amt;
      }
    });
  }
  const totalEgresosCents = egresosEfectivoCents + egresosYapeCents;

  // 7. Balance Neto de Caja / Ganancia Neta (cada egreso descuenta de su medio de pago real)
  const balanceNetoCents = totalIngresosCents - totalEgresosCents;
  const gananciaNetaEfectivoCents = totalIngresosEfectivoCents - egresosEfectivoCents;
  const yapeNetoCents = yapeDigitalCents - egresosYapeCents;
  const garantiasNetoDiaCents = garantiasRecibidasCents - garantiasDevueltasCents;

  // 8. Saldos por Cobrar
  const saldosPorCobrarCents = validBookings.reduce((acc, b) => {
    const collected = getBookingCollectedAmountCents(b);
    const activeTotal = (b.services && b.services.length > 0)
      ? b.services.reduce((sum, s) => sum + (s.price_cents || 0), 0)
      : (b.total_price_cents || 0);
    const saldo = Math.max(0, activeTotal - collected);
    return acc + saldo;
  }, 0);

  return {
    dateRange,
    totalIngresosCents,
    ingresosServiciosCents,
    barberiaCents,
    barberiaCount,
    spaCents,
    spaCount,
    ventasMostradorCents,
    ventasCount: filteredVentas.length,
    vestuarioCents,
    vestuarioCount,
    totalEgresosCents,
    egresosEfectivoCents,
    egresosYapeCents,
    egresosCount: filteredExpenses.length,
    balanceNetoCents,
    yapeDigitalCents,
    yapeNetoCents,
    yapeServiciosCents,
    yapeVentasCents,
    yapeVestuarioCents,
    efectivoServiciosCents,
    efectivoVentasCents,
    efectivoVestuarioCents,
    totalIngresosEfectivoCents,
    gananciaNetaEfectivoCents,
    garantiasRecibidasCents,
    garantiasDevueltasCents,
    garantiasNetoDiaCents,
    garantiasEnCustodiaTotalCents,
    garantiasEnCustodiaCount,
    citasCount: validBookings.length,
    citasConfirmadasCount: confirmedBookings.length,
    saldosPorCobrarCents,
    filteredBookings: validBookings,
    confirmedBookings,
    filteredVentas,
    filteredExpenses,
    filteredDressRentals,
  };
}

/**
 * React Hook SSOT para ser consumido en cualquier componente del sistema
 */
export function useFinancialSSOT(
  dateFilter: string = 'hoy',
  options?: FinancialFilterOptions
): FinancialMetrics {
  const { bookings, ventasMostrador, expenses, services, dressRentals, paymentLogs, employees } = useApp();
  const empId = options?.employeeId;
  const empArea = options?.employeeArea;
  const empName =
    options?.employeeName ||
    (empId ? employees.find((e) => e.id === empId)?.full_name : undefined);

  return useMemo(() => {
    return calculateFinancialMetrics({
      dateFilter,
      bookings,
      ventasMostrador,
      expenses,
      services,
      dressRentals,
      paymentLogs,
      options: { employeeId: empId, employeeArea: empArea, employeeName: empName },
    });
  }, [
    dateFilter,
    bookings,
    ventasMostrador,
    expenses,
    services,
    dressRentals,
    paymentLogs,
    empId,
    empArea,
    empName,
  ]);
}
