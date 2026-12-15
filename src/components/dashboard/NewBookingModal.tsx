import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Service, Employee, formatSoles, BusinessCategory, Booking } from '../../types';
import { getTodayDateString } from '../../data/initialData';
import {
  checkEmployeeAvailability,
  getEligibleEmployeesForService,
  timeToMinutes,
  minutesToTime,
  BUSINESS_HOURS,
} from '../../lib/bookingAvailability';
import {
  sanitizePhone,
  sanitizeDni,
  handleNumericKeyDown,
  PHONE_PLACEHOLDER,
  DNI_PLACEHOLDER,
} from '../../lib/validators';
import { consultarDniReservasApi } from '../../lib/consultaDniReservas';
import { isPlaceholderDni, saveManualDniToCacheIfMissing } from '../../lib/dniCache';
import { supabase } from '../../lib/supabase/client';
import {
  Plus,
  X,
  Search,
  Scissors,
  Sparkles,
  Calendar,
  Clock,
  User,
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  CreditCard,
  Smartphone,
  Layers,
  Check,
  Building2,
  Loader2,
} from 'lucide-react';

interface NewBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const NewBookingModal: React.FC<NewBookingModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const {
    services,
    employees,
    employeeBlocks,
    bookings,
    currentRole,
    addBooking,
    openTicketModal,
  } = useApp();

  const todayStr = getTodayDateString();

  const getDeviceCurrentTime = () => {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  };

  // 1. Datos del Cliente (DNI obligatorio primero + Nombres y Apellidos separados)
  const [clientDni, setClientDni] = useState('');
  const [clientFirstName, setClientFirstName] = useState('');
  const [clientLastName, setClientLastName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [dniError, setDniError] = useState(false);
  const [firstNameError, setFirstNameError] = useState(false);
  const [lastNameError, setLastNameError] = useState(false);

  // Consulta de DNI exclusiva del módulo de Reservas
  const [isSearchingDni, setIsSearchingDni] = useState(false);
  const [dniFeedback, setDniFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);
  const lastAutoSearchedDniRef = useRef<string>('');

  const fullClientName = `${clientFirstName.trim()} ${clientLastName.trim()}`.trim();

  const handleConsultarDni = useCallback(async (overrideDni?: string) => {
    const cleanDni = sanitizeDni(typeof overrideDni === 'string' ? overrideDni : clientDni);
    if (cleanDni.length !== 8) {
      setDniError(true);
      setDniFeedback({
        type: 'warning',
        message: 'El DNI debe contener exactamente 8 dígitos numéricos.',
      });
      return;
    }

    lastAutoSearchedDniRef.current = cleanDni;
    setIsSearchingDni(true);
    setDniError(false);
    setDniFeedback(null);

    try {
      const res = await consultarDniReservasApi(cleanDni);
      if (res.success && res.nombres) {
        setClientFirstName(res.nombres);
        setClientLastName(res.apellidos || '');
        setFirstNameError(false);
        if (res.apellidos) setLastNameError(false);
        setDniFeedback({
          type: 'success',
          message: `✓ Datos encontrados: ${res.nombres} ${res.apellidos || ''}`.trim(),
        });
      } else {
        setDniFeedback({
          type: 'warning',
          message: res.message || 'DNI no encontrado. Puedes ingresar los datos manualmente.',
        });
      }
    } catch (err: any) {
      console.error('Error al consultar DNI en Reservas:', err);
      setDniFeedback({
        type: 'warning',
        message: 'No se pudo conectar con el servicio. Ingresa los datos manualmente.',
      });
    } finally {
      setIsSearchingDni(false);
    }
  }, [clientDni]);

  // Auto-búsqueda al completar los 8 dígitos válidos del DNI (sin requerir clic en la lupa)
  useEffect(() => {
    if (!isOpen) {
      lastAutoSearchedDniRef.current = '';
      return;
    }
    const cleanDni = sanitizeDni(clientDni);
    if (cleanDni.length < 8) {
      lastAutoSearchedDniRef.current = '';
      return;
    }
    if (cleanDni.length === 8 && !isPlaceholderDni(cleanDni) && lastAutoSearchedDniRef.current !== cleanDni) {
      void handleConsultarDni(cleanDni);
    }
  }, [clientDni, isOpen, handleConsultarDni]);

  // 2. Filtros y Búsqueda de Servicios
  const [categoryFilter, setCategoryFilter] = useState<'todos' | 'barberia' | 'spa'>('todos');
  const [serviceSearch, setServiceSearch] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);

  // 3. Fecha, Hora y Asignación
  const [date, setDate] = useState(todayStr);
  const [startTime, setStartTime] = useState(getDeviceCurrentTime);
  const [assignmentMode, setAssignmentMode] = useState<'auto' | 'manual'>('auto');
  const [serviceAssignments, setServiceAssignments] = useState<Record<string, string>>({});
  const [allowOverbooking, setAllowOverbooking] = useState<boolean>(false);

  // Carga reactiva de citas frescas desde Supabase para la fecha seleccionada
  const [dateBookings, setDateBookings] = useState<Booking[]>([]);
  const [isLoadingDateBookings, setIsLoadingDateBookings] = useState(false);

  useEffect(() => {
    if (!isOpen || !date) return;
    let isCancelled = false;

    const fetchDateBookings = async () => {
      try {
        setIsLoadingDateBookings(true);
        const { data: dbData, error } = await supabase
          .from('bookings')
          .select('*, booking_services(*)')
          .eq('booking_date', date);

        if (error) {
          console.warn('Error al consultar citas de la fecha en Supabase:', error);
          return;
        }

        if (!isCancelled && dbData) {
          const mapped: Booking[] = dbData.map((b: any) => ({
            id: b.id,
            code: b.booking_code,
            client_name: `${b.client_first_name || ''} ${b.client_last_name || ''}`.trim(),
            client_phone: sanitizePhone(b.client_phone) || '',
            client_email: b.client_email || '',
            client_dni: sanitizeDni(b.client_dni) || '',
            date: b.booking_date,
            start_time: b.start_time?.substring(0, 5) || '10:00',
            end_time: b.end_time?.substring(0, 5) || '11:00',
            type: b.service_type as any,
            assigned_employee_id: b.assigned_employee_id || null,
            services: b.booking_services ? b.booking_services.map((bs: any) => {
              const assignedEmpId = bs.assigned_employee_id || b.assigned_employee_id || '';
              const srvStart = (bs.hora_inicio || bs.start_time || b.start_time)?.substring(0, 5) || '10:00';
              const srvDuration = bs.duration_minutes || 30;
              const calcEnd = minutesToTime(timeToMinutes(srvStart) + srvDuration);
              const rawEnd = (bs.hora_fin || bs.end_time)?.substring(0, 5) || calcEnd;
              const effectiveEnd = (timeToMinutes(rawEnd) - timeToMinutes(srvStart) > srvDuration + 5) ? calcEnd : rawEnd;
              return {
                id: bs.id,
                service_id: bs.service_id || '',
                service_name: bs.service_name,
                employee_id: assignedEmpId,
                employee_name: bs.assigned_employee_name || '',
                price_cents: bs.service_price_cents,
                duration_minutes: srvDuration,
                hora_inicio: srvStart,
                hora_fin: effectiveEnd,
                start_time: srvStart,
                end_time: effectiveEnd,
                status: bs.status || (bs.liberado_at ? 'completada' : 'confirmada'),
                liberado_at: bs.liberado_at || undefined,
                solicitud_eliminacion: Boolean(bs.solicitud_eliminacion),
                advance_amount_cents: bs.advance_amount_cents || 0,
              };
            }) : [],
            total_price_cents: b.total_price_cents,
            advance_amount_cents: b.advance_amount_cents || 0,
            payment_status: b.payment_status as any,
            created_at: b.created_at,
            confirmed_at: b.confirmed_at || undefined,
            completed_at: b.completed_at || undefined,
            cancelled_at: b.cancelled_at || undefined,
            expired_at: b.expired_at || undefined,
            status: b.cancelled_at
              ? 'cancelada'
              : b.expired_at
              ? 'expirada'
              : b.completed_at
              ? 'completada'
              : b.confirmed_at
              ? 'confirmada'
              : 'pendiente',
          }));
          setDateBookings(mapped);
        }
      } catch (err) {
        console.error('Error fetching date bookings:', err);
      } finally {
        if (!isCancelled) setIsLoadingDateBookings(false);
      }
    };

    fetchDateBookings();
    return () => {
      isCancelled = true;
    };
  }, [isOpen, date]);

  // Combinación en tiempo real de reservas en memoria y reservas frescas de Supabase para esta fecha
  const effectiveBookings = useMemo(() => {
    const bookingMap = new Map<string, Booking>();
    for (const b of dateBookings) {
      bookingMap.set(b.id, b);
    }
    for (const b of bookings) {
      bookingMap.set(b.id, b);
    }
    return Array.from(bookingMap.values());
  }, [bookings, dateBookings]);

  // 4. Modalidades y Métodos de Pago
  const [paymentType, setPaymentType] = useState<'sin_pago' | 'completo' | 'adelanto'>('sin_pago');
  const [singleMethod, setSingleMethod] = useState<'efectivo' | 'yape' | 'transferencia'>('efectivo');
  
  // Pago Mixto (solo en Pago Completo)
  const [isMixto, setIsMixto] = useState<boolean>(false);
  const [mixtoCombination, setMixtoCombination] = useState<
    'efectivo_yape' | 'efectivo_transferencia' | 'yape_transferencia'
  >('efectivo_yape');
  const [mixtoAmount1, setMixtoAmount1] = useState<string>('');
  const [mixtoAmount2, setMixtoAmount2] = useState<string>('');

  // Pago de Adelanto
  const [advanceAmountInput, setAdvanceAmountInput] = useState<string>('');

  // Estado de error general o envío
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reset de formulario al abrir el modal (estado inicial limpio, sin servicios preseleccionados y hora actual)
  useEffect(() => {
    if (isOpen) {
      setDniError(false);
      setFirstNameError(false);
      setLastNameError(false);
      setDniFeedback(null);
      setSubmitError(null);
      setSelectedServiceIds([]);
      setServiceAssignments({});
      setStartTime(getDeviceCurrentTime());
    }
  }, [isOpen]);

  // Servicios seleccionados completos
  const selectedServicesList = useMemo(() => {
    return services.filter((s) => selectedServiceIds.includes(s.id));
  }, [services, selectedServiceIds]);

  // Precio total sumado
  const totalPriceCents = useMemo(() => {
    return selectedServicesList.reduce((acc, s) => acc + (s.price_cents || 0), 0);
  }, [selectedServicesList]);

  const totalPriceSoles = totalPriceCents / 100;


  // Filtrado de servicios para la lista con ordenamiento determinista
  const filteredServices = useMemo(() => {
    return services
      .filter((srv) => {
        if (!srv.active) return false;
        if (categoryFilter === 'barberia' && srv.category !== 'barberia') return false;
        if (categoryFilter === 'spa' && srv.category !== 'spa') return false;
        if (serviceSearch.trim()) {
          const q = serviceSearch.toLowerCase();
          return (
            srv.name.toLowerCase().includes(q) ||
            (srv.description && srv.description.toLowerCase().includes(q))
          );
        }
        return true;
      })
      .sort((a, b) => {
        const sortA = a.sort_order ?? 0;
        const sortB = b.sort_order ?? 0;
        if (sortA !== sortB) return sortA - sortB;
        return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
      });
  }, [services, categoryFilter, serviceSearch]);

  // Toggle de selección de servicio (toggle puro: permite deselección total)
  const toggleServiceSelection = (srvId: string) => {
    setSelectedServiceIds((prev) => {
      const exists = prev.includes(srvId);
      if (exists) {
        setServiceAssignments((curr) => {
          if (!curr[srvId]) return curr;
          const next = { ...curr };
          delete next[srvId];
          return next;
        });
        return prev.filter((id) => id !== srvId);
      } else {
        return [...prev, srvId];
      }
    });
  };

  // Colaboradores activos aptos (excluyendo recepcionistas puros)
  const availableEmployeesList = useMemo(() => {
    return employees.filter(
      (e) =>
        e.active &&
        e.type !== 'recepcionista' &&
        e.type !== 'vestuario' &&
        e.type !== 'modista' &&
        e.role !== 'recepcionista' &&
        (e.role as any) !== 'vestuario_admin'
    );
  }, [employees]);

  // Carga laboral de cada especialista en la fecha seleccionada
  const employeeWorkloads = useMemo(() => {
    const workloads: Record<string, number> = {};
    for (const emp of availableEmployeesList) {
      const activeCount = effectiveBookings.filter((b) => {
        if (b.date !== date) return false;
        if (
          b.cancelled_at ||
          b.status === 'cancelada' ||
          b.expired_at ||
          b.status === 'expirada' ||
          b.completed_at ||
          b.status === 'completada' ||
          b.status === 'culminada'
        ) {
          return false;
        }

        if (b.services && b.services.length > 0) {
          return b.services.some(
            (s) =>
              !s.liberado_at &&
              s.status !== 'completada' &&
              (s as any).status !== 'culminada' &&
              s.employee_id === emp.id
          );
        }

        return (b as any).assigned_employee_id === emp.id;
      }).length;
      workloads[emp.id] = activeCount;
    }
    return workloads;
  }, [availableEmployeesList, effectiveBookings, date]);

  // Programación simultánea (paralela) de cada servicio seleccionado:
  // 1. Asignación automática óptima por servicio (Modo Auto)
  const autoAssignedByService = useMemo(() => {
    const result: Record<string, Employee | null> = {};
    const assignedIds = new Set<string>();

    for (const srv of selectedServicesList) {
      const eligible = getEligibleEmployeesForService(srv, availableEmployeesList);
      const candidates = eligible.length > 0 ? eligible : availableEmployeesList;
      const duration = srv.duration_minutes || 30;

      // Ordenar priorizando:
      // 1. Que no esté ya asignado a otro servicio en esta cita (repartir tareas si hay personal)
      // 2. Disponibilidad en tiempo real a la hora de inicio base
      // 3. Menor carga laboral del día
      const sorted = [...candidates].sort((a, b) => {
        const aAssigned = assignedIds.has(a.id) ? 1 : 0;
        const bAssigned = assignedIds.has(b.id) ? 1 : 0;
        if (aAssigned !== bAssigned) return aAssigned - bAssigned;

        const aAvail = checkEmployeeAvailability({
          employee: a,
          date,
          startTime,
          durationMinutes: duration,
          bookings: effectiveBookings,
          employeeBlocks,
        }).isAvailable ? 1 : 0;

        const bAvail = checkEmployeeAvailability({
          employee: b,
          date,
          startTime,
          durationMinutes: duration,
          bookings: effectiveBookings,
          employeeBlocks,
        }).isAvailable ? 1 : 0;

        if (aAvail !== bAvail) return bAvail - aAvail;

        const aLoad = employeeWorkloads[a.id] || 0;
        const bLoad = employeeWorkloads[b.id] || 0;
        return aLoad - bLoad;
      });

      const chosen = sorted[0] || null;
      result[srv.id] = chosen;
      if (chosen) {
        assignedIds.add(chosen.id);
      }
    }

    return result;
  }, [
    selectedServicesList,
    availableEmployeesList,
    startTime,
    date,
    effectiveBookings,
    employeeBlocks,
    employeeWorkloads,
  ]);

  // 2. Lógica Inteligente de Programación (Consecutiva Automática para misma especialista vs Simultánea para diferentes)
  const scheduledServices = useMemo(() => {
    const baseStartMin = timeToMinutes(startTime);
    // Rastreador del próximo minuto disponible por cada especialista en esta reserva
    const empNextMin: Record<string, number> = {};

    return selectedServicesList.map((srv, index) => {
      // Determinar especialista efectivo para este servicio
      let assignedEmp: Employee | null = null;
      if (assignmentMode === 'manual') {
        const manualEmpId = serviceAssignments[srv.id];
        if (manualEmpId) {
          assignedEmp = availableEmployeesList.find((e) => e.id === manualEmpId) || null;
        } else {
          const eligible = getEligibleEmployeesForService(srv, availableEmployeesList);
          assignedEmp = (eligible.length > 0 ? eligible[0] : availableEmployeesList[0]) || null;
        }
      } else {
        assignedEmp = autoAssignedByService[srv.id] || null;
      }

      // Regla de Cascada Inteligente:
      // - Si se asignan servicios a DIFERENTES trabajadores: todos inician simultáneamente a la hora base.
      // - Si se asigna a la MISMA especialista para 2 o más servicios: se acomodan en cascada continua (uno tras otro).
      const empKey = assignedEmp ? assignedEmp.id : `__unassigned__${srv.id}`;
      const srvStartMin = empNextMin[empKey] ?? baseStartMin;
      const duration = srv.duration_minutes || 30;
      const srvEndMin = srvStartMin + duration;

      // Actualizar el puntero horario para este colaborador
      empNextMin[empKey] = srvEndMin;

      return {
        service: srv,
        index,
        employee: assignedEmp,
        startTime: minutesToTime(srvStartMin),
        endTime: minutesToTime(srvEndMin),
        durationMinutes: duration,
      };
    });
  }, [
    selectedServicesList,
    startTime,
    assignmentMode,
    serviceAssignments,
    availableEmployeesList,
    autoAssignedByService,
  ]);

  // Hora de fin calculada de la cita (momento en que concluye el último servicio de la cadena)
  const calculatedEndTime = useMemo(() => {
    if (scheduledServices.length === 0) return startTime;
    const maxEndMin = Math.max(...scheduledServices.map((s) => timeToMinutes(s.endTime)));
    return minutesToTime(maxEndMin);
  }, [scheduledServices, startTime]);

  // Duración total de estadía del cliente (desde startTime hasta que culmina el último servicio)
  const totalDurationMinutes = useMemo(() => {
    if (scheduledServices.length === 0) return 0;
    const baseStartMin = timeToMinutes(startTime);
    const maxEndMin = Math.max(...scheduledServices.map((s) => timeToMinutes(s.endTime)));
    return Math.max(0, maxEndMin - baseStartMin);
  }, [scheduledServices, startTime]);

  // Tipo de reserva (barberia, spa, mixto, multiple)
  const bookingCategoryType = useMemo((): BusinessCategory => {
    // Si hay 2 o más servicios y al menos una especialista tiene 2 o más servicios asignados en cascada:
    if (scheduledServices.length >= 2) {
      const empCounts: Record<string, number> = {};
      for (const item of scheduledServices) {
        if (item.employee?.id) {
          empCounts[item.employee.id] = (empCounts[item.employee.id] || 0) + 1;
          if (empCounts[item.employee.id] >= 2) {
            return 'multiple';
          }
        }
      }
    }

    const hasBarberia = selectedServicesList.some((s) => s.category === 'barberia');
    const hasSpa = selectedServicesList.some((s) => s.category === 'spa');
    if (hasBarberia && hasSpa) return 'mixto';
    if (hasSpa) return 'spa';
    return 'barberia';
  }, [scheduledServices, selectedServicesList]);

  // Colaborador efectivo asignado a cada servicio
  const getEffectiveEmployeeForService = useCallback(
    (serviceId: string): Employee | null => {
      const scheduledItem = scheduledServices.find((s) => s.service.id === serviceId);
      if (scheduledItem?.employee) return scheduledItem.employee;

      if (assignmentMode === 'auto') {
        return autoAssignedByService[serviceId] || null;
      }
      const manualEmpId = serviceAssignments[serviceId];
      if (manualEmpId) {
        const found = availableEmployeesList.find((e) => e.id === manualEmpId);
        if (found) return found;
      }
      return autoAssignedByService[serviceId] || null;
    },
    [scheduledServices, assignmentMode, autoAssignedByService, serviceAssignments, availableEmployeesList]
  );

  // Consulta de disponibilidad de un colaborador para un servicio determinado
  const getServiceAvailability = useCallback(
    (item: { service: Service; startTime: string; durationMinutes: number }, emp: Employee | null) => {
      if (!emp) {
        return { isAvailable: false, message: 'No hay especialista asignado' };
      }
      return checkEmployeeAvailability({
        employee: emp,
        date,
        startTime: item.startTime,
        durationMinutes: item.durationMinutes,
        bookings: effectiveBookings,
        employeeBlocks,
      });
    },
    [date, effectiveBookings, employeeBlocks]
  );

  // Manejo de importes en Pago Mixto
  useEffect(() => {
    if (paymentType === 'completo' && isMixto) {
      const half = Math.floor(totalPriceSoles / 2);
      const remainder = Number((totalPriceSoles - half).toFixed(2));
      setMixtoAmount1(half.toString());
      setMixtoAmount2(remainder.toString());
    }
  }, [paymentType, isMixto, totalPriceSoles]);

  // Validación de suma en Pago Mixto
  const mixtoSum = useMemo(() => {
    const a1 = parseFloat(mixtoAmount1) || 0;
    const a2 = parseFloat(mixtoAmount2) || 0;
    return Number((a1 + a2).toFixed(2));
  }, [mixtoAmount1, mixtoAmount2]);

  const isMixtoSumValid = useMemo(() => {
    if (paymentType !== 'completo' || !isMixto) return true;
    return Math.abs(mixtoSum - totalPriceSoles) < 0.01;
  }, [paymentType, isMixto, mixtoSum, totalPriceSoles]);

  // Autocompletado del segundo monto en mixto al tipear el primero
  const handleMixtoAmount1Change = (val: string) => {
    setMixtoAmount1(val);
    const num = parseFloat(val);
    if (!isNaN(num) && num >= 0 && num <= totalPriceSoles) {
      const diff = Number((totalPriceSoles - num).toFixed(2));
      setMixtoAmount2(diff.toString());
    }
  };

  // Validación del monto de adelanto
  const advanceAmountNum = parseFloat(advanceAmountInput) || 0;
  const isAdvanceAmountValid = useMemo(() => {
    if (paymentType !== 'adelanto') return true;
    return advanceAmountNum > 0 && advanceAmountNum <= totalPriceSoles;
  }, [paymentType, advanceAmountNum, totalPriceSoles]);

  // Verificación de asignación completa y sin conflictos
  const allServicesAssigned = useMemo(() => {
    if (scheduledServices.length === 0) return false;
    return scheduledServices.every((item) => {
      const emp = getEffectiveEmployeeForService(item.service.id);
      return emp !== null;
    });
  }, [scheduledServices, getEffectiveEmployeeForService]);

  // 1. Validación Estricta de Bloques Consecutivos (Control de "Huecos" y Colisiones Futuras)
  const blockAvailabilityConflicts = useMemo(() => {
    const conflicts: Array<{
      employee: Employee;
      items: typeof scheduledServices;
      blockStartTime: string;
      blockEndTime: string;
      totalDurationMinutes: number;
      message: string;
    }> = [];

    // Agrupar servicios programados por colaborador
    const empGroups: Record<string, { employee: Employee; items: typeof scheduledServices }> = {};
    for (const item of scheduledServices) {
      const emp = item.employee || getEffectiveEmployeeForService(item.service.id);
      if (!emp) continue;
      if (!empGroups[emp.id]) {
        empGroups[emp.id] = { employee: emp, items: [] };
      }
      empGroups[emp.id].items.push(item);
    }

    for (const { employee, items } of Object.values(empGroups)) {
      if (items.length === 0) continue;
      const startMin = Math.min(...items.map((i) => timeToMinutes(i.startTime)));
      const endMin = Math.max(...items.map((i) => timeToMinutes(i.endTime)));
      const totalBlockDuration = endMin - startMin;
      const blockStartStr = minutesToTime(startMin);
      const blockEndStr = minutesToTime(endMin);

      // Regla de Bloqueo: Revisar la duración total acumulada contra la agenda existente de la trabajadora
      const avail = checkEmployeeAvailability({
        employee,
        date,
        startTime: blockStartStr,
        durationMinutes: totalBlockDuration,
        bookings: effectiveBookings,
        employeeBlocks,
      });

      if (!avail.isAvailable) {
        const isMultiple = items.length > 1;
        const hoursDesc = `${(totalBlockDuration / 60).toFixed(1).replace('.0', '')}h (${totalBlockDuration} min)`;
        const conflictMsg = isMultiple
          ? `No hay tiempo suficiente en bloque continuo para ${employee.full_name} (${hoursDesc} de ${blockStartStr} a ${blockEndStr}). ${avail.message || 'Agenda ocupada'}. No se permiten reservas que se corten o crucen.`
          : `Conflicto de horario para ${employee.full_name} en "${items[0].service.name}": ${avail.message || 'Horario ocupado'}.`;

        conflicts.push({
          employee,
          items,
          blockStartTime: blockStartStr,
          blockEndTime: blockEndStr,
          totalDurationMinutes: totalBlockDuration,
          message: conflictMsg,
        });
        continue;
      }

      // Control de horario de cierre del establecimiento
      if (endMin > BUSINESS_HOURS.closeMinutes) {
        conflicts.push({
          employee,
          items,
          blockStartTime: blockStartStr,
          blockEndTime: blockEndStr,
          totalDurationMinutes: totalBlockDuration,
          message: `El bloque de atención para ${employee.full_name} culmina a las ${blockEndStr}, posterior al horario de cierre del salón (${BUSINESS_HOURS.close}).`,
        });
      }
    }

    return conflicts;
  }, [
    scheduledServices,
    getEffectiveEmployeeForService,
    date,
    effectiveBookings,
    employeeBlocks,
  ]);

  // 2. Evaluación de disponibilidad individual por servicio
  const serviceConflicts = useMemo(() => {
    return scheduledServices.map((item) => {
      const emp = item.employee || getEffectiveEmployeeForService(item.service.id);
      if (!emp) {
        return {
          item,
          employee: null,
          isAvailable: false,
          message: 'Sin especialista asignado',
        };
      }
      const avail = getServiceAvailability(item, emp);
      return {
        item,
        employee: emp,
        isAvailable: avail.isAvailable,
        message: avail.message || 'Horario ocupado',
      };
    });
  }, [scheduledServices, getEffectiveEmployeeForService, getServiceAvailability]);

  const hasAvailabilityConflict = useMemo(() => {
    return (
      blockAvailabilityConflicts.length > 0 ||
      serviceConflicts.some((sc) => !sc.isAvailable)
    );
  }, [blockAvailabilityConflicts, serviceConflicts]);

  const activeConflictItems = useMemo(() => {
    return serviceConflicts.filter((sc) => !sc.isAvailable);
  }, [serviceConflicts]);

  // 3. Control de colisión simultánea real (solapamiento temporal estricto en la misma franja)
  // Al acomodarse consecutivamente para la misma persona, no se bloquea por "colisión consigo misma".
  const duplicateSpecialistCollisions = useMemo(() => {
    const collisions: Array<{ employee: Employee; serviceNames: string[] }> = [];
    const empGroups: Record<string, typeof scheduledServices> = {};
    for (const item of scheduledServices) {
      const emp = item.employee || getEffectiveEmployeeForService(item.service.id);
      if (!emp) continue;
      if (!empGroups[emp.id]) empGroups[emp.id] = [];
      empGroups[emp.id].push(item);
    }

    for (const items of Object.values(empGroups)) {
      if (items.length <= 1) continue;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const startA = timeToMinutes(items[i].startTime);
          const endA = timeToMinutes(items[i].endTime);
          const startB = timeToMinutes(items[j].startTime);
          const endB = timeToMinutes(items[j].endTime);
          // Solapamiento real en el mismo intervalo de tiempo
          if (startA < endB && endA > startB) {
            collisions.push({
              employee: items[i].employee || getEffectiveEmployeeForService(items[i].service.id)!,
              serviceNames: [items[i].service.name, items[j].service.name],
            });
          }
        }
      }
    }
    return collisions;
  }, [scheduledServices, getEffectiveEmployeeForService]);

  const hasDuplicateCollision = duplicateSpecialistCollisions.length > 0;
  const hasAnyScheduleConflict =
    hasAvailabilityConflict || hasDuplicateCollision || blockAvailabilityConflicts.length > 0;

  // Botón Submit habilitado/deshabilitado
  const canSubmit = useMemo(() => {
    if (sanitizeDni(clientDni).length !== 8) return false;
    if (!clientFirstName.trim()) return false;
    if (!clientLastName.trim()) return false;
    if (selectedServicesList.length === 0) return false;
    if (!allServicesAssigned) return false;
    if (hasAnyScheduleConflict && !allowOverbooking) return false;
    if (paymentType === 'completo' && isMixto && !isMixtoSumValid) return false;
    if (paymentType === 'adelanto' && !isAdvanceAmountValid) return false;
    return true;
  }, [
    clientDni,
    clientFirstName,
    clientLastName,
    selectedServicesList,
    allServicesAssigned,
    hasAnyScheduleConflict,
    allowOverbooking,
    paymentType,
    isMixto,
    isMixtoSumValid,
    isAdvanceAmountValid,
  ]);

  if (!isOpen) return null;

  // Manejo del Submit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const cleanDni = sanitizeDni(clientDni);
    if (cleanDni.length !== 8) {
      setDniError(true);
      setSubmitError('El DNI es obligatorio y debe contener exactamente 8 dígitos numéricos (*).');
      return;
    }

    if (!clientFirstName.trim()) {
      setFirstNameError(true);
      setSubmitError('Los nombres del cliente son obligatorios (*).');
      return;
    }

    if (!clientLastName.trim()) {
      setLastNameError(true);
      setSubmitError('Los apellidos del cliente son obligatorios (*).');
      return;
    }

    if (selectedServicesList.length === 0) {
      setSubmitError('Debe seleccionar al menos un servicio.');
      return;
    }

    if (!allServicesAssigned) {
      setSubmitError('Hay servicios seleccionados que no tienen especialista asignado.');
      return;
    }

    if (!allowOverbooking && hasDuplicateCollision) {
      const firstCol = duplicateSpecialistCollisions[0];
      setSubmitError(
        `Conflicto de asignación simultánea: ${firstCol.employee.full_name} fue asignado/a a ${firstCol.serviceNames.length} servicios en el mismo horario ("${firstCol.serviceNames.join('" y "')}"). Asigne horarios o especialistas diferentes, o active "Permitir cruce de horario".`
      );
      return;
    }

    if (!allowOverbooking && blockAvailabilityConflicts.length > 0) {
      setSubmitError(blockAvailabilityConflicts[0].message);
      return;
    }

    if (!allowOverbooking && hasAvailabilityConflict) {
      const firstConf = activeConflictItems[0];
      setSubmitError(
        `Conflicto de disponibilidad en "${firstConf?.item?.service?.name || 'Servicio'}": ${
          firstConf?.employee?.full_name || 'Especialista'
        } no está disponible (${firstConf?.message || 'Horario ocupado'}). Seleccione otro horario/colaborador o active "Permitir cruce de horario".`
      );
      return;
    }

    if (paymentType === 'completo' && isMixto && !isMixtoSumValid) {
      setSubmitError(
        `En pago mixto, la suma de los montos (S/ ${mixtoSum.toFixed(2)}) debe coincidir exactamente con el total de la cita (S/ ${totalPriceSoles.toFixed(2)}).`
      );
      return;
    }

    if (paymentType === 'adelanto' && !isAdvanceAmountValid) {
      setSubmitError(
        `El adelanto ingresado (S/ ${advanceAmountNum}) debe ser mayor a 0 y no exceder el total de la cita (S/ ${totalPriceSoles.toFixed(2)}).`
      );
      return;
    }

    setIsSubmitting(true);

    try {
      // 1. Determinar datos de pago
      let paidCents = 0;
      let pMethod: string | null = null;
      let cashCents = 0;
      let yapeCents = 0;
      let transferCents = 0;
      let paymentNotes = '';

      if (paymentType === 'completo') {
        paidCents = totalPriceCents;
        if (isMixto) {
          pMethod = 'mixto';
          const a1 = Math.round((parseFloat(mixtoAmount1) || 0) * 100);
          const a2 = Math.round((parseFloat(mixtoAmount2) || 0) * 100);

          if (mixtoCombination === 'efectivo_yape') {
            cashCents = a1;
            yapeCents = a2;
            paymentNotes = `Mixto (Efectivo: S/ ${(a1 / 100).toFixed(2)} + Yape: S/ ${(a2 / 100).toFixed(2)})`;
          } else if (mixtoCombination === 'efectivo_transferencia') {
            cashCents = a1;
            transferCents = a2;
            paymentNotes = `Mixto (Efectivo: S/ ${(a1 / 100).toFixed(2)} + Transferencia: S/ ${(a2 / 100).toFixed(2)})`;
          } else {
            yapeCents = a1;
            transferCents = a2;
            paymentNotes = `Mixto (Yape: S/ ${(a1 / 100).toFixed(2)} + Transferencia: S/ ${(a2 / 100).toFixed(2)})`;
          }
        } else {
          pMethod = singleMethod;
          if (singleMethod === 'efectivo') cashCents = paidCents;
          else if (singleMethod === 'yape') yapeCents = paidCents;
          else if (singleMethod === 'transferencia') transferCents = paidCents;
          paymentNotes = `Pago Total (${singleMethod.toUpperCase()})`;
        }
      } else if (paymentType === 'adelanto') {
        paidCents = Math.round(advanceAmountNum * 100);
        pMethod = singleMethod;
        if (singleMethod === 'efectivo') cashCents = paidCents;
        else if (singleMethod === 'yape') yapeCents = paidCents;
        else if (singleMethod === 'transferencia') transferCents = paidCents;
        paymentNotes = `Adelanto Recepción (${singleMethod.toUpperCase()})`;
      }

      // 2. Construir ítems de servicio con especialista independiente por cada uno
      const serviceItems = scheduledServices.map((item) => {
        const srv = item.service;
        const assignedEmp = getEffectiveEmployeeForService(srv.id);
        if (!assignedEmp) {
          throw new Error(`No se pudo asignar especialista para el servicio: ${srv.name}`);
        }

        return {
          service_id: srv.id,
          service_name: srv.name,
          employee_id: assignedEmp.id,
          employee_name: assignedEmp.full_name,
          price_cents: srv.price_cents,
          duration_minutes: item.durationMinutes,
          hora_inicio: item.startTime,
          hora_fin: item.endTime,
          start_time: item.startTime,
          end_time: item.endTime,
        };
      });

      // 3. Crear reserva
      const newBooking = await addBooking({
        client_name: fullClientName,
        client_phone: clientPhone.trim() || '',
        client_dni: cleanDni,
        client_email: 'recepcion@acicalados.pe',
        date,
        start_time: startTime,
        end_time: calculatedEndTime,
        type: bookingCategoryType,
        services: serviceItems,
        total_price_cents: totalPriceCents,
        advance_amount_cents: paidCents,
        payment_status: paidCents >= totalPriceCents ? 'total' : paidCents > 0 ? 'parcial' : 'sin_pago',
        payment_method: pMethod || undefined,
        cash_cents: cashCents,
        yape_cents: yapeCents,
        transfer_cents: transferCents,
        payment_notes: paymentNotes || undefined,
      });

      // Auto-guardar DNI en caché compartida si fue ingresado manualmente (sin sobrescribir datos oficiales)
      void saveManualDniToCacheIfMissing(
        {
          dni: cleanDni,
          nombres: clientFirstName.trim(),
          apellidos: clientLastName.trim(),
        },
        'manual_reservas'
      );

      // Limpiar formulario y cerrar
      lastAutoSearchedDniRef.current = '';
      setClientDni('');
      setClientFirstName('');
      setClientLastName('');
      setClientPhone('');
      setDniFeedback(null);
      setDniError(false);
      setFirstNameError(false);
      setLastNameError(false);
      setSelectedServiceIds([]);
      setServiceAssignments({});
      setPaymentType('sin_pago');
      setIsMixto(false);
      setAdvanceAmountInput('');

      onClose();
      if (onSuccess) onSuccess();

      // Abrir ticket térmico opcional si se registró pago
      if (paidCents > 0 && openTicketModal) {
        console.log("Generando ticket con data:", newBooking);
        openTicketModal('booking', newBooking);
      }
    } catch (err: any) {
      console.error('Error al crear reserva manual:', err);
      setSubmitError(err?.message || 'Error al guardar la reserva.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fadeIn">
      <div
        className="bg-[#121212] border border-[#C8A45C]/40 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-[0_20px_60px_rgba(0,0,0,0.9)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Superior del Modal */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#C8A45C]/25 bg-gradient-to-r from-[#171717] to-[#121212] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#C8A45C]/15 border border-[#C8A45C]/40 text-[#E6C875] flex items-center justify-center shadow-inner">
              <Plus className="w-5 h-5 text-[#C8A45C]" />
            </div>
            <div>
              <h3 className="font-serif-luxury text-base sm:text-lg font-bold text-white tracking-wide flex items-center gap-2">
                <span>Nueva Reserva Manual</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#C8A45C]/20 border border-[#C8A45C]/40 text-[#E6C875] font-normal uppercase tracking-wider">
                  {currentRole === 'admin' ? 'Administrador' : 'Recepción'}
                </span>
              </h3>
              <p className="text-[11px] text-neutral-400">
                Agenda citas con verificación de disponibilidad en tiempo real y cobro de adelantos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-neutral-800 text-neutral-400 hover:text-white hover:border-[#C8A45C]/50 hover:bg-[#C8A45C]/10 flex items-center justify-center transition cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cuerpo del Formulario Scrolleable */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 text-xs">
          {/* Mensaje de Error General si existe */}
          {submitError && (
            <div className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/50 text-red-300 flex items-start gap-2.5 animate-fadeIn">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="font-semibold block">Validación requerida:</span>
                <span className="text-[11px] leading-relaxed">{submitError}</span>
              </div>
            </div>
          )}

          {/* SECCIÓN 1: DATOS DEL CLIENTE */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5">
              <h4 className="font-serif-luxury text-sm font-bold text-[#E6C875] flex items-center gap-2">
                <User className="w-4 h-4 text-[#C8A45C]" />
                <span>1. Datos del Cliente</span>
              </h4>
              <span className="text-[10px] text-neutral-400 font-mono">
                DNI, Nombres y Apellidos obligatorios (*)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* 1. DNI (Primero, Obligatorio, con lupa para consulta API) */}
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-neutral-300 font-medium flex items-center gap-1">
                    <span>DNI</span>
                    <span className="text-amber-400 font-bold">*</span>
                  </label>
                  <span className="text-[9px] text-neutral-500 font-mono">8 dígitos</span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={8}
                    placeholder={DNI_PLACEHOLDER}
                    value={clientDni}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (sanitizeDni(clientDni).length === 8 && !isSearchingDni) {
                          handleConsultarDni();
                        }
                        return;
                      }
                      handleNumericKeyDown(e);
                    }}
                    onChange={(e) => {
                      const val = sanitizeDni(e.target.value);
                      setClientDni(val);
                      if (val.length === 8) setDniError(false);
                      if (dniFeedback) setDniFeedback(null);
                    }}
                    className={`w-full bg-[#181818] border rounded-xl pl-3 pr-10 py-2.5 text-white outline-none font-mono transition ${
                      dniError
                        ? 'border-red-500 focus:border-red-400 bg-red-950/20'
                        : 'border-neutral-800 focus:border-[#C8A45C]/70'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleConsultarDni()}
                    disabled={isSearchingDni || sanitizeDni(clientDni).length !== 8}
                    title="Consultar DNI en RENIEC / API Reservas"
                    aria-label="Buscar datos por DNI"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg bg-[#C8A45C]/20 hover:bg-[#C8A45C] text-[#E6C875] hover:text-black disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center justify-center cursor-pointer"
                  >
                    {isSearchingDni ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                {dniError && (
                  <span className="text-[10px] text-red-400 block font-medium">
                    El DNI obligatorio debe tener 8 dígitos
                  </span>
                )}
                {dniFeedback && (
                  <p
                    className={`text-[10px] font-medium leading-tight mt-0.5 ${
                      dniFeedback.type === 'success'
                        ? 'text-emerald-400'
                        : dniFeedback.type === 'warning'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {dniFeedback.message}
                  </p>
                )}
              </div>

              {/* 2. Nombres del Cliente (Obligatorio) */}
              <div className="space-y-1">
                <label className="text-neutral-300 font-medium flex items-center gap-1">
                  <span>Nombres</span>
                  <span className="text-amber-400 font-bold">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Manuel Elías"
                  value={clientFirstName}
                  onChange={(e) => {
                    setClientFirstName(e.target.value);
                    if (e.target.value.trim()) setFirstNameError(false);
                  }}
                  className={`w-full bg-[#181818] border rounded-xl p-2.5 text-white outline-none transition ${
                    firstNameError
                      ? 'border-red-500 focus:border-red-400 bg-red-950/20'
                      : 'border-neutral-800 focus:border-[#C8A45C]/70'
                  }`}
                />
                {firstNameError && (
                  <span className="text-[10px] text-red-400 block font-medium">
                    Los nombres son obligatorios
                  </span>
                )}
              </div>

              {/* 3. Apellidos del Cliente (Obligatorio) */}
              <div className="space-y-1">
                <label className="text-neutral-300 font-medium flex items-center gap-1">
                  <span>Apellidos</span>
                  <span className="text-amber-400 font-bold">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Ore Quispe"
                  value={clientLastName}
                  onChange={(e) => {
                    setClientLastName(e.target.value);
                    if (e.target.value.trim()) setLastNameError(false);
                  }}
                  className={`w-full bg-[#181818] border rounded-xl p-2.5 text-white outline-none transition ${
                    lastNameError
                      ? 'border-red-500 focus:border-red-400 bg-red-950/20'
                      : 'border-neutral-800 focus:border-[#C8A45C]/70'
                  }`}
                />
                {lastNameError && (
                  <span className="text-[10px] text-red-400 block font-medium">
                    Los apellidos son obligatorios
                  </span>
                )}
              </div>

              {/* 4. Teléfono WhatsApp (Opcional) */}
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <label className="text-neutral-400 font-normal">
                    Teléfono <span className="text-neutral-500">(Opcional)</span>
                  </label>
                  <span className="text-[9px] text-neutral-500 font-mono">9 dígitos</span>
                </div>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={9}
                  placeholder={PHONE_PLACEHOLDER}
                  value={clientPhone}
                  onKeyDown={handleNumericKeyDown}
                  onChange={(e) => setClientPhone(sanitizePhone(e.target.value))}
                  className="w-full bg-[#181818] border border-neutral-800 focus:border-[#C8A45C]/70 text-white rounded-xl p-2.5 outline-none font-mono"
                />
              </div>
            </div>
          </div>

          {/* SECCIÓN 2: SELECCIÓN Y BÚSQUEDA DE SERVICIOS */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-800 pb-1.5">
              <h4 className="font-serif-luxury text-sm font-bold text-[#E6C875] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#C8A45C]" />
                <span>2. Servicios a Realizar</span>
                <span className="text-neutral-400 text-xs font-normal">
                  ({selectedServicesList.length} seleccionado{selectedServicesList.length === 1 ? '' : 's'})
                </span>
              </h4>

              {/* Pestañas de Categoría */}
              <div className="flex items-center gap-1 bg-[#181818] p-1 rounded-xl border border-neutral-800">
                {(['todos', 'barberia', 'spa'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition capitalize ${
                      categoryFilter === cat
                        ? 'bg-[#C8A45C] text-black shadow-sm'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {cat === 'todos' ? 'Todos' : cat === 'barberia' ? 'Barbería' : 'Spa'}
                  </button>
                ))}
              </div>
            </div>

            {/* Buscador de Servicios */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#C8A45C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar servicio por nombre o palabra clave..."
                value={serviceSearch}
                onChange={(e) => setServiceSearch(e.target.value)}
                className="w-full bg-[#181818] border border-neutral-800 focus:border-[#C8A45C]/70 text-white rounded-xl pl-9 pr-8 py-2 outline-none text-xs"
              />
              {serviceSearch && (
                <button
                  type="button"
                  onClick={() => setServiceSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Cuadrícula de Servicios Disponibles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto p-1 border border-neutral-800/80 rounded-2xl bg-[#0E0E0E]">
              {filteredServices.length === 0 ? (
                <div className="col-span-full py-8 text-center text-neutral-500">
                  No se encontraron servicios con los filtros aplicados.
                </div>
              ) : (
                filteredServices.map((srv) => {
                  const isSelected = selectedServiceIds.includes(srv.id);
                  return (
                    <div
                      key={srv.id}
                      onClick={() => toggleServiceSelection(srv.id)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between select-none ${
                        isSelected
                          ? 'bg-[#C8A45C]/15 border-[#C8A45C] text-white shadow-[0_0_15px_rgba(200,164,92,0.15)]'
                          : 'bg-[#161616] border-neutral-800/90 text-neutral-300 hover:border-[#C8A45C]/40 hover:bg-[#1A1A1A]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-xs leading-snug line-clamp-2">
                          {srv.name}
                        </span>
                        <div
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                            isSelected
                              ? 'bg-[#C8A45C] border-[#C8A45C] text-black'
                              : 'border-neutral-700 bg-black/40'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </div>

                      <div className="flex items-center justify-between mt-2 pt-2 border-t border-neutral-800/50">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded ${
                              srv.category === 'barberia'
                                ? 'bg-amber-950/60 text-amber-300 border border-amber-500/30'
                                : 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                            }`}
                          >
                            {srv.category === 'barberia' ? 'Barbería' : 'Spa'}
                          </span>
                          {srv.is_public === false && (
                            <span
                              className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-950/50 text-amber-300 border border-amber-500/40"
                              title="Servicio oculto en la web para clientes (sólo disponible internamente)"
                            >
                              Oculto Web
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="text-neutral-400">{srv.duration_minutes}m</span>
                          <span className="font-bold text-[#E6C875]">
                            {formatSoles(srv.price_cents)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Resumen de Servicios Seleccionados */}
            {selectedServicesList.length > 0 && (
              <div className="p-3 rounded-xl bg-[#161616] border border-[#C8A45C]/30 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-neutral-400 uppercase font-semibold">
                    Seleccionados:
                  </span>
                  {selectedServicesList.map((srv) => (
                    <span
                      key={srv.id}
                      className="inline-flex items-center gap-1 bg-black/60 border border-neutral-700 text-neutral-200 px-2 py-0.5 rounded-md text-[11px]"
                    >
                      <span>{srv.name}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleServiceSelection(srv.id);
                        }}
                        className="text-neutral-400 hover:text-red-400 ml-0.5 cursor-pointer"
                        title="Deseleccionar servicio"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-neutral-400 text-xs font-mono">
                    Estadía cliente: <strong className="text-white">{totalDurationMinutes} min</strong>
                  </span>
                  <span className="text-[#C8A45C] text-sm font-bold font-mono">
                    Total: {formatSoles(totalPriceCents)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* SECCIÓN 3: FECHA, HORARIO Y ASIGNACIÓN DE ESPECIALISTAS POR SERVICIO */}
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5">
              <h4 className="font-serif-luxury text-sm font-bold text-[#E6C875] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#C8A45C]" />
                <span>3. Horario & Asignación de Especialista por Servicio (Atención Simultánea)</span>
              </h4>
              <span className="text-[10px] text-neutral-400 font-mono">
                {scheduledServices.length > 0
                  ? `Estadía máxima: ${totalDurationMinutes} min (Fin: ${calculatedEndTime})`
                  : 'Sin servicios seleccionados'}
              </span>
            </div>

            {/* Banner explicativo de atención simultánea */}
            {scheduledServices.length > 0 && (
              <div className="p-2.5 rounded-xl bg-[#C8A45C]/10 border border-[#C8A45C]/30 text-[#E6C875] text-[11px] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#C8A45C]" />
                <span>
                  <strong>Atención en Paralelo:</strong> Todos los servicios inician a las <strong>{startTime}</strong> de forma simultánea, atendidos por su respectivo especialista. La estadía del cliente equivale al servicio que más demore ({totalDurationMinutes} min).
                </span>
              </div>
            )}

            {/* Fecha y Hora de Inicio General */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-neutral-300 font-medium flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#C8A45C]" />
                  <span>Fecha de la Cita</span>
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  min={todayStr}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full bg-[#181818] border border-neutral-800 focus:border-[#C8A45C]/70 text-white rounded-xl p-2.5 outline-none font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-neutral-300 font-medium flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#C8A45C]" />
                  <span>Hora de Inicio de la Cita (Simultánea)</span>
                </label>
                <input
                  type="time"
                  required
                  step="1800"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full bg-[#181818] border border-neutral-800 focus:border-[#C8A45C]/70 text-white rounded-xl p-2.5 outline-none font-mono"
                />
              </div>
            </div>

            {/* Alerta de Colisión Reactiva de Disponibilidad y/o Duplicados (con opción de Sobrecupo) */}
            {hasAnyScheduleConflict && (
              <div
                className={`p-3.5 rounded-xl border-2 space-y-2.5 animate-fadeIn shadow-lg transition-colors ${
                  allowOverbooking
                    ? 'bg-amber-950/50 border-amber-500/80 text-amber-100'
                    : 'bg-red-950/60 border-red-500/80 text-red-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      allowOverbooking ? 'text-amber-400' : 'text-red-400'
                    }`}
                  />
                  <strong
                    className={`text-xs font-bold uppercase tracking-wide ${
                      allowOverbooking ? 'text-amber-200' : 'text-red-200'
                    }`}
                  >
                    {allowOverbooking
                      ? 'Sobrecupo autorizado: se guardará la reserva con cruce de horario'
                      : 'Atención: Hay conflictos de horario detectados'}
                  </strong>
                </div>

                {hasDuplicateCollision && (
                  <div className="space-y-1 pl-6 border-l border-red-500/30">
                    <span className="block text-xs font-semibold text-amber-300">
                      Especialista asignado a múltiples servicios simultáneos:
                    </span>
                    {duplicateSpecialistCollisions.map((col, cIdx) => (
                      <span key={cIdx} className="block text-[11px] text-amber-200/90">
                        • <strong>{col.employee.full_name}</strong> está asignado a {col.serviceNames.length} servicios al mismo tiempo ({col.serviceNames.join(', ')}).
                      </span>
                    ))}
                  </div>
                )}

                {hasAvailabilityConflict && (
                  <div className="space-y-1 pl-6 border-l border-red-500/30">
                    <span className="block text-xs font-semibold text-red-300">
                      Colisiones de agenda detectadas en tiempo real:
                    </span>
                    {activeConflictItems.map((conflict, idx) => (
                      <span key={idx} className="block text-[11px] text-red-200/90 leading-snug">
                        • <strong>{conflict.item.service.name}</strong> ({conflict.item.startTime} a {conflict.item.endTime}):{' '}
                        {conflict.employee ? (
                          <>
                            Colaborador <strong>{conflict.employee.full_name}</strong> {conflict.message}.
                          </>
                        ) : (
                          'No hay ningún especialista calificado disponible en este horario.'
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {!hasAvailabilityConflict && !hasDuplicateCollision && blockAvailabilityConflicts.length > 0 && (
                  <div className="space-y-1 pl-6 border-l border-red-500/30">
                    <span className="block text-[11px] text-red-200/90 leading-snug">
                      • {blockAvailabilityConflicts[0].message}
                    </span>
                  </div>
                )}

                <label
                  className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer select-none transition ${
                    allowOverbooking
                      ? 'bg-amber-500/20 border-amber-400/70 text-amber-100'
                      : 'bg-black/35 border-red-500/40 text-neutral-100 hover:border-amber-400/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={allowOverbooking}
                    onChange={(e) => {
                      setAllowOverbooking(e.target.checked);
                      if (e.target.checked) setSubmitError(null);
                    }}
                    className="w-4 h-4 rounded accent-[#C8A45C] cursor-pointer shrink-0"
                  />
                  <span className="text-xs font-semibold leading-snug">
                    Permitir cruce de horario / Sobrecupo (alta concurrencia)
                  </span>
                </label>
              </div>
            )}

            {/* Selector de Modo de Asignación */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <label className="text-neutral-300 font-medium block">
                  Modo de Asignación del Personal
                </label>
                <span className="text-[10px] text-neutral-400 font-mono">
                  {bookingCategoryType === 'mixto'
                    ? 'Reserva Mixta (Barbería + Spa)'
                    : `Reserva ${bookingCategoryType.toUpperCase()}`}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAssignmentMode('auto')}
                  className={`p-3 rounded-xl border text-left flex items-start gap-3 transition cursor-pointer ${
                    assignmentMode === 'auto'
                      ? 'bg-[#C8A45C]/15 border-[#C8A45C] text-white shadow-sm'
                      : 'bg-[#181818] border-neutral-800 text-neutral-400 hover:border-neutral-700'
                  }`}
                >
                  <Sparkles
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      assignmentMode === 'auto' ? 'text-[#C8A45C]' : 'text-neutral-500'
                    }`}
                  />
                  <div>
                    <span className="font-semibold text-xs block text-white">
                      Asignación Automática Inteligente
                    </span>
                    <span className="text-[10px] text-neutral-400 leading-snug block mt-0.5">
                      Asigna automáticamente especialistas calificados diferentes por servicio según disponibilidad en tiempo real.
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setAssignmentMode('manual')}
                  className={`p-3 rounded-xl border text-left flex items-start gap-3 transition cursor-pointer ${
                    assignmentMode === 'manual'
                      ? 'bg-[#C8A45C]/15 border-[#C8A45C] text-white shadow-sm'
                      : 'bg-[#181818] border-neutral-800 text-neutral-400 hover:border-neutral-700'
                  }`}
                >
                  <User
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      assignmentMode === 'manual' ? 'text-[#C8A45C]' : 'text-neutral-500'
                    }`}
                  />
                  <div>
                    <span className="font-semibold text-xs block text-white">
                      Asignación Manual por Servicio
                    </span>
                    <span className="text-[10px] text-neutral-400 leading-snug block mt-0.5">
                      Elige de forma independiente al colaborador calificado para cada servicio seleccionado.
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* TARJETAS DE ASIGNACIÓN INDEPENDIENTE POR CADA SERVICIO */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#C8A45C]" />
                  <span>
                    {bookingCategoryType === 'multiple'
                      ? `Detalle de Servicios en Cascada (${scheduledServices.length}):`
                      : `Especialistas por Servicio (${scheduledServices.length}):`}
                  </span>
                </span>
                <span className="text-[10px] text-neutral-400">
                  {bookingCategoryType === 'multiple'
                    ? '⚡ Atención consecutiva continua para la misma especialista'
                    : bookingCategoryType === 'mixto'
                    ? '⚡ Barbería y Spa atendidos por especialistas independientes'
                    : 'Cada servicio tiene su propio especialista asignado'}
                </span>
              </div>

              {/* Alerta de Conflicto en Bloque Consecutivo Acumulado */}
              {blockAvailabilityConflicts.length > 0 && (
                <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/80 text-red-200 text-xs flex items-start gap-2.5 shadow-lg animate-fadeIn">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="font-bold text-red-300 block">Tiempo Insuficiente en Bloque Consecutivo:</span>
                    <p className="text-[11px] text-red-200 leading-relaxed">
                      {blockAvailabilityConflicts[0].message}
                    </p>
                  </div>
                </div>
              )}

              {scheduledServices.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-neutral-800 bg-[#121212] text-center text-xs text-neutral-400">
                  No hay servicios seleccionados. Selecciona al menos un servicio en la sección anterior para asignar especialistas y configurar el horario.
                </div>
              ) : (
                scheduledServices.map((item) => {
                const srv = item.service;
                const assignedEmp = getEffectiveEmployeeForService(srv.id);
                const availStatus = getServiceAvailability(item, assignedEmp);
                const eligibleEmps = getEligibleEmployeesForService(srv, availableEmployeesList);
                const candidates = eligibleEmps.length > 0 ? eligibleEmps : availableEmployeesList;
                const isSpa = srv.category === 'spa';
                const hasBlockConflict = assignedEmp
                  ? blockAvailabilityConflicts.some((bc) => bc.employee.id === assignedEmp.id)
                  : false;
                const isDuplicate = assignedEmp
                  ? duplicateSpecialistCollisions.some((col) => col.employee.id === assignedEmp.id)
                  : false;
                const isConflict = !availStatus.isAvailable || isDuplicate || hasBlockConflict;

                return (
                  <div
                    key={srv.id}
                    className={`p-3.5 sm:p-4 rounded-xl transition space-y-3 ${
                      isConflict
                        ? 'border-2 border-red-500/80 bg-red-950/20 shadow-[0_0_15px_rgba(239,68,68,0.15)] ring-1 ring-red-500/40'
                        : isDuplicate
                        ? 'border-amber-500/60 bg-amber-950/10'
                        : 'border border-neutral-800/90 bg-[#161616] hover:border-[#C8A45C]/30'
                    }`}
                  >
                    {/* Header de la tarjeta del servicio */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-800/70 pb-2.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                            isSpa
                              ? 'bg-purple-950/70 border border-purple-800/60 text-purple-300'
                              : 'bg-[#C8A45C]/20 border border-[#C8A45C]/40 text-[#E6C875]'
                          }`}
                        >
                          {item.index + 1}
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-xs text-white block">
                              {srv.name}
                            </span>
                            <span
                              className={`text-[9px] uppercase font-bold px-1.5 py-0.5 rounded ${
                                isSpa
                                  ? 'bg-purple-950/60 text-purple-300 border border-purple-800/40'
                                  : 'bg-[#C8A45C]/20 text-[#E6C875] border border-[#C8A45C]/40'
                              }`}
                            >
                              {isSpa ? 'Spa / Estética' : 'Barbería'}
                            </span>
                          </div>
                          <span className="text-[10px] text-neutral-400 font-mono">
                            ⏱️ {item.startTime} a {item.endTime} ({item.durationMinutes} min)
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        <span className="text-xs font-bold text-[#E6C875]">
                          {formatSoles(srv.price_cents)}
                        </span>
                      </div>
                    </div>

                    {/* Selector o Vista de Asignación */}
                    {assignmentMode === 'manual' ? (
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-[11px]">
                          <label className="text-neutral-300 font-medium flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-[#C8A45C]" />
                            <span>Seleccionar Especialista para este Servicio:</span>
                          </label>
                          <span className="text-[10px] text-neutral-400 font-mono">
                            {candidates.length} colaborador{candidates.length === 1 ? '' : 'es'} calificado{candidates.length === 1 ? '' : 's'}
                          </span>
                        </div>

                        <select
                          value={assignedEmp?.id || ''}
                          onChange={(e) => {
                            setServiceAssignments((prev) => ({
                              ...prev,
                              [srv.id]: e.target.value,
                            }));
                          }}
                          className={`w-full bg-[#1a1a1a] border text-white rounded-xl p-2.5 outline-none text-xs transition ${
                            !availStatus.isAvailable
                              ? 'border-red-500/90 bg-red-950/30 text-red-200 ring-2 ring-red-500/40'
                              : isDuplicate
                              ? 'border-amber-500/80 focus:border-amber-400'
                              : 'border-neutral-800 focus:border-[#C8A45C]'
                          }`}
                        >
                          {candidates.map((emp) => {
                            const empAvail = checkEmployeeAvailability({
                              employee: emp,
                              date,
                              startTime: item.startTime,
                              durationMinutes: item.durationMinutes,
                              bookings: effectiveBookings,
                              employeeBlocks,
                            });
                            const load = employeeWorkloads[emp.id] || 0;
                            return (
                              <option key={emp.id} value={emp.id} className="bg-[#1a1a1a] text-white">
                                {emp.full_name} ({emp.type}) — {empAvail.isAvailable ? '🟢 DISPONIBLE' : `🔴 OCUPADO (${empAvail.message || 'Conflicto'})`} — {load} cita{load === 1 ? '' : 's'} hoy
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    ) : (
                      /* Vista en Modo Automático */
                      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl border transition ${
                        !availStatus.isAvailable
                          ? 'bg-red-950/30 border-red-500/50'
                          : 'bg-[#1a1a1a] border-neutral-800/80'
                      }`}>
                        <div className="flex items-center gap-3">
                          {assignedEmp?.avatar ? (
                            <img
                              src={assignedEmp.avatar}
                              alt={assignedEmp.full_name}
                              className={`w-9 h-9 rounded-lg object-cover shrink-0 ${
                                !availStatus.isAvailable
                                  ? 'border-2 border-red-500'
                                  : 'border border-[#C8A45C]/30'
                              }`}
                            />
                          ) : (
                            <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0 ${
                              !availStatus.isAvailable
                                ? 'bg-red-900/60 border border-red-500'
                                : 'bg-neutral-800 border border-neutral-700'
                            }`}>
                              {assignedEmp?.full_name?.charAt(0) || 'E'}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-white">
                                {assignedEmp?.full_name || 'Especialista Sugerido'}
                              </span>
                              <span className="text-[9px] uppercase font-mono px-1.5 py-0.2 rounded bg-neutral-800 text-neutral-300 border border-neutral-700">
                                {assignedEmp?.type || (isSpa ? 'Spa' : 'Barbero')}
                              </span>
                            </div>
                            <span className="text-[10px] text-neutral-400 block mt-0.5">
                              Asignado automáticamente por área ({isSpa ? 'Spa' : 'Barbería'}) · Carga: {assignedEmp ? (employeeWorkloads[assignedEmp.id] || 0) : 0} citas hoy
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-center">
                          {availStatus.isAvailable ? (
                            <span className="text-[9px] uppercase font-bold tracking-wider px-2 py-1 rounded-md bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 flex items-center gap-1.5 shadow-sm">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Auto-Asignado (Libre)</span>
                            </span>
                          ) : (
                            <span className="text-[9px] uppercase font-bold tracking-wider px-2 py-1 rounded-md bg-red-950/80 border border-red-500/60 text-red-300 flex items-center gap-1.5 shadow-sm animate-pulse">
                              <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                              <span>Sin Cupo / Ocupado</span>
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Alerta de Colisión Directa si el mismo especialista fue elegido para 2+ servicios simultáneos */}
                    {isDuplicate && (
                      <div className="px-3 py-2 rounded-lg bg-amber-950/50 border border-amber-500/50 text-amber-200 flex items-start gap-2 text-[11px] animate-fadeIn">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold block text-amber-300">Colisión: Especialista ya asignado en esta cita</span>
                          <span className="text-[10px] text-amber-200/90 leading-snug">
                            <strong>{assignedEmp?.full_name}</strong> ya está asignado/a a otro servicio simultáneo que inicia a las {item.startTime}. Una persona no puede atender dos servicios al mismo tiempo.
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Estado de Disponibilidad en Tiempo Real para este servicio */}
                    {assignedEmp && !isDuplicate && (
                      <div>
                        {availStatus.isAvailable ? (
                          <div className="px-3 py-2 rounded-xl bg-emerald-950/35 border border-emerald-500/30 text-emerald-300 flex items-center justify-between text-[11px]">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>
                                <strong>{assignedEmp.full_name}</strong> está 100% disponible para este servicio ({item.startTime} a {item.endTime}).
                              </span>
                            </div>
                            <span className="text-[10px] font-mono text-emerald-400/80 bg-emerald-900/40 px-2 py-0.5 rounded border border-emerald-500/20">
                              Libre
                            </span>
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-red-950/50 border border-red-500/60 text-red-200 flex items-start gap-2.5 text-xs animate-fadeIn shadow-inner">
                            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <strong className="block text-red-300 text-xs font-semibold">
                                ⛔ Especialista Ocupado ({assignedEmp.full_name}):
                              </strong>
                              <p className="text-[11px] text-red-200/95 leading-relaxed">
                                {availStatus.message || 'El especialista ya cuenta con una cita o bloqueo en este intervalo.'}
                              </p>
                              <p className="text-[10px] text-red-300/80 italic">
                                Por favor, cambie la hora de la cita o seleccione otro colaborador libre para este servicio.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              }))}
            </div>
          </div>

          {/* SECCIÓN 4: MODALIDADES Y MÉTODOS DE PAGO */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5">
              <h4 className="font-serif-luxury text-sm font-bold text-[#E6C875] flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-[#C8A45C]" />
                <span>4. Modalidad y Método de Pago</span>
              </h4>
              <span className="text-xs font-bold text-[#C8A45C] font-mono">
                Total: {formatSoles(totalPriceCents)}
              </span>
            </div>

            {/* Selector de Modalidad: Sin Pago / Pago Completo / Adelanto */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentType('sin_pago');
                  setIsMixto(false);
                }}
                className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                  paymentType === 'sin_pago'
                    ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold'
                    : 'bg-[#161616] border-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                <span className="block text-xs">Sin Pago Ahora</span>
                <span className="text-[10px] text-neutral-400 font-normal">
                  Pagar en el local
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentType('adelanto');
                  setIsMixto(false);
                }}
                className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                  paymentType === 'adelanto'
                    ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold'
                    : 'bg-[#161616] border-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                <span className="block text-xs">Pago de Adelanto</span>
                <span className="text-[10px] text-neutral-400 font-normal">
                  Monto manual (S/.)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentType('completo')}
                className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                  paymentType === 'completo'
                    ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold'
                    : 'bg-[#161616] border-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                <span className="block text-xs">Pago Completo</span>
                <span className="text-[10px] text-[#E6C875] font-normal">
                  Total: {formatSoles(totalPriceCents)}
                </span>
              </button>
            </div>

            {/* CASO A: PAGO DE ADELANTO (Efectivo, Yape, Transferencia) */}
            {paymentType === 'adelanto' && (
              <div className="p-3.5 rounded-2xl bg-[#161616] border border-[#C8A45C]/30 space-y-3 animate-fadeIn">
                <div className="space-y-0.5">
                  <label className="text-xs font-semibold text-white block">
                    Monto del Adelanto Abonado (S/.)
                  </label>
                  <span className="text-[10px] text-neutral-400 block">
                    Ingresa el monto manual abonado (admite montos enteros o decimales libres).
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 font-bold font-mono">
                      S/
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      max={totalPriceSoles}
                      required
                      placeholder="Ej. 20 ó 25.50"
                      value={advanceAmountInput}
                      onChange={(e) => setAdvanceAmountInput(e.target.value)}
                      className={`w-full bg-[#1C1C1C] border rounded-xl pl-8 pr-3 py-2 text-white font-mono text-sm outline-none ${
                        !isAdvanceAmountValid && advanceAmountInput
                          ? 'border-red-500 text-red-300'
                          : 'border-neutral-700 focus:border-[#C8A45C]'
                      }`}
                    />
                  </div>
                  <div className="text-right text-xs font-mono shrink-0">
                    <span className="text-neutral-400 block text-[10px]">Saldo por cobrar:</span>
                    <span className="text-white font-bold">
                      S/ {Math.max(0, totalPriceSoles - (parseFloat(advanceAmountInput) || 0)).toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Selección de Método de Pago para Adelanto: SOLO 3 OPCIONES */}
                <div className="space-y-1.5 pt-1">
                  <span className="text-[11px] text-neutral-300 font-medium block">
                    Forma de Pago del Adelanto (Seleccione una):
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['efectivo', 'yape', 'transferencia'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSingleMethod(m)}
                        className={`p-2 rounded-xl border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          singleMethod === m
                            ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold'
                            : 'bg-black/40 border-neutral-800 text-neutral-400 hover:text-white'
                        }`}
                      >
                        {m === 'efectivo' && <DollarSign className="w-3.5 h-3.5 text-[#C8A45C]" />}
                        {m === 'yape' && <Smartphone className="w-3.5 h-3.5 text-[#C8A45C]" />}
                        {m === 'transferencia' && <Building2 className="w-3.5 h-3.5 text-[#C8A45C]" />}
                        <span className="capitalize text-xs">{m}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* CASO B: PAGO COMPLETO (Efectivo, Yape, Transferencia, Mixto) */}
            {paymentType === 'completo' && (
              <div className="p-3.5 rounded-2xl bg-[#161616] border border-[#C8A45C]/30 space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Forma de Pago Completo (Total: {formatSoles(totalPriceCents)}):
                  </span>
                  <span className="text-[10px] text-emerald-400 font-mono font-semibold">
                    Saldo al finalizar: S/ 0.00
                  </span>
                </div>

                {/* 4 Opciones de Pago Completo */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['efectivo', 'yape', 'transferencia'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setIsMixto(false);
                        setSingleMethod(m);
                      }}
                      className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                        !isMixto && singleMethod === m
                          ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold shadow-sm'
                          : 'bg-black/40 border-neutral-800 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {m === 'efectivo' && <DollarSign className="w-3.5 h-3.5 text-[#C8A45C]" />}
                      {m === 'yape' && <Smartphone className="w-3.5 h-3.5 text-[#C8A45C]" />}
                      {m === 'transferencia' && <Building2 className="w-3.5 h-3.5 text-[#C8A45C]" />}
                      <span className="capitalize text-xs">{m}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => setIsMixto(true)}
                    className={`p-2.5 rounded-xl border text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      isMixto
                        ? 'bg-[#C8A45C]/20 border-[#C8A45C] text-white font-bold shadow-sm'
                        : 'bg-black/40 border-neutral-800 text-neutral-400 hover:text-white'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5 text-[#C8A45C]" />
                    <span className="text-xs">Mixto</span>
                  </button>
                </div>

                {/* Desglose de Pago Mixto (Exactamente 2 métodos combinados) */}
                {isMixto && (
                  <div className="p-3 rounded-xl bg-black/60 border border-neutral-800 space-y-2.5 animate-fadeIn">
                    <div className="space-y-1">
                      <span className="text-[11px] text-neutral-300 font-medium block">
                        Combinación de 2 Métodos:
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {[
                          { id: 'efectivo_yape', label: 'Efectivo + Yape' },
                          { id: 'efectivo_transferencia', label: 'Efectivo + Transferencia' },
                          { id: 'yape_transferencia', label: 'Yape + Transferencia' },
                        ].map((combo) => (
                          <button
                            key={combo.id}
                            type="button"
                            onClick={() => setMixtoCombination(combo.id as any)}
                            className={`px-2 py-1.5 rounded-lg border text-center text-[11px] transition ${
                              mixtoCombination === combo.id
                                ? 'bg-[#C8A45C] text-black font-bold border-[#C8A45C]'
                                : 'bg-[#181818] border-neutral-800 text-neutral-400 hover:text-white'
                            }`}
                          >
                            {combo.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Inputs de los dos montos con validación de suma */}
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-400 font-medium block capitalize">
                          {mixtoCombination.split('_')[0]} (S/.)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max={totalPriceSoles}
                          value={mixtoAmount1}
                          onChange={(e) => handleMixtoAmount1Change(e.target.value)}
                          className="w-full bg-[#181818] border border-neutral-700 text-white rounded-lg p-2 font-mono text-xs outline-none focus:border-[#C8A45C]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-neutral-400 font-medium block capitalize">
                          {mixtoCombination.split('_')[1]} (S/.)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max={totalPriceSoles}
                          value={mixtoAmount2}
                          onChange={(e) => setMixtoAmount2(e.target.value)}
                          className="w-full bg-[#181818] border border-neutral-700 text-white rounded-lg p-2 font-mono text-xs outline-none focus:border-[#C8A45C]"
                        />
                      </div>
                    </div>

                    {/* Badge de Verificación de Suma */}
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-neutral-400">
                        Suma combinada: <strong className="text-white font-mono">S/ {mixtoSum.toFixed(2)}</strong> / S/ {totalPriceSoles.toFixed(2)}
                      </span>
                      {isMixtoSumValid ? (
                        <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Suma exacta
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-red-400 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {mixtoSum < totalPriceSoles
                            ? `Falta S/ ${(totalPriceSoles - mixtoSum).toFixed(2)}`
                            : `Excede por S/ ${(mixtoSum - totalPriceSoles).toFixed(2)}`}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RESUMEN FINAL & BOTONES DE ACCIÓN */}
          <div className="pt-3 border-t border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-[11px] text-neutral-400 space-y-1 text-center sm:text-left w-full sm:w-auto">
              <div>
                Cliente: <strong className="text-white">{fullClientName || '—'}</strong>
                {sanitizeDni(clientDni).length === 8 && (
                  <span className="text-neutral-400 font-mono"> · DNI {sanitizeDni(clientDni)}</span>
                )}
                {clientPhone && <span className="text-neutral-500 font-mono"> ({clientPhone})</span>}
              </div>
              <div>
                Especialista{scheduledServices.length > 1 ? 's' : ''}:{' '}
                <strong className="text-[#E6C875]">
                  {scheduledServices.length === 0
                    ? 'Ningún servicio seleccionado'
                    : scheduledServices.length === 1
                    ? (getEffectiveEmployeeForService(scheduledServices[0]?.service.id)?.full_name || 'Sin asignar')
                    : scheduledServices.map((item) => {
                        const emp = getEffectiveEmployeeForService(item.service.id);
                        return `${item.service.name}: ${emp?.full_name || 'Sin asignar'}`;
                      }).join(' · ')
                  }
                </strong>
                {scheduledServices.length > 0 && (
                  <>
                    {' · '}
                    Horario Simultáneo: <strong className="text-white font-mono">{startTime} a {calculatedEndTime}</strong>
                    <span className="text-neutral-500 font-mono text-[10px]"> (Estadía máx: {totalDurationMinutes} min)</span>
                  </>
                )}
              </div>

              {/* Indicador Reactivo de Validación Preventiva */}
              {selectedServicesList.length > 0 && (
                <div className="flex items-center gap-2 pt-0.5">
                  {hasAvailabilityConflict || hasDuplicateCollision ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-950/90 border border-red-500/60 text-red-300 text-[10px] font-bold tracking-wide animate-pulse shadow-sm">
                      <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                      <span>Colisión en horario de atención — Registro bloqueado preventivamente</span>
                    </span>
                  ) : allServicesAssigned ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 text-[10px] font-semibold shadow-sm">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Personal 100% disponible en este horario</span>
                    </span>
                  ) : null}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl border border-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-800 transition text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>

              <button
                type="submit"
                disabled={selectedServiceIds.length === 0 || !canSubmit || isSubmitting}
                className={`flex-1 sm:flex-initial px-6 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-lg ${
                  selectedServiceIds.length > 0 && canSubmit && !isSubmitting
                    ? 'bg-gradient-to-r from-[#D4AF37] to-[#C8A45C] text-black hover:brightness-110 shadow-[0_4px_20px_rgba(200,164,92,0.3)] cursor-pointer'
                    : 'bg-neutral-850 text-neutral-500 cursor-not-allowed border border-neutral-700/50 opacity-60'
                }`}
                title={
                  hasAnyScheduleConflict && !allowOverbooking
                    ? 'Hay cruce de horario: marque "Permitir cruce de horario / Sobrecupo" o elija otro horario'
                    : sanitizeDni(clientDni).length !== 8
                    ? 'Debe ingresar un DNI válido de 8 dígitos'
                    : !clientFirstName.trim() || !clientLastName.trim()
                    ? 'Debe ingresar los nombres y apellidos del cliente'
                    : selectedServiceIds.length === 0
                    ? 'Debe seleccionar al menos un servicio'
                    : undefined
                }
              >
                <Plus className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'Guardando Reserva...'
                    : hasAnyScheduleConflict && allowOverbooking
                    ? 'Confirmar Cita (Sobrecupo)'
                    : 'Confirmar y Crear Cita'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
