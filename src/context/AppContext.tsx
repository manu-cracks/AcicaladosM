import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { readCatalogCache, writeCatalogCache } from '../lib/catalogCache';
import {
  UserRole,
  Service,
  Product,
  ProductUseType,
  InventoryMovementType,
  WardrobeItem,
  Employee,
  EmployeeBlock,
  Booking,
  PaymentLog,
  VentaMostrador,
  Expense,
  EmployeeAttendance,
  PaymentSettings,
  BonusSettings,
  AttendanceSettings,
  CartItem,
  WardrobeStatus,
  DressRental,
  DressRentalStatus,
  DressRentalOrigin,
  LightboxData,
  PaymentStatus,
  getBookingCollectedAmountCents,
  BusinessCategory,
  distributeAdvanceStrictInteger,
  BookingServiceItem,
  YapeoRecord,
} from '../types';
import {
  INITIAL_PAYMENT_SETTINGS,
  INITIAL_BONUS_SETTINGS,
  INITIAL_ATTENDANCE_SETTINGS,
  OFFICIAL_YAPE_PHONE,
  OFFICIAL_YAPE_PHONE_CLEAN,
  OFFICIAL_YAPE_HOLDER,
  OFFICIAL_YAPE_QR_URL,
  getTodayDateString,
  getLimaDateFromTimestamp,
} from '../data/initialData';
import { sanitizePhone, sanitizeDni } from '../lib/validators';
import { supabase } from '../lib/supabase/client';
import { timeToMinutes, minutesToTime, getLimaDateTime } from '../lib/bookingAvailability';
import {
  calculateFinancialMetrics,
  FinancialMetrics,
  FinancialFilterOptions,
} from '../services/financialSSOT';
import {
  getShiftConfigForDate,
  parseTimeToMinutes,
  formatMinutesToHours,
  calculateAttendancePunctuality,
  calculateAttendanceOvertime,
  recalculateAttendanceRecord,
} from '../lib/attendanceUtils';

interface AppContextType {
  // Navigation & Role
  currentRole: UserRole;
  isAuthLoading: boolean;
  isDataLoading: boolean;
  isLoading: boolean;
  activeView: string;
  setActiveView: (view: string) => void;
  currentUser: {
    id: string;
    name: string;
    email: string;
    avatar: string;
    role: UserRole;
    phone?: string;
    dni?: string;
  };
  signOut: () => Promise<void>;

  // Data Collections
  services: Service[];
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  wardrobe: WardrobeItem[];
  dressRentals: DressRental[];
  employees: Employee[];
  setEmployees: React.Dispatch<React.SetStateAction<Employee[]>>;
  employeeBlocks: EmployeeBlock[];
  setEmployeeBlocks: React.Dispatch<React.SetStateAction<EmployeeBlock[]>>;
  bookings: Booking[];
  paymentLogs: PaymentLog[];
  ventasMostrador: VentaMostrador[];
  expenses: Expense[];
  attendance: EmployeeAttendance[];
  attendanceRecords: EmployeeAttendance[];
  paymentSettings: PaymentSettings;
  bonusSettings: BonusSettings;
  attendanceSettings: AttendanceSettings;
  yapeos: YapeoRecord[];
  setYapeos: React.Dispatch<React.SetStateAction<YapeoRecord[]>>;
  lastYapeoId: string | null;

  // Cart
  cart: CartItem[];
  addToCart: (product: Product, quantity?: number) => void;
  removeFromCart: (productId: string) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;

  // Thermal Ticket State
  activeTicket: { type: 'booking' | 'venta'; data: Booking | VentaMostrador } | null;
  openTicketModal: (type: 'booking' | 'venta' | 'pos', data: Booking | VentaMostrador) => void;
  closeTicketModal: () => void;

  // Image Lightbox State
  lightboxImage: LightboxData | null;
  openLightbox: (data: LightboxData) => void;
  closeLightbox: () => void;

  // Realtime Simulation / Supabase Realtime
  realtimeConnected: boolean;
  pulseRealtime: () => void;
  lastSyncTimestamp: Date;
  refreshData: () => Promise<void>;

  // Business Action Handlers
  addBooking: (booking: Omit<Booking, 'id' | 'code' | 'created_at'>) => Promise<Booking>;
  registerBookingPayment: (
    bookingId: string,
    amountCents: number,
    method: 'yape' | 'efectivo' | 'transferencia' | 'mixto' | string,
    cashCents?: number,
    yapeCents?: number,
    voucherUrl?: string,
    notes?: string
  ) => void;
  voidPayment: (paymentId: string, reason: string) => void;
  setBookings: React.Dispatch<React.SetStateAction<Booking[]>>;
  reassignBookingService: (bookingId: string, serviceIndex: number, newEmployeeId: string, newEmployeeName: string) => Promise<void>;
  updateBookingServicePrice: (bookingId: string, serviceIndex: number, newPriceCents: number) => Promise<void>;
  requestServiceDeletion: (bookingId: string, serviceItemId: string, serviceIndex: number) => Promise<void>;
  cancelServiceDeletionRequest: (bookingId: string, serviceItemId: string, serviceIndex: number) => Promise<void>;
  deleteBookingServiceWithExtorno: (bookingId: string, serviceItemId: string, serviceIndex: number) => Promise<any>;
  deleteBooking: (bookingId: string) => Promise<boolean>;
  editBooking: (bookingId: string, updates: Partial<Booking>) => Promise<boolean>;
  ensureDateLoaded: (targetDate: string) => Promise<void>;

  // POS
  registerVentaMostrador: (venta: Omit<VentaMostrador, 'id' | 'ticket_number' | 'created_at'> & { created_at?: string }) => VentaMostrador;
  registerCounterSale: (venta: Omit<VentaMostrador, 'id' | 'ticket_number' | 'created_at'> & { created_at?: string }) => VentaMostrador;
  processPosSaleWithStock: (
    saleData: Omit<VentaMostrador, 'id' | 'ticket_number' | 'created_at'> & { created_at?: string; ticket_number?: string },
    items: Array<{ product_id?: string; product_name: string; quantity: number; unit_price: number; total: number; employee_id?: string; seller_name?: string; vendedor?: string }>
  ) => Promise<{ success: boolean; ticket_number: string; sales: VentaMostrador[] }>;
  deleteVentaMostrador: (id: string) => void;

  // Expenses
  addExpense: (expense: Omit<Expense, 'id' | 'created_at' | 'voided'>) => void;
  updateExpense: (id: string, expenseData: Partial<Omit<Expense, 'id' | 'created_at'>>) => Promise<void>;
  deleteExpense: (id: string, reason?: string) => Promise<void>;
  anularExpense: (id: string, motivo: string) => Promise<void>;
  voidExpense: (expenseId: string, reason: string) => void;

  // Employees & Attendance
  addEmployee: (emp: Omit<Employee, 'id' | 'qr_code_uuid'> & { skills?: string[] }) => Promise<Employee | null>;
  updateEmployee: (emp: Employee) => Promise<boolean>;
  deleteEmployee: (empId: string) => Promise<boolean>;
  toggleEmployeeActive: (empId: string) => void;
  addEmployeeLeave: (leave: {
    employee_id: string;
    leave_type: string;
    reason: string;
    start_date: string;
    end_date?: string;
    start_time?: string;
    end_time?: string;
    is_full_day: boolean;
    document_url?: string;
  }) => Promise<boolean>;
  deleteEmployeeBlock: (blockId: string) => Promise<boolean>;
  scanAttendanceQR: (qrCode: string) => {
    success: boolean;
    message: string;
    employee?: Employee;
    type?: 'check_in' | 'check_out';
    record?: EmployeeAttendance;
    punctuality?: 'puntual' | 'tardanza' | 'horas_extra';
    minutes?: number;
    requiresExitModal?: boolean;
  };
  resolveEmployeeFromCode: (rawCode: string) => Employee | undefined;
  registerAttendanceExit: (params: {
    employeeId: string;
    attendanceId: string;
    exitType: 'definitiva' | 'permiso' | 'emergencia';
    exitReason?: string;
  }) => Promise<{
    success: boolean;
    message: string;
    overtimeMinutes: number;
    workedMinutes: number;
    workedDisplay: string;
    record?: EmployeeAttendance;
  }>;
  registerAttendancePunch: (employeeId: string, punchType: 'check_in' | 'check_out') => void;
  manualAdjustBonus: (attendanceId: string, newBonusMinutes: number, reason: string) => void;
  submitJustification: (attendanceId: string, note: string, docUrl?: string) => void;
  updateEmployeeAttendance: (
    attendanceId: string,
    data: {
      date: string;
      check_in: string;
      check_out: string | null;
      notes?: string;
    }
  ) => Promise<boolean>;
  deleteEmployeeAttendance: (attendanceId: string) => Promise<boolean>;

  // Settings
  updatePaymentSettings: (settings: Partial<PaymentSettings>) => void;
  updateBonusSettings: (settings: Partial<BonusSettings>) => void;
  updateAttendanceSettings: (settings: Partial<AttendanceSettings>) => Promise<boolean>;

  // Catalog CRUD
  addService: (srv: Omit<Service, 'id'>) => Promise<boolean>;
  updateService: (srv: Service) => Promise<boolean>;
  deleteService: (serviceId: string) => Promise<boolean>;
  toggleServiceActive: (serviceId: string, currentActive: boolean) => Promise<boolean>;
  toggleServiceVisibility: (serviceId: string, currentPublic: boolean) => Promise<boolean>;
  addProduct: (prod: Omit<Product, 'id'>) => Promise<boolean>;
  updateProduct: (prod: Product) => Promise<boolean>;
  deleteProduct: (productId: string) => Promise<boolean>;
  toggleProductShoppingList: (productId: string, inShoppingList: boolean) => Promise<boolean>;
  adjustProductStock: (
    productId: string,
    quantityToAdd: number,
    reason?: string
  ) => Promise<{ success: boolean; newStock: number; message: string }>;
  addWardrobeItem: (item: Omit<WardrobeItem, 'id'>) => Promise<boolean>;
  updateWardrobeItem: (item: WardrobeItem) => Promise<boolean>;
  deleteWardrobeItem: (id: string) => Promise<boolean>;
  toggleWardrobeActive: (id: string, currentActive: boolean) => Promise<boolean>;
  updateWardrobeStatus: (id: string, status: WardrobeStatus) => void;
  addDressRental: (data: Omit<DressRental, 'id' | 'ticket_code' | 'created_at' | 'updated_at'>) => Promise<DressRental | null>;
  validateYapeVoucher: (rentalId: string, approved: boolean, reason?: string) => Promise<boolean>;
  confirmDressDelivery: (rentalId: string, balanceCollectedCents: number, guaranteeCollectedCents: number, garantiaDniFisico?: boolean) => Promise<boolean>;
  processDressReturn: (rentalId: string, guaranteeReturnedCents: number, penaltyReason?: string) => Promise<boolean>;
  cancelDressRental: (rentalId: string, reason?: string) => Promise<boolean>;
  deleteDressRental: (rentalId: string) => Promise<boolean>;
  requestDressRentalDeletion: (rentalId: string, reason?: string) => Promise<boolean>;
  cancelDressRentalDeletionRequest: (rentalId: string) => Promise<boolean>;

  // KPI Calculations
  kpis: {
    totalIngresosCents: number;
    ingresosServiciosCents: number;
    ventasMostradorCents: number;
    totalEgresosCents: number;
    balanceNetoCents: number;
    citasHoyCount: number;
    citasConfirmadasCount: number;
    saldosPorCobrarCents: number;
  };
  getFinancialMetrics: (dateFilter?: string, options?: FinancialFilterOptions) => FinancialMetrics;
}

const getCachedRole = (): UserRole => {
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('acicalados_cached_role');
      if (
        cached === 'admin' ||
        cached === 'recepcionista' ||
        cached === 'empleado' ||
        cached === 'cliente'
      ) {
        return cached as UserRole;
      }
    } catch {}
  }
  return 'anon';
};

const getCachedUser = () => {
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('acicalados_cached_user');
      if (cached) return JSON.parse(cached);
    } catch {}
  }
  return null;
};

const getInitialView = (): string => {
  if (typeof window !== 'undefined' && window.location && window.location.pathname) {
    let path = window.location.pathname;
    if (path.length > 1 && path.endsWith('/')) {
      path = path.slice(0, -1);
    }
    const cachedRole = getCachedRole();
    const cachedUser = getCachedUser();
    const isVestuarioAdmin =
      cachedRole === 'VESTUARIO_ADMIN' ||
      cachedUser?.role === 'VESTUARIO_ADMIN' ||
      cachedUser?.email?.toLowerCase() === 'vepeja4602@bullbaby.com';

    if (isVestuarioAdmin && path.startsWith('/dashboard') && path !== '/dashboard/vestuario') {
      return '/dashboard/vestuario';
    }

    if (
      path === '/auth/login' ||
      path === '/auth/callback' ||
      path.startsWith('/dashboard') ||
      path === '/mi-cuenta' ||
      path === '/servicios' ||
      path === '/reservar' ||
      path === '/tienda' ||
      path === '/productos' ||
      path === '/vestuario' ||
      path === '/ubicacion' ||
      path === '/rastrear'
    ) {
      return path;
    }
  }
  return '/';
};

