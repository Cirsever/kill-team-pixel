import { describe, expect, it } from 'vitest';
import { boardView, MAX_ZOOM, MIN_ZOOM } from '../components/boardViewport';

const inner = { width: 479, height: 635 };
const outer = { width: 402, height: 580 };

describe('battlefield viewport', () => {
  it.each([inner, outer, { width: 725, height: 104 }])(
    'fits both axes and keeps the full board centered at $width × $height',
    (viewport) => {
      const initial = boardView(viewport);
      expect(initial.board.width / initial.board.height).toBeCloseTo(22 / 30);
      expect(initial.board.width).toBeLessThanOrEqual(viewport.width);
      expect(initial.board.height).toBeLessThanOrEqual(viewport.height);
      let view = initial;
      for (const zoom of [1.2, 1.4, MAX_ZOOM, 0.8, 1]) {
        view = boardView(viewport, view, zoom);
        expect(view.board.x + view.board.width / 2).toBeCloseTo(viewport.width / 2);
        expect(view.board.y + view.board.height / 2).toBeCloseTo(viewport.height / 2);
      }
      expect(view.board).toEqual(initial.board);
    }
  );

  it('anchors a pinch at its midpoint, including crossing the letterbox edge', () => {
    const viewport = { width: 824, height: 790 };
    const start = boardView(viewport);
    const from = { x: 412, y: 395 };
    const to = { x: 419, y: 388 };
    const { board } = boardView(viewport, start, 1.5, from, to);
    expect(board.x + board.width / 2).toBeCloseTo(to.x);
    expect(board.y + board.height / 2).toBeCloseTo(to.y);
  });

  it('preserves the panned point when zooming and folding, then resets to the full map', () => {
    const zoom = boardView(inner, undefined, 2);
    const pan = boardView(inner, zoom, 2, { x: 100, y: 150 }, { x: 50, y: 90 });
    const folded = boardView(outer, pan);
    const further = boardView(outer, folded, 2.2);
    for (const { viewport, board } of [pan, folded, further]) {
      expect((viewport.width / 2 - board.x) / board.width).toBeCloseTo(0.5 + 50 / zoom.board.width);
      expect((viewport.height / 2 - board.y) / board.height).toBeCloseTo(0.5 + 60 / zoom.board.height);
    }
    expect(boardView(outer, further, 1).board).toEqual(boardView(outer).board);
  });

  it('clamps zoom and pan without exposing empty space past an edge', () => {
    const start = boardView(inner);
    const from = { x: 0, y: 0 };
    const to = { x: 5000, y: -5000 };
    const { board, zoom } = boardView(inner, start, 100, from, to);
    expect(zoom).toBe(MAX_ZOOM);
    expect(board.x).toBe(0);
    expect(board.y + board.height).toBeCloseTo(inner.height);
    expect(boardView(inner, start, -1).zoom).toBe(MIN_ZOOM);
  });
});
