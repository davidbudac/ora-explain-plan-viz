// The stage of the Cinema view: the plan tree on a canvas, with a camera that
// follows the current beat. Dragging or zooming hands the camera to the user
// until "Follow" is switched back on.

import { useEffect, useMemo, useRef } from 'react';
import type { ReplayScript } from '../../../../lib/replay';
import { hitTest, layoutTree } from '../replay/replayUi';
import type { TreeGeometry } from '../replay/replayUi';
import { useElementSize } from '../replay/useElementSize';
import type { ReplayClock } from '../replay/useReplayClock';
import { buildCinemaEdges, CARD_H, CARD_W, CLIENT_ROOM, createCinemaSprites, drawCinema, GAP_X, GAP_Y, STAGE_BG } from './drawCinema';
import type { CinemaSprites } from './drawCinema';

/** World pixels the flow travels per wall second at 1×. */
const FLOW_SPEED = 90;
const MAX_FOCUS_ZOOM = 1.3;
/** Opacity of operations the current beat is not about. */
const DIMMED = 0.3;

interface Cam {
  x: number;
  y: number;
  z: number;
}

/** The part of the stage the overlays leave free; the camera frames the plan inside it. */
interface Frame {
  w: number;
  h: number;
}

/** Room the overlays take on each side of the stage. */
export interface CinemaInsets {
  left: number;
  top: number;
  bottom: number;
}

function fitAll(geo: TreeGeometry, frame: Frame): Cam {
  const top = -CLIENT_ROOM;
  const bottom = geo.height + 34;
  return {
    x: geo.width / 2,
    y: (top + bottom) / 2,
    z: Math.min(1.15, (frame.w - 72) / geo.width, (frame.h - 24) / (bottom - top)),
  };
}

function focusCam(geo: TreeGeometry, ids: readonly number[], frame: Frame): Cam {
  const all = fitAll(geo, frame);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids) {
    const b = geo.boxes.get(id);
    if (!b) continue;
    x0 = Math.min(x0, b.x - b.w / 2);
    x1 = Math.max(x1, b.x + b.w / 2);
    y0 = Math.min(y0, b.y);
    y1 = Math.max(y1, b.y + b.h);
  }
  if (!Number.isFinite(x0)) return all;
  const z = Math.max(all.z, Math.min(MAX_FOCUS_ZOOM, (frame.w * 0.84) / (x1 - x0 + 120), (frame.h * 0.86) / (y1 - y0 + 90)));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
}

export interface CinemaCanvasProps {
  script: ReplayScript;
  clock: ReplayClock;
  /** Operations the camera frames; ignored while `overview` is set. */
  focusIds: readonly number[];
  /** Show the whole plan (before the start and at the end). */
  overview: boolean;
  selectedIds: ReadonlySet<number>;
  onSelect: (id: number) => void;
  /** The camera follows the beats; false once the user has moved it. */
  follow: boolean;
  onTakeControl: () => void;
  reducedMotion: boolean;
  hasActual: boolean;
  insets: CinemaInsets;
}

