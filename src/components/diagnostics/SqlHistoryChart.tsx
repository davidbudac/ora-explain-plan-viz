import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { SqlHistorySnapshot, SqlHistorySummary } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';
import { formatStamp, perExec } from './shared';
import type { WorkMetricOption } from './shared';

interface SqlHistoryChartProps {
  summary: SqlHistorySummary;
  metric: WorkMetricOption;
  logScale: boolean;
  color: (planHash: number) => string;
  theme: 'light' | 'dark';
}

const MARGIN = { left: 58, right: 14 };
const LINE_TOP = 22;
const LINE_HEIGHT = 190;
const BAR_TOP = LINE_TOP + LINE_HEIGHT + 40;
const BAR_HEIGHT = 84;
const TOTAL_HEIGHT = BAR_TOP + BAR_HEIGHT + 24;
/** Above this many points a marker on every point is noise: the line alone is drawn. */
const MAX_MARKED_POINTS = 80;

const INK = {
  light: { surface: '#ffffff', grid: '#e2e8f0', axis: '#64748b', text: '#0f172a', reference: '#64748b' },
  dark: { surface: '#0f172a', grid: '#1e293b', axis: '#94a3b8', text: '#f1f5f9', reference: '#94a3b8' },
};

/** About `count` round tick values from 0 to at least `max`. */
function linearTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const ticks: number[] = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(Number(v.toPrecision(12)));
  return ticks;
}

/** Powers of ten covering `min`..`max` (both positive). */
function logTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) ticks.push(10 ** e);
  return ticks.length > 1 ? ticks : [ticks[0], ticks[0] * 10];
}

interface Slot {
  snapshot: SqlHistorySnapshot;
  /** Centre and width of the snapshot's interval on the x axis, in pixels. */
  x: number;
  span: number;
}

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidth(Math.round(w));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * The statement's AWR history as two charts on one time axis: the chosen measure per execution
 * (one line per plan) and the executions per snapshot (stacked by plan). Hover or use the arrow
 * keys to read one snapshot; the table below the chart holds the same numbers.
 */
