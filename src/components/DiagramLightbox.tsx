import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react';

interface DiagramLightboxProps {
  svg: string;
  onClose: () => void;
}

const MIN_SCALE = 0.1;
const MAX_SCALE = 8;

const clampScale = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));

interface ViewState {
  scale: number;
  x: number;
  y: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
  downTarget: EventTarget | null;
}

const controlButtonClass =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-subtle)] hover:text-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]';

export const DiagramLightbox: React.FC<DiagramLightboxProps> = ({ svg, onClose }) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // Stable identity so zoom/pan re-renders don't re-apply innerHTML and wipe
  // the inline SVG dimensions measured in the layout effect below.
  const svgPayload = useMemo(() => ({ __html: svg }), [svg]);
  const naturalSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [view, setView] = useState<ViewState>({ scale: 1, x: 0, y: 0 });

  const fitToView = useCallback(() => {
    const viewport = viewportRef.current;
    const { width, height } = naturalSizeRef.current;
    if (!viewport || !width || !height) return;

    const availableWidth = Math.max(viewport.clientWidth - 64, 100);
    const availableHeight = Math.max(viewport.clientHeight - 64, 100);
    const nextScale = clampScale(Math.min(availableWidth / width, availableHeight / height));

    setView({
      scale: nextScale,
      x: (viewport.clientWidth - width * nextScale) / 2,
      y: (viewport.clientHeight - height * nextScale) / 2,
    });
  }, []);

  const zoomAt = useCallback((mx: number, my: number, factor: number) => {
    setView(current => {
      const nextScale = clampScale(current.scale * factor);
      if (nextScale === current.scale) return current;
      const ratio = nextScale / current.scale;
      return {
        scale: nextScale,
        x: mx - (mx - current.x) * ratio,
        y: my - (my - current.y) * ratio,
      };
    });
  }, []);

  const zoomFromCenter = useCallback(
    (factor: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, factor);
    },
    [zoomAt]
  );

  const showActualSize = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1 / view.scale);
  }, [view.scale, zoomAt]);

  // Measure the rendered SVG and fit it into the viewport before first paint.
  useLayoutEffect(() => {
    const svgEl = contentRef.current?.querySelector('svg');
    if (!svgEl) return;

    const viewBox = svgEl.viewBox?.baseVal;
    let width = viewBox?.width ?? 0;
    let height = viewBox?.height ?? 0;

    if (!width || !height) {
      try {
        const box = svgEl.getBBox();
        width = box.width;
        height = box.height;
      } catch {
        width = svgEl.clientWidth;
        height = svgEl.clientHeight;
      }
    }
    if (!width || !height) return;

    naturalSizeRef.current = { width, height };
    svgEl.style.width = `${width}px`;
    svgEl.style.height = `${height}px`;
    svgEl.style.maxWidth = 'none';
    svgEl.style.display = 'block';

    fitToView();
  }, [svg, fitToView]);

  // Focus, scroll lock, and keyboard shortcuts.
  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomFromCenter(1.25);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomFromCenter(1 / 1.25);
      } else if (event.key === '0') {
        event.preventDefault();
        fitToView();
      } else if (event.key === '1') {
        event.preventDefault();
        showActualSize();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitToView, onClose, showActualSize, zoomFromCenter]);

  // Non-passive wheel listener so the page never scrolls while zooming.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0018);
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, factor);
    };

    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.x,
      originY: view.y,
      moved: false,
      downTarget: event.target,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;

    setView(current => ({ ...current, x: drag.originX + dx, y: drag.originY + dy }));
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }

    // A click (not a drag) on the empty canvas closes the viewer.
    if (!drag.moved) {
      const content = contentRef.current;
      const clickedDiagram = content && drag.downTarget instanceof Node && content.contains(drag.downTarget);
      if (!clickedDiagram) onClose();
    }
  };

  const cancelDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();

    if (Math.abs(view.scale - 1) > 0.001) {
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, 1 / view.scale);
    } else {
      fitToView();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Enhanced diagram viewer"
    >
      <div
        className="mermaid-lightbox-backdrop absolute inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="pointer-events-none relative z-10 flex items-center justify-center px-4 pt-3">
        <div className="mermaid-lightbox-panel pointer-events-auto flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)]/95 p-1.5 shadow-2xl shadow-black/40 backdrop-blur-md">
          <button
            type="button"
            className={controlButtonClass}
            onClick={() => zoomFromCenter(1 / 1.25)}
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="min-w-[3.5rem] select-none text-center font-mono text-[11px] font-medium text-[var(--text-secondary)]">
            {Math.round(view.scale * 100)}%
          </span>
          <button
            type="button"
            className={controlButtonClass}
            onClick={() => zoomFromCenter(1.25)}
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={controlButtonClass}
            onClick={fitToView}
            title="Fit to screen (0)"
            aria-label="Fit to screen"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={controlButtonClass}
            onClick={showActualSize}
            title="Actual size (1)"
            aria-label="Actual size"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-[var(--border)]" aria-hidden="true" />
          <button
            ref={closeButtonRef}
            type="button"
            className={controlButtonClass}
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close diagram viewer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="relative z-[1] flex-1 cursor-grab touch-none select-none overflow-hidden outline-none active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={cancelDrag}
        onDoubleClick={handleDoubleClick}
      >
        <div
          ref={contentRef}
          className="mermaid-wrapper mermaid-lightbox-canvas absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
          dangerouslySetInnerHTML={svgPayload}
        />
      </div>

      <div className="pointer-events-none relative z-10 flex justify-center px-4 pb-4 pt-2">
        <p className="rounded-full border border-[var(--border)] bg-[var(--bg-secondary)]/90 px-3.5 py-1.5 text-[11px] text-[var(--text-muted)] shadow-lg backdrop-blur-md">
          Scroll to zoom · Drag to pan · Double-click for 100% · Esc to close
        </p>
      </div>
    </div>
  );
};