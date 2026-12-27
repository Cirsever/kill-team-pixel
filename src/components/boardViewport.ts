export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type BoardView = {
  viewport: Size;
  zoom: number;
  board: Size & Point;
};

export const MIN_ZOOM = 0.7;
export const MAX_ZOOM = 4;

function center(size: Size): Point {
  return { x: size.width / 2, y: size.height / 2 };
}

// Letterbox an axis that fits. Otherwise never expose space past either edge.
function place(offset: number, available: number, extent: number) {
  const gap = available - extent;
  return gap >= 0 ? gap / 2 : Math.max(gap, Math.min(0, offset));
}

// Compute the minimum zoom needed to fill both axes of the viewport with zero letterbox bars.
export function computeMobileCoverZoom(viewport: {
  width: number;
  height: number;
}): number {
  if (!(viewport.width > 0 && viewport.height > 0)) {
    return 1;
  }
  const fitUnit = Math.min(viewport.width / 22, viewport.height / 30);
  const coverUnit = Math.max(viewport.width / 22, viewport.height / 30);
  return Math.max(1, coverUnit / Math.max(0.001, fitUnit));
}

// Center a world inch coordinate (0..22 x 0..30) in the viewport, clamped to board edges.
export function boardViewFocusedAtInches(
  viewport: Size,
  inchX: number,
  inchY: number,
  requestedZoom: number
): BoardView {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, requestedZoom));
  const unit = Math.min(viewport.width / 22, viewport.height / 30) * zoom;
  const width = unit * 22;
  const height = unit * 30;
  const u = Math.max(0, Math.min(1, inchX / 22));
  const v = Math.max(0, Math.min(1, inchY / 30));
  const x = place(viewport.width / 2 - u * width, viewport.width, width);
  const y = place(viewport.height / 2 - v * height, viewport.height, height);
  return { viewport, zoom, board: { x, y, width, height } };
}

// The anchor is expressed in viewport CSS pixels. Keep the same point on the
// map under it when pinching, scrolling, or resizing the viewport on a fold.
export function boardView(
  viewport: Size,
  previous?: BoardView,
  requestedZoom = previous?.zoom ?? 1,
  from = center(previous?.viewport ?? viewport),
  to = center(viewport)
): BoardView {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, requestedZoom));
  const unit = Math.min(viewport.width / 22, viewport.height / 30) * zoom;
  const width = unit * 22;
  const height = unit * 30;
  const old = previous?.board;
  const u = old?.width ? (from.x - old.x) / old.width : 0.5;
  const v = old?.height ? (from.y - old.y) / old.height : 0.5;
  const x = place(to.x - u * width, viewport.width, width);
  const y = place(to.y - v * height, viewport.height, height);
  return { viewport, zoom, board: { x, y, width, height } };
}