const getInitialCart = (): CartItem[] => {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('acicalados_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Error al cargar carrito desde localStorage:', e);
    }
  }
  return [];
};

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [currentRole, setCurrentRoleState] = useState<UserRole>(getCachedRole);
  const [activeViewState, setActiveViewState] = useState<string>(getInitialView);
  const [currentUserOverride, setCurrentUserOverride] = useState<{
    id: string;
    name: string;
    email: string;
    avatar: string;
    role: UserRole;
    phone?: string;
    dni?: string;
  } | null>(getCachedUser);

  const activeView = activeViewState;
  const setActiveView = useCallback((view: string) => {
    const isVestuarioAdmin =
      currentRole === 'VESTUARIO_ADMIN' ||
      currentUserOverride?.role === 'VESTUARIO_ADMIN' ||
      currentUserOverride?.email?.toLowerCase() === 'vepeja4602@bullbaby.com';

    let targetView = view;
    if (isVestuarioAdmin && targetView.startsWith('/dashboard') && targetView !== '/dashboard/vestuario') {
      targetView = '/dashboard/vestuario';
    }

    setActiveViewState(targetView);
    if (typeof window !== 'undefined' && window.location.pathname !== targetView) {
      window.history.pushState(null, '', targetView);
    }
  }, [currentRole, currentUserOverride]);

  // Sincronizar navegación con el historial del navegador
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== 'undefined') {
        let path = window.location.pathname || '/';
        const isVestuarioAdmin =
          currentRole === 'VESTUARIO_ADMIN' ||
          currentUserOverride?.role === 'VESTUARIO_ADMIN' ||
          currentUserOverride?.email?.toLowerCase() === 'vepeja4602@bullbaby.com';

        if (isVestuarioAdmin && path.startsWith('/dashboard') && path !== '/dashboard/vestuario') {
          path = '/dashboard/vestuario';
          window.history.replaceState(null, '', path);
        }
        setActiveViewState(path);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentRole, currentUserOverride]);

  // Protección de rutas: redirigir a clientes y no autenticados fuera de /dashboard SOLO cuando la autenticación no esté cargando
  useEffect(() => {
    if (isAuthLoading) return;

    if (
      activeViewState.startsWith('/dashboard') &&
      (currentRole === 'cliente' || currentRole === 'anonimo' || currentRole === 'anon')
    ) {
      setActiveView('/mi-cuenta');
      return;
    }

    // Protección estricta para VESTUARIO_ADMIN: único acceso permitido dentro del dashboard es /dashboard/vestuario
    const isVestuarioAdmin =
      currentRole === 'VESTUARIO_ADMIN' ||
      currentUserOverride?.role === 'VESTUARIO_ADMIN' ||
      currentUserOverride?.email?.toLowerCase() === 'vepeja4602@bullbaby.com';

    if (
      isVestuarioAdmin &&
      activeViewState.startsWith('/dashboard') &&
      activeViewState !== '/dashboard/vestuario'
    ) {
      setActiveView('/dashboard/vestuario');
    }
  }, [activeViewState, currentRole, currentUserOverride, isAuthLoading, setActiveView]);
  const initialCatalog = useMemo(() => readCatalogCache(), []);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(true);
  const [services, setServices] = useState<Service[]>(() => initialCatalog?.services || []);
  const [products, setProducts] = useState<Product[]>(() => initialCatalog?.products || []);
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>(() => initialCatalog?.wardrobe || []);
  const [dressRentals, setDressRentals] = useState<DressRental[]>([]);
  const [employees, setEmployees] = useState<Employee[]>(() => initialCatalog?.employees || []);
  const empMapRef = useRef<Map<string, string>>(
    new Map((initialCatalog?.employees || []).map((e) => [e.id, e.full_name]))
  );
  const pendingRealtimeTablesRef = useRef<Set<string>>(new Set());
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedHistoricDatesRef = useRef<Set<string>>(new Set());

  const getActiveWindowStartDate = useCallback((): string => {
    const todayStr = getTodayDateString();
    const d = new Date(`${todayStr}T12:00:00`);
    d.setDate(d.getDate() - 14);
    return d.toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  }, []);
  const [employeeBlocks, setEmployeeBlocks] = useState<EmployeeBlock[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [paymentLogs, setPaymentLogs] = useState<PaymentLog[]>([]);
  const [ventasMostrador, setVentasMostrador] = useState<VentaMostrador[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [attendance, setAttendance] = useState<EmployeeAttendance[]>([]);
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>(INITIAL_PAYMENT_SETTINGS);
  const [bonusSettings, setBonusSettings] = useState<BonusSettings>(INITIAL_BONUS_SETTINGS);
  const [attendanceSettings, setAttendanceSettings] = useState<AttendanceSettings>(INITIAL_ATTENDANCE_SETTINGS);
  const [yapeos, setYapeos] = useState<YapeoRecord[]>([]);
  const [lastYapeoId, setLastYapeoId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>(getInitialCart);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);

  // Sincronizar carrito con localStorage para persistir selección si el cliente cierra pestaña por error
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (cart.length > 0) {
          localStorage.setItem('acicalados_cart', JSON.stringify(cart));
        } else {
          localStorage.removeItem('acicalados_cart');
        }
      } catch (e) {
        console.warn('Error guardando carrito en localStorage:', e);
      }
    }
  }, [cart]);
  const [activeTicket, setActiveTicket] = useState<{ type: 'booking' | 'venta'; data: Booking | VentaMostrador } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxData | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(true);
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<Date>(new Date());

  // --- CARGA INICIAL Y SELECTIVA EN PARALELO DESDE SUPABASE ---
  const fetchAllFromSupabase = useCallback(async (onlyTables?: Set<string>) => {
    const shouldFetch = (table: string) => !onlyTables || onlyTables.has(table);
    try {
      // Resolver sesión y rol efectivo una sola vez al inicio
      const { data: sessionData } = await supabase.auth.getSession();
      const currentAuthUser = sessionData?.session?.user;

      const cachedRole = getCachedRole();
      let effectiveRole: string = currentRole || cachedRole;

      if (currentAuthUser) {
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', currentAuthUser.id)
          .maybeSingle();
        effectiveRole = userProfile?.role || 'cliente';
      }

      const isAdminOrReception = effectiveRole === 'admin' || effectiveRole === 'recepcionista';
      const isVestuarioAdmin = effectiveRole === 'VESTUARIO_ADMIN';
      const isEmployee = effectiveRole === 'empleado';

      // Helpers de carga paginada para superar límite de 1,000 filas de PostgREST
      const fetchWardrobeAll = async () => {
        const WARDROBE_PAGE_SIZE = 1000;
        const rows: any[] = [];
        let from = 0;
        while (true) {
          const { data: chunk, error } = await supabase
            .from('wardrobe_items')
            .select('*')
            .order('code', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + WARDROBE_PAGE_SIZE - 1);
          if (error) return null;
          if (!chunk || chunk.length === 0) break;
          rows.push(...chunk);
          if (chunk.length < WARDROBE_PAGE_SIZE) break;
          from += WARDROBE_PAGE_SIZE;
        }
        return rows;
      };

      const windowStartDate = getActiveWindowStartDate();

      const fetchPaymentsAll = async () => {
        const PAYMENTS_PAGE_SIZE = 1000;
        const rows: any[] = [];
        let from = 0;
        while (true) {
          const { data: chunk, error } = await supabase
            .from('payment_logs')
            .select('*')
            .gte('created_at', `${windowStartDate}T00:00:00-05:00`)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, from + PAYMENTS_PAGE_SIZE - 1);
          if (error) return null;
          if (!chunk || chunk.length === 0) break;
          rows.push(...chunk);
          if (chunk.length < PAYMENTS_PAGE_SIZE) break;
          from += PAYMENTS_PAGE_SIZE;
        }
        return rows;
      };

      // Construir query por ventana activa (últimos 14 días + TODAS las citas futuras)
      // Evita carga acumulativa histórica y garantiza que citas futuras nunca se corten.
      const buildBookingsPromise = async () => {
        if (!shouldFetch('bookings') && !shouldFetch('booking_services')) return null;
        if (isVestuarioAdmin) return null;
        if (!currentAuthUser && !isAdminOrReception) return null;

        const BOOKINGS_PAGE_SIZE = 1000;
        const rows: any[] = [];
        let from = 0;

        while (true) {
          let bookingsQuery = supabase
            .from('bookings')
            .select('*, booking_services(*)')
            .order('created_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, from + BOOKINGS_PAGE_SIZE - 1);

          if (currentAuthUser && effectiveRole === 'cliente') {
            if (currentAuthUser.email) {
              bookingsQuery = bookingsQuery.or(`user_id.eq.${currentAuthUser.id},client_email.eq.${currentAuthUser.email}`);
            } else {
              bookingsQuery = bookingsQuery.eq('user_id', currentAuthUser.id);
            }
          } else {
            bookingsQuery = bookingsQuery.gte('booking_date', windowStartDate);
          }

          const { data: chunk, error } = await bookingsQuery;
          if (error) return { data: null, error };
          if (!chunk || chunk.length === 0) break;
          rows.push(...chunk);
          if (chunk.length < BOOKINGS_PAGE_SIZE) break;
          from += BOOKINGS_PAGE_SIZE;
        }

        return { data: rows, error: null };
      };

      // Construir query de ventas de mostrador según rol
      const buildVentasPromise = () => {
        if (!isAdminOrReception || !shouldFetch('ventas_mostrador')) return Promise.resolve(null);
        let ventasQuery = supabase
          .from('ventas_mostrador')
          .select('*')
          .order('fecha', { ascending: false });

        if (effectiveRole === 'recepcionista') {
          const todayStr = getTodayDateString();
          const startOfDay = `${todayStr}T00:00:00-05:00`;
          const endOfDay = `${todayStr}T23:59:59.999-05:00`;
          ventasQuery = ventasQuery.gte('fecha', startOfDay).lte('fecha', endOfDay);
        }
        return ventasQuery;
      };

      // Lanzar TODAS las consultas independientes en paralelo
      const [
        servicesRes,
        productsRes,
        wardrobeRes,
        rentalsRes,
        employeesRes,
        blocksRes,
        configRes,
        bookingsRes,
        paymentsRes,
        ventasRes,
        expensesRes,
        attSettingsRes,
        attendancesRes,
        yapeosRes,
      ] = await Promise.allSettled([
        !isVestuarioAdmin && shouldFetch('services')
          ? supabase
              .from('services')
              .select('*')
              .order('sort_order', { ascending: true })
              .order('created_at', { ascending: true })
          : Promise.resolve(null),
        !isVestuarioAdmin && shouldFetch('products')
          ? supabase.from('products').select('*').eq('is_active', true).order('sort_order')
          : Promise.resolve(null),
        shouldFetch('wardrobe_items') ? fetchWardrobeAll() : Promise.resolve(null),
        (isAdminOrReception || isVestuarioAdmin) && shouldFetch('dress_rentals')
          ? (supabase as any).from('dress_rentals').select('*').order('created_at', { ascending: false })
          : Promise.resolve(null),
        shouldFetch('employees') || shouldFetch('employee_skills')
          ? supabase.from('employees').select('*, employee_skills(service_id)').order('rotation_order')
          : Promise.resolve(null),
        (isAdminOrReception || isEmployee) && shouldFetch('employee_blocks')
          ? supabase.from('employee_blocks').select('*').order('block_date', { ascending: false })
          : Promise.resolve(null),
        !onlyTables
          ? supabase.from('business_config').select('*').limit(1).single()
          : Promise.resolve(null),
        buildBookingsPromise(),
        isAdminOrReception && shouldFetch('payment_logs') ? fetchPaymentsAll() : Promise.resolve(null),
        buildVentasPromise(),
        isAdminOrReception && shouldFetch('expenses')
          ? supabase.from('expenses').select('*').order('expense_date', { ascending: false })
          : Promise.resolve(null),
        (isAdminOrReception || isEmployee) && shouldFetch('attendance_settings')
          ? supabase.from('attendance_settings').select('*').limit(1).maybeSingle()
          : Promise.resolve(null),
        (isAdminOrReception || isEmployee) && shouldFetch('employee_attendances')
          ? supabase.from('employee_attendances').select('*').order('date', { ascending: false })
          : Promise.resolve(null),
        isAdminOrReception && !onlyTables
          ? supabase.from('yapeos').select('*').order('fecha_hora', { ascending: false }).limit(500)
          : Promise.resolve(null),
      ]);

      const unwrap = <T,>(res: PromiseSettledResult<T>): T | null =>
        res.status === 'fulfilled' ? res.value : null;

      const catalogUpdates: {
        services?: Service[];
        products?: Product[];
        employees?: Employee[];
        wardrobe?: WardrobeItem[];
      } = {};

      // 1. Servicios
      const dbServices = (unwrap(servicesRes) as any)?.data;
      if (dbServices) {
        const mappedServices: Service[] = dbServices.map((s: any) => ({
          id: s.id,
          name: s.name,
          slug: s.slug,
          category: s.type as 'barberia' | 'spa',
          price_cents: s.price_cents,
          duration_minutes: s.duration_minutes,
          capacity: s.capacity,
          active: s.is_active !== undefined ? Boolean(s.is_active) : true,
          is_public: s.is_public !== undefined ? Boolean(s.is_public) : true,
          image_url: s.images && s.images.length > 0 ? s.images[0] : 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=600&q=80',
          description: s.description || '',
          sort_order: s.sort_order ?? 0,
        }));
        setServices(mappedServices);
        catalogUpdates.services = mappedServices;
      }

      // 2. Productos
      const dbProducts = (unwrap(productsRes) as any)?.data;
      if (dbProducts) {
        const mappedProducts: Product[] = dbProducts.map((p: any) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          category: (p.category || 'ceras_pomadas') as any,
          price_cents: p.price_cents,
          stock: p.stock ?? 0,
          min_stock: p.min_stock ?? 5,
          in_shopping_list: p.in_shopping_list ?? false,
          barcode: p.barcode || undefined,
          unit_measure: p.unit_measure || 'unidad',
          use_type: (p.use_type as ProductUseType) || 'venta',
          image_url: p.images && p.images.length > 0 ? p.images[0] : 'https://images.unsplash.com/photo-1585232351009-aa87416fca90?auto=format&fit=crop&w=600&q=80',
          description: p.description || '',
          active: p.is_active !== undefined ? p.is_active : true,
        }));
        setProducts(mappedProducts);
        catalogUpdates.products = mappedProducts;
      }

      // 3. Vestuario
      const dbWardrobe = unwrap(wardrobeRes) as any[] | null;
      if (dbWardrobe) {
        const mappedWardrobe: WardrobeItem[] = dbWardrobe.map((w: any) => {
          const uniqueSku = (w.code || w.codigo_unico || w.codigo_prenda || 'A-100').toUpperCase().trim();
          const letter = uniqueSku.split('-')[0].toUpperCase() || 'A';
          return {
            id: w.id,
            code: uniqueSku,
            identificador: uniqueSku,
            codigo_unico: uniqueSku,
            letter_code: letter,
            name: w.name,
            category: w.category || 'Bodas y Matrimonio',
            rental_price_cents: w.price_cents,
            deposit_cents: w.deposit_cents || 0,
            status: (w.availability_status || 'disponible') as WardrobeStatus,
            active: w.is_active !== undefined ? w.is_active : true,
            size: w.talla || w.size || 'M',
            talla: w.talla || w.size || 'M',
            color: w.color || 'Variado',
            image_url: w.images && w.images.length > 0 ? w.images[0] : (w.imagen_url || 'https://images.unsplash.com/photo-1594938298603-c8148c4dae35?auto=format&fit=crop&w=600&q=80'),
            description: w.description || '',
          };
        });
        setWardrobe(mappedWardrobe);
        catalogUpdates.wardrobe = mappedWardrobe;
      }

      // 3.1 Alquileres y Reservas de Vestuario (dress_rentals)
      const dbRentals = (unwrap(rentalsRes) as any)?.data;
      if (dbRentals) {
        setDressRentals(
          dbRentals.map((r: any) => ({
            id: r.id,
            ticket_code: r.ticket_code,
            origin: (r.origin || 'local') as DressRentalOrigin,
            wardrobe_item_id: r.wardrobe_item_id,
            is_pack: r.is_pack === true,
            pack_item_ids: r.pack_item_ids || null,
            item_code: r.item_code,
            item_name: r.item_name,
            item_size: r.item_size || 'M',
            item_color: r.item_color || 'Variado',
            client_first_name: r.client_first_name,
            client_last_name: r.client_last_name,
            client_dni: r.client_dni,
            client_phone: r.client_phone,
            event_name: r.event_name,
            destination: r.destination,
            event_date: r.event_date,
            return_date: r.return_date,
            status: (r.status || 'reservado') as DressRentalStatus,
            rental_price_cents: r.rental_price_cents || 0,
            advance_cents: r.advance_cents || 0,
            pending_cents: r.pending_cents || 0,
            guarantee_cents: r.guarantee_cents || 0,
            guarantee_returned_cents: r.guarantee_returned_cents,
            penalty_cents: r.penalty_cents || 0,
            penalty_reason: r.penalty_reason,
            is_immediate_delivery: r.is_immediate_delivery === true,
            delivery_date: r.delivery_date,
            fecha_entrega: r.fecha_entrega || r.delivery_date || null,
            actual_return_date: r.actual_return_date,
            voucher_url: r.voucher_url,
            voucher_declared_amount_cents: r.voucher_declared_amount_cents,
            rejection_reason: r.rejection_reason,
            notes: r.notes,
            numero_ticket: r.numero_ticket,
            fecha_emision_ticket: r.fecha_emision_ticket,
            asesor_name: r.asesor_name,
            solicita_eliminacion: r.solicita_eliminacion === true,
            motivo_eliminacion: r.motivo_eliminacion || null,
            garantia_devuelta: r.garantia_devuelta != null ? Number(r.garantia_devuelta) : null,
            garantia_retenida: r.garantia_retenida != null ? Number(r.garantia_retenida) : null,
            fecha_devolucion: r.fecha_devolucion || r.actual_return_date || null,
            detalles_pago: r.detalles_pago || null,
            garantia_dni_fisico: r.garantia_dni_fisico === true,
            created_at: r.created_at,
            updated_at: r.updated_at,
          }))
        );
      }

      // 4. Empleados y Habilidades (actualizar empMap antes de mapear bookings/blocks/attendance)
      const empMap = new Map<string, string>(empMapRef.current);
      const dbEmployees = (unwrap(employeesRes) as any)?.data;
      if (dbEmployees) {
        empMap.clear();
        dbEmployees.forEach((e: any) => {
          empMap.set(e.id, `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.first_name || 'Colaborador');
        });
        empMapRef.current = empMap;
        const mappedEmployees: Employee[] = dbEmployees.map((e: any) => ({
          id: e.id,
          first_name: e.first_name || '',
          last_name: e.last_name || '',
          full_name: `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.first_name || 'Colaborador',
          type: e.type,
          skills: e.employee_skills ? e.employee_skills.map((sk: any) => sk.service_id) : [],
          active: e.is_active,
          avatar: e.foto_url || e.avatar_url || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
          avatar_url: e.foto_url || e.avatar_url,
          foto_url: e.foto_url || e.avatar_url,
          phone: sanitizePhone(e.phone) || OFFICIAL_YAPE_PHONE_CLEAN,
          email: e.email || '',
          dni: sanitizeDni(e.dni) || '',
          handles_reception: e.handles_reception || false,
          qr_code_uuid: e.id,
          qr_code: e.qr_code || `ACICALADOS-EMP-${e.id}-${e.dni || 'PASS'}`,
          rotation_order: e.rotation_order,
        }));
        setEmployees(mappedEmployees);
        catalogUpdates.employees = mappedEmployees;
      }

      if (Object.keys(catalogUpdates).length > 0) {
        writeCatalogCache(catalogUpdates);
      }

      // 4.1 Bloqueos y permisos de colaboradores
      const dbBlocks = (unwrap(blocksRes) as any)?.data;
      if (dbBlocks) {
        setEmployeeBlocks(
          dbBlocks.map((b: any) => ({
            id: b.id,
            employee_id: b.employee_id,
            employee_name: empMap.get(b.employee_id) || 'Colaborador',
            date: b.block_date,
            block_date: b.block_date,
            start_date: b.block_date,
            end_date: b.end_date || b.block_date,
            start_time: b.start_time?.substring(0, 5) || '00:00',
            end_time: b.end_time?.substring(0, 5) || '23:59',
            reason: b.reason || '',
            leave_type: b.leave_type || 'Otro Motivo',
            document_url: b.document_url || '',
            is_full_day: b.is_full_day ?? true,
            status: b.status || 'aprobado',
            created_at: b.created_at,
          }))
        );
      }

      // 5. Configuración de Negocio
      const dbConfig = (unwrap(configRes) as any)?.data;
      if (dbConfig) {
        setPaymentSettings((prev) => ({
          ...prev,
          advance_percentage: dbConfig.advance_percentage || 25,
          yape_phone: OFFICIAL_YAPE_PHONE,
          yape_holder: OFFICIAL_YAPE_HOLDER,
          yape_qr_url: OFFICIAL_YAPE_QR_URL,
        }));
      }

      // 6. Reservas (preserva fechas históricas ya consultadas bajo demanda)
      const bookingsPayload = unwrap(bookingsRes) as any;
      if (bookingsPayload && !bookingsPayload.error && bookingsPayload.data) {
        const freshBookings: Booking[] = bookingsPayload.data.map((b: any) => ({
          id: b.id,
          code: b.booking_code,
          client_name: `${b.client_first_name} ${b.client_last_name}`.trim(),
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
            const assignedEmpName = empMap.get(assignedEmpId) || 'Especialista';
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
              employee_name: assignedEmpName,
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
          balance_cents: b.balance_cents != null ? b.balance_cents : Math.max(0, (b.total_price_cents || 0) - (b.advance_amount_cents || 0)),
          payment_status: b.payment_status as any,
          payment_method: b.payment_method || b.metodo_pago || b.tipo_pago || undefined,
          created_at: b.created_at,
          numero_ticket: b.numero_ticket || undefined,
          fecha_emision_ticket: b.fecha_emision_ticket || undefined,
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

        setBookings((prev) => {
          if (loadedHistoricDatesRef.current.size === 0) return freshBookings;
          const freshIds = new Set(freshBookings.map((x) => x.id));
          const preservedHistoric = prev.filter(
            (x) =>
              x.date < windowStartDate &&
              loadedHistoricDatesRef.current.has(x.date) &&
              !freshIds.has(x.id)
          );
          return [...freshBookings, ...preservedHistoric];
        });
      }

      // 7. Pagos (preserva pagos de fechas históricas ya consultadas bajo demanda)
      const dbPayments = unwrap(paymentsRes) as any[] | null;
      if (dbPayments) {
        const freshPayments: PaymentLog[] = dbPayments.map((p: any) => ({
          id: p.id,
          booking_id: p.booking_id || '',
          booking_code: 'AC-PAGO',
          amount_cents: p.amount_cents || 0,
          payment_method: (p.payment_method === 'cash' ? 'efectivo' : p.payment_method) as any,
          cash_cents: p.cash_amount_cents || 0,
          yape_cents: p.yape_amount_cents || 0,
          voucher_url: p.proof_url || undefined,
          created_at: p.created_at,
          voided: p.status === 'voided',
          voided_reason: p.void_reason || undefined,
          voided_by: p.voided_by || undefined,
        }));

        setPaymentLogs((prev) => {
          if (loadedHistoricDatesRef.current.size === 0) return freshPayments;
          const freshIds = new Set(freshPayments.map((x) => x.id));
          const preservedHistoric = prev.filter((x) => {
            const pDate = getLimaDateFromTimestamp(x.created_at);
            return (
              pDate < windowStartDate &&
              loadedHistoricDatesRef.current.has(pDate) &&
              !freshIds.has(x.id)
            );
          });
          return [...freshPayments, ...preservedHistoric];
        });
      }

      // 8. Ventas de Mostrador
      const ventasPayload = unwrap(ventasRes) as any;
      if (ventasPayload && !ventasPayload.error && ventasPayload.data) {
        setVentasMostrador(
          ventasPayload.data.map((v: any) => {
            const isMixto = v.metodo_pago?.toLowerCase() === 'mixto';
            const mEfectivo = v.monto_efectivo != null ? Number(v.monto_efectivo) : undefined;
            const mYape = v.monto_yape != null ? Number(v.monto_yape) : undefined;
            const mTransf = v.monto_transferencia != null ? Number(v.monto_transferencia) : undefined;
            return {
              id: v.id,
              ticket_number: v.ticket_number || `TK-${v.id.substring(0, 5).toUpperCase()}`,
              client_name: v.cliente_nombre,
              product_name: v.producto_nombre,
              quantity: v.cantidad,
              unit_price_cents: Math.round(Number(v.precio_unitario) * 100),
              total_price_cents: Math.round(Number(v.total) * 100),
              subtotal: v.subtotal != null ? Number(v.subtotal) : undefined,
              subtotal_cents: v.subtotal != null ? Math.round(Number(v.subtotal) * 100) : undefined,
              monto_descuento: v.monto_descuento != null ? Number(v.monto_descuento) : 0,
              discount_cents: v.monto_descuento != null ? Math.round(Number(v.monto_descuento) * 100) : 0,
              detalles_items: v.detalles_items || undefined,
              payment_method: isMixto ? 'MIXTO' : (v.metodo_pago?.toLowerCase() || 'efectivo') as any,
              notes: v.notas || undefined,
              created_at: v.fecha || v.created_at,
              monto_efectivo: mEfectivo,
              monto_yape: mYape,
              monto_transferencia: mTransf,
              cash_cents: mEfectivo != null ? Math.round(mEfectivo * 100) : undefined,
              yape_cents: mYape != null ? Math.round(mYape * 100) : undefined,
              transfer_cents: mTransf != null ? Math.round(mTransf * 100) : undefined,
              detalles_pago: v.detalles_pago || undefined,
              vendedor_nombre: v.vendedor_nombre || 'Recepcionista',
              vendedor_id: v.vendedor_id || undefined,
              vendedor: v.vendedor_nombre || 'Recepcionista',
            };
          })
        );
      }

      // 9. Egresos
      const dbExpenses = (unwrap(expensesRes) as any)?.data;
      if (dbExpenses) {
        setExpenses(
          dbExpenses.map((e: any) => {
            const statusUpper = (e.status || '').toUpperCase();
            const estadoUpper = (e.estado || '').toUpperCase();
            const isVoided =
              e.status === 'voided' ||
              statusUpper === 'ELIMINADO' ||
              statusUpper === 'INACTIVO' ||
              statusUpper === 'ANULADO' ||
              statusUpper === 'VOIDED' ||
              estadoUpper === 'ANULADO' ||
              estadoUpper === 'ELIMINADO' ||
              estadoUpper === 'INACTIVO' ||
              e.voided_at != null;

            return {
              id: e.id,
              description: e.description,
              concept: e.description,
              category: e.category,
              amount_cents: e.amount_cents,
              payment_method: e.payment_method === 'cash' ? 'efectivo' : e.payment_method,
              beneficiary: e.supplier || '',
              responsible: e.supplier || '',
              voucher_url: e.receipt_url || undefined,
              date: e.expense_date,
              status: isVoided ? 'ANULADO' : (e.status || 'active'),
              estado: isVoided ? 'ANULADO' : (e.estado || 'ACTIVO'),
              motivo_anulacion: e.motivo_anulacion || e.void_reason || undefined,
              voided: isVoided,
              voided_reason: e.motivo_anulacion || e.void_reason || undefined,
              voided_by: e.voided_by || undefined,
              created_at: e.created_at || e.expense_date,
            };
          })
        );
      }

      // 10. Configuración de Asistencia
      const dbAttSettings = (unwrap(attSettingsRes) as any)?.data;
      if (dbAttSettings) {
        setAttendanceSettings({
          id: dbAttSettings.id,
          shift_entry_time: dbAttSettings.shift_entry_time || '09:00',
          shift_exit_time: dbAttSettings.shift_exit_time || '21:00',
          entry_tolerance_minutes: Number(dbAttSettings.entry_tolerance_minutes ?? 15),
          exit_tolerance_minutes: Number(dbAttSettings.exit_tolerance_minutes ?? 15),
          sunday_entry_time: dbAttSettings.sunday_entry_time || '09:00',
          sunday_exit_time: dbAttSettings.sunday_exit_time || '19:00',
          sunday_entry_tolerance_minutes: Number(dbAttSettings.sunday_entry_tolerance_minutes ?? 15),
          sunday_exit_tolerance_minutes: Number(dbAttSettings.sunday_exit_tolerance_minutes ?? 15),
        });
      }

      // 11. Registros de Asistencia
      const dbAttendances = (unwrap(attendancesRes) as any)?.data;
      if (dbAttendances) {
        setAttendance(
          dbAttendances.map((a: any) => {
            const empName = empMap.get(a.employee_id) || 'Colaborador';
            const rawIn = a.check_in || '';
            const rawOut = a.check_out || '';
            const checkInFormatted = rawIn.includes('T')
              ? new Date(rawIn).toLocaleTimeString('es-PE', {
                  timeZone: 'America/Lima',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })
              : rawIn.substring(0, 5) || '09:00';
            const checkOutFormatted = rawOut
              ? (rawOut.includes('T')
                  ? new Date(rawOut).toLocaleTimeString('es-PE', {
                      timeZone: 'America/Lima',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })
                  : rawOut.substring(0, 5))
              : null;

            return {
              id: a.id,
              employee_id: a.employee_id,
              employee_name: empName,
              employee_type: (a.employee_type || 'barberia') as any,
              date: a.date,
              check_in: checkInFormatted,
              check_out: checkOutFormatted,
              worked_minutes: Number(a.worked_minutes || 0),
              bonus_minutes: Number(a.bonus_minutes || 0),
              bonus_calculation_type: a.bonus_calculation_type || 'auto',
              status: (a.status || 'presente') as any,
              tardy_minutes: Number(a.tardy_minutes || 0),
              overtime_minutes: Number(a.overtime_minutes || a.bonus_minutes || 0),
              justification_note: a.justification_note || undefined,
              justification_document_url: a.justification_document_url || undefined,
              exit_time: a.exit_time || a.check_out || null,
              exit_type: a.exit_type || null,
              exit_reason: a.exit_reason || a.exit_justification || null,
              is_on_leave: !!a.is_on_leave,
              leave_start_time: a.leave_start_time || null,
              leave_reason: a.leave_reason || null,
              absence_minutes: Number(a.absence_minutes || 0),
              notes: a.notes || undefined,
              owed_minutes: Number(a.owed_minutes || 0),
            };
          })
        );
      }

      // 11b. Yapeos recibidos en tiempo real
      const dbYapeos = (unwrap(yapeosRes) as any)?.data;
      if (dbYapeos) {
        setYapeos(
          dbYapeos.map((y: any) => ({
            id: y.id,
            fecha_hora: y.fecha_hora,
            fecha_lima: y.fecha_lima || getLimaDateFromTimestamp(y.fecha_hora),
            pagador: y.pagador,
            monto: Number(y.monto || 0),
            codigo_seguridad: y.codigo_seguridad || '',
            celular_receptor: y.celular_receptor || '',
            dedupe_key: y.dedupe_key || null,
            mensaje_original: y.mensaje_original || null,
            created_at: y.created_at || y.fecha_hora,
          }))
        );
      }

      setLastSyncTimestamp(new Date());
    } catch (err) {
      console.warn('Conexión en línea con Supabase completada con fallbacks:', err);
    } finally {
      if (!onlyTables) {
        setIsDataLoading(false);
      }
    }
  }, [currentRole]);

  const pulseRealtime = useCallback(() => {
    setLastSyncTimestamp(new Date());
    fetchAllFromSupabase();
  }, [fetchAllFromSupabase]);

  // Carga bajo demanda de una fecha histórica puntual (solo cuando se consulta un día anterior a los últimos 14 días)
  const ensureDateLoaded = useCallback(async (targetDate: string) => {
    if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
    const windowStart = getActiveWindowStartDate();
    if (targetDate >= windowStart) return;
    if (loadedHistoricDatesRef.current.has(targetDate)) return;

    loadedHistoricDatesRef.current.add(targetDate);
    try {
      const startOfDay = `${targetDate}T00:00:00-05:00`;
      const endOfDay = `${targetDate}T23:59:59.999-05:00`;
      const [bRes, pRes] = await Promise.all([
        supabase
          .from('bookings')
          .select('*, booking_services(*)')
          .eq('booking_date', targetDate)
          .order('created_at', { ascending: false }),
        supabase
          .from('payment_logs')
          .select('*')
          .gte('created_at', startOfDay)
          .lte('created_at', endOfDay)
          .order('created_at', { ascending: false }),
      ]);

      const empMap = empMapRef.current;
      if (!bRes.error && bRes.data && bRes.data.length > 0) {
        const dayBookings: Booking[] = bRes.data.map((b: any) => ({
          id: b.id,
          code: b.booking_code,
          client_name: `${b.client_first_name} ${b.client_last_name}`.trim(),
          client_phone: sanitizePhone(b.client_phone) || '',
          client_email: b.client_email || '',
          client_dni: sanitizeDni(b.client_dni) || '',
          date: b.booking_date,
          start_time: b.start_time?.substring(0, 5) || '10:00',
          end_time: b.end_time?.substring(0, 5) || '11:00',
          type: b.service_type as any,
          assigned_employee_id: b.assigned_employee_id || null,
          services: b.booking_services
            ? b.booking_services.map((bs: any) => {
                const assignedEmpId = bs.assigned_employee_id || b.assigned_employee_id || '';
                const assignedEmpName = empMap.get(assignedEmpId) || 'Especialista';
                const srvStart = (bs.hora_inicio || bs.start_time || b.start_time)?.substring(0, 5) || '10:00';
                const srvDuration = bs.duration_minutes || 30;
                const calcEnd = minutesToTime(timeToMinutes(srvStart) + srvDuration);
                const rawEnd = (bs.hora_fin || bs.end_time)?.substring(0, 5) || calcEnd;
                const effectiveEnd =
                  timeToMinutes(rawEnd) - timeToMinutes(srvStart) > srvDuration + 5 ? calcEnd : rawEnd;
                return {
                  id: bs.id,
                  service_id: bs.service_id || '',
                  service_name: bs.service_name,
                  employee_id: assignedEmpId,
                  employee_name: assignedEmpName,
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
              })
            : [],
          total_price_cents: b.total_price_cents,
          advance_amount_cents: b.advance_amount_cents || 0,
          balance_cents:
            b.balance_cents != null
              ? b.balance_cents
              : Math.max(0, (b.total_price_cents || 0) - (b.advance_amount_cents || 0)),
          payment_status: b.payment_status as any,
          payment_method: b.payment_method || b.metodo_pago || b.tipo_pago || undefined,
          created_at: b.created_at,
          numero_ticket: b.numero_ticket || undefined,
          fecha_emision_ticket: b.fecha_emision_ticket || undefined,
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

        setBookings((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          const toAdd = dayBookings.filter((x) => !existingIds.has(x.id));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
      }

      if (!pRes.error && pRes.data && pRes.data.length > 0) {
        const dayPayments: PaymentLog[] = pRes.data.map((p: any) => ({
          id: p.id,
          booking_id: p.booking_id || '',
          booking_code: 'AC-PAGO',
          amount_cents: p.amount_cents || 0,
          payment_method: (p.payment_method === 'cash' ? 'efectivo' : p.payment_method) as any,
          cash_cents: p.cash_amount_cents || 0,
          yape_cents: p.yape_amount_cents || 0,
          voucher_url: p.proof_url || undefined,
          created_at: p.created_at,
          voided: p.status === 'voided',
          voided_reason: p.void_reason || undefined,
          voided_by: p.voided_by || undefined,
        }));

        setPaymentLogs((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          const toAdd = dayPayments.filter((x) => !existingIds.has(x.id));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
      }
    } catch (err) {
      loadedHistoricDatesRef.current.delete(targetDate);
      console.warn('Error cargando fecha histórica bajo demanda:', err);
    }
  }, [getActiveWindowStartDate]);

  // Suscripción a Supabase Realtime
  useEffect(() => {
    fetchAllFromSupabase();

    const channel = supabase
      .channel('schema-db-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public' },
        (payload) => {
          setLastSyncTimestamp(new Date());
          if (payload.table === 'yapeos') {
            if (payload.eventType === 'INSERT' && payload.new) {
              const y = payload.new as any;
              setYapeos((prev) => {
                if (prev.some((item) => item.id === y.id)) return prev;
                return [
                  {
                    id: y.id,
                    fecha_hora: y.fecha_hora,
                    fecha_lima: y.fecha_lima || getLimaDateFromTimestamp(y.fecha_hora),
                    pagador: y.pagador,
                    monto: Number(y.monto || 0),
                    codigo_seguridad: y.codigo_seguridad || '',
                    celular_receptor: y.celular_receptor || '',
                    dedupe_key: y.dedupe_key || null,
                    mensaje_original: y.mensaje_original || null,
                    created_at: y.created_at || y.fecha_hora,
                  },
                  ...prev,
                ];
              });
              setLastYapeoId(y.id);
              return;
            }
            if (payload.eventType === 'DELETE' && payload.old) {
              const oldId = (payload.old as any).id;
              setYapeos((prev) => prev.filter((item) => item.id !== oldId));
              return;
            }
            if (payload.eventType === 'UPDATE' && payload.new) {
              const y = payload.new as any;
              setYapeos((prev) =>
                prev.map((item) =>
                  item.id === y.id
                    ? {
                        ...item,
                        fecha_hora: y.fecha_hora,
                        fecha_lima: y.fecha_lima || getLimaDateFromTimestamp(y.fecha_hora),
                        pagador: y.pagador,
                        monto: Number(y.monto || 0),
                        codigo_seguridad: y.codigo_seguridad || '',
                        celular_receptor: y.celular_receptor || '',
                        mensaje_original: y.mensaje_original || null,
                      }
                    : item
                )
              );
              return;
            }
          }
          if (
            payload.table === 'bookings' ||
            payload.table === 'booking_services' ||
            payload.table === 'payment_logs' ||
            payload.table === 'employee_blocks' ||
            payload.table === 'employees' ||
            payload.table === 'employee_skills' ||
            payload.table === 'services' ||
            payload.table === 'products' ||
            payload.table === 'ventas_mostrador' ||
            payload.table === 'expenses' ||
            payload.table === 'wardrobe_items' ||
            payload.table === 'dress_rentals' ||
            payload.table === 'employee_attendances' ||
            payload.table === 'attendance_settings'
          ) {
            pendingRealtimeTablesRef.current.add(payload.table);
            if (realtimeTimerRef.current) {
              clearTimeout(realtimeTimerRef.current);
            }
            realtimeTimerRef.current = setTimeout(() => {
              const tablesToRefresh = new Set(pendingRealtimeTablesRef.current);
              pendingRealtimeTablesRef.current.clear();
              realtimeTimerRef.current = null;
              if (tablesToRefresh.size > 0) {
                fetchAllFromSupabase(tablesToRefresh);
              }
            }, 400);
          }
        }
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED');
      });

    return () => {
      if (realtimeTimerRef.current) {
        clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [fetchAllFromSupabase]);

  // Sincronización en tiempo real con Supabase Auth
  useEffect(() => {
    let isMounted = true;

    const syncUserSession = async (session: any) => {
      if (session?.user) {
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .single();

          const role = (profile?.role || 'cliente') as UserRole;
          if (isMounted) {
            setCurrentRoleState(role);
            try {
              localStorage.setItem('acicalados_cached_role', role);
            } catch {}

            const name = profile?.first_name
              ? `${profile.first_name} ${profile.last_name || ''}`.trim()
              : session.user.user_metadata?.full_name ||
                session.user.user_metadata?.name ||
                session.user.email?.split('@')[0] ||
                'Cliente';

            const userObj = {
              id: session.user.id,
              name,
              email: session.user.email || '',
              avatar:
                profile?.avatar_url ||
                session.user.user_metadata?.avatar_url ||
                'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80',
              role,
              phone: sanitizePhone(profile?.phone || '') || '',
              dni: sanitizeDni(profile?.dni || '') || '',
            };

            setCurrentUserOverride(userObj);
            try {
              localStorage.setItem('acicalados_cached_user', JSON.stringify(userObj));
            } catch {}
            fetchAllFromSupabase();
          }
        } catch (err) {
          console.warn('Sincronización de perfil de auth completada con fallbacks:', err);
        } finally {
          if (isMounted) {
            setIsAuthLoading(false);
          }
        }
      } else {
        if (isMounted) {
          setIsAuthLoading(false);
        }
      }
    };

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session) {
        await syncUserSession(session);
      } else {
        if (isMounted) {
          setCurrentRoleState('anon');
          setCurrentUserOverride(null);
          try {
            localStorage.removeItem('acicalados_cached_role');
            localStorage.removeItem('acicalados_cached_user');
          } catch {}
          setIsAuthLoading(false);
        }
      }
    }).catch((err) => {
      console.warn('Error verificando sesión Supabase:', err);
      if (isMounted) {
        setIsAuthLoading(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session) {
        await syncUserSession(session);
      } else {
        if (isMounted) {
          setCurrentRoleState('anon');
          setCurrentUserOverride(null);
          try {
            localStorage.removeItem('acicalados_cached_role');
            localStorage.removeItem('acicalados_cached_user');
          } catch {}
          setBookings([]);
          setIsAuthLoading(false);
          fetchAllFromSupabase();
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [fetchAllFromSupabase]);

  // Perfil del usuario sincronizado estrictamente con la sesión real de Supabase
  const currentUser = useMemo(() => {
    if (currentUserOverride) {
      return currentUserOverride;
    }
    return {
      id: 'anon-0',
      name: 'Visitante Invitado',
      email: '',
      avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=200&q=80',
      role: 'anon' as UserRole,
      phone: '',
      dni: '',
    };
  }, [currentUserOverride]);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('Error cerrando sesión:', err);
    }
    try {
      localStorage.removeItem('acicalados_cached_role');
      localStorage.removeItem('acicalados_cached_user');
    } catch {}
    setCurrentUserOverride(null);
    setCurrentRoleState('anon');
    setIsAuthLoading(false);
    setBookings([]);
    setActiveView('/');
  }, [setActiveView]);

  // Thermal Ticket Actions
  const openTicketModal = useCallback((type: 'booking' | 'venta' | 'pos', data: Booking | VentaMostrador) => {
    console.log("Generando ticket con data:", data);
    if (!data) {
      console.warn("openTicketModal invocado con data vacía o nula");
      return;
    }
    setActiveTicket({ type: type === 'pos' ? 'venta' : type, data });
  }, []);

  const closeTicketModal = useCallback(() => {
    setActiveTicket(null);
  }, []);

  // Lightbox Actions
  const openLightbox = useCallback((data: LightboxData) => {
    setLightboxImage(data);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxImage(null);
  }, []);

  // Cart Functions
  const addToCart = useCallback((product: Product, quantity = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + quantity }
            : item
        );
      }
      return [...prev, { product, quantity }];
    });
    setIsCartOpen(true);
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  }, []);

  const updateCartQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId ? { ...item, quantity } : item
      )
    );
  }, [removeFromCart]);

  const clearCart = useCallback(() => {
    setCart([]);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('acicalados_cart');
      } catch {}
    }
  }, []);

  // BOOKING HANDLERS (Estrictamente Asíncrono / Pessimistic Update)
  const addBooking = useCallback(
    async (bookingData: Omit<Booking, 'id' | 'code' | 'created_at'>): Promise<Booking> => {
      const today = getTodayDateString();
      const randomCode = `AC-${Math.floor(1000 + Math.random() * 9000)}`;

      const advanceAmount = bookingData.advance_amount_cents || 0;
      const advancePercentage = Math.max(1, paymentSettings?.advance_percentage || 25);
      const totalPrice = bookingData.total_price_cents || 0;
      const balance = Math.max(0, totalPrice - advanceAmount);

      // Algoritmo Estricto de Números Enteros: Proporcional Truncado + Ajuste de Residuo
      const distributedAdvances = distributeAdvanceStrictInteger(
        bookingData.services || [],
        advanceAmount
      );

      const sanitizedServices = (bookingData.services || []).map((srv, idx) => {
        const srvStart = (srv.hora_inicio || srv.start_time || bookingData.start_time)?.substring(0, 5) || '10:00';
        const srvDuration = srv.duration_minutes || 30;
        const calcEnd = minutesToTime(timeToMinutes(srvStart) + srvDuration);
        const rawEnd = (srv.hora_fin || srv.end_time)?.substring(0, 5) || calcEnd;
        const effectiveEnd = (timeToMinutes(rawEnd) - timeToMinutes(srvStart) > srvDuration + 5) ? calcEnd : rawEnd;
        return {
          ...srv,
          hora_inicio: srvStart,
          hora_fin: effectiveEnd,
          start_time: srvStart,
          end_time: effectiveEnd,
          duration_minutes: srvDuration,
          solicitud_eliminacion: false,
          advance_amount_cents: distributedAdvances[idx] || 0,
        };
      });

      const names = bookingData.client_name.trim().split(' ');
      const firstName = names[0] || 'Cliente';
      const lastName = names.slice(1).join(' ') || 'General';

      // Buscar UUID de empleado si es valido
      const primaryEmpId = bookingData.services?.[0]?.employee_id;
      const validEmp = employees.find(
        (e) => e.id === primaryEmpId || e.full_name === bookingData.services?.[0]?.employee_name
      );
      const safeEmployeeId =
        primaryEmpId && primaryEmpId.includes('-') && primaryEmpId.length === 36
          ? primaryEmpId
          : validEmp && validEmp.id.includes('-') && validEmp.id.length === 36
          ? validEmp.id
          : null;

      const authUid =
        currentUserOverride?.id && currentUserOverride.id.includes('-')
          ? currentUserOverride.id
          : (await supabase.auth.getSession()).data.session?.user?.id || null;

      // 1. Inserción obligatoria y esperada en Supabase (Bloquea la UI si falla)
      const { data: insertedBooking, error } = await supabase
        .from('bookings')
        .insert({
          booking_code: randomCode,
          user_id: authUid,
          client_first_name: firstName,
          client_last_name: lastName,
          client_phone: sanitizePhone(bookingData.client_phone) || null,
          client_email: bookingData.client_email || null,
          client_dni: sanitizeDni(bookingData.client_dni) || null,
          service_type: bookingData.type || 'barberia',
          booking_date: bookingData.date,
          start_time: bookingData.start_time,
          end_time: bookingData.end_time,
          total_duration_minutes:
            bookingData.services?.reduce((acc, s) => acc + (s.duration_minutes || 0), 0) || 60,
          total_price_cents: totalPrice,
          advance_percentage: advancePercentage,
          advance_amount_cents: advanceAmount,
          balance_cents: balance,
          payment_status:
            bookingData.payment_status ||
            (advanceAmount >= totalPrice ? 'total' : advanceAmount > 0 ? 'parcial' : 'sin_pago'),
          assigned_employee_id: safeEmployeeId,
          payment_method: (bookingData as any).payment_method || null,
        })
        .select()
        .single();

      if (error || !insertedBooking) {
        console.error('Error al insertar reserva en Supabase:', error);
        throw new Error(error?.message || 'Error de base de datos al guardar la reserva');
      }

      // 2. Insertar servicios asociados si existen
      let insertedSrvs: any[] | null = null;
      if (bookingData.services && bookingData.services.length > 0) {
        const serviceRows = bookingData.services.map((srv, idx) => {
          const matchedService = services.find(
            (s) => s.id === srv.service_id || s.name === srv.service_name
          );
          const srvId =
            matchedService && matchedService.id.includes('-') && matchedService.id.length === 36
              ? matchedService.id
              : srv.service_id && srv.service_id.includes('-') && srv.service_id.length === 36
              ? srv.service_id
              : null;

          const srvEmp = employees.find(
            (e) => e.id === srv.employee_id || e.full_name === srv.employee_name
          );
          const srvEmpId =
            srv.employee_id && srv.employee_id.includes('-') && srv.employee_id.length === 36
              ? srv.employee_id
              : srvEmp && srvEmp.id.includes('-') && srvEmp.id.length === 36
              ? srvEmp.id
              : safeEmployeeId;

          const srvHoraInicio = (srv.hora_inicio || srv.start_time || bookingData.start_time)?.substring(0, 5) || '10:00';
          const srvDuration = srv.duration_minutes || 30;
          const calcFin = minutesToTime(timeToMinutes(srvHoraInicio) + srvDuration);
          const rawFin = (srv.hora_fin || srv.end_time)?.substring(0, 5) || calcFin;
          const srvHoraFin = (timeToMinutes(rawFin) - timeToMinutes(srvHoraInicio) > srvDuration + 5) ? calcFin : rawFin;

          const srvAdvance = distributedAdvances[idx] || 0;

          return {
            booking_id: insertedBooking.id,
            service_id: srvId,
            service_name: srv.service_name,
            service_price_cents: srv.price_cents,
            duration_minutes: srvDuration,
            assigned_employee_id: srvEmpId,
            hora_inicio: srvHoraInicio,
            hora_fin: srvHoraFin,
            start_time: srvHoraInicio,
            end_time: srvHoraFin,
            status: 'confirmada',
            solicitud_eliminacion: false,
            advance_amount_cents: srvAdvance,
          };
        });
        const { data: srvData, error: srvError } = await supabase
          .from('booking_services')
          .insert(serviceRows)
          .select();
        insertedSrvs = srvData;
        if (srvError) {
          console.error('Error al insertar booking_services:', srvError);
        } else if (advanceAmount > 0) {
          await supabase.rpc('distribuir_adelanto_reserva', { p_booking_id: insertedBooking.id });
        }
      }

      // 3. Registrar payment_logs si hubo pago inicial
      if (advanceAmount > 0) {
        const pMethod = (bookingData as any).payment_method || 'efectivo';
        const cashC = (bookingData as any).cash_cents || (pMethod === 'efectivo' ? advanceAmount : 0);
        const yapeC = (bookingData as any).yape_cents || (pMethod === 'yape' ? advanceAmount : 0);
        const pNotes = (bookingData as any).payment_notes || null;

        await supabase.from('payment_logs').insert({
          booking_id: insertedBooking.id,
          amount_cents: advanceAmount,
          payment_method: pMethod,
          payment_type: advanceAmount >= totalPrice ? 'total' : 'advance',
          cash_amount_cents: cashC,
          yape_amount_cents: yapeC,
          notes: pNotes,
          status: 'verified',
        });

        const newLog: PaymentLog = {
          id: `pay-${Date.now()}`,
          booking_id: insertedBooking.id,
          booking_code: insertedBooking.booking_code,
          amount_cents: advanceAmount,
          payment_method: pMethod,
          cash_cents: cashC,
          yape_cents: yapeC,
          transfer_cents: (bookingData as any).transfer_cents || 0,
          notes: pNotes,
          created_at: `${today}T12:00:00Z`,
          voided: false,
        };
        setPaymentLogs((prev) => [newLog, ...prev]);
      }

      // 4. Únicamente tras confirmación de inserción en Supabase, actualizar estado local
      const savedBooking: Booking = {
        ...bookingData,
        services: sanitizedServices.map((srv, idx) => ({
          ...srv,
          id: insertedSrvs?.[idx]?.id || (bookingData.services && (bookingData.services as any)[idx]?.id) || undefined,
        })),
        id: insertedBooking.id,
        code: insertedBooking.booking_code,
        created_at: insertedBooking.created_at || `${today}T12:00:00Z`,
        assigned_employee_id: safeEmployeeId || primaryEmpId || null,
      };

      setBookings((prev) => [savedBooking, ...prev]);
      pulseRealtime();

      return savedBooking;
    },
    [paymentSettings.advance_percentage, pulseRealtime, employees, services, currentUserOverride, supabase]
  );

  const registerBookingPayment = useCallback(
    async (
      bookingId: string,
      amountCents: number,
      method: 'yape' | 'efectivo' | 'transferencia' | 'mixto' | string,
      cashCents = 0,
      yapeCents = 0,
      voucherUrl?: string,
      notes?: string
    ) => {
      const today = getTodayDateString();
      const targetBooking = bookings.find((b) => b.id === bookingId);
      const prevAdvance = targetBooking?.advance_amount_cents || 0;
      const totalPrice = targetBooking?.total_price_cents || 0;
      const newAdvance = prevAdvance + amountCents;
      const newBalance = Math.max(0, totalPrice - newAdvance);

      let payStatus: Booking['payment_status'] = 'sin_pago';
      if (newAdvance >= totalPrice && totalPrice > 0) {
        payStatus = 'total';
      } else if (newAdvance > 0) {
        payStatus = 'parcial';
      }

      setBookings((prev) => {
        return prev.map((b) => {
          if (b.id === bookingId) {
            let acc = 0;
            const updatedServices = (b.services || []).map((s, idx) => {
              let sAdv = 0;
              if (idx === (b.services || []).length - 1) {
                sAdv = Math.max(0, newAdvance - acc);
              } else if (b.total_price_cents > 0) {
                sAdv = Math.round((s.price_cents / b.total_price_cents) * newAdvance);
                acc += sAdv;
              }
              return { ...s, advance_amount_cents: sAdv };
            });

            return {
              ...b,
              services: updatedServices,
              advance_amount_cents: newAdvance,
              balance_cents: newBalance,
              payment_status: payStatus,
              payment_method: method,
              confirmed_at: b.confirmed_at || (newAdvance > 0 ? `${today}T12:00:00Z` : undefined),
            };
          }
          return b;
        });
      });

      const newLog: PaymentLog = {
        id: `pay-${Date.now()}`,
        booking_id: bookingId,
        booking_code: targetBooking?.code || 'AC-0000',
        amount_cents: amountCents,
        payment_method: method,
        cash_cents: cashCents,
        yape_cents: yapeCents,
        voucher_url: voucherUrl,
        notes: notes,
        created_at: `${today}T12:00:00Z`,
        voided: false,
      };
      setPaymentLogs((prev) => [newLog, ...prev]);
      pulseRealtime();

      // Guardar log en Supabase y actualizar reserva
      if (bookingId.includes('-') && bookingId.length === 36) {
        try {
          await supabase.from('payment_logs').insert({
            booking_id: bookingId,
            amount_cents: amountCents,
            payment_method: method,
            cash_amount_cents: cashCents,
            yape_amount_cents: yapeCents,
            proof_url: voucherUrl || null,
            notes: notes || null,
            status: 'verified',
          });

          await supabase.from('bookings').update({
            advance_amount_cents: newAdvance,
            balance_cents: newBalance,
            payment_status: payStatus,
            payment_method: method,
            confirmed_at: newAdvance > 0 ? (targetBooking?.confirmed_at || new Date().toISOString()) : null,
          }).eq('id', bookingId);

          await supabase.rpc('distribuir_adelanto_reserva', { p_booking_id: bookingId });

          pulseRealtime();
        } catch (err) {
          console.error('Error al registrar pago en Supabase:', err);
        }
      }
    },
    [bookings, pulseRealtime]
  );

  const voidPayment = useCallback((paymentId: string, reason: string) => {
    const payment = paymentLogs.find((p) => p.id === paymentId);
    if (!payment || payment.voided) return;

    setPaymentLogs((prev) =>
      prev.map((p) =>
        p.id === paymentId
          ? { ...p, voided: true, voided_reason: reason, voided_by: currentUser.name }
          : p
      )
    );

    setBookings((prev) =>
      prev.map((b) => {
        if (b.id === payment.booking_id) {
          const newAdvance = Math.max(0, b.advance_amount_cents - payment.amount_cents);
          let newPayStatus: Booking['payment_status'] = 'sin_pago';
          if (newAdvance >= b.total_price_cents && b.total_price_cents > 0) {
            newPayStatus = 'total';
          } else if (newAdvance > 0) {
            newPayStatus = 'parcial';
          }
          return {
            ...b,
            advance_amount_cents: newAdvance,
            balance_cents: Math.max(0, b.total_price_cents - newAdvance),
            payment_status: newPayStatus,
          };
        }
        return b;
      })
    );
    pulseRealtime();

    if (paymentId.includes('-') && paymentId.length === 36) {
      supabase.from('payment_logs').update({
        status: 'voided',
        void_reason: reason,
        voided_at: new Date().toISOString(),
      }).eq('id', paymentId).then();
    }
  }, [currentUser.name, paymentLogs, pulseRealtime]);

  const liberateServiceEarly = useCallback((bookingId: string, serviceIndex: number) => {
    const nowIso = new Date().toISOString();
    const { timeStr: nowLimaTime } = getLimaDateTime();

    let updatedDuration = 30;
    let newEndStr = nowLimaTime;
    let serviceDbId: string | null = null;
    let allCompleted = false;
    let targetBookingEndTime = nowLimaTime;

    setBookings((prev) =>
      prev.map((b) => {
        if (b.id === bookingId) {
          const updatedServices = [...(b.services || [])];
          const targetSrv = updatedServices[serviceIndex];
          if (targetSrv) {
            serviceDbId = targetSrv.id || null;
            const srvStartStr = (targetSrv.hora_inicio || targetSrv.start_time || b.start_time || '10:00').substring(0, 5);
            const srvStartMin = timeToMinutes(srvStartStr);
            const nowMin = timeToMinutes(nowLimaTime);

            // Opción A: Recorte real del bloque de tiempo
            if (nowMin > srvStartMin) {
              updatedDuration = Math.max(1, nowMin - srvStartMin);
              // Forzar congruencia estricta para evitar bloqueos del trigger trg_sync_booking_services_time_ranges
              newEndStr = minutesToTime(srvStartMin + updatedDuration);
            } else {
              // Si se libera al mismo minuto o antes de iniciar
              updatedDuration = 1;
              newEndStr = minutesToTime(srvStartMin + 1);
            }

            updatedServices[serviceIndex] = {
              ...targetSrv,
              liberado_at: nowIso,
              hora_fin: newEndStr,
              end_time: newEndStr,
              duration_minutes: updatedDuration,
              status: 'completada',
            };
          }

          // Verificar si todos los servicios de la cita están culminados / liberados
          allCompleted =
            updatedServices.length > 0 &&
            updatedServices.every(
              (s) => Boolean(s.liberado_at) || s.status === 'completada' || (s as any).status === 'culminada'
            );

          // Calcular la hora máxima de fin de los servicios de esta reserva
          const maxEndMin = updatedServices.reduce((max, s) => {
            const end = s.hora_fin || s.end_time || s.start_time || '10:00';
            return Math.max(max, timeToMinutes(end));
          }, timeToMinutes(b.start_time || '10:00'));
          targetBookingEndTime = minutesToTime(maxEndMin);

          return {
            ...b,
            services: updatedServices,
            end_time: targetBookingEndTime,
            ...(allCompleted ? { completed_at: b.completed_at || nowIso, status: 'completada' } : {}),
          };
        }
        return b;
      })
    );
    pulseRealtime();

    // Persistencia asíncrona en Supabase
    if (bookingId.includes('-') && bookingId.length === 36) {
      const persistLiberation = async (sId: string) => {
        try {
          console.log(`[liberateServiceEarly] Actualizando servicio ${sId} con end_time=${newEndStr}, duration=${updatedDuration}`);
          const { error: dbErr1 } = await supabase
            .from('booking_services')
            .update({
              liberado_at: nowIso,
              status: 'completada',
              hora_fin: newEndStr,
              end_time: newEndStr,
              duration_minutes: updatedDuration,
            })
            .eq('id', sId);

          if (dbErr1) {
            console.error('[liberateServiceEarly] Error al actualizar booking_services en Supabase:', dbErr1);
          }

          if (allCompleted) {
            const { error: dbErr2 } = await supabase
              .from('bookings')
              .update({
                completed_at: nowIso,
                end_time: targetBookingEndTime,
                updated_at: nowIso,
              })
              .eq('id', bookingId);
            if (dbErr2) console.error('[liberateServiceEarly] Error al actualizar bookings (allCompleted) en Supabase:', dbErr2);
          } else {
            // Actualizar hora de fin si se redujo el tiempo total
            const { error: dbErr3 } = await supabase
              .from('bookings')
              .update({
                end_time: targetBookingEndTime,
                updated_at: nowIso,
              })
              .eq('id', bookingId);
            if (dbErr3) console.error('[liberateServiceEarly] Error al actualizar bookings en Supabase:', dbErr3);
          }
          pulseRealtime();
        } catch (dbErr) {
          console.error('Error persistiendo liberación de servicio en Supabase:', dbErr);
        }
      };

      if (serviceDbId) {
        persistLiberation(serviceDbId);
      } else {
        supabase
          .from('booking_services')
          .select('id')
          .eq('booking_id', bookingId)
          .order('created_at')
          .then(({ data }) => {
            if (data && data[serviceIndex]) {
              persistLiberation(data[serviceIndex].id);
            }
          });
      }
    }
  }, [pulseRealtime]);

  const reassignBookingService = useCallback(
    async (bookingId: string, serviceIndex: number, newEmployeeId: string, newEmployeeName: string) => {
      // 1. Actualización optimista en estado local de React
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id === bookingId) {
            const updatedServices = [...(b.services || [])];
            if (updatedServices[serviceIndex]) {
              updatedServices[serviceIndex] = {
                ...updatedServices[serviceIndex],
                employee_id: newEmployeeId,
                employee_name: newEmployeeName,
              };
            }
            return {
              ...b,
              services: updatedServices,
              ...(serviceIndex === 0 ? { assigned_employee_id: newEmployeeId } : {}),
            };
          }
          return b;
        })
      );
      pulseRealtime();

      // 2. Persistencia en Supabase
      if (bookingId.includes('-') && bookingId.length === 36) {
        try {
          const currentBooking = bookings.find((b) => b.id === bookingId);
          const serviceRow = currentBooking?.services?.[serviceIndex];
          const serviceRowId = serviceRow?.id;

          if (serviceRowId && serviceRowId.includes('-') && serviceRowId.length === 36) {
            await supabase
              .from('booking_services')
              .update({ assigned_employee_id: newEmployeeId })
              .eq('id', serviceRowId);
          } else {
            const { data: dbServices } = await supabase
              .from('booking_services')
              .select('id')
              .eq('booking_id', bookingId)
              .order('created_at', { ascending: true });

            if (dbServices && dbServices[serviceIndex]) {
              await supabase
                .from('booking_services')
                .update({ assigned_employee_id: newEmployeeId })
                .eq('id', dbServices[serviceIndex].id);
            }
          }

          if (serviceIndex === 0) {
            await supabase
              .from('bookings')
              .update({ assigned_employee_id: newEmployeeId })
              .eq('id', bookingId);
          }

          pulseRealtime();
        } catch (err) {
          console.error('Error al reasignar especialista en Supabase:', err);
        }
      }
    },
    [bookings, pulseRealtime]
  );

  const updateBookingServicePrice = useCallback(
    async (bookingId: string, serviceIndex: number, newPriceCents: number) => {
      // 1. Verificación de rol: solo Administrador
      const isEffectiveAdmin = currentRole === 'admin' || currentUser?.role === 'admin';
      if (!isEffectiveAdmin) {
        throw new Error('Permiso denegado: Solo el Administrador puede modificar los precios de servicios individuales.');
      }

      if (newPriceCents < 0 || isNaN(newPriceCents)) {
        throw new Error('El precio debe ser un número válido mayor o igual a 0.');
      }

      const targetBooking = bookings.find((b) => b.id === bookingId);
      if (!targetBooking) {
        throw new Error('Reserva no encontrada');
      }

      const updatedServices = [...(targetBooking.services || [])];
      if (updatedServices[serviceIndex]) {
        updatedServices[serviceIndex] = {
          ...updatedServices[serviceIndex],
          price_cents: newPriceCents,
        };
      }
      const newTotal = updatedServices.reduce((sum, s) => sum + (s.price_cents || 0), 0);
      const advance = targetBooking.advance_amount_cents || 0;
      const newBalance = Math.max(0, newTotal - advance);
      const newStatus: PaymentStatus =
        advance >= newTotal && newTotal > 0
          ? 'total'
          : advance > 0
          ? 'parcial'
          : 'sin_pago';

      const distributedAdvances = distributeAdvanceStrictInteger(updatedServices, advance);
      const servicesWithDistributedAdvances = updatedServices.map((s, idx) => ({
        ...s,
        advance_amount_cents: distributedAdvances[idx] || 0,
      }));

      // 2. Actualización optimista inmediata en estado local de React
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id === bookingId) {
            return {
              ...b,
              services: servicesWithDistributedAdvances,
              total_price_cents: newTotal,
              balance_cents: newBalance,
              payment_status: newStatus,
            };
          }
          return b;
        })
      );
      pulseRealtime();

      // 3. Persistencia en Supabase
      if (bookingId.includes('-') && bookingId.length === 36) {
        try {
          const serviceRow = targetBooking.services?.[serviceIndex];
          const serviceRowId = serviceRow?.id;

          if (serviceRowId && serviceRowId.includes('-') && serviceRowId.length === 36) {
            const { error: srvErr } = await supabase
              .from('booking_services')
              .update({ service_price_cents: newPriceCents })
              .eq('id', serviceRowId);
            if (srvErr) throw srvErr;
          } else {
            const { data: dbServices, error: fetchErr } = await supabase
              .from('booking_services')
              .select('id')
              .eq('booking_id', bookingId)
              .order('created_at', { ascending: true });
            if (fetchErr) throw fetchErr;

            if (dbServices && dbServices[serviceIndex]) {
              const { error: updateErr } = await supabase
                .from('booking_services')
                .update({ service_price_cents: newPriceCents })
                .eq('id', dbServices[serviceIndex].id);
              if (updateErr) throw updateErr;
            }
          }

          // Actualizar la cabecera en bookings con los montos recalculados
          const { error: bookingErr } = await supabase
            .from('bookings')
            .update({
              total_price_cents: newTotal,
              balance_cents: newBalance,
              payment_status: newStatus,
            })
            .eq('id', bookingId);
          if (bookingErr) throw bookingErr;

          if (advance > 0 && updatedServices.length > 1) {
            await supabase.rpc('distribuir_adelanto_reserva', { p_booking_id: bookingId });
          }

          pulseRealtime();
        } catch (err: any) {
          console.error('Error al actualizar precio de servicio en Supabase:', err);
          throw new Error(err?.message || 'Error al persistir el nuevo precio.');
        }
      }
    },
    [bookings, currentRole, currentUser, pulseRealtime, services]
  );

  const requestServiceDeletion = useCallback(
    async (bookingId: string, serviceItemId: string, serviceIndex: number) => {
      const currentBk = bookings.find((b) => b.id === bookingId);
      let effectiveServiceItemId = serviceItemId;
      if (!effectiveServiceItemId || effectiveServiceItemId.length !== 36) {
        effectiveServiceItemId = currentBk?.services?.[serviceIndex]?.id || '';
      }

      // 1. Actualización optimista inmediata en estado local de React
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id === bookingId) {
            const updated = [...(b.services || [])];
            if (updated[serviceIndex]) {
              updated[serviceIndex] = {
                ...updated[serviceIndex],
                solicitud_eliminacion: true,
              };
            }
            return { ...b, services: updated };
          }
          return b;
        })
      );
      pulseRealtime();

      // 2. Persistencia en Supabase
      if (effectiveServiceItemId && effectiveServiceItemId.length === 36) {
        try {
          const { error } = await supabase.rpc('solicitar_eliminacion_servicio', {
            p_service_item_id: effectiveServiceItemId,
            p_solicitar: true,
          });
          if (error) {
            await supabase
              .from('booking_services')
              .update({ solicitud_eliminacion: true })
              .eq('id', effectiveServiceItemId);
          }
          pulseRealtime();
        } catch (err) {
          console.error('Error al registrar solicitud de eliminación:', err);
        }
      } else if (bookingId.includes('-') && bookingId.length === 36) {
        const { data: dbServices } = await supabase
          .from('booking_services')
          .select('id')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: true });
        if (dbServices && dbServices[serviceIndex]) {
          await supabase
            .from('booking_services')
            .update({ solicitud_eliminacion: true })
            .eq('id', dbServices[serviceIndex].id);
          pulseRealtime();
        }
      }
    },
    [bookings, pulseRealtime]
  );

  const cancelServiceDeletionRequest = useCallback(
    async (bookingId: string, serviceItemId: string, serviceIndex: number) => {
      const currentBk = bookings.find((b) => b.id === bookingId);
      let effectiveServiceItemId = serviceItemId;
      if (!effectiveServiceItemId || effectiveServiceItemId.length !== 36) {
        effectiveServiceItemId = currentBk?.services?.[serviceIndex]?.id || '';
      }

      // 1. Actualización optimista inmediata en estado local de React
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id === bookingId) {
            const updated = [...(b.services || [])];
            if (updated[serviceIndex]) {
              updated[serviceIndex] = {
                ...updated[serviceIndex],
                solicitud_eliminacion: false,
              };
            }
            return { ...b, services: updated };
          }
          return b;
        })
      );
      pulseRealtime();

      // 2. Persistencia en Supabase
      if (effectiveServiceItemId && effectiveServiceItemId.length === 36) {
        try {
          const { error } = await supabase.rpc('solicitar_eliminacion_servicio', {
            p_service_item_id: effectiveServiceItemId,
            p_solicitar: false,
          });
          if (error) {
            await supabase
              .from('booking_services')
              .update({ solicitud_eliminacion: false })
              .eq('id', effectiveServiceItemId);
          }
          pulseRealtime();
        } catch (err) {
          console.error('Error al cancelar solicitud de eliminación:', err);
        }
      } else if (bookingId.includes('-') && bookingId.length === 36) {
        const { data: dbServices } = await supabase
          .from('booking_services')
          .select('id')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: true });
        if (dbServices && dbServices[serviceIndex]) {
          await supabase
            .from('booking_services')
            .update({ solicitud_eliminacion: false })
            .eq('id', dbServices[serviceIndex].id);
          pulseRealtime();
        }
      }
    },
    [bookings, pulseRealtime]
  );

  const deleteBooking = useCallback(async (bookingId: string): Promise<boolean> => {
    // 1. Verificación estricta de rol Administrador
    if (currentRole !== 'admin') {
      console.error('Permiso denegado: solo el Administrador puede eliminar reservas.');
      throw new Error('Permiso denegado: Solo los administradores pueden eliminar reservas permanentemente.');
    }

    try {
      // 2. Si la reserva está en Supabase (UUID de 36 caracteres)
      if (bookingId.includes('-') && bookingId.length === 36) {
        const { data, error } = await supabase
          .from('bookings')
          .delete()
          .eq('id', bookingId)
          .select('id');

        if (error) {
          console.error('Error al eliminar reserva en Supabase:', error);
          throw new Error(error.message || 'Error en la base de datos al eliminar reserva');
        }

        // Si data está vacío, RLS rechazó el DELETE o el registro no existe
        if (!data || data.length === 0) {
          console.error('Supabase RLS denegó la eliminación (0 registros afectados).');
          throw new Error('No se pudo eliminar en el servidor: la política de seguridad RLS rechazó la operación.');
        }
      }

      // 3. Confirmación en estado local
      setBookings((prev) => prev.filter((b) => b.id !== bookingId));
      pulseRealtime();

      // 4. Revalidar caché inmediatamente desde Supabase
      await fetchAllFromSupabase();
      return true;
    } catch (err) {
      console.error('Error en deleteBooking:', err);
      // Re-sincronizar tabla ante cualquier anomalía
      await fetchAllFromSupabase();
      throw err;
    }
  }, [currentRole, fetchAllFromSupabase, pulseRealtime]);

  const deleteBookingServiceWithExtorno = useCallback(
    async (bookingId: string, serviceItemId: string, serviceIndex: number) => {
      const isEffectiveAdmin = currentRole === 'admin' || currentUser?.role === 'admin';
      if (!isEffectiveAdmin) {
        throw new Error('Permiso denegado: Solo el Administrador puede autorizar la eliminación y extorno de un servicio.');
      }

      const currentBk = bookings.find((b) => b.id === bookingId);
      // Si la reserva tiene 1 solo servicio (reserva individual), eliminar ese servicio elimina la reserva por completo
      if (currentBk && (currentBk.services?.length || 0) <= 1) {
        await deleteBooking(bookingId);
        return { success: true, booking_deleted: true };
      }

      let effectiveServiceItemId = serviceItemId;
      if (!effectiveServiceItemId || effectiveServiceItemId.length !== 36) {
        const { data: dbServices } = await supabase
          .from('booking_services')
          .select('id')
          .eq('booking_id', bookingId)
          .order('created_at', { ascending: true });
        if (dbServices && dbServices[serviceIndex]) {
          effectiveServiceItemId = dbServices[serviceIndex].id;
        }
      }

      if (!effectiveServiceItemId) {
        throw new Error('No se pudo identificar el servicio para eliminar.');
      }

      // Llamada RPC atómica en Supabase
      const { data: rpcResult, error: rpcError } = await supabase.rpc('eliminar_servicio_con_extorno', {
        p_service_item_id: effectiveServiceItemId,
        p_booking_id: bookingId.length === 36 ? bookingId : null,
      });

      if (rpcError) {
        console.error('Error al ejecutar eliminar_servicio_con_extorno:', rpcError);
        throw new Error(rpcError.message || 'Error al ejecutar la eliminación en Supabase.');
      }

      // Si la RPC reporta que la reserva fue eliminada (porque era el último servicio)
      if ((rpcResult as any)?.booking_deleted) {
        setBookings((prev) => prev.filter((b) => b.id !== bookingId));
        pulseRealtime();
        return rpcResult;
      }

      // Identificar el servicio removido
      const targetService = currentBk?.services?.find(
        (s, idx) => s.id === effectiveServiceItemId || idx === serviceIndex
      );

      const filteredServices = (currentBk?.services || []).filter((s, idx) => {
        if (effectiveServiceItemId && s.id) {
          return s.id !== effectiveServiceItemId;
        }
        return idx !== serviceIndex;
      });

      if (filteredServices.length === 0) {
        setBookings((prev) => prev.filter((b) => b.id !== bookingId));
        pulseRealtime();
        return { success: true, booking_deleted: true };
      }

      // 1. REACOMODO DE HORARIOS (CIERRE DINÁMICO DE HUECOS):
      // Si se elimina un servicio en cualquier posición (inicio, intermedio o final),
      // jalamos hacia atrás los servicios posteriores de ese especialista para cerrar el hueco.
      // La atención debe seguir siendo estrictamente continua.
      const servicesByEmp: Record<string, BookingServiceItem[]> = {};
      for (const s of filteredServices) {
        const empKey = s.employee_id || s.employee_name || 'unassigned';
        if (!servicesByEmp[empKey]) servicesByEmp[empKey] = [];
        servicesByEmp[empKey].push(s);
      }

      const shiftedServicesMap = new Map<string, { start: string; end: string }>();
      const deletedEmpKey = targetService?.employee_id || targetService?.employee_name || 'unassigned';

      for (const [empKey, empSrvs] of Object.entries(servicesByEmp)) {
        // Ordenar en secuencia cronológica original
        empSrvs.sort((a, b) => {
          const aStart = timeToMinutes(a.hora_inicio || a.start_time || currentBk?.start_time || '10:00');
          const bStart = timeToMinutes(b.hora_inicio || b.start_time || currentBk?.start_time || '10:00');
          return aStart - bStart;
        });

        // Determinar la hora inicial base para este especialista
        let baseMin: number;
        if (empKey === deletedEmpKey && targetService) {
          const deletedStartMin = timeToMinutes(
            targetService.hora_inicio || targetService.start_time || currentBk?.start_time || '10:00'
          );
          const remainingEarliestMin = Math.min(
            ...empSrvs.map((s) => timeToMinutes(s.hora_inicio || s.start_time || currentBk?.start_time || '10:00'))
          );
          baseMin = Math.min(deletedStartMin, remainingEarliestMin);
        } else {
          baseMin = Math.min(
            ...empSrvs.map((s) => timeToMinutes(s.hora_inicio || s.start_time || currentBk?.start_time || '10:00'))
          );
        }

        let currentMin = baseMin;
        for (const s of empSrvs) {
          const dur = s.duration_minutes || 30;
          const sStart = minutesToTime(currentMin);
          const sEnd = minutesToTime(currentMin + dur);
          const key = s.id || `${s.service_name}-${s.service_id}`;
          shiftedServicesMap.set(key, { start: sStart, end: sEnd });
          currentMin += dur;
        }
      }

      const shiftedFilteredServices = filteredServices.map((srv) => {
        const key = srv.id || `${srv.service_name}-${srv.service_id}`;
        const shifted = shiftedServicesMap.get(key);
        if (shifted) {
          return {
            ...srv,
            hora_inicio: shifted.start,
            hora_fin: shifted.end,
            start_time: shifted.start,
            end_time: shifted.end,
          };
        }
        return srv;
      });

      // Nuevos límites globales de la reserva
      const newBookingStartMin = Math.min(
        ...shiftedFilteredServices.map((s) =>
          timeToMinutes(s.hora_inicio || s.start_time || currentBk?.start_time || '10:00')
        )
      );
      const newBookingEndMin = Math.max(
        ...shiftedFilteredServices.map((s) =>
          timeToMinutes(s.hora_fin || s.end_time || currentBk?.end_time || '11:00')
        )
      );
      const newBookingStartTime = minutesToTime(newBookingStartMin);
      const newBookingEndTime = minutesToTime(newBookingEndMin);
      const newTotalDurationMinutes = Math.max(0, newBookingEndMin - newBookingStartMin);

      // 2. RECÁLCULO FINANCIERO DIRECTO:
      // Descontar únicamente el precio de ese servicio del Total de la cita.
      // NO crear estados de saldo a favor ni devoluciones.
      const parsedResult = rpcResult as any;
      const newTotal =
        parsedResult?.new_total_price_cents ??
        shiftedFilteredServices.reduce((sum, s) => sum + (s.price_cents || 0), 0);

      let newAdvance = parsedResult?.new_advance_amount_cents ?? (currentBk?.advance_amount_cents || 0);
      if (newAdvance > newTotal) {
        newAdvance = newTotal;
      }
      const newBalance = parsedResult?.new_balance_cents ?? Math.max(0, newTotal - newAdvance);
      const newPaymentStatus =
        parsedResult?.new_payment_status ??
        (newAdvance >= newTotal && newTotal > 0 ? 'total' : newAdvance > 0 ? 'parcial' : 'sin_pago');

      // Reasignación de adelanto estrictamente en números enteros
      const distributedAdvances = distributeAdvanceStrictInteger(
        shiftedFilteredServices,
        newAdvance
      );

      const reallocatedServices = shiftedFilteredServices.map((srv, idx) => {
        return {
          ...srv,
          solicitud_eliminacion: false,
          advance_amount_cents: distributedAdvances[idx] || 0,
        };
      });

      // 3. RECÁLCULO DE CATEGORÍA DINÁMICA (service_type / BusinessCategory):
      // Si 2 o más servicios comparten la misma especialista -> 'multiple'
      const empCounts: Record<string, number> = {};
      for (const s of reallocatedServices) {
        const key = s.employee_id || s.employee_name;
        if (key && key.trim() !== '') {
          empCounts[key] = (empCounts[key] || 0) + 1;
        }
      }
      const hasCascadeEmployees = Object.values(empCounts).some((count) => count >= 2);

      let newType: BusinessCategory = 'barberia';
      if (reallocatedServices.length >= 2 && hasCascadeEmployees) {
        newType = 'multiple';
      } else {
        const areas = new Set<string>();
        reallocatedServices.forEach((s) => {
          const catalogMatch = services.find(
            (cs) => cs.id === s.service_id || cs.name.toLowerCase() === s.service_name.toLowerCase()
          );
          if (catalogMatch?.category) {
            areas.add(catalogMatch.category);
          } else if (s.service_name.toLowerCase().match(/(spa|uña|acrílica|facial|masaje|pedicure|manicure)/)) {
            areas.add('spa');
          } else {
            areas.add('barberia');
          }
        });

        if (reallocatedServices.length >= 2 && areas.size > 1) {
          newType = 'mixto';
        } else if (areas.has('spa') && !areas.has('barberia')) {
          newType = 'spa';
        } else if (areas.has('barberia') && !areas.has('spa')) {
          newType = 'barberia';
        } else if (reallocatedServices.length === 1) {
          newType = (Array.from(areas)[0] as BusinessCategory) || 'barberia';
        } else {
          newType = (currentBk?.type as BusinessCategory) || 'barberia';
        }
      }

      // 4. PERSISTENCIA EN SUPABASE: Actualizar horarios reacomodados en booking_services y bookings
      try {
        for (const srv of reallocatedServices) {
          if (srv.id) {
            await supabase
              .from('booking_services')
              .update({
                hora_inicio: srv.hora_inicio,
                hora_fin: srv.hora_fin,
                start_time: srv.start_time,
                end_time: srv.end_time,
                duration_minutes: srv.duration_minutes,
                advance_amount_cents: srv.advance_amount_cents,
                solicitud_eliminacion: false,
              })
              .eq('id', srv.id);
          }
        }

        await supabase
          .from('bookings')
          .update({
            start_time: newBookingStartTime,
            end_time: newBookingEndTime,
            total_duration_minutes: newTotalDurationMinutes,
            total_price_cents: newTotal,
            advance_amount_cents: newAdvance,
            balance_cents: newBalance,
            payment_status: newPaymentStatus as any,
            service_type: newType,
            updated_at: new Date().toISOString(),
          })
          .eq('id', bookingId);
      } catch (dbErr) {
        console.warn('Advertencia al sincronizar reacomodo en BD (continuando con actualización local):', dbErr);
      }

      // 5. Actualizar estado local inmediatamente
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id === bookingId) {
            return {
              ...b,
              start_time: newBookingStartTime,
              end_time: newBookingEndTime,
              total_price_cents: newTotal,
              advance_amount_cents: newAdvance,
              balance_cents: newBalance,
              payment_status: newPaymentStatus as any,
              type: newType,
              services: reallocatedServices,
            };
          }
          return b;
        })
      );

      pulseRealtime();
      return rpcResult;
    },
    [bookings, currentRole, currentUser, pulseRealtime, deleteBooking, services]
  );

  const editBooking = useCallback(async (bookingId: string, updates: Partial<Booking>): Promise<boolean> => {
    try {
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, ...updates } : b))
      );
      pulseRealtime();

      if (bookingId.includes('-') && bookingId.length === 36) {
        const dbUpdates: any = {};
        if (updates.client_name) {
          const parts = updates.client_name.trim().split(' ');
          dbUpdates.client_first_name = parts[0] || '';
          dbUpdates.client_last_name = parts.slice(1).join(' ') || '';
        }
        if (updates.client_phone !== undefined) dbUpdates.client_phone = updates.client_phone;
        if (updates.client_email !== undefined) dbUpdates.client_email = updates.client_email;
        if (updates.date !== undefined) dbUpdates.booking_date = updates.date;
        if (updates.start_time !== undefined) dbUpdates.start_time = updates.start_time;
        if (updates.end_time !== undefined) dbUpdates.end_time = updates.end_time;
        if (updates.total_price_cents !== undefined) dbUpdates.total_price_cents = updates.total_price_cents;
        if (updates.advance_amount_cents !== undefined) {
          dbUpdates.advance_amount_cents = updates.advance_amount_cents;
          if (updates.total_price_cents !== undefined) {
            dbUpdates.balance_cents = Math.max(0, updates.total_price_cents - updates.advance_amount_cents);
          }
        }

        const { error } = await supabase.from('bookings').update(dbUpdates).eq('id', bookingId);
        if (error) {
          console.error('Error al actualizar reserva en Supabase:', error);
          fetchAllFromSupabase();
          throw error;
        }
      }
      return true;
    } catch (err) {
      console.error('Error en editBooking:', err);
      return false;
    }
  }, [fetchAllFromSupabase, pulseRealtime]);

  // POS HANDLERS
  const registerVentaMostrador = useCallback(
    (
      ventaData: Omit<VentaMostrador, 'id' | 'ticket_number' | 'created_at'> & { created_at?: string }
    ): VentaMostrador => {
      const today = getTodayDateString();
      const nowIso = new Date().toISOString();
      const newVenta: VentaMostrador = {
        ...ventaData,
        id: `vnt-${Date.now()}`,
        ticket_number: `TK-${Math.floor(10000 + Math.random() * 90000)}`,
        created_at: ventaData.created_at || nowIso,
      };

      setVentasMostrador((prev) => [newVenta, ...prev]);

      // Reducir stock únicamente si corresponde a un producto registrado del catálogo
      if (ventaData.product_id) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === ventaData.product_id
              ? { ...p, stock: Math.max(0, p.stock - ventaData.quantity) }
              : p
          )
        );
      }

      pulseRealtime();

      // Guardar venta de mostrador en Supabase (destino autorizado acicaladosMej)
      const isMixto = ventaData.payment_method?.toLowerCase() === 'mixto';
      const finalMetodoPago = isMixto ? 'MIXTO' : (ventaData.payment_method.charAt(0).toUpperCase() + ventaData.payment_method.slice(1));

      supabase.from('ventas_mostrador').insert({
        cliente_nombre: ventaData.client_name,
        producto_nombre: ventaData.product_name,
        cantidad: ventaData.quantity,
        precio_unitario: ventaData.unit_price_cents / 100,
        total: ventaData.total_price_cents / 100,
        metodo_pago: finalMetodoPago as any,
        notas: ventaData.notes || null,
        ticket_number: newVenta.ticket_number,
        fecha: newVenta.created_at,
        created_at: newVenta.created_at,
        monto_efectivo: ventaData.monto_efectivo ?? (ventaData.cash_cents != null ? ventaData.cash_cents / 100 : null),
        monto_yape: ventaData.monto_yape ?? (ventaData.yape_cents != null ? ventaData.yape_cents / 100 : null),
        monto_transferencia: ventaData.monto_transferencia ?? (ventaData.transfer_cents != null ? ventaData.transfer_cents / 100 : null),
        detalles_pago: ventaData.detalles_pago || null,
        vendedor_nombre: ventaData.vendedor_nombre || ventaData.vendedor || 'Recepcionista',
        vendedor_id: ventaData.vendedor_id || null,
      } as any).then();

      return newVenta;
    },
    [pulseRealtime]
  );

  const deleteVentaMostrador = useCallback((id: string) => {
    setVentasMostrador((prev) => prev.filter((v) => v.id !== id));
    pulseRealtime();
    if (id.includes('-') && id.length === 36) {
      supabase.from('ventas_mostrador').delete().eq('id', id).then();
    }
  }, [pulseRealtime]);

  const processPosSaleWithStock = useCallback(async (
    saleData: Omit<VentaMostrador, 'id' | 'ticket_number' | 'created_at'> & { created_at?: string; ticket_number?: string },
    items: Array<{ product_id?: string; product_name: string; quantity: number; unit_price: number; total: number; employee_id?: string; seller_name?: string; vendedor?: string }>
  ): Promise<{ success: boolean; ticket_number: string; sales: VentaMostrador[] }> => {
    const ticketNumber = saleData.ticket_number || `VP-${Math.floor(10000000 + Math.random() * 90000000)}`;
    const nowIso = new Date().toISOString();
    const createdAt = saleData.created_at || nowIso;

    const isMixto = saleData.payment_method?.toLowerCase() === 'mixto';
    const finalMetodoPago = isMixto ? 'MIXTO' : (saleData.payment_method.charAt(0).toUpperCase() + saleData.payment_method.slice(1));

    const pSale = {
      cliente_nombre: saleData.client_name,
      cliente_dni: saleData.client_dni || null,
      cliente_phone: saleData.client_phone || null,
      metodo_pago: finalMetodoPago,
      total: saleData.total_price_cents / 100,
      subtotal: saleData.subtotal != null ? saleData.subtotal : (saleData.subtotal_cents != null ? saleData.subtotal_cents / 100 : items.reduce((s, i) => s + i.total, 0)),
      monto_descuento: saleData.monto_descuento != null ? saleData.monto_descuento : (saleData.discount_cents != null ? saleData.discount_cents / 100 : 0),
      product_name: saleData.product_name,
      monto_efectivo: saleData.monto_efectivo ?? (saleData.cash_cents != null ? saleData.cash_cents / 100 : null),
      monto_yape: saleData.monto_yape ?? (saleData.yape_cents != null ? saleData.yape_cents / 100 : null),
      monto_transferencia: saleData.monto_transferencia ?? (saleData.transfer_cents != null ? saleData.transfer_cents / 100 : null),
      detalles_pago: saleData.detalles_pago || null,
      ticket_number: ticketNumber,
      fecha: createdAt,
      created_at: createdAt,
      notas: saleData.notes || null,
      registrado_por: currentUser?.id || null,
      vendedor_nombre: saleData.vendedor_nombre || saleData.vendedor || 'Recepcionista',
      vendedor_id: saleData.vendedor_id || null,
    };

    const pItems = items.map((item) => ({
      product_id: item.product_id || null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total: item.total,
      employee_id: item.employee_id || null,
      seller_name: item.seller_name || item.vendedor || 'Recepción',
      vendedor: item.vendedor || item.seller_name || 'Recepción',
    }));

    const { data, error } = await supabase.rpc('process_pos_sale', {
      p_sale: pSale,
      p_items: pItems,
    });

    if (error) {
      console.error('Error invocando process_pos_sale en Supabase:', error);
      throw new Error(error.message || 'Error al procesar la venta');
    }

    // Descontar stock localmente
    items.forEach((item) => {
      if (item.product_id) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === item.product_id
              ? { ...p, stock: Math.max(0, p.stock - item.quantity) }
              : p
          )
        );
      }
    });

    const singleSale: VentaMostrador = {
      ...saleData,
      id: (data as any)?.sale_id || `vnt-${Date.now()}`,
      ticket_number: (data as any)?.ticket_number || ticketNumber,
      product_name: saleData.product_name,
      quantity: saleData.quantity,
      unit_price_cents: saleData.unit_price_cents,
      subtotal: (data as any)?.subtotal ?? (saleData.subtotal_cents ? saleData.subtotal_cents / 100 : saleData.total_price_cents / 100),
      subtotal_cents: saleData.subtotal_cents ?? saleData.total_price_cents,
      monto_descuento: (data as any)?.descuento ?? (saleData.discount_cents ? saleData.discount_cents / 100 : 0),
      discount_cents: saleData.discount_cents ?? 0,
      total_price_cents: saleData.total_price_cents,
      detalles_items: pItems,
      created_at: createdAt,
      vendedor_nombre: (data as any)?.vendedor_nombre || saleData.vendedor_nombre || saleData.vendedor || 'Recepcionista',
      vendedor_id: saleData.vendedor_id,
      vendedor: (data as any)?.vendedor_nombre || saleData.vendedor_nombre || saleData.vendedor || 'Recepcionista',
    };

    setVentasMostrador((prev) => [singleSale, ...prev]);
    pulseRealtime();

    return {
      success: true,
      ticket_number: (data as any)?.ticket_number || ticketNumber,
      sales: [singleSale],
    };
  }, [currentUser, pulseRealtime]);

  // EXPENSES HANDLERS
  const addExpense = useCallback((expenseData: Omit<Expense, 'id' | 'created_at' | 'voided'>) => {
    const today = getTodayDateString();
    const nowIso = new Date().toISOString();
    const newExpense: Expense = {
      ...expenseData,
      id: `exp-${Date.now()}`,
      voided: false,
      status: 'active',
      estado: 'ACTIVO',
      date: expenseData.date || today,
      created_at: nowIso,
    };
    setExpenses((prev) => [newExpense, ...prev]);
    pulseRealtime();

    supabase.from('expenses').insert({
      description: expenseData.description || expenseData.concept,
      category: expenseData.category,
      amount_cents: expenseData.amount_cents,
      payment_method: expenseData.payment_method === 'efectivo' ? 'cash' : expenseData.payment_method,
      expense_date: expenseData.date || today,
      created_at: nowIso,
      supplier: expenseData.beneficiary || expenseData.responsible || null,
      receipt_url: expenseData.voucher_url || null,
      status: 'active',
      estado: 'ACTIVO',
    }).then();
  }, [pulseRealtime]);

  const voidExpense = useCallback((expenseId: string, reason: string) => {
    setExpenses((prev) =>
      prev.map((e) =>
        e.id === expenseId
          ? {
              ...e,
              voided: true,
              status: 'ANULADO',
              estado: 'ANULADO',
              voided_reason: reason,
              motivo_anulacion: reason,
              voided_by: currentUser.name,
            }
          : e
      )
    );
    pulseRealtime();

    if (expenseId.includes('-') && expenseId.length === 36) {
      supabase.from('expenses').update({
        status: 'ANULADO',
        estado: 'ANULADO',
        void_reason: reason,
        motivo_anulacion: reason,
        voided_at: new Date().toISOString(),
      }).eq('id', expenseId).then();
    }
  }, [currentUser.name, pulseRealtime]);

  const updateExpense = useCallback(async (id: string, expenseData: Partial<Omit<Expense, 'id' | 'created_at'>>) => {
    setExpenses((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e;
        return {
          ...e,
          ...expenseData,
          description: expenseData.description || expenseData.concept || e.description,
          concept: expenseData.concept || expenseData.description || e.concept,
          responsible: expenseData.responsible || expenseData.beneficiary || e.responsible,
        };
      })
    );
    pulseRealtime();

    try {
      const updatePayload: any = {};
      if (expenseData.description || expenseData.concept) {
        updatePayload.description = expenseData.description || expenseData.concept;
      }
      if (expenseData.category) {
        updatePayload.category = expenseData.category;
      }
      if (expenseData.amount_cents !== undefined) {
        updatePayload.amount_cents = expenseData.amount_cents;
      }
      if (expenseData.payment_method) {
        updatePayload.payment_method = expenseData.payment_method === 'efectivo' ? 'cash' : expenseData.payment_method;
      }
      if (expenseData.beneficiary || expenseData.responsible) {
        updatePayload.supplier = expenseData.beneficiary || expenseData.responsible;
      }
      if (expenseData.date) {
        updatePayload.expense_date = expenseData.date;
      }

      await (supabase.from('expenses') as any).update(updatePayload).eq('id', id);
    } catch (err) {
      console.error('Error actualizando egreso:', err);
    }
  }, [pulseRealtime]);

  const anularExpense = useCallback(async (id: string, motivo: string) => {
    const reason = motivo.trim() || 'Anulado desde módulo de Egresos';
    const isUuid = !!(currentUser?.id && currentUser.id.includes('-') && currentUser.id.length === 36);

    // Soft-delete reactivo e inmediato en memoria
    setExpenses((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              voided: true,
              status: 'ANULADO',
              estado: 'ANULADO',
              voided_reason: reason,
              motivo_anulacion: reason,
              voided_by: currentUser?.name || 'Personal',
            }
          : e
      )
    );
    pulseRealtime();

    try {
      const { error } = await (supabase.from('expenses') as any).update({
        status: 'ANULADO',
        estado: 'ANULADO',
        voided_at: new Date().toISOString(),
        voided_by: isUuid ? currentUser.id : null,
        void_reason: reason,
        motivo_anulacion: reason,
      }).eq('id', id);

      if (error) {
        console.error('Error en Supabase anulando egreso:', error);
        throw error;
      }
    } catch (err) {
      console.error('Error anulando egreso:', err);
      throw err;
    }
  }, [currentUser, pulseRealtime]);

  const deleteExpense = useCallback(async (id: string, reason?: string) => {
    return anularExpense(id, reason || 'Eliminado desde módulo de Egresos');
  }, [anularExpense]);

  // EMPLOYEE & ATTENDANCE HANDLERS
  const addEmployee = useCallback(async (empData: Omit<Employee, 'id' | 'qr_code_uuid'> & { skills?: string[] }): Promise<Employee | null> => {
    try {
      const firstName = empData.first_name || empData.full_name.trim().split(' ')[0] || 'Colaborador';
      const lastName = empData.last_name || empData.full_name.trim().split(' ').slice(1).join(' ') || '';

      const photoUrl = empData.foto_url || empData.avatar_url || empData.avatar || null;

      const insertPayload = {
        first_name: firstName,
        last_name: lastName,
        type: empData.type,
        dni: sanitizeDni(empData.dni) || null,
        phone: sanitizePhone(empData.phone) || null,
        email: empData.email || null,
        foto_url: photoUrl,
        avatar_url: photoUrl,
        handles_reception: empData.handles_reception || false,
        is_active: empData.active ?? true,
        rotation_order: empData.rotation_order || 0,
      };

      const { data, error } = await supabase.from('employees').insert(insertPayload).select().single();

      if (error || !data) {
        console.error('Error inserting employee in Supabase:', error);
        const newId = `emp-${Date.now()}`;
        const fallbackEmp: Employee = {
          ...empData,
          id: newId,
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`.trim(),
          qr_code_uuid: `qr-${newId}`,
        };
        setEmployees((prev) => [...prev, fallbackEmp]);
        pulseRealtime();
        return fallbackEmp;
      }

      if (empData.skills && empData.skills.length > 0) {
        const skillRows = empData.skills.map((serviceId) => ({
          employee_id: data.id,
          service_id: serviceId,
        }));
        await supabase.from('employee_skills').insert(skillRows);
      }

      const newEmp: Employee = {
        id: data.id,
        first_name: data.first_name,
        last_name: data.last_name,
        full_name: `${data.first_name || ''} ${data.last_name || ''}`.trim(),
        type: data.type,
        skills: empData.skills || [],
        active: data.is_active,
        avatar: data.foto_url || data.avatar_url || empData.avatar || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
        avatar_url: data.foto_url || data.avatar_url,
        foto_url: data.foto_url || data.avatar_url,
        phone: data.phone || '',
        email: data.email || '',
        dni: data.dni || '',
        handles_reception: data.handles_reception || false,
        qr_code_uuid: data.id,
        rotation_order: data.rotation_order,
      };

      setEmployees((prev) => [...prev, newEmp]);
      pulseRealtime();
      return newEmp;
    } catch (err) {
      console.error('Error adding employee:', err);
      return null;
    }
  }, [pulseRealtime]);

  const updateEmployee = useCallback(async (updated: Employee): Promise<boolean> => {
    try {
      const firstName = updated.first_name || updated.full_name.trim().split(' ')[0] || 'Colaborador';
      const lastName = updated.last_name || updated.full_name.trim().split(' ').slice(1).join(' ') || '';

      setEmployees((prev) =>
        prev.map((e) =>
          e.id === updated.id
            ? {
                ...updated,
                first_name: firstName,
                last_name: lastName,
                full_name: `${firstName} ${lastName}`.trim(),
              }
            : e
        )
      );
      pulseRealtime();

      if (updated.id.includes('-') && updated.id.length === 36) {
        const photoUrl = updated.foto_url !== undefined ? updated.foto_url : updated.avatar_url;
        const updatePayload: any = {
          first_name: firstName,
          last_name: lastName,
          type: updated.type,
          dni: sanitizeDni(updated.dni) || null,
          phone: sanitizePhone(updated.phone) || null,
          email: updated.email || null,
          handles_reception: updated.handles_reception || false,
          is_active: updated.active,
        };

        if (photoUrl !== undefined) {
          updatePayload.foto_url = photoUrl || null;
          updatePayload.avatar_url = photoUrl || null;
        }

        const { error } = await supabase
          .from('employees')
          .update(updatePayload as any)
          .eq('id', updated.id);

        if (error) {
          console.error('Error updating employee in Supabase:', error);
          return false;
        }

        // Sincronizar habilidades
        await supabase.from('employee_skills').delete().eq('employee_id', updated.id);
        if (updated.skills && updated.skills.length > 0) {
          const skillRows = updated.skills.map((serviceId) => ({
            employee_id: updated.id,
            service_id: serviceId,
          }));
          await supabase.from('employee_skills').insert(skillRows);
        }
      }
      return true;
    } catch (err) {
      console.error('Error updating employee:', err);
      return false;
    }
  }, [pulseRealtime]);

  const deleteEmployee = useCallback(async (empId: string): Promise<boolean> => {
    try {
      if (empId.includes('-') && empId.length === 36) {
        await supabase.from('employee_skills').delete().eq('employee_id', empId);
        await supabase.from('employee_blocks').delete().eq('employee_id', empId);
        const { error } = await supabase.from('employees').delete().eq('id', empId);
        if (error) {
          console.error('Error deleting employee from Supabase:', error);
          return false;
        }
      }
      setEmployees((prev) => prev.filter((e) => e.id !== empId));
      pulseRealtime();
      return true;
    } catch (err) {
      console.error('Error in deleteEmployee:', err);
      return false;
    }
  }, [pulseRealtime]);

  const addEmployeeLeave = useCallback(async (leaveData: {
    employee_id: string;
    leave_type: string;
    reason: string;
    start_date: string;
    end_date?: string;
    start_time?: string;
    end_time?: string;
    is_full_day: boolean;
    document_url?: string;
  }): Promise<boolean> => {
    try {
      const startDate = leaveData.start_date;
      const endDate = leaveData.end_date || leaveData.start_date;
      const isFullDay = leaveData.is_full_day;
      const startTime = isFullDay ? '00:00:00' : (leaveData.start_time || '09:00:00') + (leaveData.start_time?.length === 5 ? ':00' : '');
      const endTime = isFullDay ? '23:59:59' : (leaveData.end_time || '18:00:00') + (leaveData.end_time?.length === 5 ? ':00' : '');

      const datesToInsert: string[] = [];
      let cur = new Date(`${startDate}T12:00:00Z`);
      const end = new Date(`${endDate}T12:00:00Z`);

      while (cur <= end) {
        datesToInsert.push(cur.toISOString().split('T')[0]);
        cur.setDate(cur.getDate() + 1);
      }

      if (datesToInsert.length === 0) {
        datesToInsert.push(startDate);
      }

      const rows = datesToInsert.map((dateStr) => ({
        employee_id: leaveData.employee_id,
        block_date: dateStr,
        end_date: endDate,
        start_time: startTime,
        end_time: endTime,
        reason: leaveData.reason,
        leave_type: leaveData.leave_type,
        document_url: leaveData.document_url || null,
        is_full_day: isFullDay,
        status: 'aprobado',
      }));

      const { data, error } = await supabase.from('employee_blocks').insert(rows).select();
      if (error) {
        console.error('Error inserting employee_blocks:', error);
        return false;
      }

      const emp = employees.find((e) => e.id === leaveData.employee_id);
      const empName = emp ? emp.full_name : 'Colaborador';

      if (data && data.length > 0) {
        const newBlocks: EmployeeBlock[] = data.map((b: any) => ({
          id: b.id,
          employee_id: b.employee_id,
          employee_name: empName,
          date: b.block_date,
          block_date: b.block_date,
          start_date: b.block_date,
          end_date: b.end_date || b.block_date,
          start_time: b.start_time?.substring(0, 5) || '00:00',
          end_time: b.end_time?.substring(0, 5) || '23:59',
          reason: b.reason,
          leave_type: b.leave_type,
          document_url: b.document_url,
          is_full_day: b.is_full_day,
          status: b.status,
          created_at: b.created_at,
        }));
        setEmployeeBlocks((prev) => [...newBlocks, ...prev]);
      }
      pulseRealtime();
      return true;
    } catch (err) {
      console.error('Error in addEmployeeLeave:', err);
      return false;
    }
  }, [employees, pulseRealtime]);

  const deleteEmployeeBlock = useCallback(async (blockId: string): Promise<boolean> => {
    try {
      const { error } = await supabase.from('employee_blocks').delete().eq('id', blockId);
      if (error) {
        console.error('Error deleting employee_block:', error);
        return false;
      }
      setEmployeeBlocks((prev) => prev.filter((b) => b.id !== blockId));
      pulseRealtime();
      return true;
    } catch (err) {
      console.error('Error in deleteEmployeeBlock:', err);
      return false;
    }
  }, [pulseRealtime]);

  const toggleEmployeeActive = useCallback((empId: string) => {
    setEmployees((prev) =>
      prev.map((e) => {
        if (e.id === empId) {
          const nextActive = !e.active;
          if (empId.includes('-') && empId.length === 36) {
            supabase.from('employees').update({ is_active: nextActive }).eq('id', empId).then();
          }
          return { ...e, active: nextActive };
        }
        return e;
      })
    );
    pulseRealtime();
  }, [pulseRealtime]);

  // Resolver colaborador a partir del código QR escaneado, ID o DNI
  const resolveEmployeeFromCode = useCallback(
    (qrCode: string): Employee | undefined => {
      const cleanQr = (qrCode || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      let emp = employees.find(
        (e) =>
          (e.qr_code && e.qr_code === cleanQr) ||
          e.qr_code_uuid === cleanQr ||
          e.id === cleanQr ||
          (e.dni && e.dni === cleanQr)
      );

      if (!emp && cleanQr.startsWith('ACICALADOS-EMP-')) {
        const rawPayload = cleanQr.replace('ACICALADOS-EMP-', '');
        emp = employees.find(
          (e) =>
            rawPayload.includes(e.id) ||
            (e.qr_code && cleanQr === e.qr_code) ||
            (e.dni && rawPayload.endsWith(e.dni))
        );
      }

      if (!emp) {
        emp = employees.find(
          (e) =>
            (e.qr_code && cleanQr.includes(e.qr_code)) ||
            (e.id && cleanQr.includes(e.id)) ||
            (e.dni && cleanQr.includes(e.dni))
        );
      }
      return emp;
    },
    [employees]
  );

  // Check-In / Check-Out QR Scanner con cálculo de puntualidad y horas extra
  const scanAttendanceQR = useCallback(
    (
      qrCode: string
    ): {
      success: boolean;
      message: string;
      employee?: Employee;
      type?: 'check_in' | 'check_out';
      record?: EmployeeAttendance;
      punctuality?: 'puntual' | 'tardanza' | 'horas_extra';
      minutes?: number;
      requiresExitModal?: boolean;
    } => {
      const emp = resolveEmployeeFromCode(qrCode);

      if (!emp) {
        return {
          success: false,
          message: 'Credencial QR no reconocida en el sistema de colaboradores.',
        };
      }

      const today = getTodayDateString();
      const nowLima = new Date().toLocaleTimeString('es-PE', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const isoNow = new Date().toISOString();
      const [nowH, nowM] = nowLima.split(':').map(Number);
      const nowMinutes = nowH * 60 + nowM;

      // Configuración dinámica según día en America/Lima (Lunes a Sábado vs Domingos)
      const shiftConfig = getShiftConfigForDate(attendanceSettings);

      const currentAttendance = attendance.find(
        (a) => a.employee_id === emp.id && a.date === today
      );

      // CASO 1: ENTRADA (Check-In: No tiene registro hoy)
      if (!currentAttendance) {
        const { isLate, tardyMinutes, status } = calculateAttendancePunctuality(nowMinutes, shiftConfig);
        const punctuality = isLate ? 'tardanza' : 'puntual';


        const generatedId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `att-${Date.now()}`;

        const newAtt: EmployeeAttendance = {
          id: generatedId,
          employee_id: emp.id,
          employee_name: emp.full_name,
          employee_type: emp.type as any,
          date: today,
          check_in: nowLima,
          check_out: null,
          worked_minutes: 0,
          bonus_minutes: 0,
          bonus_calculation_type: 'auto',
          status,
          tardy_minutes: tardyMinutes,
          overtime_minutes: 0,
          is_on_leave: false,
          absence_minutes: 0,
        };

        setAttendance((prev) => [newAtt, ...prev]);
        pulseRealtime();

        supabase
          .from('employee_attendances')
          .insert({
            id: generatedId.length === 36 ? generatedId : undefined,
            employee_id: emp.id,
            date: today,
            check_in: isoNow,
            status,
            tardy_minutes: tardyMinutes,
            overtime_minutes: 0,
            is_on_leave: false,
            absence_minutes: 0,
          })
          .then();

        return {
          success: true,
          message: isLate
            ? `¡Entrada registrada a las ${nowLima}! Tardanza de ${tardyMinutes} min (Horario oficial: ${shiftConfig.entryTime}, tolerancia: ${shiftConfig.entryTolerance} min).`
            : `¡Entrada puntual registrada exitosamente a las ${nowLima}! (Horario oficial: ${shiftConfig.entryTime}).`,
          employee: emp,
          type: 'check_in',
          record: newAtt,
          punctuality,
          minutes: tardyMinutes,
        };
      }

      // CASO 2: RE-INGRESO TRAS SALIDA TEMPORAL (Estaba en pausa/permiso)
      if (currentAttendance && !currentAttendance.check_out && currentAttendance.is_on_leave) {
        let elapsedMins = 0;
        if (currentAttendance.leave_start_time) {
          try {
            const startMs = new Date(currentAttendance.leave_start_time).getTime();
            const nowMs = new Date().getTime();
            if (!isNaN(startMs) && nowMs > startMs) {
              elapsedMins = Math.max(1, Math.round((nowMs - startMs) / 60000));
            }
          } catch {
            elapsedMins = 0;
          }
        }

        const prevAbsence = currentAttendance.absence_minutes || 0;
        const newTotalAbsence = prevAbsence + elapsedMins;
        const reasonLabel = currentAttendance.leave_reason || 'Permiso';

        const updatedAtt: EmployeeAttendance = {
          ...currentAttendance,
          is_on_leave: false,
          leave_start_time: null,
          status: 'presente',
          absence_minutes: newTotalAbsence,
        };

        setAttendance((prev) =>
          prev.map((a) => (a.id === currentAttendance.id ? updatedAtt : a))
        );
        pulseRealtime();

        // Actualizar en base de datos y auditar intervalo en attendance_breaks
        supabase
          .from('employee_attendances')
          .update({
            is_on_leave: false,
            leave_start_time: null,
            status: 'presente',
            absence_minutes: newTotalAbsence,
            updated_at: isoNow,
          })
          .eq('id', currentAttendance.id)
          .then();

        supabase
          .from('attendance_breaks')
          .insert({
            attendance_id: currentAttendance.id,
            employee_id: emp.id,
            start_time: currentAttendance.leave_start_time || isoNow,
            end_time: isoNow,
            duration_minutes: elapsedMins,
            reason: reasonLabel,
          })
          .then();

        return {
          success: true,
          message: `¡Re-ingreso exitoso de ${emp.full_name}! Estuvo fuera por ${elapsedMins} min (${reasonLabel}). Su jornada vuelve a estar activa.`,
          employee: emp,
          type: 'check_in',
          record: updatedAtt,
          punctuality: 'puntual',
          minutes: 0,
        };
      }

      // CASO 3: YA TIENE ENTRADA Y ESTÁ ACTIVO EN TURNO (Sin salida aún, no en permiso)
      if (currentAttendance && !currentAttendance.check_out && !currentAttendance.is_on_leave) {
        // ¿La hora actual es igual o posterior a la hora oficial de salida?
        if (nowMinutes >= shiftConfig.exitMinutes) {
          // AUTO-CIERRE DEFINITIVO: Sin menú ni opciones
          const inTime = currentAttendance.check_in || shiftConfig.entryTime;
          const [inH, inM] = inTime.split(':').map(Number);
          const inMinutes = (inH || 0) * 60 + (inM || 0);

          const grossWorkedMinutes = Math.max(0, nowMinutes - inMinutes);
          const totalAbsence = currentAttendance.absence_minutes || 0;
          const netWorkedMinutes = Math.max(0, grossWorkedMinutes - totalAbsence);

          const overtimeMinutes = calculateAttendanceOvertime(nowMinutes, shiftConfig);
          const hasOvertime = overtimeMinutes > 0;
          const workedHoursStr = formatMinutesToHours(netWorkedMinutes);

          const updatedAtt: EmployeeAttendance = {
            ...currentAttendance,
            check_out: nowLima,
            exit_time: isoNow,
            exit_type: 'definitiva',
            worked_minutes: netWorkedMinutes,
            overtime_minutes: overtimeMinutes,
            bonus_minutes: overtimeMinutes,
            bonus_calculation_type: 'auto',
          };

          setAttendance((prev) =>
            prev.map((a) => (a.id === currentAttendance.id ? updatedAtt : a))
          );
          pulseRealtime();

          supabase
            .from('employee_attendances')
            .update({
              check_out: isoNow,
              exit_time: isoNow,
              exit_type: 'definitiva',
              overtime_minutes: overtimeMinutes,
              bonus_minutes: overtimeMinutes,
              bonus_calculation_type: 'auto',
              updated_at: isoNow,
            })
            .eq('id', currentAttendance.id)
            .then();

          return {
            success: true,
            message: `¡Auto-Cierre de Jornada registrado a las ${nowLima}! Hora oficial de salida cumplida (${shiftConfig.exitTime}). Jornada neta: ${workedHoursStr}${overtimeMinutes > 0 ? ` (+${overtimeMinutes} min horas extra)` : ''}.`,
            employee: emp,
            type: 'check_out',
            record: updatedAtt,
            punctuality: overtimeMinutes > 0 ? 'horas_extra' : 'puntual',
            minutes: overtimeMinutes,
          };
        }

        // Si es antes de la hora oficial de salida -> Despliega modal de opciones (Salida Temporal/Permiso o Definitiva temprana)
        return {
          success: true,
          message: `${emp.full_name} escaneó antes de la hora oficial de salida (${shiftConfig.exitTime}). Selecciona permiso o salida definitiva.`,
          employee: emp,
          type: 'check_out',
          record: currentAttendance,
          requiresExitModal: true,
        };
      }

      // CASO 4: YA MARCÓ SALIDA DEFINITIVA
      return {
        success: false,
        message: `${emp.full_name} ya completó su jornada de hoy (Entrada: ${currentAttendance.check_in}, Salida: ${currentAttendance.check_out}).`,
        employee: emp,
        record: currentAttendance,
      };
    },
    [attendance, attendanceSettings, resolveEmployeeFromCode, pulseRealtime]
  );

  // Registro de salida con selección de modalidad (Definitiva vs. Emergencia)
  // Registro de salida o pausa (Definitiva vs. Salida Temporal/Permiso)
  const registerAttendanceExit = useCallback(
    async ({
      employeeId,
      attendanceId,
      exitType,
      exitReason,
    }: {
      employeeId: string;
      attendanceId: string;
      exitType: 'definitiva' | 'permiso' | 'emergencia';
      exitReason?: string;
    }) => {
      const today = getTodayDateString();
      const nowLima = new Date().toLocaleTimeString('es-PE', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const isoNow = new Date().toISOString();
      const [nowH, nowM] = nowLima.split(':').map(Number);
      const nowMinutes = nowH * 60 + nowM;

      const shiftConfig = getShiftConfigForDate(attendanceSettings);

      const currentAttendance = attendance.find(
        (a) => a.id === attendanceId || (a.employee_id === employeeId && a.date === today)
      );

      // CASO A: Salida Temporal / Permiso (Pausar Jornada)
      if (exitType === 'permiso') {
        const reason = (exitReason || 'Almuerzo').trim();
        const updatedAtt: EmployeeAttendance = {
          ...(currentAttendance || {
            id: attendanceId,
            employee_id: employeeId,
            employee_name: '',
            employee_type: 'barberia' as any,
            date: today,
            check_in: nowLima,
            status: 'en_permiso',
            bonus_calculation_type: 'auto',
            bonus_minutes: 0,
            worked_minutes: 0,
          }),
          is_on_leave: true,
          leave_start_time: isoNow,
          leave_reason: reason,
          status: 'en_permiso',
        };

        setAttendance((prev) =>
          prev.map((a) =>
            a.id === attendanceId || (a.employee_id === employeeId && a.date === today)
              ? updatedAtt
              : a
          )
        );
        pulseRealtime();

        try {
          await supabase
            .from('employee_attendances')
            .update({
              is_on_leave: true,
              leave_start_time: isoNow,
              leave_reason: reason,
              status: 'en_permiso',
              updated_at: isoNow,
            })
            .eq('id', attendanceId);
        } catch (err) {
          console.error('Error al pausar asistencia en Supabase:', err);
        }

        return {
          success: true,
          message: `¡Salida Temporal registrada a las ${nowLima} por motivo de ${reason}! La jornada queda en pausa y se reanudará al reingresar.`,
          overtimeMinutes: 0,
          workedMinutes: 0,
          workedDisplay: 'En pausa',
          record: updatedAtt,
        };
      }

      // CASO B: Salida Definitiva
      const inTime = currentAttendance?.check_in || shiftConfig.entryTime;
      const [inH, inM] = inTime.split(':').map(Number);
      const inMinutes = (inH || 0) * 60 + (inM || 0);

      const grossWorkedMinutes = Math.max(0, nowMinutes - inMinutes);
      const totalAbsence = currentAttendance?.absence_minutes || 0;
      const netWorkedMinutes = Math.max(0, grossWorkedMinutes - totalAbsence);

      const overtimeMinutes = calculateAttendanceOvertime(nowMinutes, shiftConfig);
      const hasOvertime = overtimeMinutes > 0;
      const workedHoursStr = formatMinutesToHours(netWorkedMinutes);
      const cleanReason = (exitReason || '').trim() || null;

      const updatedAtt: EmployeeAttendance = {
        ...(currentAttendance || {
          id: attendanceId,
          employee_id: employeeId,
          employee_name: '',
          employee_type: 'barberia' as any,
          date: today,
          check_in: inTime,
          status: 'presente',
          bonus_calculation_type: 'auto',
          bonus_minutes: overtimeMinutes,
        }),
        check_out: nowLima,
        exit_time: isoNow,
        exit_type: 'definitiva',
        exit_reason: cleanReason,
        is_on_leave: false,
        worked_minutes: netWorkedMinutes,
        overtime_minutes: overtimeMinutes,
        bonus_minutes: overtimeMinutes,
        bonus_calculation_type: 'auto',
      };

      setAttendance((prev) =>
        prev.map((a) =>
          a.id === attendanceId || (a.employee_id === employeeId && a.date === today)
            ? updatedAtt
            : a
        )
      );
      pulseRealtime();

      try {
        await supabase
          .from('employee_attendances')
          .update({
            check_out: isoNow,
            exit_time: isoNow,
            exit_type: 'definitiva',
            exit_reason: cleanReason,
            exit_justification: cleanReason,
            is_on_leave: false,
            overtime_minutes: overtimeMinutes,
            bonus_minutes: overtimeMinutes,
            bonus_calculation_type: 'auto',
            updated_at: isoNow,
          })
          .eq('id', attendanceId);
      } catch (err) {
        console.error('Error al actualizar salida en Supabase:', err);
      }

      return {
        success: true,
        message: hasOvertime
          ? `¡Salida Definitiva registrada a las ${nowLima}! Jornada neta: ${workedHoursStr}. Horas extra a favor: +${overtimeMinutes} min (${(overtimeMinutes / 60).toFixed(1)}h).`
          : `¡Salida Definitiva registrada exitosamente a las ${nowLima}! Jornada neta: ${workedHoursStr}.`,
        overtimeMinutes,
        workedMinutes: netWorkedMinutes,
        workedDisplay: workedHoursStr,
        record: updatedAtt,
      };
    },
    [attendance, attendanceSettings, pulseRealtime]
  );

  const registerAttendancePunch = useCallback(
    (employeeId: string, punchType: 'check_in' | 'check_out') => {
      const emp = employees.find(
        (e) => e.id === employeeId || e.qr_code_uuid === employeeId
      );
      if (!emp) return;
      const today = getTodayDateString();
      const nowLima = new Date().toLocaleTimeString('es-PE', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const [nowH, nowM] = nowLima.split(':').map(Number);
      const nowMinutes = nowH * 60 + nowM;

      const shiftConfig = getShiftConfigForDate(attendanceSettings);

      if (punchType === 'check_in') {
        const { isLate, tardyMinutes, status } = calculateAttendancePunctuality(nowMinutes, shiftConfig);


        const generatedId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `att-${Date.now()}`;

        setAttendance((prev) => {
          const existing = prev.find((a) => a.employee_id === emp.id && a.date === today);
          if (existing) {
            return prev.map((a) =>
              a.id === existing.id
                ? { ...a, check_in: nowLima, status, tardy_minutes: tardyMinutes }
                : a
            );
          }
          const newAtt: EmployeeAttendance = {
            id: generatedId,
            employee_id: emp.id,
            employee_name: emp.full_name,
            employee_type: emp.type as any,
            date: today,
            check_in: nowLima,
            check_out: null,
            worked_minutes: 0,
            bonus_minutes: 0,
            bonus_calculation_type: 'auto',
            status,
            tardy_minutes: tardyMinutes,
            overtime_minutes: 0,
            absence_minutes: 0,
            is_on_leave: false,
          };
          return [newAtt, ...prev];
        });

        supabase
          .from('employee_attendances')
          .insert({
            id: generatedId.length === 36 ? generatedId : undefined,
            employee_id: emp.id,
            date: today,
            check_in: nowLima,
            status,
            tardy_minutes: tardyMinutes,
            overtime_minutes: 0,
            absence_minutes: 0,
            is_on_leave: false,
          })
          .then();
      } else {
        setAttendance((prev) => {
          const existing = prev.find((a) => a.employee_id === emp.id && a.date === today);
          const inTime = existing?.check_in || shiftConfig.entryTime;
          const [inH, inM] = inTime.split(':').map(Number);
          const inMinutes = (inH || 0) * 60 + (inM || 0);
          const grossWorkedMinutes = Math.max(0, nowMinutes - inMinutes);
          const totalAbsence = existing?.absence_minutes || 0;
          const netWorkedMinutes = Math.max(0, grossWorkedMinutes - totalAbsence);

          const overtimeMinutes = calculateAttendanceOvertime(nowMinutes, shiftConfig);
          const hasOvertime = overtimeMinutes > 0;

          if (existing) {
            if (existing.id.includes('-') && existing.id.length === 36) {
              supabase
                .from('employee_attendances')
                .update({
                  check_out: nowLima,
                  exit_time: new Date().toISOString(),
                  exit_type: 'definitiva',
                  overtime_minutes: overtimeMinutes,
                  bonus_minutes: overtimeMinutes,
                  bonus_calculation_type: 'auto',
                })
                .eq('id', existing.id)
                .then();
            }

            return prev.map((a) =>
              a.id === existing.id
                ? {
                    ...a,
                    check_out: nowLima,
                    exit_type: 'definitiva',
                    worked_minutes: netWorkedMinutes,
                    overtime_minutes: overtimeMinutes,
                    bonus_minutes: overtimeMinutes,
                    bonus_calculation_type: 'auto',
                  }
                : a
            );
          } else {
            const generatedId =
              typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `att-${Date.now()}`;
            const newAtt: EmployeeAttendance = {
              id: generatedId,
              employee_id: emp.id,
              employee_name: emp.full_name,
              employee_type: emp.type as any,
              date: today,
              check_in: shiftConfig.entryTime,
              check_out: nowLima,
              worked_minutes: netWorkedMinutes,
              bonus_minutes: overtimeMinutes,
              bonus_calculation_type: 'auto',
              status: 'presente',
              tardy_minutes: 0,
              overtime_minutes: overtimeMinutes,
              absence_minutes: 0,
              is_on_leave: false,
            };

            supabase
              .from('employee_attendances')
              .insert({
                id: generatedId.length === 36 ? generatedId : undefined,
                employee_id: emp.id,
                date: today,
                check_in: shiftConfig.entryTime,
                check_out: nowLima,
                bonus_minutes: overtimeMinutes,
                bonus_calculation_type: 'auto',
                status: 'presente',
                tardy_minutes: 0,
                overtime_minutes: overtimeMinutes,
                absence_minutes: 0,
                is_on_leave: false,
              })
              .then();

            return [newAtt, ...prev];
          }
        });
      }
      pulseRealtime();
    },
    [attendanceSettings, employees, pulseRealtime]
  );

  const manualAdjustBonus = useCallback((attendanceId: string, newBonusMinutes: number, reason: string) => {
    setAttendance((prev) =>
      prev.map((a) =>
        a.id === attendanceId
          ? {
              ...a,
              bonus_minutes: newBonusMinutes,
              bonus_calculation_type: 'manual',
              justification_note: a.justification_note
                ? `${a.justification_note} | Ajuste Bono: ${reason}`
                : `Ajuste Bono: ${reason}`,
            }
          : a
      )
    );
    pulseRealtime();

    if (attendanceId.includes('-') && attendanceId.length === 36) {
      supabase.from('employee_attendances').update({
        bonus_minutes: newBonusMinutes,
        bonus_calculation_type: 'manual',
        bonus_adjustment_reason: reason,
      }).eq('id', attendanceId).then();
    }
  }, [pulseRealtime]);

  const submitJustification = useCallback((attendanceId: string, note: string, docUrl?: string) => {
    setAttendance((prev) =>
      prev.map((a) =>
        a.id === attendanceId
          ? {
              ...a,
              justification_note: note,
              justification_document_url: docUrl,
              status: 'falta_justificada',
            }
          : a
      )
    );
    pulseRealtime();
  }, [pulseRealtime]);

  const updateEmployeeAttendance = useCallback(
    async (
      attendanceId: string,
      data: {
        date: string;
        check_in: string;
        check_out: string | null;
        notes?: string;
      }
    ): Promise<boolean> => {
      const isEffectiveAdmin = currentRole === 'admin' || currentUser?.role === 'admin';
      if (!isEffectiveAdmin) {
        alert('Solo el Administrador tiene permisos para editar registros de asistencia.');
        return false;
      }

      const currentRecord = attendance.find((a) => a.id === attendanceId);
      if (!currentRecord) {
        throw new Error('Registro de asistencia no encontrado.');
      }

      const absenceMinutes = currentRecord.absence_minutes || 0;
      const cleanNotes = data.notes?.trim() || null;

      // Recálculo integral inteligente usando la base de datos y política global
      const recalc = recalculateAttendanceRecord({
        date: data.date,
        checkIn: data.check_in,
        checkOut: data.check_out,
        absenceMinutes,
        settings: attendanceSettings,
      });

      // Formateo de timestamps en zona horaria America/Lima (-05:00)
      const checkInIso = `${data.date}T${data.check_in}:00-05:00`;
      const checkOutIso =
        data.check_out && data.check_out.trim()
          ? `${data.date}T${data.check_out.trim()}:00-05:00`
          : null;

      const updatedAtt: EmployeeAttendance = {
        ...currentRecord,
        date: data.date,
        check_in: data.check_in,
        check_out: data.check_out && data.check_out.trim() ? data.check_out.trim() : null,
        status: recalc.status,
        tardy_minutes: recalc.tardyMinutes,
        worked_minutes: recalc.workedMinutes,
        overtime_minutes: recalc.overtimeMinutes,
        bonus_minutes: recalc.overtimeMinutes,
        owed_minutes: recalc.owedMinutes,
        notes: cleanNotes || undefined,
        absence_minutes: absenceMinutes,
      };

      // 1. Actualización optimista inmediata en estado local
      setAttendance((prev) =>
        prev.map((a) => (a.id === attendanceId ? updatedAtt : a))
      );
      pulseRealtime();

      // 2. Persistencia en Supabase
      if (attendanceId.includes('-') && attendanceId.length === 36) {
        try {
          const { error } = await supabase
            .from('employee_attendances')
            .update({
              date: data.date,
              check_in: checkInIso,
              check_out: checkOutIso,
              status: recalc.status,
              tardy_minutes: recalc.tardyMinutes,
              overtime_minutes: recalc.overtimeMinutes,
              bonus_minutes: recalc.overtimeMinutes,
              owed_minutes: recalc.owedMinutes,
              notes: cleanNotes,
              updated_at: new Date().toISOString(),
            })
            .eq('id', attendanceId);

          if (error) {
            console.error('Error al actualizar asistencia en Supabase:', error);
            throw error;
          }
        } catch (err: any) {
          console.error('Error en updateEmployeeAttendance:', err);
          fetchAllFromSupabase();
          throw err;
        }
      }

      pulseRealtime();
      return true;
    },
    [currentRole, currentUser, attendance, attendanceSettings, pulseRealtime, fetchAllFromSupabase]
  );

  const deleteEmployeeAttendance = useCallback(
    async (attendanceId: string): Promise<boolean> => {
      const isEffectiveAdmin = currentRole === 'admin' || currentUser?.role === 'admin';
      if (!isEffectiveAdmin) {
        alert('Solo el Administrador tiene permisos para eliminar registros de asistencia.');
        return false;
      }

      // 1. Actualización optimista inmediata
      setAttendance((prev) => prev.filter((a) => a.id !== attendanceId));
      pulseRealtime();

      // 2. Persistencia en Supabase
      if (attendanceId.includes('-') && attendanceId.length === 36) {
        try {
          const { error } = await supabase
            .from('employee_attendances')
            .delete()
            .eq('id', attendanceId);

          if (error) {
            console.error('Error al eliminar asistencia en Supabase:', error);
            throw error;
          }
        } catch (err: any) {
          console.error('Error en deleteEmployeeAttendance:', err);
          fetchAllFromSupabase();
          throw err;
        }
      }

      pulseRealtime();
      return true;
    },
    [currentRole, currentUser, pulseRealtime, fetchAllFromSupabase]
  );

  // SETTINGS HANDLERS
  const updatePaymentSettings = useCallback((newSettings: Partial<PaymentSettings>) => {
    setPaymentSettings((prev) => ({ ...prev, ...newSettings }));
    pulseRealtime();
    if (newSettings.advance_percentage) {
      supabase.from('business_config').update({ advance_percentage: newSettings.advance_percentage }).eq('id', 1).then();
    }
  }, [pulseRealtime]);

  const updateBonusSettings = useCallback((newSettings: Partial<BonusSettings>) => {
    setBonusSettings((prev) => ({ ...prev, ...newSettings }));
    pulseRealtime();
  }, [pulseRealtime]);

  const updateAttendanceSettings = useCallback(
    async (newSettings: Partial<AttendanceSettings>): Promise<boolean> => {
      try {
        const merged: AttendanceSettings = {
          ...attendanceSettings,
          ...newSettings,
        };
        setAttendanceSettings(merged);

        const { data, error } = await supabase
          .from('attendance_settings')
          .upsert({
            id: merged.id || undefined,
            shift_entry_time: merged.shift_entry_time,
            shift_exit_time: merged.shift_exit_time,
            entry_tolerance_minutes: Number(merged.entry_tolerance_minutes),
            exit_tolerance_minutes: Number(merged.exit_tolerance_minutes),
            sunday_entry_time: merged.sunday_entry_time || '09:00',
            sunday_exit_time: merged.sunday_exit_time || '19:00',
            sunday_entry_tolerance_minutes: Number(merged.sunday_entry_tolerance_minutes ?? 15),
            sunday_exit_tolerance_minutes: Number(merged.sunday_exit_tolerance_minutes ?? 15),
            updated_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (!error && data) {
          setAttendanceSettings({
            id: data.id,
            shift_entry_time: data.shift_entry_time,
            shift_exit_time: data.shift_exit_time,
            entry_tolerance_minutes: Number(data.entry_tolerance_minutes),
            exit_tolerance_minutes: Number(data.exit_tolerance_minutes),
            sunday_entry_time: data.sunday_entry_time || '09:00',
            sunday_exit_time: data.sunday_exit_time || '19:00',
            sunday_entry_tolerance_minutes: Number(data.sunday_entry_tolerance_minutes ?? 15),
            sunday_exit_tolerance_minutes: Number(data.sunday_exit_tolerance_minutes ?? 15),
          });
        }
        pulseRealtime();
        return true;
      } catch (err) {
        console.error('Error actualizando configuración de horarios de asistencia:', err);
        return false;
      }
    },
    [attendanceSettings, pulseRealtime]
  );

  // CATALOG CRUD
  const addService = useCallback(async (srvData: Omit<Service, 'id'>): Promise<boolean> => {
    try {
      const slug = srvData.slug || srvData.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
      const insertPayload = {
        name: srvData.name,
        slug: slug,
        description: srvData.description?.trim() || null,
        type: srvData.category,
        price_cents: srvData.price_cents,
        currency: 'PEN',
        duration_minutes: srvData.duration_minutes,
        capacity: srvData.capacity || 1,
        staff_required: 1,
        is_active: srvData.active !== undefined ? srvData.active : true,
        is_public: srvData.is_public !== undefined ? srvData.is_public : true,
        images: srvData.image_url ? [srvData.image_url] : [],
      };

      const { data, error } = await supabase
        .from('services')
        .insert(insertPayload)
        .select()
        .single();

      if (error) {
        console.error('Error al insertar servicio en Supabase:', error);
        // Fallback local
        const newSrv: Service = {
          ...srvData,
          description: srvData.description?.trim() || '',
          id: `srv-${Date.now()}`,
          active: srvData.active !== undefined ? srvData.active : true,
          is_public: srvData.is_public !== undefined ? srvData.is_public : true,
        };
        setServices((prev) => [...prev, newSrv]);
        pulseRealtime();
        return true;
      }

      if (data) {
        const newSrv: Service = {
          id: data.id,
          name: data.name,
          slug: data.slug,
          category: data.type as 'barberia' | 'spa',
          price_cents: data.price_cents,
          duration_minutes: data.duration_minutes,
          capacity: data.capacity,
          active: data.is_active !== undefined ? Boolean(data.is_active) : true,
          is_public: data.is_public !== undefined ? Boolean(data.is_public) : true,
          image_url: data.images && data.images.length > 0 ? data.images[0] : srvData.image_url,
          description: data.description || '',
          sort_order: data.sort_order ?? 0,
        };
        setServices((prev) => [...prev, newSrv]);
        pulseRealtime();
        return true;
      }
      return true;
    } catch (err) {
      console.error('Error adding service:', err);
      return false;
    }
  }, [pulseRealtime]);

  const updateService = useCallback(async (srv: Service): Promise<boolean> => {
    try {
      const sanitizedSrv: Service = {
        ...srv,
        description: srv.description?.trim() || '',
        active: Boolean(srv.active),
        is_public: srv.is_public !== undefined ? Boolean(srv.is_public) : true,
      };
      setServices((prev) => prev.map((s) => (s.id === srv.id ? sanitizedSrv : s)));
      pulseRealtime();

      if (srv.id.includes('-') && srv.id.length === 36) {
        const { error } = await supabase.from('services').update({
          name: srv.name,
          slug: srv.slug,
          type: srv.category,
          price_cents: srv.price_cents,
          duration_minutes: srv.duration_minutes,
          description: srv.description?.trim() || null,
          is_active: srv.active,
          is_public: srv.is_public !== undefined ? srv.is_public : true,
          images: srv.image_url ? [srv.image_url] : [],
          updated_at: new Date().toISOString(),
        }).eq('id', srv.id);

        if (error) {
          console.error('Error al actualizar servicio en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error updating service:', err);
      return false;
    }
  }, [pulseRealtime]);

  const deleteService = useCallback(async (serviceId: string): Promise<boolean> => {
    try {
      setServices((prev) => prev.filter((s) => s.id !== serviceId));
      pulseRealtime();

      if (serviceId.includes('-') && serviceId.length === 36) {
        const { error } = await supabase.from('services').delete().eq('id', serviceId);
        if (error) {
          console.error('Error al eliminar servicio en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error deleting service:', err);
      return false;
    }
  }, [pulseRealtime]);

  const toggleServiceActive = useCallback(async (serviceId: string, currentActive: boolean): Promise<boolean> => {
    try {
      const nextActive = !currentActive;
      setServices((prev) => prev.map((s) => (s.id === serviceId ? { ...s, active: nextActive } : s)));
      pulseRealtime();

      if (serviceId.includes('-') && serviceId.length === 36) {
        const { error } = await supabase.from('services').update({
          is_active: nextActive,
          updated_at: new Date().toISOString(),
        }).eq('id', serviceId);

        if (error) {
          console.error('Error al alternar estado operativo de servicio en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error toggling service active:', err);
      return false;
    }
  }, [pulseRealtime]);

  const toggleServiceVisibility = useCallback(async (serviceId: string, currentPublic: boolean): Promise<boolean> => {
    try {
      const nextPublic = !currentPublic;
      setServices((prev) => prev.map((s) => (s.id === serviceId ? { ...s, is_public: nextPublic } : s)));
      pulseRealtime();

      if (serviceId.includes('-') && serviceId.length === 36) {
        const { error } = await supabase.from('services').update({
          is_public: nextPublic,
          updated_at: new Date().toISOString(),
        }).eq('id', serviceId);

        if (error) {
          console.error('Error al alternar visibilidad de servicio en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error toggling service visibility:', err);
      return false;
    }
  }, [pulseRealtime]);

  const addProduct = useCallback(async (prodData: Omit<Product, 'id'>): Promise<boolean> => {
    try {
      const baseSlug = prodData.name
        .toLowerCase()
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const uniqueSlug = `${baseSlug || 'prod'}-${Date.now()}`;

      const insertPayload: any = {
        name: prodData.name.trim(),
        slug: prodData.slug && prodData.slug.trim() ? prodData.slug.trim() : uniqueSlug,
        description: prodData.description || null,
        category: prodData.category,
        price_cents: prodData.price_cents,
        currency: 'PEN',
        stock: prodData.stock,
        min_stock: prodData.min_stock ?? 5,
        in_shopping_list: false,
        barcode: prodData.barcode || null,
        unit_measure: prodData.unit_measure || 'unidad',
        use_type: prodData.use_type || 'venta',
        is_active: prodData.active !== undefined ? prodData.active : true,
        images: prodData.image_url ? [prodData.image_url] : [],
        sort_order: 0,
      };

      const { data, error } = await supabase
        .from('products')
        .insert(insertPayload)
        .select()
        .single();

      if (error) {
        console.error('Error al insertar producto en Supabase:', error);
        // Fallback reactivo local en caso de restricción o fallo de red
        const fallbackProd: Product = {
          ...prodData,
          slug: insertPayload.slug,
          id: `prod-${Date.now()}`,
          active: insertPayload.is_active,
        };
        setProducts((prev) => [fallbackProd, ...prev]);
        pulseRealtime();
        return true;
      }

      if (data) {
        const newProd: Product = {
          id: data.id,
          name: data.name,
          slug: data.slug,
          category: (data.category || 'ceras_pomadas') as any,
          price_cents: data.price_cents,
          stock: data.stock,
          min_stock: data.min_stock ?? 5,
          in_shopping_list: data.in_shopping_list ?? false,
          barcode: data.barcode || undefined,
          unit_measure: data.unit_measure || 'unidad',
          use_type: (data.use_type as ProductUseType) || 'venta',
          image_url: data.images && data.images.length > 0 ? data.images[0] : prodData.image_url,
          description: data.description || '',
          active: data.is_active !== undefined ? data.is_active : true,
        };
        setProducts((prev) => [newProd, ...prev]);

        // Si se registró con stock inicial mayor a cero, registrar movimiento INGRESO
        if (newProd.stock > 0) {
          supabase.from('inventory_movements').insert({
            product_id: newProd.id,
            movement_type: 'INGRESO',
            quantity: newProd.stock,
            user_id: currentUser?.id || null,
            area_destination: 'Almacén Principal',
            notes: 'Stock inicial por alta de producto',
          }).then();
        }

        pulseRealtime();
        return true;
      }
      return true;
    } catch (err) {
      console.error('Error adding product:', err);
      return false;
    }
  }, [pulseRealtime, currentUser]);

  const updateProduct = useCallback(async (prod: Product): Promise<boolean> => {
    try {
      // Regla de Oro: Si el nuevo stock supera el mínimo individual de ese producto,
      // la bandera de "reconocido/lista de compras" se apaga o reinicia automáticamente.
      const minStockThreshold = prod.min_stock ?? 5;
      const shouldResetShoppingList = prod.stock > minStockThreshold;
      const finalInShoppingList = shouldResetShoppingList ? false : (prod.in_shopping_list ?? false);

      const updatedProd: Product = {
        ...prod,
        min_stock: minStockThreshold,
        in_shopping_list: finalInShoppingList,
      };

      setProducts((prev) => prev.map((p) => (p.id === prod.id ? updatedProd : p)));
      pulseRealtime();

      if (!prod.id.startsWith('prod-')) {
        const { error } = await supabase
          .from('products')
          .update({
            name: prod.name.trim(),
            category: prod.category,
            description: prod.description || null,
            price_cents: prod.price_cents,
            stock: prod.stock,
            min_stock: minStockThreshold,
            in_shopping_list: finalInShoppingList,
            barcode: prod.barcode || null,
            unit_measure: prod.unit_measure || 'unidad',
            use_type: prod.use_type || 'venta',
            images: prod.image_url ? [prod.image_url] : [],
            is_active: prod.active !== undefined ? prod.active : true,
            updated_at: new Date().toISOString(),
          })
          .eq('id', prod.id);

        if (error) {
          console.error('Error al actualizar producto en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error updating product:', err);
      return false;
    }
  }, [pulseRealtime]);

  // Alterna o asigna manualmente la bandera de Lista de Compras (reconocimiento de bajo stock)
  const toggleProductShoppingList = useCallback(
    async (productId: string, inShoppingList: boolean): Promise<boolean> => {
      try {
        setProducts((prev) =>
          prev.map((p) => (p.id === productId ? { ...p, in_shopping_list: inShoppingList } : p))
        );
        pulseRealtime();

        if (!productId.startsWith('prod-')) {
          const { error } = await supabase
            .from('products')
            .update({
              in_shopping_list: inShoppingList,
              updated_at: new Date().toISOString(),
            })
            .eq('id', productId);

          if (error) {
            console.error('Error al actualizar in_shopping_list en Supabase:', error);
            return false;
          }
        }
        return true;
      } catch (err) {
        console.error('Error toggling shopping list flag:', err);
        return false;
      }
    },
    [pulseRealtime]
  );

  // Registro de ingreso de inventario (manual o por escáner)
  // Regla de Negocio: Si el nuevo stock supera el mínimo individual de ese producto,
  // la bandera de "reconocido/lista de compras" se apaga o reinicia automáticamente.
  const adjustProductStock = useCallback(
    async (
      productId: string,
      quantityToAdd: number,
      reason?: string
    ): Promise<{ success: boolean; newStock: number; message: string }> => {
      try {
        const target = products.find((p) => p.id === productId);
        if (!target) {
          return { success: false, newStock: 0, message: 'Producto no encontrado en el catálogo.' };
        }

        const currentStock = target.stock ?? 0;
        const newStock = Math.max(0, currentStock + quantityToAdd);
        const minStockThreshold = target.min_stock ?? 5;
        const shouldResetShoppingList = newStock > minStockThreshold;
        const finalInShoppingList = shouldResetShoppingList ? false : (target.in_shopping_list ?? false);

        const updatedProd: Product = {
          ...target,
          stock: newStock,
          in_shopping_list: finalInShoppingList,
        };

        setProducts((prev) => prev.map((p) => (p.id === productId ? updatedProd : p)));
        pulseRealtime();

        if (!productId.startsWith('prod-')) {
          // 1. Actualizar tabla products en Supabase
          const { error: prodError } = await supabase
            .from('products')
            .update({
              stock: newStock,
              in_shopping_list: finalInShoppingList,
              updated_at: new Date().toISOString(),
            })
            .eq('id', productId);

          if (prodError) {
            console.error('Error al actualizar stock de producto en Supabase:', prodError);
            return { success: false, newStock: currentStock, message: prodError.message };
          }

          // 2. Registrar movimiento de inventario en inventory_movements
          const movementType: InventoryMovementType = quantityToAdd >= 0 ? 'INGRESO' : 'AJUSTE';
          await supabase.from('inventory_movements').insert({
            product_id: productId,
            movement_type: movementType,
            quantity: Math.abs(quantityToAdd),
            user_id: currentUser?.id || null,
            area_destination: 'Almacén Principal',
            notes:
              reason ||
              (quantityToAdd >= 0
                ? `Ingreso de inventario (+${quantityToAdd} un.)`
                : `Ajuste manual de inventario (${quantityToAdd} un.)`),
          });
        }

        const msg =
          shouldResetShoppingList && target.in_shopping_list
            ? `Stock actualizado a ${newStock} un. Al superar el mínimo individual (${minStockThreshold} un.), el producto se retiró automáticamente de la lista de compras.`
            : `Stock actualizado a ${newStock} unidades con éxito.`;

        return {
          success: true,
          newStock,
          message: msg,
        };
      } catch (err: any) {
        console.error('Error in adjustProductStock:', err);
        return { success: false, newStock: 0, message: err?.message || 'Error inesperado al registrar ingreso.' };
      }
    },
    [products, currentUser, pulseRealtime]
  );

  const deleteProduct = useCallback(async (id: string): Promise<boolean> => {
    try {
      // Borrado Lógico (Soft Delete): Retirar del catálogo activo local
      setProducts((prev) => prev.filter((p) => p.id !== id));
      pulseRealtime();

      if (!id.startsWith('prod-')) {
        // Soft delete en Supabase para proteger la integridad de ventas y movimientos
        // Liberar barcode y slug para evitar conflictos únicos al crear nuevos productos
        const uniqueSuffix = `-del-${Date.now()}`;
        
        const { error } = await supabase
          .from('products')
          .update({ 
            is_active: false, 
            updated_at: new Date().toISOString(),
            // Evitar problemas si el slug ya tenía un sufijo, garantizamos uno nuevo
            slug: `${id}${uniqueSuffix}`.substring(0, 100), 
            barcode: null // Liberar código de barras para que el escáner pueda reutilizarlo
          })
          .eq('id', id);
          
        if (error) {
          console.error('Error al realizar soft delete de producto en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error deleting product:', err);
      return false;
    }
  }, [pulseRealtime]);

  const addWardrobeItem = useCallback(async (itemData: Omit<WardrobeItem, 'id'>): Promise<boolean> => {
    try {
      const codeUpper = (itemData.code || itemData.codigo_unico || 'A-100').toUpperCase().trim();
      const letter = codeUpper.split('-')[0].toUpperCase() || 'A';
      const insertPayload = {
        name: itemData.name,
        code: codeUpper,
        codigo_prenda: codeUpper,
        codigo_unico: codeUpper,
        identificador: codeUpper,
        description: itemData.description || null,
        category: itemData.category,
        price_cents: itemData.rental_price_cents,
        deposit_cents: itemData.deposit_cents || 0,
        availability_status: itemData.status || 'disponible',
        is_active: itemData.active !== undefined ? itemData.active : true,
        images: itemData.image_url ? [itemData.image_url] : [],
        size: itemData.talla || itemData.size || 'M',
        talla: itemData.talla || itemData.size || 'M',
      };

      const { data, error } = await supabase
        .from('wardrobe_items')
        .insert(insertPayload)
        .select()
        .single();

      if (error) {
        console.error('Error al insertar prenda de vestuario en Supabase:', error);
        // Fallback local
        const newItem: WardrobeItem = {
          ...itemData,
          code: codeUpper,
          codigo_unico: codeUpper,
          identificador: codeUpper,
          letter_code: letter,
          id: `ward-${Date.now()}`,
        };
        setWardrobe((prev) => [...prev, newItem]);
        pulseRealtime();
        return true;
      }

      if (data) {
        const uniqueCode = (data.code || data.codigo_unico || codeUpper).toUpperCase().trim();
        const dataLetter = uniqueCode.split('-')[0].toUpperCase() || 'A';
        const newItem: WardrobeItem = {
          id: data.id,
          code: uniqueCode,
          codigo_unico: uniqueCode,
          identificador: uniqueCode,
          letter_code: dataLetter,
          name: data.name,
          category: data.category || 'Bodas y Matrimonio',
          rental_price_cents: data.price_cents,
          deposit_cents: data.deposit_cents || 0,
          status: (data.availability_status || 'disponible') as WardrobeStatus,
          active: data.is_active !== undefined ? data.is_active : true,
          image_url: data.images && data.images.length > 0 ? data.images[0] : itemData.image_url,
          description: data.description || '',
        };
        setWardrobe((prev) => [...prev, newItem]);
        pulseRealtime();
        return true;
      }
      return true;
    } catch (err) {
      console.error('Error adding wardrobe item:', err);
      return false;
    }
  }, [pulseRealtime]);

  const updateWardrobeItem = useCallback(async (item: WardrobeItem): Promise<boolean> => {
    try {
      const codeUpper = (item.code || item.codigo_unico || 'A-100').toUpperCase().trim();
      const letter = codeUpper.split('-')[0].toUpperCase() || 'A';
      const updatedItem: WardrobeItem = {
        ...item,
        code: codeUpper,
        codigo_unico: codeUpper,
        identificador: codeUpper,
        letter_code: letter,
      };
      setWardrobe((prev) => prev.map((w) => (w.id === item.id ? updatedItem : w)));
      pulseRealtime();

      if (!item.id.startsWith('ward-')) {
        const { error } = await supabase.from('wardrobe_items').update({
          name: item.name,
          code: codeUpper,
          codigo_prenda: codeUpper,
          codigo_unico: codeUpper,
          identificador: codeUpper,
          description: item.description || null,
          category: item.category,
          price_cents: item.rental_price_cents,
          deposit_cents: item.deposit_cents,
          availability_status: item.status,
          is_active: item.active !== undefined ? item.active : true,
          images: item.image_url ? [item.image_url] : [],
          size: item.talla || item.size || 'M',
          talla: item.talla || item.size || 'M',
          updated_at: new Date().toISOString(),
        }).eq('id', item.id);

        if (error) {
          console.error('Error al actualizar prenda de vestuario en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error updating wardrobe item:', err);
      return false;
    }
  }, [pulseRealtime]);

  const deleteWardrobeItem = useCallback(async (id: string): Promise<boolean> => {
    try {
      setWardrobe((prev) => prev.filter((w) => w.id !== id));
      pulseRealtime();

      if (!id.startsWith('ward-')) {
        const { error } = await supabase.from('wardrobe_items').delete().eq('id', id);
        if (error) {
          console.error('Error al eliminar prenda en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error deleting wardrobe item:', err);
      return false;
    }
  }, [pulseRealtime]);

  const toggleWardrobeActive = useCallback(async (id: string, currentActive: boolean): Promise<boolean> => {
    try {
      const nextActive = !currentActive;
      setWardrobe((prev) => prev.map((w) => (w.id === id ? { ...w, active: nextActive } : w)));
      pulseRealtime();

      if (id.includes('-') && id.length === 36) {
        const { error } = await supabase.from('wardrobe_items').update({
          is_active: nextActive,
          updated_at: new Date().toISOString(),
        }).eq('id', id);

        if (error) {
          console.error('Error al alternar visibilidad de vestuario en Supabase:', error);
          return false;
        }
      }
      return true;
    } catch (err) {
      console.error('Error toggling wardrobe active state:', err);
      return false;
    }
  }, [pulseRealtime]);

  const updateWardrobeStatus = useCallback((id: string, status: WardrobeStatus) => {
    setWardrobe((prev) => prev.map((w) => (w.id === id ? { ...w, status } : w)));
    pulseRealtime();

    if (id.includes('-') && id.length === 36) {
      supabase.from('wardrobe_items').update({
        availability_status: status,
        updated_at: new Date().toISOString(),
      }).eq('id', id).then();
    }
  }, [pulseRealtime]);

  // ==========================================
  // OPERACIONES DE ALQUILER DE VESTUARIOS (dress_rentals)
  // ==========================================
  const addDressRental = useCallback(
    async (
      data: Omit<DressRental, 'id' | 'ticket_code' | 'created_at' | 'updated_at'>
    ): Promise<DressRental | null> => {
      try {
        // Generar correlativo dinámico según origen
        const prefix = data.origin === 'web' ? 'W' : 'P';
        const randomNum = Math.floor(1000 + Math.random() * 9000);
        const ticketCode = `${prefix}-${randomNum}`;

        const insertPayload: any = {
          ticket_code: ticketCode,
          origin: data.origin,
          wardrobe_item_id: data.wardrobe_item_id || null,
          is_pack: Boolean(data.is_pack),
          pack_item_ids: data.pack_item_ids || null,
          item_code: data.item_code,
          item_name: data.item_name,
          item_size: data.item_size || 'M',
          item_color: data.item_color || 'Variado',
          client_first_name: data.client_first_name.trim(),
          client_last_name: data.client_last_name.trim(),
          client_dni: data.client_dni.trim(),
          client_phone: data.client_phone.trim(),
          event_name: data.event_name.trim(),
          destination: data.destination.trim(),
          event_date: data.event_date,
          return_date: data.return_date,
          status: data.status,
          rental_price_cents: data.rental_price_cents,
          advance_cents: data.advance_cents,
          pending_cents: data.pending_cents,
          guarantee_cents: data.guarantee_cents,
          guarantee_returned_cents: data.guarantee_returned_cents || null,
          penalty_cents: data.penalty_cents || 0,
          penalty_reason: data.penalty_reason || null,
          is_immediate_delivery: data.is_immediate_delivery,
          delivery_date: data.delivery_date || (data.is_immediate_delivery ? new Date().toISOString() : null),
          fecha_entrega: data.fecha_entrega || data.delivery_date || (data.is_immediate_delivery ? new Date().toISOString() : null),
          actual_return_date: data.actual_return_date || null,
          voucher_url: data.voucher_url || null,
          voucher_declared_amount_cents: data.voucher_declared_amount_cents || null,
          rejection_reason: data.rejection_reason || null,
          notes: data.notes || null,
          detalles_pago: data.detalles_pago || null,
          garantia_dni_fisico: Boolean(data.garantia_dni_fisico),
          asesor_name: (data.asesor_name && data.asesor_name.trim()) || currentUser?.name || 'Recepción',
        };

        const { data: dbData, error } = await (supabase as any)
          .from('dress_rentals')
          .insert(insertPayload)
          .select()
          .single();

        if (error || !dbData) {
          console.error('Error en inserción de dress_rentals en Supabase:', error);
          throw new Error(
            error?.message || 'Error de conexión con la base de datos al registrar el alquiler'
          );
        }

        const raw: any = dbData;
        const newRental: DressRental = {
          id: raw.id,
          ticket_code: raw.ticket_code,
          origin: raw.origin as DressRentalOrigin,
          wardrobe_item_id: raw.wardrobe_item_id,
          is_pack: raw.is_pack === true,
          pack_item_ids: raw.pack_item_ids || null,
          item_code: raw.item_code,
          item_name: raw.item_name,
          item_size: raw.item_size || 'M',
          item_color: raw.item_color || 'Variado',
          client_first_name: raw.client_first_name,
          client_last_name: raw.client_last_name,
          client_dni: raw.client_dni,
          client_phone: raw.client_phone,
          event_name: raw.event_name,
          destination: raw.destination,
          event_date: raw.event_date,
          return_date: raw.return_date,
          status: raw.status as DressRentalStatus,
          rental_price_cents: raw.rental_price_cents,
          advance_cents: raw.advance_cents,
          pending_cents: raw.pending_cents,
          guarantee_cents: raw.guarantee_cents,
          guarantee_returned_cents: raw.guarantee_returned_cents,
          penalty_cents: raw.penalty_cents,
          penalty_reason: raw.penalty_reason,
          is_immediate_delivery: raw.is_immediate_delivery,
          delivery_date: raw.delivery_date,
          fecha_entrega: raw.fecha_entrega || raw.delivery_date || null,
          actual_return_date: raw.actual_return_date,
          voucher_url: raw.voucher_url,
          voucher_declared_amount_cents: raw.voucher_declared_amount_cents,
          rejection_reason: raw.rejection_reason,
          notes: raw.notes,
          detalles_pago: raw.detalles_pago || data.detalles_pago || null,
          garantia_dni_fisico: raw.garantia_dni_fisico === true || Boolean(data.garantia_dni_fisico),
          numero_ticket: raw.numero_ticket,
          fecha_emision_ticket: raw.fecha_emision_ticket,
          asesor_name: raw.asesor_name || insertPayload.asesor_name,
          created_at: raw.created_at,
          updated_at: raw.updated_at,
        };

        setDressRentals((prev) => [newRental, ...prev]);

        // FASE 2: Pre-bloqueo lógico temporal para evitar que el vestido o pack sea alquilado por alguien más
        const itemsToLock: string[] = [];
        if (data.wardrobe_item_id) {
          itemsToLock.push(data.wardrobe_item_id);
        }
        if (data.is_pack && data.pack_item_ids && data.pack_item_ids.length > 0) {
          itemsToLock.push(...data.pack_item_ids);
        }

        if (itemsToLock.length > 0) {
          const lockSet = new Set(itemsToLock);
          setWardrobe((prev) =>
            prev.map((item) =>
              lockSet.has(item.id)
                ? { ...item, status: 'reservado', availability_status: 'reservado' }
                : item
            )
          );
          try {
            await (supabase as any)
              .from('wardrobe_items')
              .update({
                availability_status: 'reservado',
                status: 'reservado',
                updated_at: new Date().toISOString(),
              })
              .in('id', Array.from(lockSet));
          } catch (lockErr) {
            console.warn('Error en pre-bloqueo de prendas en Supabase:', lockErr);
          }
        }

        pulseRealtime();
        return newRental;
      } catch (err: any) {
        console.error('Error adding dress rental:', err);
        throw err;
      }
    },
    [currentUser, pulseRealtime]
  );

  const validateYapeVoucher = useCallback(
    async (rentalId: string, approved: boolean, reason?: string): Promise<boolean> => {
      try {
        // FASE 3: Auditoría de Sesión Universal (Capturar nombre y rol del usuario logueado)
        const roleTag =
          currentRole === 'admin'
            ? 'Admin'
            : currentRole === 'recepcionista'
            ? 'Recepción'
            : 'Modista';

        const auditorName = currentUser?.name
          ? `${currentUser.name} (${roleTag})`
          : roleTag;

        const nextStatus: DressRentalStatus = approved ? 'reservado' : 'anulado';
        const updatePayload: any = {
          status: nextStatus,
          asesor_name: auditorName,
          updated_at: new Date().toISOString(),
        };
        if (!approved && reason) {
          updatePayload.rejection_reason = reason;
        }

        let targetItemId: string | null = null;

        // FASE 3: Control Anti-Choques (Bloqueo Optimista contra concurrencia simultánea)
        if (rentalId.includes('-') && rentalId.length === 36) {
          // 1. Consultar estado en tiempo real en la BD
          const { data: currentOrder, error: checkErr } = await (supabase as any)
            .from('dress_rentals')
            .select('id, status, ticket_code, asesor_name, wardrobe_item_id')
            .eq('id', rentalId)
            .single();

          if (checkErr || !currentOrder) {
            throw new Error('No se encontró el registro de la orden en la base de datos.');
          }

          if (currentOrder.status !== 'por_validar') {
            throw new Error('⚠️ Operación cancelada: Esta reserva ya fue gestionada por otro usuario');
          }

          targetItemId = currentOrder.wardrobe_item_id;

          // 2. Ejecutar UPDATE condicional (solo si sigue en 'por_validar')
          const { data: updatedRows, error: updateErr } = await (supabase as any)
            .from('dress_rentals')
            .update(updatePayload)
            .eq('id', rentalId)
            .eq('status', 'por_validar')
            .select();

          if (updateErr) {
            throw new Error(updateErr.message || 'Error al actualizar estado en Supabase');
          }

          if (!updatedRows || updatedRows.length === 0) {
            throw new Error('⚠️ Operación cancelada: Esta reserva ya fue gestionada por otro usuario');
          }
        }

        // FASE 3: Confirmación de Bloqueo Oficial de Prenda o Liberación Inmediata
        if (!targetItemId) {
          targetItemId = dressRentals.find((r) => r.id === rentalId)?.wardrobe_item_id || null;
        }

        if (targetItemId) {
          const newAvailability = approved ? 'reservado' : 'disponible';
          setWardrobe((prev) =>
            prev.map((w) =>
              w.id === targetItemId ? { ...w, status: newAvailability } : w
            )
          );
          try {
            await (supabase as any)
              .from('wardrobe_items')
              .update({
                availability_status: newAvailability,
                status: newAvailability,
                updated_at: new Date().toISOString(),
              })
              .eq('id', targetItemId);
          } catch (wErr) {
            console.warn('Error al actualizar disponibilidad de prenda en catálogo:', wErr);
          }
        }

        setDressRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? { ...r, ...updatePayload } : r))
        );
        pulseRealtime();

        return true;
      } catch (err: any) {
        console.error('Error validating Yape voucher:', err);
        throw err;
      }
    },
    [currentRole, currentUser, dressRentals, pulseRealtime]
  );

  const confirmDressDelivery = useCallback(
    async (
      rentalId: string,
      balanceCollectedCents: number,
      guaranteeCollectedCents: number,
      garantiaDniFisico?: boolean
    ): Promise<boolean> => {
      try {
        const nowIso = new Date().toISOString();
        const updatePayload: any = {
          status: 'entregado' as DressRentalStatus,
          pending_cents: 0,
          guarantee_cents: guaranteeCollectedCents,
          delivery_date: nowIso,
          fecha_entrega: nowIso,
          updated_at: nowIso,
        };
        if (garantiaDniFisico !== undefined) {
          updatePayload.garantia_dni_fisico = garantiaDniFisico;
        }

        setDressRentals((prev) =>
          prev.map((r) =>
            r.id === rentalId
              ? {
                  ...r,
                  ...updatePayload,
                  // Preservar el advance_cents original para reflejar el adelanto de la fecha de reserva
                }
              : r
          )
        );
        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          await (supabase as any).from('dress_rentals').update(updatePayload).eq('id', rentalId);
        }
        return true;
      } catch (err) {
        console.error('Error confirming dress delivery:', err);
        return false;
      }
    },
    [pulseRealtime]
  );

  const processDressReturn = useCallback(
    async (
      rentalId: string,
      guaranteeReturnedCents: number,
      penaltyReason?: string
    ): Promise<boolean> => {
      try {
        const existing = dressRentals.find((r) => r.id === rentalId);
        const originalGuarantee = existing?.guarantee_cents || 0;
        const penaltyCents = Math.max(0, originalGuarantee - guaranteeReturnedCents);

        const updatePayload = {
          status: 'finalizado' as DressRentalStatus,
          guarantee_returned_cents: guaranteeReturnedCents,
          penalty_cents: penaltyCents,
          penalty_reason: penaltyReason || null,
          garantia_devuelta: Math.round(guaranteeReturnedCents) / 100,
          garantia_retenida: Math.round(penaltyCents) / 100,
          actual_return_date: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        setDressRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? { ...r, ...updatePayload } : r))
        );
        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          await (supabase as any).from('dress_rentals').update(updatePayload).eq('id', rentalId);
        }
        return true;
      } catch (err) {
        console.error('Error processing dress return:', err);
        return false;
      }
    },
    [dressRentals, pulseRealtime]
  );

  const cancelDressRental = useCallback(
    async (rentalId: string, reason?: string): Promise<boolean> => {
      try {
        const updatePayload = {
          status: 'anulado' as DressRentalStatus,
          rejection_reason: reason || null,
          updated_at: new Date().toISOString(),
        };

        setDressRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? { ...r, ...updatePayload } : r))
        );
        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          await (supabase as any).from('dress_rentals').update(updatePayload).eq('id', rentalId);
        }
        return true;
      } catch (err) {
        console.error('Error cancelling dress rental:', err);
        return false;
      }
    },
    [pulseRealtime]
  );

  const deleteDressRental = useCallback(
    async (rentalId: string): Promise<boolean> => {
      try {
        const targetRental = dressRentals.find((r) => r.id === rentalId);

        setDressRentals((prev) => prev.filter((r) => r.id !== rentalId));

        // Liberación Inmediata de Prenda: asegurar que el vestido quede disponible
        if (targetRental?.wardrobe_item_id) {
          setWardrobe((prev) =>
            prev.map((item) =>
              item.id === targetRental.wardrobe_item_id
                ? { ...item, status: 'disponible' as WardrobeStatus }
                : item
            )
          );
          try {
            await (supabase as any)
              .from('wardrobe_items')
              .update({ status: 'disponible', updated_at: new Date().toISOString() })
              .eq('id', targetRental.wardrobe_item_id);
          } catch (itemErr) {
            console.warn('Error liberando prenda en DB:', itemErr);
          }
        }

        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          const { error } = await (supabase as any).from('dress_rentals').delete().eq('id', rentalId);
          if (error) {
            console.error('Error físico al eliminar dress_rental:', error);
            throw error;
          }
        }
        return true;
      } catch (err) {
        console.error('Error deleting dress rental:', err);
        return false;
      }
    },
    [dressRentals, pulseRealtime]
  );

  const requestDressRentalDeletion = useCallback(
    async (rentalId: string, reason?: string): Promise<boolean> => {
      try {
        const updatePayload = {
          solicita_eliminacion: true,
          motivo_eliminacion: reason || 'Solicitud de eliminación por Modista',
          updated_at: new Date().toISOString(),
        };

        setDressRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? { ...r, ...updatePayload } : r))
        );
        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          await (supabase as any).from('dress_rentals').update(updatePayload).eq('id', rentalId);
        }
        return true;
      } catch (err) {
        console.error('Error requesting dress rental deletion:', err);
        return false;
      }
    },
    [pulseRealtime]
  );

  const cancelDressRentalDeletionRequest = useCallback(
    async (rentalId: string): Promise<boolean> => {
      try {
        const updatePayload = {
          solicita_eliminacion: false,
          motivo_eliminacion: null,
          updated_at: new Date().toISOString(),
        };

        setDressRentals((prev) =>
          prev.map((r) => (r.id === rentalId ? { ...r, ...updatePayload } : r))
        );
        pulseRealtime();

        if (rentalId.includes('-') && rentalId.length === 36) {
          await (supabase as any).from('dress_rentals').update(updatePayload).eq('id', rentalId);
        }
        return true;
      } catch (err) {
        console.error('Error cancelling dress rental deletion request:', err);
        return false;
      }
    },
    [pulseRealtime]
  );

  // SERVICIO CENTRALIZADO DE CÁLCULO FINANCIERO (SSOT)
  const getFinancialMetrics = useCallback(
    (dateFilter: string = 'hoy', options?: FinancialFilterOptions): FinancialMetrics => {
      return calculateFinancialMetrics({
        dateFilter,
        bookings,
        ventasMostrador,
        expenses,
        services,
        dressRentals,
        options,
      });
    },
    [bookings, ventasMostrador, expenses, services, dressRentals]
  );

  // KPI CALCULATIONS (Unificado vía SSOT para la jornada de "Hoy" en America/Lima UTC-5)
  const kpis = useMemo(() => {
    const metrics = getFinancialMetrics('hoy');
    return {
      totalIngresosCents: metrics.totalIngresosCents,
      ingresosServiciosCents: metrics.ingresosServiciosCents,
      ventasMostradorCents: metrics.ventasMostradorCents,
      totalEgresosCents: metrics.totalEgresosCents,
      balanceNetoCents: metrics.balanceNetoCents,
      citasHoyCount: metrics.citasCount,
      citasConfirmadasCount: metrics.citasConfirmadasCount,
      saldosPorCobrarCents: metrics.saldosPorCobrarCents,
    };
  }, [getFinancialMetrics]);

  return (
    <AppContext.Provider
      value={{
        currentRole,
        isAuthLoading,
        isDataLoading,
        isLoading: isDataLoading,
        activeView,
        setActiveView,
        currentUser,
        signOut,
        services,
        products,
        wardrobe,
        employees,
        setEmployees,
        employeeBlocks,
        setEmployeeBlocks,
        bookings,
        paymentLogs,
        ventasMostrador,
        expenses,
        attendance,
        attendanceRecords: attendance,
        paymentSettings,
        bonusSettings,
        attendanceSettings,
        yapeos,
        setYapeos,
        lastYapeoId,
        updateAttendanceSettings,
        cart,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        clearCart,
        isCartOpen,
        setIsCartOpen,
        activeTicket,
        openTicketModal,
        closeTicketModal,
        lightboxImage,
        openLightbox,
        closeLightbox,
        realtimeConnected,
        pulseRealtime,
        lastSyncTimestamp,
        refreshData: fetchAllFromSupabase,
        addBooking,
        registerBookingPayment,
        voidPayment,
        setBookings,
        reassignBookingService,
        updateBookingServicePrice,
        requestServiceDeletion,
        cancelServiceDeletionRequest,
        deleteBookingServiceWithExtorno,
        deleteBooking,
        editBooking,
        registerVentaMostrador,
        registerCounterSale: registerVentaMostrador,
        processPosSaleWithStock,
        deleteVentaMostrador,
        setProducts,
        addExpense,
        updateExpense,
        deleteExpense,
        anularExpense,
        voidExpense,
        addEmployee,
        updateEmployee,
        deleteEmployee,
        toggleEmployeeActive,
        addEmployeeLeave,
        deleteEmployeeBlock,
        scanAttendanceQR,
        resolveEmployeeFromCode,
        registerAttendanceExit,
        registerAttendancePunch,
        manualAdjustBonus,
        submitJustification,
        updateEmployeeAttendance,
        deleteEmployeeAttendance,
        updatePaymentSettings,
        updateBonusSettings,
        addService,
        updateService,
        deleteService,
        toggleServiceActive,
        toggleServiceVisibility,
        addProduct,
        updateProduct,
        deleteProduct,
        toggleProductShoppingList,
        adjustProductStock,
        addWardrobeItem,
        updateWardrobeItem,
        deleteWardrobeItem,
        toggleWardrobeActive,
        updateWardrobeStatus,
        dressRentals,
        addDressRental,
        validateYapeVoucher,
        confirmDressDelivery,
        processDressReturn,
        cancelDressRental,
        deleteDressRental,
        requestDressRentalDeletion,
        cancelDressRentalDeletionRequest,
        kpis,
        getFinancialMetrics,
        ensureDateLoaded,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
