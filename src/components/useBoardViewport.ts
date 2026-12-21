import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { boardView, type Point } from './boardViewport';

function pinch(points: Map<number, Point>) {
  const [a, b] = points.values();
  return {
    anchor: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(a.x - b.x, a.y - b.y),
  };
}

export function useBoardViewport() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef(boardView({ width: 0, height: 0 }));
  const [zoomScale, setZoomScale] = useState(1);
  const pointers = useRef(new Map<number, Point>());
  const didDrag = useRef(false);
  const pinchStart = useRef<(ReturnType<typeof pinch> & { view: typeof view.current }) | null>(null);

  // Apply geometry in the same frame as ResizeObserver and pointer events.
  // Only the percentage readout needs a React update during navigation.
  const show = useCallback((next: typeof view.current) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height, x, y } = next.board;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (view.current.zoom !== next.zoom) setZoomScale(next.zoom);
    view.current = next;
  }, []);

  useLayoutEffect(() => {
    const vp = viewportRef.current!;
    const resize = () => {
      const { width, height } = vp.getBoundingClientRect();
      const size = view.current.viewport;
      if (!width || !height || (size.width === width && size.height === height)) return;
      if (pointers.current.size) {
        pointers.current.clear();
        pinchStart.current = null;
        didDrag.current = true;
      }
      show(boardView({ width, height }, view.current));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(vp);
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 0.5) return;
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const step = (e.ctrlKey || e.metaKey ? 0.14 : 0.12) * Math.sign(e.deltaY);
      const prev = view.current;
      show(boardView(prev.viewport, prev, prev.zoom - step, at, at));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      vp.removeEventListener('wheel', onWheel);
    };
  }, [show]);

  const changeZoom = (step: number) => {
    const prev = view.current;
    show(boardView(prev.viewport, prev, Math.round((prev.zoom + step) * 100) / 100));
  };
  const resetZoom = () => show(boardView(view.current.viewport));

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button > 1) return;
    const active = pointers.current;
    didDrag.current = active.size > 0 || e.altKey || e.button === 1;
    if (e.button === 1) e.preventDefault();
    if (active.size >= 2) return;
    active.set(e.pointerId, point(e));
    if (active.size === 2) pinchStart.current = { ...pinch(active), view: view.current };
    // Capture on the original target so an ordinary tap still clicks the canvas.
    try {
      (e.target as Element).setPointerCapture(e.pointerId);
    } catch (error) {
      // The pointer may already have been cancelled when the device folded.
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const active = pointers.current;
    const last = active.get(e.pointerId);
    if (!last) return;
    const next = point(e);
    if (!didDrag.current && Math.hypot(next.x - last.x, next.y - last.y) < 5) return;
    didDrag.current = true;
    active.set(e.pointerId, next);
    const start = pinchStart.current;
    if (start) {
      // Always measure from initial contact. Intermediate clamping as fingers
      // move one at a time would otherwise nudge the center on every pinch.
      const now = pinch(active);
      const zoom = start.view.zoom * (now.distance / Math.max(1, start.distance));
      show(boardView(start.view.viewport, start.view, zoom, start.anchor, now.anchor));
    } else {
      const prev = view.current;
      show(boardView(prev.viewport, prev, prev.zoom, last, next));
    }
  };

  const endPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    pinchStart.current = null;
    if (e.type !== 'pointerup') didDrag.current = true;
  };

  return {
    viewportRef,
    canvasRef,
    didDrag,
    changeZoom,
    resetZoom,
    zoomScale,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp: endPointer,
      onPointerCancel: endPointer, onLostPointerCapture: endPointer,
    },
  };
}
