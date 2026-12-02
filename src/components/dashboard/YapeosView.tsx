import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { YapeoRecord, YapeDevice, formatLimaDate } from '../../types';
import { getTodayDateString, getLimaDateFromTimestamp } from '../../data/initialData';
import { supabase } from '../../lib/supabase/client';
import { DashboardSkeleton } from './DashboardSkeleton';
import {
  Smartphone,
  Radio,
  Search,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  User,
  Phone,
  Clock,
  RefreshCw,
  Trash2,
  Settings,
  Copy,
  Check,
  Plus,
  KeyRound,
  Power,
  X,
  Eye,
  Volume2,
  VolumeX,
} from 'lucide-react';

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

function formatLimaDateTime(iso: string): { date: string; time: string } {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return { date: iso.slice(0, 10), time: '' };
    const date = d.toLocaleDateString('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const time = d.toLocaleTimeString('es-PE', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    return { date, time };
  } catch {
    return { date: iso.slice(0, 10), time: '' };
  }
}

function formatMontoSoles(monto: number): string {
  return `S/ ${Number(monto || 0).toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const YapeosView: React.FC = () => {
  const {
    yapeos,
    setYapeos,
    lastYapeoId,
    realtimeConnected,
    currentRole,
    currentUser,
    isDataLoading,
  } = useApp();

  const isAdmin = currentRole === 'admin' || currentUser?.role === 'admin';
  const todayStr = getTodayDateString();
  const yesterdayStr = useMemo(() => shiftIsoDate(todayStr, -1), [todayStr]);

  // Filtro de día: fecha exacta YYYY-MM-DD (por defecto Hoy) o 'todos'
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedReceptor, setSelectedReceptor] = useState<string>('todos');
  const [dayRows, setDayRows] = useState<YapeoRecord[] | null>(null);
  const [isLoadingDay, setIsLoadingDay] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [selectedRawItem, setSelectedRawItem] = useState<YapeoRecord | null>(null);

  // Modal de configuración de receptores Android (Solo Admin)
  const [showDevicesModal, setShowDevicesModal] = useState<boolean>(false);
  const [devices, setDevices] = useState<YapeDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newDeviceLabel, setNewDeviceLabel] = useState<string>('');
  const [newDevicePhone, setNewDevicePhone] = useState<string>('991044301');
  const [creatingDevice, setCreatingDevice] = useState<boolean>(false);

  const ingestEndpointUrl = useMemo(() => {
    const supabaseUrl =
      (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_SUPABASE_URL) ||
      'https://ydvqzgyhymjgbyfkxqhd.supabase.co';
    return `${String(supabaseUrl).replace(/\/$/, '')}/functions/v1/yape-ingest`;
  }, []);

  // Cargar registros específicos del día seleccionado desde Supabase (usa índice fecha_lima)
  const fetchYapeosForDate = useCallback(async (dateFilter: string) => {
    setIsLoadingDay(true);
    try {
      let query = supabase
        .from('yapeos')
        .select('*')
        .order('fecha_hora', { ascending: false });

      if (dateFilter !== 'todos') {
        query = query.eq('fecha_lima', dateFilter);
      } else {
        query = query.limit(500);
      }

      const { data, error } = await query;
      if (!error && data) {
        setDayRows(
          data.map((y: any) => ({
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
    } catch (err) {
      console.warn('[YapeosView] Error consultando yapeos por fecha:', err);
    } finally {
      setIsLoadingDay(false);
    }
  }, []);

  useEffect(() => {
    fetchYapeosForDate(selectedDate);
  }, [selectedDate, fetchYapeosForDate]);

  // Al recibir un nuevo yapeo por Realtime, resaltar y emitir tono sutil opcional
  useEffect(() => {
    if (!lastYapeoId) return;
    setHighlightedId(lastYapeoId);

    if (soundEnabled && typeof window !== 'undefined' && 'AudioContext' in window) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.26);
      } catch {
        // Ignorar si el navegador bloquea autoplay de audio sin interacción previa
      }
    }

    const timer = setTimeout(() => setHighlightedId(null), 5000);
    return () => clearTimeout(timer);
  }, [lastYapeoId, soundEnabled]);

  // Fusionar eventos en tiempo real de AppContext con la consulta del día seleccionado
  const mergedDayYapeos = useMemo(() => {
    const map = new Map<string, YapeoRecord>();
    for (const item of dayRows ?? []) {
      map.set(item.id, item);
    }
    for (const rtItem of yapeos) {
      const itemDate = rtItem.fecha_lima || getLimaDateFromTimestamp(rtItem.fecha_hora);
      if (selectedDate === 'todos' || itemDate === selectedDate) {
        map.set(rtItem.id, rtItem);
      }
    }
    // Quitar los que se eliminaron del estado global si estamos viendo caché reciente
    const globalIds = new Set(yapeos.map((y) => y.id));
    if (selectedDate === todayStr && yapeos.length > 0 && dayRows) {
      for (const item of dayRows) {
        if (!globalIds.has(item.id) && yapeos.length < 500) {
          // Mantener coherencia si se borró en tiempo real
          map.delete(item.id);
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.fecha_hora).getTime() - new Date(a.fecha_hora).getTime()
    );
  }, [dayRows, yapeos, selectedDate, todayStr]);

  // Lista única de celulares receptores detectados
  const receptorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of mergedDayYapeos) {
      if (item.celular_receptor) set.add(item.celular_receptor);
    }
    return Array.from(set).sort();
  }, [mergedDayYapeos]);

  // Filtro final por buscador y celular receptor
  const filteredYapeos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedDayYapeos.filter((item) => {
      if (selectedReceptor !== 'todos' && item.celular_receptor !== selectedReceptor) {
        return false;
      }
      if (!q) return true;
      return (
        item.pagador.toLowerCase().includes(q) ||
        item.codigo_seguridad.toLowerCase().includes(q) ||
        item.celular_receptor.toLowerCase().includes(q) ||
        String(item.monto).includes(q)
      );
    });
  }, [mergedDayYapeos, searchQuery, selectedReceptor]);

  const totalMonto = useMemo(
    () => filteredYapeos.reduce((acc, item) => acc + Number(item.monto || 0), 0),
    [filteredYapeos]
  );

  const latestYapeo = filteredYapeos[0] || null;

  const handleDeleteYapeo = async (item: YapeoRecord) => {
    if (!isAdmin) return;
    if (
      !window.confirm(
        `¿Eliminar el registro de Yapeo de "${item.pagador}" por ${formatMontoSoles(item.monto)}?`
      )
    ) {
      return;
    }

    const { error } = await supabase.from('yapeos').delete().eq('id', item.id);
    if (!error) {
      setYapeos((prev) => prev.filter((y) => y.id !== item.id));
      setDayRows((prev) => (prev ? prev.filter((y) => y.id !== item.id) : prev));
    }
  };

  // Cargar dispositivos receptores (Admin)
  const loadDevices = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingDevices(true);
    try {
      const { data } = await supabase
        .from('yape_devices')
        .select('*')
        .order('created_at', { ascending: true });
      if (data) {
        setDevices(data as YapeDevice[]);
      }
    } finally {
      setLoadingDevices(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (showDevicesModal && isAdmin) {
      loadDevices();
    }
  }, [showDevicesModal, isAdmin, loadDevices]);

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // fallback ignorado
    }
  };

  const handleToggleDeviceActive = async (device: YapeDevice) => {
    if (!isAdmin) return;
    const { data, error } = await supabase
      .from('yape_devices')
      .update({ active: !device.active })
      .eq('id', device.id)
      .select('*')
      .single();
    if (!error && data) {
      setDevices((prev) => prev.map((d) => (d.id === device.id ? (data as YapeDevice) : d)));
    }
  };

  const handleCreateDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !newDeviceLabel.trim() || !newDevicePhone.trim()) return;
    setCreatingDevice(true);
    try {
      const { data, error } = await supabase
        .from('yape_devices')
        .insert({
          label: newDeviceLabel.trim(),
          celular_receptor: newDevicePhone.replace(/\D/g, '').slice(0, 15),
        })
        .select('*')
        .single();
      if (!error && data) {
        setDevices((prev) => [...prev, data as YapeDevice]);
        setNewDeviceLabel('');
      }
    } finally {
      setCreatingDevice(false);
    }
  };

  if (isDataLoading) {
    return <DashboardSkeleton />;
  }

  const selectedLabel =
    selectedDate === 'todos'
      ? 'Todos los días (últimos 500)'
      : selectedDate === todayStr
      ? `Hoy · ${formatLimaDate(todayStr)}`
      : selectedDate === yesterdayStr
      ? `Ayer · ${formatLimaDate(yesterdayStr)}`
      : formatLimaDate(selectedDate);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-serif-luxury text-2xl sm:text-3xl font-bold text-white tracking-wide flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#742284]/25 border border-[#a855f7]/40 flex items-center justify-center text-[#d8b4fe]">
                <Smartphone className="w-5 h-5" />
              </span>
              Yapeos Recibidos
            </h1>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                realtimeConnected
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-400'
                  : 'bg-amber-950/50 border-amber-500/40 text-amber-300'
              }`}
            >
              <Radio className={`w-3 h-3 ${realtimeConnected ? 'animate-pulse' : ''}`} />
              {realtimeConnected ? 'Tiempo Real Activo' : 'Reconectando...'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-400 mt-1">
            Monitoreo automático de notificaciones Yape Perú con código de seguridad y celular receptor.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141414] hover:bg-[#1E1E1E] border border-neutral-800 text-xs font-medium text-neutral-300 transition cursor-pointer"
            title={soundEnabled ? 'Silenciar alerta sonora' : 'Activar alerta sonora'}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#C8A45C]" />
            ) : (
              <VolumeX className="w-4 h-4 text-neutral-500" />
            )}
            <span className="hidden sm:inline">{soundEnabled ? 'Sonido ON' : 'Sonido OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => fetchYapeosForDate(selectedDate)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141414] hover:bg-[#1E1E1E] border border-neutral-800 text-xs font-medium text-neutral-200 transition cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-[#C8A45C] ${isLoadingDay ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowDevicesModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8A45C]/15 hover:bg-[#C8A45C]/25 border border-[#C8A45C]/40 text-xs font-semibold text-[#E6C875] transition cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              <span>Configurar APK / Receptores</span>
            </button>
          )}
        </div>
      </div>

      {/* KPIs del día filtrado */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#141414] border border-[#C8A45C]/25 p-4 sm:p-5">
          <p className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold">
            Total Recibido ({selectedDate === todayStr ? 'Hoy' : selectedDate === 'todos' ? 'Histórico' : selectedDate})
          </p>
          <p className="text-2xl sm:text-3xl font-bold text-[#E6C875] mt-1.5 font-mono-code">
            {formatMontoSoles(totalMonto)}
          </p>
          <p className="text-xs text-neutral-400 mt-1">{selectedLabel}</p>
        </div>

        <div className="rounded-2xl bg-[#141414] border border-neutral-800 p-4 sm:p-5">
          <p className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold">
            Cantidad de Yapeos
          </p>
          <p className="text-2xl sm:text-3xl font-bold text-white mt-1.5 font-mono-code">
            {filteredYapeos.length}
          </p>
          <p className="text-xs text-neutral-400 mt-1">
            {receptorOptions.length > 0
              ? `En ${receptorOptions.length} celular${receptorOptions.length > 1 ? 'es' : ''} receptor${receptorOptions.length > 1 ? 'es' : ''}`
              : 'Sin receptores activos en la fecha'}
          </p>
        </div>

        <div className="rounded-2xl bg-[#141414] border border-neutral-800 p-4 sm:p-5">
          <p className="text-[11px] uppercase tracking-widest text-neutral-400 font-semibold">
            Último Yapeo Detectado
          </p>
          {latestYapeo ? (
            <>
              <div className="flex items-baseline justify-between gap-2 mt-1.5">
                <p className="text-base sm:text-lg font-bold text-emerald-400 truncate">
                  {latestYapeo.pagador}
                </p>
                <span className="text-sm font-bold text-[#E6C875] font-mono-code shrink-0">
                  {formatMontoSoles(latestYapeo.monto)}
                </span>
              </div>
              <p className="text-xs text-neutral-400 mt-1 flex items-center gap-2">
                <span>Cód: <strong className="text-white font-mono-code">{latestYapeo.codigo_seguridad || '—'}</strong></span>
                <span>·</span>
                <span>{formatLimaDateTime(latestYapeo.fecha_hora).time}</span>
              </p>
            </>
          ) : (
            <p className="text-sm text-neutral-500 mt-2">Sin yapeos registrados en este filtro</p>
          )}
        </div>
      </div>

      {/* Barra de Filtros por Día y Búsqueda */}
      <div className="rounded-2xl bg-[#141414] border border-neutral-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Selector rápido por días */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() =>
                setSelectedDate((prev) => shiftIsoDate(prev === 'todos' ? todayStr : prev, -1))
              }
              className="p-2 rounded-xl bg-[#1B1B1B] hover:bg-[#252525] border border-neutral-800 text-neutral-300 transition cursor-pointer"
              title="Día anterior"
              aria-label="Día anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(todayStr)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                selectedDate === todayStr
                  ? 'bg-[#C8A45C] text-black border-[#C8A45C]'
                  : 'bg-[#1B1B1B] text-neutral-300 border-neutral-800 hover:border-[#C8A45C]/40'
              }`}
            >
              Hoy
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(yesterdayStr)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                selectedDate === yesterdayStr
                  ? 'bg-[#C8A45C] text-black border-[#C8A45C]'
                  : 'bg-[#1B1B1B] text-neutral-300 border-neutral-800 hover:border-[#C8A45C]/40'
              }`}
            >
              Ayer
            </button>

            <button
              type="button"
              onClick={() =>
                setSelectedDate((prev) => shiftIsoDate(prev === 'todos' ? todayStr : prev, 1))
              }
              className="p-2 rounded-xl bg-[#1B1B1B] hover:bg-[#252525] border border-neutral-800 text-neutral-300 transition cursor-pointer"
              title="Día siguiente"
              aria-label="Día siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="relative flex items-center">
              <Calendar className="w-3.5 h-3.5 text-[#C8A45C] absolute left-3 pointer-events-none" />
              <input
                type="date"
                value={selectedDate === 'todos' ? '' : selectedDate}
                onChange={(e) => setSelectedDate(e.target.value || todayStr)}
                aria-label="Filtrar por fecha"
                className="pl-8 pr-3 py-1.5 rounded-xl bg-[#1B1B1B] border border-neutral-800 text-xs text-white focus:outline-none focus:border-[#C8A45C]"
              />
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate('todos')}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                selectedDate === 'todos'
                  ? 'bg-[#C8A45C] text-black border-[#C8A45C]'
                  : 'bg-[#1B1B1B] text-neutral-300 border-neutral-800 hover:border-[#C8A45C]/40'
              }`}
            >
              Todos
            </button>
          </div>

          {/* Buscador + filtro por celular receptor */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {receptorOptions.length > 1 && (
              <select
                value={selectedReceptor}
                onChange={(e) => setSelectedReceptor(e.target.value)}
                aria-label="Filtrar por celular receptor"
                className="px-3 py-2 rounded-xl bg-[#1B1B1B] border border-neutral-800 text-xs text-neutral-200 focus:outline-none focus:border-[#C8A45C]"
              >
                <option value="todos">Todos los celulares</option>
                {receptorOptions.map((phone) => (
                  <option key={phone} value={phone}>
                    Receptor: {phone}
                  </option>
                ))}
              </select>
            )}

            <div className="relative flex-1 sm:w-72">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar pagador, código o celular..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#1B1B1B] border border-neutral-800 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#C8A45C]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Listado de Yapeos */}
      <div className="rounded-2xl bg-[#141414] border border-neutral-800 overflow-hidden shadow-xl">
        {filteredYapeos.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#1E1E1E] border border-neutral-800 flex items-center justify-center mx-auto text-neutral-500">
              <Smartphone className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-neutral-200">
              No hay yapeos registrados para {selectedLabel}
            </h3>
            <p className="text-xs text-neutral-500 max-w-md mx-auto">
              Cuando ingrese un pago a Yape en el celular con el aplicativo activado, aparecerá aquí automáticamente en tiempo real.
            </p>
          </div>
        ) : (
          <>
            {/* Tabla Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-800 bg-[#101010] text-[11px] uppercase tracking-wider text-neutral-400">
                    <th className="py-3.5 px-4 font-semibold">Fecha y Hora</th>
                    <th className="py-3.5 px-4 font-semibold">Quién Pagó</th>
                    <th className="py-3.5 px-4 font-semibold">Monto</th>
                    <th className="py-3.5 px-4 font-semibold">Cód. Seguridad</th>
                    <th className="py-3.5 px-4 font-semibold">Celular Receptor</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/70 text-sm">
                  {filteredYapeos.map((item) => {
                    const dt = formatLimaDateTime(item.fecha_hora);
                    const isNew = highlightedId === item.id;
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isNew
                            ? 'bg-emerald-950/35 hover:bg-emerald-950/45'
                            : 'hover:bg-[#1A1A1A]'
                        }`}
                      >
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <Clock className="w-3.5 h-3.5 text-[#C8A45C] shrink-0" />
                            <div>
                              <p className="text-xs font-semibold text-white">{dt.date}</p>
                              <p className="text-[11px] text-neutral-400 font-mono-code">{dt.time}</p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <User className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                            <span className="font-semibold text-white">{item.pagador}</span>
                            {isNew && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                NUEVO
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-mono-code font-bold text-emerald-400 text-base">
                            {formatMontoSoles(item.monto)}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#C8A45C]/15 border border-[#C8A45C]/35 text-[#E6C875] font-mono-code text-xs font-bold">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#C8A45C]" />
                            {item.codigo_seguridad || 'N/A'}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs text-neutral-300 font-mono-code">
                            <Phone className="w-3.5 h-3.5 text-neutral-500" />
                            {item.celular_receptor}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {item.mensaje_original && (
                              <button
                                type="button"
                                onClick={() => setSelectedRawItem(item)}
                                className="p-1.5 rounded-lg text-neutral-400 hover:text-[#E6C875] hover:bg-neutral-800 transition cursor-pointer"
                                title="Ver notificación original"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteYapeo(item)}
                                className="p-1.5 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-red-950/30 transition cursor-pointer"
                                title="Eliminar registro"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tarjetas Móvil */}
            <div className="md:hidden divide-y divide-neutral-800">
              {filteredYapeos.map((item) => {
                const dt = formatLimaDateTime(item.fecha_hora);
                const isNew = highlightedId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`p-4 space-y-2.5 ${isNew ? 'bg-emerald-950/30' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{item.pagador}</p>
                        <p className="text-[11px] text-neutral-400 font-mono-code mt-0.5">
                          {dt.date} · {dt.time}
                        </p>
                      </div>
                      <span className="font-mono-code font-bold text-emerald-400 text-base shrink-0">
                        {formatMontoSoles(item.monto)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#C8A45C]/15 border border-[#C8A45C]/35 text-[#E6C875] font-mono-code text-xs font-bold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Cód: {item.codigo_seguridad || 'N/A'}
                      </span>

                      <span className="inline-flex items-center gap-1 text-xs text-neutral-400 font-mono-code">
                        <Phone className="w-3 h-3" />
                        {item.celular_receptor}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal: Detalle de notificación original */}
      {selectedRawItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedRawItem(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#141414] border border-[#C8A45C]/40 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif-luxury text-lg font-bold text-white">
                Detalle del Yapeo
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRawItem(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <p className="text-neutral-400">
                Pagador: <strong className="text-white">{selectedRawItem.pagador}</strong>
              </p>
              <p className="text-neutral-400">
                Monto: <strong className="text-emerald-400">{formatMontoSoles(selectedRawItem.monto)}</strong>
              </p>
              <p className="text-neutral-400">
                Código de seguridad: <strong className="text-[#E6C875] font-mono-code">{selectedRawItem.codigo_seguridad || 'N/A'}</strong>
              </p>
              <p className="text-neutral-400">
                Celular receptor: <strong className="text-white font-mono-code">{selectedRawItem.celular_receptor}</strong>
              </p>
              <div className="p-3 rounded-xl bg-[#0D0D0D] border border-neutral-800 text-neutral-300 font-mono-code break-words">
                {selectedRawItem.mensaje_original}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Configuración APK y Receptores (Solo Admin) */}
      {showDevicesModal && isAdmin && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowDevicesModal(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#141414] border border-[#C8A45C]/40 p-5 sm:p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-neutral-800 pb-4">
              <div>
                <h3 className="font-serif-luxury text-lg font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-[#C8A45C]" />
                  Celulares Receptores (APK Yape Listener)
                </h3>
                <p className="text-xs text-neutral-400 mt-1">
                  Administra los teléfonos autorizados para enviar notificaciones de Yape al sistema web.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDevicesModal(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Endpoint URL */}
            <div className="p-3.5 rounded-xl bg-[#0E0E0E] border border-neutral-800 space-y-1.5">
              <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Endpoint de Ingesta en Tiempo Real
              </p>
              <div className="flex items-center justify-between gap-2">
                <code className="text-xs text-[#E6C875] font-mono-code break-all">
                  {ingestEndpointUrl}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopyText('endpoint', ingestEndpointUrl)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-white flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedId === 'endpoint' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Copiar</span>
                </button>
              </div>
            </div>

            {/* Lista de dispositivos */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Dispositivos Registrados
              </h4>
              {loadingDevices ? (
                <p className="text-xs text-neutral-400">Cargando dispositivos...</p>
              ) : devices.length === 0 ? (
                <p className="text-xs text-neutral-500">No hay dispositivos registrados.</p>
              ) : (
                devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="p-3.5 rounded-xl bg-[#1A1A1A] border border-neutral-800 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <p className="text-sm font-bold text-white">{dev.label}</p>
                        <p className="text-xs text-neutral-400 font-mono-code">
                          Celular receptor: {dev.celular_receptor}
                          {dev.last_seen_at
                            ? ` · Última actividad: ${formatLimaDateTime(dev.last_seen_at).date} ${formatLimaDateTime(dev.last_seen_at).time}`
                            : ' · Sin actividad aún'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleDeviceActive(dev)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                          dev.active
                            ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-400 hover:bg-emerald-950/80'
                            : 'bg-red-950/40 border-red-500/40 text-red-400 hover:bg-red-950/70'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{dev.active ? 'Activo' : 'Desactivado'}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0D0D0D] border border-neutral-800">
                      <code className="text-[11px] text-neutral-300 font-mono-code truncate">
                        {dev.api_key}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyText(dev.id, dev.api_key)}
                        className="px-2.5 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-[11px] text-white flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedId === dev.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copiar Clave</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Agregar nuevo dispositivo */}
            <form onSubmit={handleCreateDevice} className="pt-2 border-t border-neutral-800 space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                Registrar Otro Celular Receptor
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newDeviceLabel}
                  onChange={(e) => setNewDeviceLabel(e.target.value)}
                  placeholder="Ej. Celular Recepción Turno Tarde"
                  className="px-3 py-2 rounded-xl bg-[#0D0D0D] border border-neutral-800 text-xs text-white focus:outline-none focus:border-[#C8A45C]"
                  required
                />
                <input
                  type="text"
                  value={newDevicePhone}
                  onChange={(e) => setNewDevicePhone(e.target.value)}
                  placeholder="Celular receptor (9 dígitos)"
                  className="px-3 py-2 rounded-xl bg-[#0D0D0D] border border-neutral-800 text-xs text-white font-mono-code focus:outline-none focus:border-[#C8A45C]"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={creatingDevice}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C8A45C] hover:bg-[#DFCA8D] text-black text-xs font-bold transition cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-4 h-4" />
                <span>{creatingDevice ? 'Creando...' : 'Generar Clave para Nuevo Celular'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