export function SqlHistoryChart({ summary, metric, logScale, color, theme }: SqlHistoryChartProps) {
  const [wrapRef, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const ink = INK[theme];
  const plotWidth = Math.max(120, width - MARGIN.left - MARGIN.right);
  const { snapshots, plans } = summary;

  const slots = useMemo<Slot[]>(() => {
    const timed =
      snapshots.length > 1 &&
      snapshots.every((s) => s.beginMs !== null && s.endMs !== null) &&
      summary.firstMs !== null &&
      summary.lastMs !== null &&
      summary.lastMs > summary.firstMs;
    if (!timed) {
      const slot = plotWidth / Math.max(1, snapshots.length);
      return snapshots.map((snapshot, i) => ({ snapshot, x: MARGIN.left + (i + 0.5) * slot, span: slot }));
    }
    const first = summary.firstMs!;
    const scale = plotWidth / (summary.lastMs! - first);
    return snapshots.map((snapshot) => {
      const begin = (snapshot.beginMs! - first) * scale;
      const end = (snapshot.endMs! - first) * scale;
      return { snapshot, x: MARGIN.left + (begin + end) / 2, span: Math.max(1, end - begin) };
    });
  }, [snapshots, summary.firstMs, summary.lastMs, plotWidth]);

  // Per-execution values, one series per plan. A snapshot the plan did not execute in has no point.
  const series = useMemo(
    () =>
      plans.map((plan) => ({
        planHash: plan.planHash,
        points: slots.map((slot) => {
          const point = slot.snapshot.plans.find((p) => p.planHash === plan.planHash);
          return point ? perExec(point, metric.key) : undefined;
        }),
      })),
    [plans, slots, metric.key],
  );

  const values = series.flatMap((s) => s.points).filter((v): v is number => v !== undefined);
  const positive = values.filter((v) => v > 0);
  const useLog = logScale && positive.length > 0;
  const maxValue = values.length > 0 ? Math.max(...values) : 1;
  const yTicks = useLog ? logTicks(Math.min(...positive), Math.max(...positive)) : linearTicks(maxValue);
  const yMin = yTicks[0];
  const yMax = yTicks[yTicks.length - 1];
  const yOf = (value: number): number => {
    const t = useLog
      ? (Math.log10(Math.max(value, yMin)) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin))
      : (value - yMin) / (yMax - yMin || 1);
    return LINE_TOP + LINE_HEIGHT - t * LINE_HEIGHT;
  };

  const maxExecutions = Math.max(1, ...snapshots.map((s) => s.plans.reduce((sum, p) => sum + p.executions, 0)));
  const barTicks = linearTicks(maxExecutions, 2);
  const barMax = barTicks[barTicks.length - 1];
  const barY = (value: number): number => BAR_TOP + BAR_HEIGHT - (value / barMax) * BAR_HEIGHT;

  const pointCount = values.length;
  const changeIds = new Set(summary.changes.map((c) => c.snapId));

  // X axis labels: as many as fit, always with the date when the history spans more than a day.
  const withDate = summary.firstMs !== null && summary.lastMs !== null && summary.lastMs - summary.firstMs > 20 * 3600 * 1000;
  const labelEvery = Math.max(1, Math.ceil(slots.length / Math.max(1, Math.floor(plotWidth / (withDate ? 84 : 52)))));

  const nearest = (clientX: number, target: SVGSVGElement): number | null => {
    if (slots.length === 0) return null;
    const x = clientX - target.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < slots.length; i++) if (Math.abs(slots[i].x - x) < Math.abs(slots[best].x - x)) best = i;
    return best;
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => setHover(nearest(e.clientX, e.currentTarget));
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setHover((current) => {
      if (current === null) return e.key === 'ArrowLeft' ? slots.length - 1 : 0;
      return Math.min(slots.length - 1, Math.max(0, current + (e.key === 'ArrowLeft' ? -1 : 1)));
    });
  };

  const active = hover !== null ? slots[hover] : undefined;
  // Right of the crosshair, or left of it where the right side has no room.
  const tooltipLeft = active ? (active.x + 12 + 240 > width ? Math.max(4, active.x - 12 - 240) : active.x + 12) : 0;

  return (
    <div ref={wrapRef} className="relative">
      <svg
        width={width}
        height={TOTAL_HEIGHT}
        className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 rounded"
        role="img"
        tabIndex={0}
        aria-label={`${metric.label} per execution and executions per AWR snapshot, by plan hash value. Use the left and right arrow keys to read one snapshot.`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
      >
        <text x={MARGIN.left} y={12} fontSize={11} fontWeight={500} fill={ink.axis}>
          {metric.label} per execution{useLog ? ' (log scale)' : ''}
        </text>
        {yTicks.map((tick) => (
          <g key={`y${tick}`}>
            <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={yOf(tick)} y2={yOf(tick)} stroke={ink.grid} strokeWidth={1} />
            <text x={MARGIN.left - 6} y={yOf(tick) + 3.5} fontSize={10} textAnchor="end" fill={ink.axis} className="tabular-nums">
              {tick === 0 ? '0' : metric.format(tick)}
            </text>
          </g>
        ))}

        <text x={MARGIN.left} y={BAR_TOP - 10} fontSize={11} fontWeight={500} fill={ink.axis}>
          Executions per snapshot
        </text>
        {barTicks.map((tick) => (
          <g key={`b${tick}`}>
            <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={barY(tick)} y2={barY(tick)} stroke={ink.grid} strokeWidth={1} />
            <text x={MARGIN.left - 6} y={barY(tick) + 3.5} fontSize={10} textAnchor="end" fill={ink.axis} className="tabular-nums">
              {formatNumberShort(tick)}
            </text>
          </g>
        ))}

        {/* Plan changes: a dashed reference line where the plan that took most of the time changed. */}
        {summary.changes.length <= 12 &&
          slots
            .filter((slot) => changeIds.has(slot.snapshot.snapId))
            .map((slot) => {
              const x = Math.round(slot.x - slot.span / 2) + 0.5;
              return (
                <line
                  key={`c${slot.snapshot.snapId}`}
                  x1={x}
                  x2={x}
                  y1={LINE_TOP}
                  y2={BAR_TOP + BAR_HEIGHT}
                  stroke={ink.reference}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
              );
            })}

        {/* Executions, stacked by plan in the plan order of the legend. */}
        {slots.map((slot) => {
          const barWidth = Math.min(24, Math.max(1, slot.span - 2));
          let stacked = 0;
          return plans.map((plan) => {
            const point = slot.snapshot.plans.find((p) => p.planHash === plan.planHash);
            if (!point || point.executions <= 0) return null;
            const yBottom = barY(stacked);
            stacked += point.executions;
            const yTop = barY(stacked);
            const gap = yBottom - yTop > 4 && stacked > point.executions ? 2 : 0;
            return (
              <rect
                key={`${slot.snapshot.snapId}-${plan.planHash}`}
                x={slot.x - barWidth / 2}
                y={yTop}
                width={barWidth}
                height={Math.max(1, yBottom - yTop - gap)}
                rx={barWidth >= 8 ? 2 : 0}
                fill={color(plan.planHash)}
              />
            );
          });
        })}

        {/* The measure per execution, one line per plan. */}
        {series.map((s) => {
          const runs: { x: number; y: number }[][] = [];
          let run: { x: number; y: number }[] = [];
          s.points.forEach((value, i) => {
            if (value === undefined || (useLog && value <= 0)) {
              if (run.length > 0) runs.push(run);
              run = [];
              return;
            }
            run.push({ x: slots[i].x, y: yOf(value) });
          });
          if (run.length > 0) runs.push(run);
          const stroke = color(s.planHash);
          return (
            <g key={s.planHash}>
              {runs.map((points, r) =>
                points.length > 1 ? (
                  <polyline
                    key={r}
                    points={points.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null,
              )}
              {runs.map((points, r) =>
                points.length === 1 || pointCount <= MAX_MARKED_POINTS
                  ? points.map((p, i) => (
                      <circle key={`${r}-${i}`} cx={p.x} cy={p.y} r={4} fill={stroke} stroke={ink.surface} strokeWidth={2} />
                    ))
                  : null,
              )}
            </g>
          );
        })}

        {/* Time axis */}
        <line
          x1={MARGIN.left}
          x2={MARGIN.left + plotWidth}
          y1={BAR_TOP + BAR_HEIGHT + 0.5}
          y2={BAR_TOP + BAR_HEIGHT + 0.5}
          stroke={ink.grid}
          strokeWidth={1}
        />
        {slots.map((slot, i) =>
          i % labelEvery === 0 ? (
            <text
              key={`x${slot.snapshot.snapId}`}
              x={Math.min(Math.max(slot.x, MARGIN.left + 14), MARGIN.left + plotWidth - 14)}
              y={BAR_TOP + BAR_HEIGHT + 15}
              fontSize={10}
              textAnchor="middle"
              fill={ink.axis}
              className="tabular-nums"
            >
              {slot.snapshot.endMs !== null ? formatStamp(slot.snapshot.endMs, withDate) : `#${slot.snapshot.snapId}`}
            </text>
          ) : null,
        )}

        {active && (
          <line
            x1={active.x}
            x2={active.x}
            y1={LINE_TOP}
            y2={BAR_TOP + BAR_HEIGHT}
            stroke={ink.axis}
            strokeWidth={1}
            pointerEvents="none"
          />
        )}
      </svg>

      {active && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 w-60 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 text-[11px]"
          style={{ top: LINE_TOP, left: tooltipLeft }}
        >
          <div className="font-medium text-slate-800 dark:text-slate-100">Snapshot {active.snapshot.snapId}</div>
          <div className="text-slate-500 dark:text-slate-400 mb-1.5">
            {formatStamp(active.snapshot.beginMs)} to {formatStamp(active.snapshot.endMs, false)} UTC
          </div>
          <div className="space-y-1">
            {active.snapshot.plans.map((point) => (
              <div key={point.planHash} className="flex items-baseline gap-1.5">
                <span className="w-3 h-0.5 rounded shrink-0 self-center" style={{ backgroundColor: color(point.planHash) }} />
                <span className="font-mono text-slate-500 dark:text-slate-400">{point.planHash}</span>
                <span className="ml-auto font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {metric.format(perExec(point, metric.key))}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 w-16 text-right">
                  × {formatNumberShort(point.executions)}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-1.5 text-[10px] text-slate-400 dark:text-slate-500">
            {metric.label.toLowerCase()} per execution × executions
          </div>
        </div>
      )}
    </div>
  );
}
