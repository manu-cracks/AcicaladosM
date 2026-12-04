import React, { Suspense } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { PWAProvider } from './context/PWAContext';
import { PWAStatusUI } from './components/common/PWAStatusUI';
import { TicketTermicoModal } from './components/common/TicketTermicoModal';
import { ImageLightboxModal } from './components/common/ImageLightboxModal';
import { CartDrawer } from './components/common/CartDrawer';
import { Navbar } from './components/common/Navbar';
import { AdminSidebar } from './components/dashboard/AdminSidebar';
import { ClientLayout } from './components/public/ClientLayout';
import { PublicLanding } from './components/public/PublicLanding';
import { DashboardSkeleton } from './components/dashboard/DashboardSkeleton';
import { ShieldCheck, Loader2 } from 'lucide-react';

// Lazy-loaded Public views
const PublicServices = React.lazy(() =>
  import('./components/public/PublicServices').then((m) => ({ default: m.PublicServices }))
);
const PublicBookingFlow = React.lazy(() =>
  import('./components/public/PublicBookingFlow').then((m) => ({ default: m.PublicBookingFlow }))
);
const PublicShop = React.lazy(() =>
  import('./components/public/PublicShop').then((m) => ({ default: m.PublicShop }))
);
const PublicWardrobe = React.lazy(() =>
  import('./components/public/PublicWardrobe').then((m) => ({ default: m.PublicWardrobe }))
);
const PublicLocation = React.lazy(() =>
  import('./components/public/PublicLocation').then((m) => ({ default: m.PublicLocation }))
);
const ClientPortal = React.lazy(() =>
  import('./components/public/ClientPortal').then((m) => ({ default: m.ClientPortal }))
);
const PublicTrackingPortal = React.lazy(() =>
  import('./components/public/PublicTrackingPortal').then((m) => ({ default: m.PublicTrackingPortal }))
);

// Lazy-loaded Auth views
const LoginView = React.lazy(() =>
  import('./components/auth/LoginView').then((m) => ({ default: m.LoginView }))
);
const AuthCallback = React.lazy(() =>
  import('./components/auth/AuthCallback').then((m) => ({ default: m.AuthCallback }))
);

// Lazy-loaded Dashboard views (split heavy modules like jsPDF, QR, Barcodes, Charts)
const DashboardHome = React.lazy(() =>
  import('./components/dashboard/DashboardHome').then((m) => ({ default: m.DashboardHome }))
);
const CalendarioView = React.lazy(() =>
  import('./components/dashboard/CalendarioView').then((m) => ({ default: m.CalendarioView }))
);
const ReservasManager = React.lazy(() =>
  import('./components/dashboard/ReservasManager').then((m) => ({ default: m.ReservasManager }))
);
const YapeosView = React.lazy(() =>
  import('./components/dashboard/YapeosView').then((m) => ({ default: m.YapeosView }))
);
const POSView = React.lazy(() =>
  import('./components/dashboard/POSView').then((m) => ({ default: m.POSView }))
);
const AsistenciaView = React.lazy(() =>
  import('./components/dashboard/AsistenciaView').then((m) => ({ default: m.AsistenciaView }))
);
const FinanzasView = React.lazy(() =>
  import('./components/dashboard/FinanzasView').then((m) => ({ default: m.FinanzasView }))
);
const ColaboradoresView = React.lazy(() =>
  import('./components/dashboard/ColaboradoresView').then((m) => ({ default: m.ColaboradoresView }))
);
const VestuarioManager = React.lazy(() =>
  import('./components/dashboard/VestuarioManager').then((m) => ({ default: m.VestuarioManager }))
);
const ReportesView = React.lazy(() =>
  import('./components/dashboard/ReportesView').then((m) => ({ default: m.ReportesView }))
);
const ServiciosManager = React.lazy(() =>
  import('./components/dashboard/ServiciosManager').then((m) => ({ default: m.ServiciosManager }))
);
const ProductosManager = React.lazy(() =>
  import('./components/dashboard/ProductosManager').then((m) => ({ default: m.ProductosManager }))
);

const ViewLoader: React.FC = () => (
  <div className="flex flex-col items-center justify-center min-h-[320px] space-y-3">
    <Loader2 className="w-7 h-7 text-[#C8A45C] animate-spin" />
    <p className="text-xs text-neutral-400">Cargando módulo...</p>
  </div>
);