export function CinemaCanvas({ script, clock, focusIds, overview, selectedIds, onSelect, follow, onTakeControl, reducedMotion, hasActual, insets }: CinemaCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const geo = useMemo(() => layoutTree(script, CARD_W, CARD_H, GAP_X, GAP_Y), [script]);
  const edges = useMemo(() => buildCinemaEdges(script, geo), [script, geo]);
  const maxWork = useMemo(() => Math.max(0.0001, ...script.order.map((tr) => tr.work)), [script]);

  // Latest props for the animation loop, without restarting it.
  const live = useRef({ selectedIds, focusIds, overview, follow, reducedMotion, hasActual });
  useEffect(() => {
    live.current = { selectedIds, focusIds, overview, follow, reducedMotion, hasActual };
  }, [selectedIds, focusIds, overview, follow, reducedMotion, hasActual]);

  const camRef = useRef<Cam | null>(null);
  /** Set by pointer handlers so a paused stage redraws after a pan or zoom. */
  const dirtyRef = useRef(false);
  const { left, top, bottom } = insets;
  const frame = useMemo<Frame>(() => ({ w: Math.max(160, size.w - left), h: Math.max(120, size.h - top - bottom) }), [size, left, top, bottom]);
  const centre = useMemo(() => ({ x: left + frame.w / 2, y: top + frame.h / 2 }), [frame, left, top]);

  const { tRef, playingRef, speedRef } = clock;
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || size.w < 2 || size.h < 2) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.w * dpr);
    canvas.height = Math.floor(size.h * dpr);

    const sprites: CinemaSprites = createCinemaSprites();
    const sans = getComputedStyle(document.body).fontFamily || 'ui-sans-serif, system-ui, sans-serif';
    const alphas = new Map<number, number>();
    let raf = 0;
    let last = performance.now();
    let flow = 0;
    let drawnT = NaN;
    let drawnLive: typeof live.current | null = null;
    let settled = false;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const l = live.current;
      const playing = playingRef.current;
      if (playing && !l.reducedMotion) flow += dt * FLOW_SPEED * Math.min(2, speedRef.current);

      // Camera: an establishing shot first, then ease toward what the beat is about.
      let moving = false;
      if (!camRef.current) {
        const start = fitAll(geo, frame);
        camRef.current = l.reducedMotion ? start : { ...start, z: start.z * 0.86 };
      }
      const cam = camRef.current;
      if (l.follow) {
        const target = l.overview ? fitAll(geo, frame) : focusCam(geo, l.focusIds, frame);
        const k = l.reducedMotion ? 1 : 1 - Math.exp(-dt * 2.6);
        cam.x += (target.x - cam.x) * k;
        cam.y += (target.y - cam.y) * k;
        cam.z += (target.z - cam.z) * k;
        moving = Math.abs(target.x - cam.x) > 0.5 || Math.abs(target.y - cam.y) > 0.5 || Math.abs(target.z - cam.z) > 0.002;
      }

      // Fade what the beat is not about.
      const focus = new Set(l.overview ? [] : l.focusIds);
      const fadeK = l.reducedMotion ? 1 : 1 - Math.exp(-dt * 5);
      for (const tr of script.order) {
        const target = focus.size && !focus.has(tr.id) ? DIMMED : 1;
        const cur = alphas.get(tr.id) ?? 1;
        const next = cur + (target - cur) * fadeK;
        if (Math.abs(target - next) > 0.004) moving = true;
        alphas.set(tr.id, Math.abs(target - next) > 0.004 ? next : target);
      }

      // Paused, camera at rest and nothing changed: keep the last frame.
      if (!playing && !moving && settled && !dirtyRef.current && tRef.current === drawnT && l === drawnLive) return;
      settled = !moving;
      dirtyRef.current = false;
      drawnT = tRef.current;
      drawnLive = l;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = STAGE_BG;
      ctx.fillRect(0, 0, size.w, size.h);
      const ox = centre.x - cam.x * cam.z;
      const oy = centre.y - cam.y * cam.z;
      ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * ox, dpr * oy);
      drawCinema(ctx, script, geo, edges, {
        t: tRef.current,
        flow,
        sprites,
        sans,
        selectedIds: l.selectedIds,
        focusIds: focus,
        alphaOf: (id) => alphas.get(id) ?? 1,
        hasActual: l.hasActual,
        maxWork,
        view: { x0: -ox / cam.z, y0: -oy / cam.z, x1: (size.w - ox) / cam.z, y1: (size.h - oy) / cam.z },
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [size, frame, centre, geo, edges, script, maxWork, tRef, playingRef, speedRef]);

  /** Screen point → world point. */
  const toWorld = (clientX: number, clientY: number, el: HTMLElement): [number, number] | undefined => {
    const cam = camRef.current;
    if (!cam) return undefined;
    const rect = el.getBoundingClientRect();
    return [(clientX - rect.left - centre.x) / cam.z + cam.x, (clientY - rect.top - centre.y) / cam.z + cam.y];
  };

  const drag = useRef<{ x: number; y: number; camX: number; camY: number; moved: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cam = camRef.current;
    if (!cam || e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cam = camRef.current;
    const d = drag.current;
    if (!cam) return;
    if (!d) {
      const p = toWorld(e.clientX, e.clientY, e.currentTarget);
      e.currentTarget.style.cursor = p && hitTest(geo, p[0], p[1]) !== undefined ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      e.currentTarget.style.cursor = 'grabbing';
      onTakeControl();
    }
    cam.x = d.camX - dx / cam.z;
    cam.y = d.camY - dy / cam.z;
    dirtyRef.current = true;
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const p = toWorld(e.clientX, e.clientY, e.currentTarget);
    const id = p ? hitTest(geo, p[0], p[1]) : undefined;
    if (id !== undefined) onSelect(id);
  };

  // Wheel zoom around the pointer (a non-passive listener, so the page does not scroll).
  const takeControl = useRef(onTakeControl);
  useEffect(() => {
    takeControl.current = onTakeControl;
  }, [onTakeControl]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      const cam = camRef.current;
      if (!cam) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left - centre.x;
      const sy = e.clientY - rect.top - centre.y;
      const wx = sx / cam.z + cam.x;
      const wy = sy / cam.z + cam.y;
      const min = fitAll(geo, frame).z * 0.5;
      cam.z = Math.min(2.5, Math.max(min, cam.z * Math.exp(-e.deltaY * 0.0015)));
      cam.x = wx - sx / cam.z;
      cam.y = wy - sy / cam.z;
      dirtyRef.current = true;
      takeControl.current();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [geo, frame, centre]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}
        className="absolute inset-0 w-full h-full touch-none"
        style={{ cursor: 'grab' }}
        role="img"
        aria-label={`Plan tree with ${script.order.length} operations; rows flow from the leaves up to the client`}
      />
    </div>
  );
}
