// Canvas drawing for the Cinema view. Always a dark stage, whatever the app
// theme, with three colours that each mean one thing:
//   light  – rows, flowing from the leaves up to the client
//   ember  – work: the share of the execution an operation has used so far
//   alarm  – trouble: rows beyond the optimizer's estimate, spills to TEMP
//
// Every edge is a river. Its bed (two thin banks) is as wide as the optimizer's
// estimate; the flow inside is as wide as the rows that have actually passed.
// A flow that bursts its banks is an under-estimate, an empty bed an
// over-estimate. Widths are logarithmic.

import { workDoneAt } from '../../../../lib/cinema';
import { formatBytes } from '../../../../lib/format';
import { replayStateAt } from '../../../../lib/replay';
import type { ReplayNodeState, ReplayScript, ReplayTrack } from '../../../../lib/replay';
import { fmtRows, misestimateVisible, roleLabel } from '../replay/replayUi';
import type { Box, TreeGeometry } from '../replay/replayUi';

export const CARD_W = 264;
export const CARD_H = 88;
export const GAP_X = 56;
export const GAP_Y = 96;
/** Room above the root for the client. */
export const CLIENT_ROOM = 84;

type Rgb = readonly [number, number, number];
export const LIGHT: Rgb = [200, 228, 255];
export const EMBER: Rgb = [245, 166, 35];
export const ALARM: Rgb = [255, 98, 66];
export const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export const STAGE_BG = '#070b12';
const CARD_BG = 'rgba(13, 19, 30, 0.95)';
const CARD_BORDER = 'rgba(160, 185, 215, 0.2)';
const BED = '#0a1019';
const BANK = 'rgba(160, 185, 215, 0.3)';
const TEXT = '#e9eff7';
const MUTED = '#93a3b8';
const FAINT = '#5f6f85';

const MONO = '"Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace';

/** Ribbon width for a row count: logarithmic, 1 row ≈ 2.5 px, a million ≈ 22 px. */
export function rowWidth(rows: number): number {
  return rows < 1 ? 0 : Math.min(30, 1.5 + 3.4 * Math.log10(1 + rows));
}