const AppContent: React.FC = () => {
  const { activeView, setActiveView, currentRole, currentUser, isAuthLoading, isDataLoading } = useApp();
  const mainContentRef = React.useRef<HTMLElement>(null);

  const isDashboard = activeView.startsWith('/dashboard');
  const isAuthView = activeView === '/auth/login' || activeView === '/auth/callback';

  // Check RBAC permission for dashboard
  const isVestuarioAdmin =
    currentRole === 'VESTUARIO_ADMIN' ||
    currentUser?.role === 'VESTUARIO_ADMIN' ||
    currentUser?.email?.toLowerCase() === 'vepeja4602@bullbaby.com';

  const isPublicRole = currentRole === 'anonimo' || currentRole === 'cliente' || currentRole === 'anon';
  const isStaffRole = currentRole === 'admin' || currentRole === 'recepcionista' || isVestuarioAdmin;

  // Redirección inmediata:
  // 1. Bloquear a clientes de /dashboard/* y enviarlos a /mi-cuenta
  // 2. Proteger a VESTUARIO_ADMIN redirigiendo cualquier acceso a módulos prohibidos hacia /dashboard/vestuario
  React.useEffect(() => {
    if (isAuthLoading) return;
    if (isDashboard && isPublicRole) {
      setActiveView('/mi-cuenta');
    } else if (isVestuarioAdmin && isDashboard && activeView !== '/dashboard/vestuario') {
      setActiveView('/dashboard/vestuario');
    }
  }, [isAuthLoading, isDashboard, isPublicRole, isVestuarioAdmin, activeView, setActiveView]);

  // Reset scroll to top when changing dashboard views
  React.useEffect(() => {
    if (isDashboard && mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [activeView, isDashboard]);

  return (
    <div
      className={`text-neutral-200 flex flex-col font-sans selection:bg-[#C8A45C] selection:text-black w-full max-w-full ${
        isDashboard ? 'bg-[#0A0A0A] h-screen max-h-screen overflow-hidden' : 'bg-transparent min-h-screen overflow-x-hidden'
      }`}
    >
      {/* Global Thermal Ticket Modal */}
      <TicketTermicoModal />

      {/* Global Image Lightbox Modal */}
      <ImageLightboxModal />

      {/* Global Shopping Cart Drawer */}
      <CartDrawer />

      {isAuthView ? (
        // AUTHENTICATION LAYOUT (/auth/login & /auth/callback)
        <div className="flex-1 flex flex-col">
          <Navbar />
          <main className="flex-1">
            <Suspense fallback={<ViewLoader />}>
              {activeView === '/auth/login' && <LoginView />}
              {activeView === '/auth/callback' && <AuthCallback />}
            </Suspense>
          </main>
        </div>
      ) : isDashboard ? (
        // DASHBOARD LAYOUT
        <div className="flex-1 flex flex-col lg:flex-row h-full max-h-full overflow-hidden">
          <AdminSidebar />
          <main
            ref={mainContentRef}
            className="flex-1 h-full min-w-0 overflow-y-auto overflow-x-hidden pb-12 bg-neutral-950/70"
          >
            {isAuthLoading && !isStaffRole ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[400px] space-y-3">
                <Loader2 className="w-8 h-8 text-[#C8A45C] animate-spin" />
                <p className="text-xs text-neutral-400">Verificando credenciales de acceso...</p>
              </div>
            ) : isPublicRole ? (
              <div className="max-w-md mx-auto my-20 p-6 rounded-2xl bg-[#141414] border border-red-900/40 text-center space-y-4 shadow-2xl">
                <div className="w-12 h-12 rounded-full bg-red-950/40 border border-red-800/60 text-red-400 flex items-center justify-center mx-auto">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <h2 className="font-serif-luxury text-lg font-bold text-white">
                  Acceso Restringido al Personal
                </h2>
                <p className="text-xs text-neutral-400">
                  El acceso a las rutas operativas del sistema está reservado exclusivamente para Administradores y Recepción. Redirigiendo a tu portal de cliente...
                </p>
                <button
                  type="button"
                  onClick={() => setActiveView('/mi-cuenta')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#C8A45C] text-black shadow cursor-pointer"
                >
                  Ir a Mis Citas / Mi Cuenta
                </button>
              </div>
            ) : isDataLoading ? (
              <DashboardSkeleton />
            ) : (
              <Suspense fallback={<DashboardSkeleton />}>
                {isVestuarioAdmin ? (
                  <VestuarioManager />
                ) : (
                  <>
                    {activeView === '/dashboard' && <DashboardHome />}
                    {activeView === '/dashboard/calendario' && <CalendarioView />}
                    {activeView === '/dashboard/reservas' && <ReservasManager />}
                    {activeView === '/dashboard/yapeos' && <YapeosView />}
                    {activeView === '/dashboard/ventas' && <POSView />}
                    {activeView === '/dashboard/reportes' && <ReportesView />}
                    {(activeView === '/dashboard/egresos' || activeView === '/dashboard/finanzas') && <FinanzasView />}
                    {(activeView === '/dashboard/empleados' || activeView === '/dashboard/colaboradores') && <ColaboradoresView />}
                    {activeView === '/dashboard/asistencia' && <AsistenciaView />}
                    {activeView === '/dashboard/servicios' && <ServiciosManager />}
                    {activeView === '/dashboard/vestuario' && <VestuarioManager />}
                    {activeView === '/dashboard/productos' && <ProductosManager />}
                  </>
                )}
              </Suspense>
            )}
          </main>
        </div>
      ) : (
        // PUBLIC PORTAL LAYOUT (CON VIDEO DE FONDO PERSISTENTE)
        <ClientLayout>
          <Suspense fallback={<ViewLoader />}>
            {activeView === '/' && <PublicLanding />}
            {activeView === '/servicios' && <PublicServices />}
            {activeView === '/reservar' && <PublicBookingFlow />}
            {(activeView === '/tienda' || activeView === '/productos') && <PublicShop />}
            {activeView === '/vestuario' && <PublicWardrobe />}
            {activeView === '/ubicacion' && <PublicLocation />}
            {activeView === '/mi-cuenta' && <ClientPortal />}
            {activeView === '/rastrear' && <PublicTrackingPortal />}
          </Suspense>
        </ClientLayout>
      )}
    </div>
  );
};

export default function App() {
  return (
    <PWAProvider>
      <AppProvider>
        <AppContent />
        <PWAStatusUI />
      </AppProvider>
    </PWAProvider>
  );
}
