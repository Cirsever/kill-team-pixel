import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { platformViewport } from '../platform';
import {
  boardView,
  boardViewFocusedAtInches,
  type Point,
  type Size,
} from './boardViewport';

const FOCUS_ANIM_DURATION_MS = 220;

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
  const [viewportSize, setViewportSize] = useState<Size>({ width: 0, height: 0 });
  const pointers = useRef(new Map<number, Point>());
  const didDrag = useRef(false);
  const pinchStart = useRef<(ReturnType<typeof pinch> & { view: typeof view.current }) | null>(null);
  const focusAnimRafRef = useRef<number | null>(null);

  const cancelFocusAnim = useCallback(() => {
    if (focusAnimRafRef.current !== null) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(focusAnimRafRef.current);
      }
      focusAnimRafRef.current = null;
    }
  }, []);

  // Apply geometry in the same frame as resize observer and pointer events.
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

  const getViewportSize = useCallback((): Size => {
    const cur = view.current.viewport;
    if (cur.width > 0 && cur.height > 0) {
      return { width: cur.width, height: cur.height };
    }
    const vp = viewportRef.current;
    if (vp) {
      const rect = vp.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return { width: rect.width, height: rect.height };
      }
    }
    return { width: 0, height: 0 };
  }, []);

  const focusBoardInches = useCallback(
    (inchX: number, inchY: number, targetZoom: number, animate = true) => {
      cancelFocusAnim();
      const vp = getViewportSize();
      if (!(vp.width > 0 && vp.height > 0)) return;

      const from = view.current;
      const target = boardViewFocusedAtInches(vp, inchX, inchY, targetZoom);

      if (
        !animate ||
        typeof globalThis.requestAnimationFrame !== 'function' ||
        from.viewport.width <= 0 ||
        from.viewport.height <= 0 ||
        from.board.width <= 0 ||
        from.board.height <= 0 ||
        (Math.abs(from.zoom - target.zoom) < 0.004 &&
          Math.hypot(from.board.x - target.board.x, from.board.y - target.board.y) < 1)
      ) {
        show(target);
        return;
      }

      const fromU = (vp.width / 2 - from.board.x) / Math.max(1, from.board.width);
      const fromV = (vp.height / 2 - from.board.y) / Math.max(1, from.board.height);
      const toU = (vp.width / 2 - target.board.x) / Math.max(1, target.board.width);
      const toV = (vp.height / 2 - target.board.y) / Math.max(1, target.board.height);
      const fromZoom = from.zoom;
      const toZoom = target.zoom;
      let startMs: number | null = null;

      const step = (now: number) => {
        if (focusAnimRafRef.current === null) return;
        if (startMs === null) startMs = now;
        const rawT = Math.max(0, Math.min(1, (now - startMs) / FOCUS_ANIM_DURATION_MS));
        const ease = 1 - Math.pow(1 - rawT, 3);
        const curVp = view.current.viewport.width > 0 ? view.current.viewport : vp;

        if (rawT >= 1) {
          focusAnimRafRef.current = null;
          show(boardViewFocusedAtInches(curVp, inchX, inchY, targetZoom));
          return;
        }

        const curZoom = fromZoom + (toZoom - fromZoom) * ease;
        const curU = fromU + (toU - fromU) * ease;
        const curV = fromV + (toV - fromV) * ease;
        show(boardViewFocusedAtInches(curVp, curU * 22, curV * 30, curZoom));
        focusAnimRafRef.current = globalThis.requestAnimationFrame(step);
      };

      focusAnimRafRef.current = globalThis.requestAnimationFrame(step);
    },
    [cancelFocusAnim, getViewportSize, show]
  );

  useLayoutEffect(() => {
    const vp = viewportRef.current!;
    const resize = () => {
      const { width, height } = vp.getBoundingClientRect();
      const size = view.current.viewport;
      if (!width || !height || (size.width === width && size.height === height)) return;
      cancelFocusAnim();
      if (pointers.current.size) {
        pointers.current.clear();
        pinchStart.current = null;
        didDrag.current = true;
      }
      show(boardView({ width, height }, view.current));
      setViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
    };
    resize();
    const unobserveResize = platformViewport.observeResize(vp, resize);
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 0.5) return;
      e.preventDefault();
      cancelFocusAnim();
      const rect = vp.getBoundingClientRect();
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const step = (e.ctrlKey || e.metaKey ? 0.14 : 0.12) * Math.sign(e.deltaY);
      const prev = view.current;
      show(boardView(prev.viewport, prev, prev.zoom - step, at, at));
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelFocusAnim();
      unobserveResize();
      vp.removeEventListener('wheel', onWheel);
    };
  }, [cancelFocusAnim, show]);

  const changeZoom = (step: number) => {
    cancelFocusAnim();
    const prev = view.current;
    show(boardView(prev.viewport, prev, Math.round((prev.zoom + step) * 100) / 100));
  };
  const resetZoom = useCallback(() => {
    cancelFocusAnim();
    show(boardView(view.current.viewport));
  }, [cancelFocusAnim, show]);

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button > 1) return;
    cancelFocusAnim();
    const active = pointers.current;
    didDrag.current = active.size > 0 || e.altKey || e.button === 1;
    if (e.button === 1) e.preventDefault();
    if (active.size >= 2) return;
    active.set(e.pointerId, point(e));
    if (active.size === 2) pinchStart.current = { ...pinch(active), view: view.current };
    // Capture on the original target so an ordinary tap still clicks the canvas.
    platformViewport.trySetPointerCapture(e.target, e.pointerId);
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

  const clearDragFlag = useCallback(() => {
    didDrag.current = false;
  }, []);

  return {
    viewportRef,
    canvasRef,
    didDrag,
    clearDragFlag,
    changeZoom,
    resetZoom,
    zoomScale,
    viewportSize,
    getViewportSize,
    focusBoardInches,
    handlers: {
      onPointerDown, onPointerMove, onPointerUp: endPointer,
      onPointerCancel: endPointer, onLostPointerCapture: endPointer,
    },
  };
}
