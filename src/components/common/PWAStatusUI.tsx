import React from 'react';
import { usePWA } from '../../context/PWAContext';
import { RefreshCw, WifiOff, Share, PlusSquare, X, Smartphone } from 'lucide-react';

export const PWAStatusUI: React.FC = () => {
  const { isOnline, hasUpdate, applyUpdate, showIOSGuide, setShowIOSGuide } = usePWA();

  return (
    <>
      {/* Indicador discreto cuando no hay conexión */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-[90] flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#141414]/95 border border-amber-500/40 text-amber-300 text-xs font-medium shadow-2xl backdrop-blur-md"
        >
          <WifiOff className="w-4 h-4 shrink-0 text-amber-400" />
          <span>Sin conexión · Mostrando vista en caché</span>
        </div>
      )}

      {/* Aviso de actualización disponible del Service Worker */}
      {hasUpdate && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[90] flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#141414]/95 border border-[#C8A45C]/50 text-neutral-100 text-xs shadow-2xl backdrop-blur-md"
        >
          <div>
            <p className="font-semibold text-[#E6C875]">Nueva actualización lista</p>
            <p className="text-[11px] text-neutral-400">Recarga para aplicar las mejoras.</p>
          </div>
          <button
            type="button"
            onClick={applyUpdate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C8A45C] hover:bg-[#DFCA8D] text-black font-bold transition cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        </div>
      )}

      {/* Guía de instalación manual para iOS Safari */}
      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#141414] border border-[#C8A45C]/40 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#C8A45C]/15 border border-[#C8A45C]/40 flex items-center justify-center text-[#C8A45C] shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-serif-luxury text-base font-bold text-white">
                    Instalar Acicalados en iOS
                  </h3>
                  <p className="text-xs text-neutral-400">
                    Agrega la app a tu pantalla de inicio en 2 pasos
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
                aria-label="Cerrar guía de instalación"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-2.5 text-xs text-neutral-200">
              <li className="flex items-center gap-3 p-3 rounded-xl bg-[#1B1B1B] border border-neutral-800">
                <Share className="w-4 h-4 text-[#C8A45C] shrink-0" />
                <span>
                  1. Toca el botón <strong className="text-white">Compartir</strong> en la barra inferior de Safari.
                </span>
              </li>
              <li className="flex items-center gap-3 p-3 rounded-xl bg-[#1B1B1B] border border-neutral-800">
                <PlusSquare className="w-4 h-4 text-[#C8A45C] shrink-0" />
                <span>
                  2. Selecciona <strong className="text-white">Agregar a pantalla de inicio</strong> y confirma.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#C8A45C] hover:bg-[#DFCA8D] text-black text-xs font-bold transition cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
