import React, { useEffect, useCallback, useState, useRef, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { X, ExternalLink, Tag, ChevronLeft, ChevronRight } from 'lucide-react';

const SWIPE_THRESHOLD_PX = 50;

function extractCodePrefix(code?: string): string | null {
  if (!code) return null;
  const cleaned = code.replace(/^c[óo]digo\s*:\s*/i, '').trim().toUpperCase();
  const prefix = cleaned.split('-')[0]?.trim();
  return prefix && /^[A-Z0-9]+$/.test(prefix) ? prefix : null;
}

export const ImageLightboxModal: React.FC = () => {
  const { lightboxImage, closeLightbox } = useApp();

  const items = useMemo(() => {
    if (!lightboxImage) return [];
    if (lightboxImage.items && lightboxImage.items.length > 0) {
      return lightboxImage.items;
    }
    return [lightboxImage];
  }, [lightboxImage]);

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [dragOffsetX, setDragOffsetX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchLastXRef = useRef<number | null>(null);
  const touchLastYRef = useRef<number | null>(null);

  // Sincronizar el índice inicial al abrir una nueva imagen/galería
  useEffect(() => {
    if (!lightboxImage) return;
    const total = lightboxImage.items?.length ?? 1;
    const rawIdx = lightboxImage.initialIndex ?? 0;
    const safeIdx = Math.max(0, Math.min(rawIdx, total - 1));
    setCurrentIndex(safeIdx);
    setDragOffsetX(0);
    setIsDragging(false);
  }, [lightboxImage]);

  const hasGallery = items.length > 1;
  const canGoPrev = hasGallery && currentIndex > 0;
  const canGoNext = hasGallery && currentIndex < items.length - 1;

  const goPrev = useCallback(() => {
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : prev));
  }, []);

  const goNext = useCallback(() => {
    setCurrentIndex((prev) => (prev < items.length - 1 ? prev + 1 : prev));
  }, [items.length]);

  // Navegación por teclado (ArrowLeft, ArrowRight, Escape)
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    },
    [closeLightbox, goPrev, goNext]
  );

  useEffect(() => {
    if (!lightboxImage) return;

    window.addEventListener('keydown', handleKeyDown);
    // Bloquear scroll de fondo mientras el lightbox está abierto
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [lightboxImage, handleKeyDown]);

  // Gestos táctiles (Swipe izquierda = siguiente, Swipe derecha = anterior)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasGallery || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
    touchLastXRef.current = touch.clientX;
    touchLastYRef.current = touch.clientY;
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasGallery || touchStartXRef.current === null || touchStartYRef.current === null || e.touches.length !== 1) {
      return;
    }
    const touch = e.touches[0];
    touchLastXRef.current = touch.clientX;
    touchLastYRef.current = touch.clientY;

    const dx = touch.clientX - touchStartXRef.current;
    const dy = touch.clientY - touchStartYRef.current;

    if (Math.abs(dx) > Math.abs(dy)) {
      // Aplicar resistencia suave en los extremos
      const atBoundary = (dx > 0 && !canGoPrev) || (dx < 0 && !canGoNext);
      const clamped = Math.max(-140, Math.min(140, atBoundary ? dx * 0.25 : dx * 0.65));
      setDragOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    if (!hasGallery || touchStartXRef.current === null || touchStartYRef.current === null) {
      setDragOffsetX(0);
      setIsDragging(false);
      return;
    }

    const endX = touchLastXRef.current ?? touchStartXRef.current;
    const endY = touchLastYRef.current ?? touchStartYRef.current;
    const dx = endX - touchStartXRef.current;
    const dy = endY - touchStartYRef.current;

    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0 && canGoNext) {
        goNext();
      } else if (dx > 0 && canGoPrev) {
        goPrev();
      }
    }

    touchStartXRef.current = null;
    touchStartYRef.current = null;
    touchLastXRef.current = null;
    touchLastYRef.current = null;
    setDragOffsetX(0);
    setIsDragging(false);
  };

  if (!lightboxImage) return null;

  const activeItem = items[currentIndex] || lightboxImage;
  const activePrefix = extractCodePrefix(activeItem.code);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeItem.title}
      onClick={closeLightbox}
      className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 lg:p-8 bg-black/90 backdrop-blur-md animate-in fade-in duration-200"
    >
      {/* Contenedor Principal del Lightbox con estética luxury */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-5xl w-full max-h-[92vh] bg-[#111111] border border-[#C8A45C]/40 rounded-2xl overflow-hidden shadow-[0_0_60px_rgba(0,0,0,0.95),0_0_35px_rgba(200,164,92,0.18)] flex flex-col animate-in zoom-in-95 duration-200"
      >
        {/* Línea dorada superior decorativa */}
        <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#E6C875] to-transparent shrink-0" />

        {/* Cabecera del Lightbox */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-neutral-800/80 bg-[#161616] shrink-0 gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {activeItem.code && (
                <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-[#C8A45C] to-[#A27F38] text-black font-extrabold text-[11px] tracking-wider shadow flex items-center gap-1 border border-[#FFE7A8]">
                  <Tag className="w-3 h-3 stroke-[2.5]" />
                  <span>{activeItem.code}</span>
                </span>
              )}
              {activeItem.category && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-neutral-800/90 text-neutral-300 border border-neutral-700/80">
                  {activeItem.category}
                </span>
              )}
              {activeItem.price && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#C8A45C]/15 text-[#E6C875] border border-[#C8A45C]/35">
                  {activeItem.price}
                </span>
              )}
              {hasGallery && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-black/60 text-neutral-300 border border-[#C8A45C]/30">
                  {activePrefix ? `Bloque ${activePrefix} • ` : ''}
                  {currentIndex + 1} / {items.length}
                </span>
              )}
            </div>

            <h2 className="font-serif-luxury font-bold text-base sm:text-xl text-white tracking-wide truncate">
              {activeItem.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Abrir imagen original en nueva pestaña */}
            <a
              href={activeItem.url}
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir imagen original en alta resolución"
              className="p-2 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-[#E6C875] hover:border-[#C8A45C]/40 transition shadow cursor-pointer hidden sm:flex items-center justify-center"
            >
              <ExternalLink className="w-4 h-4" />
            </a>

            {/* Botón de Cierre Dorado (X) */}
            <button
              type="button"
              id="btn-close-lightbox"
              onClick={closeLightbox}
              title="Cerrar visualizador (Esc)"
              className="w-9 h-9 rounded-xl bg-neutral-900/90 border border-[#C8A45C]/40 text-[#E6C875] hover:text-black hover:bg-[#C8A45C] hover:border-[#C8A45C] transition-all flex items-center justify-center shadow-lg cursor-pointer"
            >
              <X className="w-5 h-5 stroke-[2.2]" />
            </button>
          </div>
        </div>

        {/* Área Central: Fotografía en Alta Resolución con Swipe y Controles */}
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className="relative flex-1 min-h-[260px] sm:min-h-[400px] bg-[#0A0A0A] flex items-center justify-center p-3 sm:p-5 overflow-hidden touch-pan-y select-none"
        >
          {/* Fondo sutil radial dorado */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(200,164,92,0.06)_0%,transparent_70%)] pointer-events-none" />

          {/* Flecha Izquierda (Anterior) */}
          {hasGallery && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              disabled={!canGoPrev}
              aria-label="Prenda anterior"
              title="Anterior (←)"
              className={`absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border backdrop-blur-md transition-all shadow-xl ${
                canGoPrev
                  ? 'bg-black/75 border-[#C8A45C]/60 text-[#E6C875] hover:bg-[#C8A45C] hover:text-black hover:scale-105 active:scale-95 cursor-pointer'
                  : 'bg-black/35 border-neutral-800 text-neutral-600 opacity-40 cursor-not-allowed'
              }`}
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.4]" />
            </button>
          )}

          <img
            key={`${activeItem.code || ''}-${currentIndex}-${activeItem.url}`}
            src={activeItem.url}
            alt={activeItem.title}
            draggable={false}
            style={{
              transform: `translateX(${dragOffsetX}px)`,
              transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease',
            }}
            className="max-h-[64vh] sm:max-h-[72vh] w-auto max-w-full object-contain rounded-xl shadow-2xl border border-neutral-800/80 select-none animate-fadeIn"
            loading="eager"
            onError={(e) => {
              (e.target as HTMLImageElement).src =
                'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1200&q=85';
            }}
          />

          {/* Flecha Derecha (Siguiente) */}
          {hasGallery && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              disabled={!canGoNext}
              aria-label="Siguiente prenda"
              title="Siguiente (→)"
              className={`absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border backdrop-blur-md transition-all shadow-xl ${
                canGoNext
                  ? 'bg-black/75 border-[#C8A45C]/60 text-[#E6C875] hover:bg-[#C8A45C] hover:text-black hover:scale-105 active:scale-95 cursor-pointer'
                  : 'bg-black/35 border-neutral-800 text-neutral-600 opacity-40 cursor-not-allowed'
              }`}
            >
              <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.4]" />
            </button>
          )}
        </div>

        {/* Pie del Lightbox: Detalles adicionales o descripción */}
        {(activeItem.description || activeItem.metadata || hasGallery) && (
          <div className="px-5 py-3 border-t border-neutral-800/80 bg-[#141414] shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            {activeItem.description ? (
              <p className="text-neutral-300 text-[11px] sm:text-xs leading-relaxed max-w-3xl line-clamp-2 sm:line-clamp-none">
                {activeItem.description}
              </p>
            ) : (
              <span className="text-[11px] text-neutral-500">
                Desliza o usa las flechas para continuar explorando el catálogo.
              </span>
            )}
            {activeItem.metadata && (
              <div className="sm:ml-auto shrink-0 flex items-center gap-1.5 text-neutral-400 text-[11px] font-mono">
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#C8A45C]" />
                <span>{activeItem.metadata}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