/** Cheap deterministic noise in 0..1. */
function noise(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------

export interface CinemaEdge {
  child: ReplayTrack;
  /** Undefined: the edge from the root up to the client. */
  parentId?: number;
  p0: [number, number];
  p1: [number, number];
  p2: [number, number];
  p3: [number, number];
  len: number;
  seed: number;
}

function bezierAt(e: CinemaEdge, u: number): [number, number] {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return [a * e.p0[0] + b * e.p1[0] + c * e.p2[0] + d * e.p3[0], a * e.p0[1] + b * e.p1[1] + c * e.p2[1] + d * e.p3[1]];
}

/** Unit normal of the curve at u. */
function normalAt(e: CinemaEdge, u: number): [number, number] {
  const v = 1 - u;
  const dx = 3 * v * v * (e.p1[0] - e.p0[0]) + 6 * v * u * (e.p2[0] - e.p1[0]) + 3 * u * u * (e.p3[0] - e.p2[0]);
  const dy = 3 * v * v * (e.p1[1] - e.p0[1]) + 6 * v * u * (e.p2[1] - e.p1[1]) + 3 * u * u * (e.p3[1] - e.p2[1]);
  const l = Math.hypot(dx, dy) || 1;
  return [-dy / l, dx / l];
}

export function buildCinemaEdges(script: ReplayScript, geo: TreeGeometry): CinemaEdge[] {
  const out: CinemaEdge[] = [];
  for (const tr of script.order) {
    const box = geo.boxes.get(tr.id)!;
    let e: CinemaEdge;
    if (tr.parentId === undefined) {
      const top = box.y - CLIENT_ROOM + 34;
      e = { child: tr, p0: [box.x, box.y], p1: [box.x, box.y - 16], p2: [box.x, top + 16], p3: [box.x, top], len: 0, seed: tr.id };
    } else {
      const parent = script.tracks.get(tr.parentId)!;
      const pbox = geo.boxes.get(parent.id)!;
      const idx = parent.childIds.indexOf(tr.id);
      const n = parent.childIds.length;
      // Fan the rivers out along the parent's bottom edge.
      const px = pbox.x + (idx - (n - 1) / 2) * Math.min(72, (pbox.w - 64) / Math.max(1, n - 1));
      const py = pbox.y + pbox.h;
      const mid = (box.y - py) * 0.55;
      e = { child: tr, parentId: parent.id, p0: [box.x, box.y], p1: [box.x, box.y - mid], p2: [px, py + mid], p3: [px, py], len: 0, seed: tr.id };
    }
    let prev = e.p0;
    for (let i = 1; i <= 16; i++) {
      const p = bezierAt(e, i / 16);
      e.len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
    out.push(e);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sprites
// ---------------------------------------------------------------------------

export interface CinemaSprites {
  light: HTMLCanvasElement;
  alarm: HTMLCanvasElement;
  ember: HTMLCanvasElement;
}

function glowSprite(c: Rgb, core: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = el.height = 64;
  const g = el.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, rgba(c, 1));
    grad.addColorStop(core, rgba(c, 0.55));
    grad.addColorStop(1, rgba(c, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return el;
}

export function createCinemaSprites(): CinemaSprites {
  return { light: glowSprite(LIGHT, 0.25), alarm: glowSprite(ALARM, 0.25), ember: glowSprite(EMBER, 0.5) };
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export interface CinemaSceneOptions {
  t: number;
  /** World pixels the flow has travelled; advances while playing. */
  flow: number;
  sprites: CinemaSprites;
  /** Body font of the page, for the labels. */
  sans: string;
  selectedIds: ReadonlySet<number>;
  /** Operations the current beat is about (bracketed). */
  focusIds: ReadonlySet<number>;
  /** Per-operation opacity (the camera fades what the beat is not about). */
  alphaOf: (id: number) => number;
  /** The plan has runtime statistics, so estimates can be drawn against actual rows. */
  hasActual: boolean;
  /** Largest work share of any operation, for scaling heat. */
  maxWork: number;
  /** Visible world rectangle, for the backdrop. */
  view: { x0: number; y0: number; x1: number; y1: number };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shortens text with an ellipsis until it fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}…`;
}

function trace(ctx: CanvasRenderingContext2D, e: CinemaEdge) {
  ctx.beginPath();
  ctx.moveTo(...e.p0);
  ctx.bezierCurveTo(...e.p1, ...e.p2, ...e.p3);
}

export function drawCinema(ctx: CanvasRenderingContext2D, script: ReplayScript, geo: TreeGeometry, edges: CinemaEdge[], o: CinemaSceneOptions) {
  const { t } = o;
  const states = new Map<number, ReplayNodeState>();
  for (const tr of script.order) states.set(tr.id, replayStateAt(tr, t));

  drawBackdrop(ctx, o);

  // Heat: operations glow with the share of the work they have used so far.
  ctx.globalCompositeOperation = 'lighter';
  for (const tr of script.order) {
    const heat = workDoneAt(tr, t) / o.maxWork;
    if (heat < 0.02) continue;
    const box = geo.boxes.get(tr.id)!;
    const rw = box.w * (0.62 + 0.5 * heat);
    const rh = box.h * (1.0 + 1.1 * heat);
    ctx.globalAlpha = o.alphaOf(tr.id) * (0.1 + 0.34 * heat);
    ctx.drawImage(o.sprites.ember, box.x - rw, box.y + box.h / 2 - rh, rw * 2, rh * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  for (const e of edges) drawRiver(ctx, e, states.get(e.child.id)!, o);
  ctx.globalAlpha = 1;

  drawClient(ctx, script, geo, states.get(script.rootId)!, o);

  for (const tr of script.order) {
    drawCard(ctx, tr, states.get(tr.id)!, geo.boxes.get(tr.id)!, o);
  }
  ctx.globalAlpha = 1;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, o: CinemaSceneOptions) {
  const step = 48;
  const { x0, y0, x1, y1 } = o.view;
  if (((x1 - x0) / step) * ((y1 - y0) / step) > 6000) return;
  ctx.fillStyle = 'rgba(190, 210, 235, 0.07)';
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
    for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
  }
}

function drawRiver(ctx: CanvasRenderingContext2D, e: CinemaEdge, st: ReplayNodeState, o: CinemaSceneOptions) {
  const c = e.child;
  const a = Math.min(o.alphaOf(c.id), e.parentId !== undefined ? o.alphaOf(e.parentId) : 1);
  const passed = st.rows;
  const wFlow = rowWidth(passed);
  const est = o.hasActual ? c.rowsEstimate : undefined;
  const wEst = est !== undefined ? Math.max(1.5, rowWidth(est)) : 0;
  const flowing = st.role === 'emit' || st.role === 'drain';

  ctx.lineCap = 'butt';
  trace(ctx, e);
  ctx.globalAlpha = a;
  if (wEst > 0) {
    // The bed the optimizer dug: two banks around an empty channel.
    ctx.strokeStyle = BANK;
    ctx.lineWidth = wEst + 2;
    ctx.stroke();
    ctx.strokeStyle = BED;
    ctx.lineWidth = wEst;
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(160, 185, 215, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const ratio = est !== undefined ? passed / Math.max(1, est) : 1;
  const over = ratio >= 3 && wFlow > wEst + 0.5;
  if (passed >= 1) {
    if (over) {
      // Burst banks: everything beyond the estimate.
      ctx.strokeStyle = rgba(ALARM, (flowing ? 0.85 : 0.55) * Math.min(1, 0.5 + Math.log10(ratio) / 4));
      ctx.lineWidth = wFlow;
      ctx.stroke();
      ctx.strokeStyle = rgba(LIGHT, flowing ? 0.6 : 0.3);
      ctx.lineWidth = wEst;
      ctx.stroke();
    } else {
      ctx.strokeStyle = rgba(LIGHT, flowing ? 0.5 : 0.24);
      ctx.lineWidth = wFlow;
      ctx.stroke();
    }
  }

  if (flowing && passed >= 1) {
    // Rows in motion.
    ctx.globalCompositeOperation = 'lighter';
    const n = Math.max(2, Math.min(46, Math.round((e.len / 30) * (0.8 + wFlow / 7))));
    const spread = Math.max(0, wFlow - 2);
    for (let k = 0; k < n; k++) {
      const speed = 0.75 + 0.5 * noise(k * 1.7 + e.seed);
      const raw = (o.flow * speed) / e.len + noise(k * 3.1 + e.seed * 0.37);
      const u = raw - Math.floor(raw);
      const lat = (noise(k * 7.3 + e.seed * 1.9) - 0.5) * spread;
      const [px, py] = bezierAt(e, u);
      const [nx, ny] = normalAt(e, u);
      const size = 5 + noise(k * 5.9 + e.seed) * 5;
      ctx.globalAlpha = a * Math.sin(Math.PI * u) ** 0.6 * 0.95;
      const outside = over && Math.abs(lat) > wEst / 2;
      ctx.drawImage(outside ? o.sprites.alarm : o.sprites.light, px + nx * lat - size / 2, py + ny * lat - size / 2, size, size);
    }
    ctx.globalCompositeOperation = 'source-over';

    if (c.perStart && e.parentId !== undefined) {
      // The loop above asks again for every row: requests travel down beside the river.
      const side = Math.max(wFlow, wEst) / 2 + 6;
      ctx.fillStyle = rgba(LIGHT, 0.8);
      for (let j = 0; j < 3; j++) {
        const raw = (o.flow * 1.5) / e.len + j / 3;
        const u = 1 - (raw - Math.floor(raw));
        const [px, py] = bezierAt(e, u);
        const [nx, ny] = normalAt(e, u);
        ctx.globalAlpha = a * Math.sin(Math.PI * u) * 0.7;
        ctx.beginPath();
        ctx.arc(px - nx * side, py - ny * side, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  if (passed >= 1) {
    const [mx, my] = bezierAt(e, 0.5);
    const [nx, ny] = normalAt(e, 0.5);
    const off = Math.max(wFlow, wEst) / 2 + 8;
    // Always on the right-hand side of the river.
    const sx = nx >= 0 ? 1 : -1;
    const label = fmtRows(passed);
    ctx.font = `500 10px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.globalAlpha = a;
    ctx.fillStyle = over ? rgba(ALARM, 0.95) : flowing ? rgba(LIGHT, 0.95) : MUTED;
    ctx.fillText(label, mx + sx * nx * off + 2, my + sx * ny * off + 3.5);
  }
}

function drawClient(ctx: CanvasRenderingContext2D, script: ReplayScript, geo: TreeGeometry, st: ReplayNodeState, o: CinemaSceneOptions) {
  const root = geo.boxes.get(script.rootId)!;
  const y = root.y - CLIENT_ROOM;
  const w = 132;
  const h = 34;
  ctx.globalAlpha = o.alphaOf(script.rootId);
  roundRect(ctx, root.x - w / 2, y, w, h, 17);
  ctx.fillStyle = CARD_BG;
  ctx.fill();
  ctx.strokeStyle = st.rows >= 1 ? rgba(LIGHT, 0.55) : CARD_BORDER;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = `10px ${o.sans}`;
  ctx.fillStyle = MUTED;
  ctx.fillText('client', root.x, y + 13.5);
  ctx.font = `600 11px ${MONO}`;
  ctx.fillStyle = st.rows >= 1 ? TEXT : FAINT;
  const n = Math.floor(st.rows);
  ctx.fillText(`${fmtRows(st.rows)} row${n === 1 ? '' : 's'}`, root.x, y + 27);
  ctx.textAlign = 'left';
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

const GLYPH_W = 46;
const GLYPH_H = 30;

function drawCard(ctx: CanvasRenderingContext2D, tr: ReplayTrack, st: ReplayNodeState, box: Box, o: CinemaSceneOptions) {
  const x = box.x - box.w / 2;
  const y = box.y;
  const { w, h } = box;
  const busy = st.role !== undefined && st.role !== 'wait';
  const base = o.alphaOf(tr.id) * (st.started ? 1 : 0.42);
  ctx.globalAlpha = base;

  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = CARD_BG;
  ctx.fill();
  if (busy) {
    ctx.save();
    ctx.shadowColor = rgba(LIGHT, 0.5);
    ctx.shadowBlur = 16;
    ctx.strokeStyle = rgba(LIGHT, 0.85);
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.strokeStyle = st.role === 'wait' ? rgba(LIGHT, 0.4) : CARD_BORDER;
    ctx.lineWidth = 1;
    if (st.role === 'wait') ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (o.focusIds.has(tr.id)) {
    // Viewfinder brackets around what the beat is about.
    const m = 7;
    const l = 12;
    ctx.strokeStyle = rgba(LIGHT, 0.75);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [[x - m, y - m, 1, 1], [x + w + m, y - m, -1, 1], [x - m, y + h + m, 1, -1], [x + w + m, y + h + m, -1, -1]] as const) {
      ctx.moveTo(cx + dx * l, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * l);
    }
    ctx.stroke();
  }
  if (o.selectedIds.has(tr.id)) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 2;
    roundRect(ctx, x - 3.5, y - 3.5, w + 7, h + 7, 13);
    ctx.stroke();
  }

  // Line 1: id and operation.
  ctx.textAlign = 'left';
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = FAINT;
  const idText = `#${tr.id}`;
  ctx.fillText(idText, x + 12, y + 20);
  const idW = ctx.measureText(idText).width + 7;
  ctx.font = `600 12.5px ${o.sans}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(fit(ctx, tr.node.operation, w - 24 - idW), x + 12 + idW, y + 20);

  // Line 2: object.
  if (tr.node.objectName) {
    ctx.font = `11px ${o.sans}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, tr.node.objectName, w - 24 - GLYPH_W - 10), x + 12, y + 36);
  }

  // Line 3: rows so far against the optimizer's total.
  const alert = misestimateVisible(tr, st.rows, st.done);
  ctx.font = `600 15px ${MONO}`;
  ctx.fillStyle = alert ? rgba(ALARM, 1) : TEXT;
  const rowsText = fmtRows(st.rows);
  ctx.fillText(rowsText, x + 12, y + 58);
  let cursor = x + 12 + ctx.measureText(rowsText).width + 5;
  ctx.font = `10px ${o.sans}`;
  ctx.fillStyle = MUTED;
  const unit = Math.floor(st.rows) === 1 ? 'row' : 'rows';
  ctx.fillText(unit, cursor, y + 58);
  cursor += ctx.measureText(unit).width + 8;
  if (o.hasActual && tr.rowsEstimate !== undefined) {
    ctx.font = `10px ${MONO}`;
    ctx.fillStyle = alert ? rgba(ALARM, 0.9) : FAINT;
    ctx.fillText(`est ${fmtRows(tr.rowsEstimate)}`, cursor, y + 58);
  }

  // Line 4: what it is doing; on the right, its share of the work so far.
  const work = workDoneAt(tr, o.t);
  let rightW = 0;
  if (work >= 0.005) {
    const pct = `${work * 100 >= 10 ? Math.round(work * 100) : (work * 100).toFixed(1)}% of work`;
    ctx.font = `10px ${MONO}`;
    ctx.fillStyle = rgba(EMBER, 0.95);
    ctx.textAlign = 'right';
    ctx.fillText(pct, x + w - 12, y + 75);
    ctx.textAlign = 'left';
    rightW = ctx.measureText(pct).width + 8;
  }
  const spillShown = tr.spillAt !== undefined && tr.tempBytes !== undefined && o.t >= tr.spillAt;
  let status = st.role ? roleLabel(tr, st.role) : st.done ? 'finished' : '';
  if (tr.perStart && tr.startsTotal > 1 && st.started) status = `${status ? `${status} · ` : ''}×${fmtRows(st.starts)} starts`;
  if (status) {
    ctx.font = `10.5px ${o.sans}`;
    ctx.fillStyle = busy ? rgba(LIGHT, 0.95) : MUTED;
    ctx.fillText(fit(ctx, status, w - 24 - rightW), x + 12, y + 75);
  }

  // The ember bar: this operation's share of the work, against the busiest one.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(x + 12, y + h - 6, w - 24, 2);
  if (work > 0) {
    ctx.fillStyle = rgba(EMBER, 0.9);
    ctx.fillRect(x + 12, y + h - 6, (w - 24) * Math.min(1, work / o.maxWork), 2);
  }

  const total = tr.work > 0 ? work / tr.work : st.done ? 1 : 0;
  drawGlyph(ctx, tr, st, x + w - 12 - GLYPH_W, y + 27, busy, total, o);

  if (spillShown) {
    // What did not fit in memory.
    const label = `TEMP ${tr.spillPredicted ? '~' : ''}${formatBytes(tr.tempBytes)}`;
    ctx.font = `600 10px ${o.sans}`;
    const lw = ctx.measureText(label).width + 16;
    const lx = box.x - lw / 2;
    const ly = y + h + 12;
    if (st.spilling) {
      ctx.fillStyle = rgba(ALARM, 0.9);
      for (let j = 0; j < 3; j++) {
        const raw = o.flow / 34 + j / 3;
        const u = raw - Math.floor(raw);
        ctx.globalAlpha = base * (1 - u);
        ctx.beginPath();
        ctx.arc(box.x + (j - 1) * 9, y + h + 1 + u * 10, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = base;
    }
    roundRect(ctx, lx, ly, lw, 18, 9);
    ctx.fillStyle = 'rgba(60, 18, 12, 0.92)';
    ctx.fill();
    ctx.strokeStyle = rgba(ALARM, 0.6);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = rgba(ALARM, 1);
    ctx.textAlign = 'center';
    ctx.fillText(label, box.x, ly + 12.5);
    ctx.textAlign = 'left';
  }
}

// ---------------------------------------------------------------------------
// Glyphs: a small picture of the mechanism inside each operation
// ---------------------------------------------------------------------------

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  tr: ReplayTrack,
  st: ReplayNodeState,
  gx: number,
  gy: number,
  busy: boolean,
  /** How far through its own work the operation is (0..1). */
  progress: number,
  o: CinemaSceneOptions,
) {
  const op = tr.node.operation.toUpperCase();
  const beat = o.flow / 90; // roughly seconds of playback
  const dim = 'rgba(200, 228, 255, 0.1)';
  const lit = rgba(LIGHT, 0.6);

  if (tr.kind === 'hashjoin') {
    // Hash table buckets fill during the build, then light up as they are probed.
    const lim = tr.memLimit ?? 1;
    const probe = st.role === 'emit' ? Math.floor(noise(Math.floor(beat * 9)) * 24) : -1;
    for (let i = 0; i < 24; i++) {
      const level = noise(i + 7.3);
      const full = level < st.fill;
      ctx.fillStyle = i === probe ? '#ffffff' : full ? (level > lim ? rgba(ALARM, 0.85) : lit) : dim;
      ctx.fillRect(gx + (i % 6) * 8, gy + Math.floor(i / 6) * 8, 6, 6);
    }
    return;
  }

  if (tr.kind === 'blocking' && tr.fill) {
    // Bars settle into order as the input arrives, then leave as rows are returned.
    const lim = tr.memLimit ?? 1;
    const k = st.fill * st.fill * (3 - 2 * st.fill);
    const heights = Array.from({ length: 9 }, (_, i) => 5 + noise(i + 3.1) * (GLYPH_H - 6));
    const sorted = [...heights].sort((a, b) => a - b);
    const drained = st.role === 'drain' || st.done ? (tr.rowsTotal > 0 ? st.rows / tr.rowsTotal : 1) : 0;
    for (let i = 0; i < 9; i++) {
      const hgt = heights[i] + (sorted[i] - heights[i]) * k;
      const spilled = tr.spillAt !== undefined && o.t >= tr.spillAt && (i + 0.5) / 9 > lim;
      const gone = (i + 0.5) / 9 < drained;
      ctx.fillStyle = spilled ? rgba(ALARM, gone ? 0.3 : 0.85) : rgba(LIGHT, gone ? 0.14 : 0.2 + 0.5 * st.fill);
      ctx.fillRect(gx + i * 5 + 1, gy + GLYPH_H - hgt, 3.5, hgt);
    }
    return;
  }

  if (tr.kind === 'nestedloop') {
    // A loop that turns while it runs.
    const cx = gx + GLYPH_W - 16;
    const cy = gy + GLYPH_H / 2;
    const r = 11;
    ctx.lineWidth = 2;
    ctx.strokeStyle = dim;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    const a0 = busy ? beat * 4.5 : -Math.PI / 2;
    ctx.strokeStyle = busy ? rgba(LIGHT, 0.95) : rgba(LIGHT, 0.4);
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a0 + Math.PI * 0.6);
    ctx.stroke();
    const ax = cx + Math.cos(a0 + Math.PI * 0.6) * r;
    const ay = cy + Math.sin(a0 + Math.PI * 0.6) * r;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(ax, ay, 2.6, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (tr.kind === 'scan' && op.startsWith('INDEX')) {
    // A B-tree: each probe descends from the root to a leaf.
    const rootX = gx + GLYPH_W / 2;
    const branches: [number, number][] = [[gx + 13, gy + 14], [gx + GLYPH_W - 13, gy + 14]];
    const leaves: [number, number][] = Array.from({ length: 5 }, (_, i) => [gx + 5 + i * 9, gy + GLYPH_H - 3] as [number, number]);
    ctx.strokeStyle = 'rgba(200, 228, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    branches.forEach(([bx, by]) => {
      ctx.moveTo(rootX, gy + 3);
      ctx.lineTo(bx, by);
    });
    leaves.forEach(([lx, ly], i) => {
      const [bx, by] = branches[i < 3 ? 0 : 1];
      ctx.moveTo(bx, by);
      ctx.lineTo(lx, ly);
    });
    ctx.stroke();
    const reached = Math.ceil(progress * 5);
    const dot = (px: number, py: number, color: string, r = 2.4) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    };
    dot(rootX, gy + 3, st.started ? lit : dim);
    branches.forEach(([bx, by]) => dot(bx, by, st.started ? lit : dim));
    leaves.forEach(([lx, ly], i) => dot(lx, ly, i < reached ? lit : dim));
    if (busy) {
      const cycle = beat * 1.8;
      const u = cycle - Math.floor(cycle);
      const leaf = Math.floor(noise(Math.floor(cycle) + tr.id) * 5);
      const [bx, by] = branches[leaf < 3 ? 0 : 1];
      const [lx, ly] = leaves[leaf];
      const half = u < 0.5 ? u * 2 : (u - 0.5) * 2;
      const from: [number, number] = u < 0.5 ? [rootX, gy + 3] : [bx, by];
      const to: [number, number] = u < 0.5 ? [bx, by] : [lx, ly];
      dot(from[0] + (to[0] - from[0]) * half, from[1] + (to[1] - from[1]) * half, '#ffffff', 2.2);
    }
    return;
  }

  if (tr.kind === 'scan') {
    // Blocks of a segment, read one after the other.
    const head = Math.floor(progress * 24);
    for (let i = 0; i < 24; i++) {
      const read = i < head || progress >= 1;
      ctx.fillStyle = busy && i === head ? '#ffffff' : read ? lit : dim;
      ctx.fillRect(gx + (i % 6) * 8, gy + Math.floor(i / 6) * 8, 6, 5);
    }
    return;
  }

  // Everything else passes rows upward.
  const cx = gx + GLYPH_W - 16;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (tr.kind === 'stopkey') {
    ctx.strokeStyle = rgba(LIGHT, 0.6);
    ctx.beginPath();
    ctx.moveTo(cx - 10, gy + 2);
    ctx.lineTo(cx + 10, gy + 2);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i++) {
    const wave = busy ? Math.max(0, Math.sin(beat * 6 - (2 - i) * 1.1)) : 0;
    ctx.strokeStyle = rgba(LIGHT, st.started ? 0.22 + 0.7 * wave : 0.12);
    const cy = gy + 9 + i * 8;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy + 4);
    ctx.lineTo(cx, cy - 2);
    ctx.lineTo(cx + 7, cy + 4);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}
