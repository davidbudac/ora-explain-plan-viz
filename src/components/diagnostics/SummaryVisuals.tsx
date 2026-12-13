import { Fragment, useState } from 'react';
import type { SqlChildCursor } from '../../lib/metadata/bundle';
import { cursorKey, cursorTotals, explainCursorMismatch, formatMicros } from '../../lib/metadata/sqlDossier';
import type { SqlCursorsSummary, SqlHistorySummary, SqlWorkTotals } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';
import { PlanHash, formatStamp, perExec, useWidth } from './shared';
import type { PlanPalette } from './shared';

const CAPTION = 'text-[11px] text-slate-400 dark:text-slate-500';
const TRACK = 'h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden';

/** Rows the summary lists before it says how many more there are. */
const MAX_ROWS = 8;
const MAX_CHILD_CHIPS = 40;
const MAX_MISMATCH_ROWS = 5;

function ratioTag(ratio: number): string {
  return `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×`;
}

function More({ count, what }: { count: number; what: string }) {
  if (count <= 0) return null;
  return (
    <div className={CAPTION}>
      +{count} more {what}
    </div>
  );
}

/** Average elapsed time per execution of each plan in the AWR history, as bars on one scale. */
export function PlanBars({
  summary,
  palette,
  loadedPlanHash,
}: {
  summary: SqlHistorySummary;
  palette: PlanPalette;
  loadedPlanHash?: number;
}) {
  const values = summary.plans.map((plan) => perExec(plan, 'elapsedUs'));
  const known = values.filter((v): v is number => v !== undefined && v > 0);
  const max = Math.max(0, ...known);
  const fastest = known.length > 0 ? Math.min(...known) : undefined;
  return (
    <div className="min-w-0">
      <div className={`${CAPTION} mb-1.5`}>Average per plan</div>
      {/* One grid for all rows: every bar is drawn on the same track, so the lengths compare. */}
      <ul className="grid grid-cols-[auto_minmax(2rem,1fr)_auto_auto_auto] items-center gap-x-3 gap-y-1.5 text-[11px]">
        {summary.plans.slice(0, MAX_ROWS).map((plan, i) => {
          const value = values[i];
          const slower = value !== undefined && fastest !== undefined ? value / fastest : undefined;
          return (
            <li key={plan.planHash} className="contents">
              <span className="text-slate-700 dark:text-slate-300">
                <PlanHash planHash={plan.planHash} color={palette.color(plan.planHash)} loaded={plan.planHash === loadedPlanHash} />
              </span>
              <span className={TRACK}>
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: value !== undefined && max > 0 ? `${Math.max(1.5, (value / max) * 100)}%` : 0,
                    backgroundColor: palette.color(plan.planHash),
                  }}
                />
              </span>
              <span className="text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                {formatMicros(value)}
              </span>
              <span className="font-mono tabular-nums">
                {slower !== undefined && slower >= 1.5 && (
                  <span
                    title="Against the plan with the lowest elapsed time per execution"
                    className="px-1 py-px rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300"
                  >
                    {ratioTag(slower)}
                  </span>
                )}
              </span>
              <span
                className="text-right font-mono tabular-nums whitespace-nowrap text-slate-400 dark:text-slate-500"
                title="Executions in the AWR history"
              >
                {formatNumberShort(plan.executions)} exec
              </span>
            </li>
          );
        })}
      </ul>
      <More count={summary.plans.length - MAX_ROWS} what="plans" />
    </div>
  );
}

const STRIP_HEIGHT = 76;
const STRIP_TOP = 14;
const STRIP_INK = {
  light: { grid: '#e2e8f0', text: '#94a3b8', band: '#f1f5f9', reference: '#64748b', idle: '#cbd5e1' },
  dark: { grid: '#1e293b', text: '#64748b', band: '#1e293b', reference: '#94a3b8', idle: '#334155' },
};

/** A bar with a rounded top that stands on the baseline. */
function barPath(x: number, base: number, width: number, height: number): string {
  const r = Math.min(2, width / 2, height);
  const top = base - height;
  return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${base}Z`;
}

/**
 * Elapsed time per execution in every snapshot, one bar per plan that ran in it: which plan ran
 * when, and what it cost then. A dashed line marks a plan change.
 */
export function PlanTimeline({
  summary,
  color,
  theme,
}: {
  summary: SqlHistorySummary;
  color: (planHash: number) => string;
  theme: 'light' | 'dark';
}) {
  const [wrapRef, width] = useWidth(480);
  const [hover, setHover] = useState<number | null>(null);
  const ink = STRIP_INK[theme];
  const { snapshots } = summary;
  const points = snapshots.map((snapshot) =>
    snapshot.plans.map((point) => ({ point, value: perExec(point, 'elapsedUs') })),
  );
  const max = Math.max(0, ...points.flat().map((p) => p.value ?? 0));
  const slot = width / Math.max(1, snapshots.length);
  const base = STRIP_HEIGHT - 1;
  const changes = new Set(summary.changes.map((c) => c.snapId));
  const hovered = hover !== null ? snapshots[hover] : undefined;

  return (
    <div className="min-w-0">
      <div className={`${CAPTION} mb-1.5`}>Per snapshot</div>
      <div ref={wrapRef}>
        <svg
          width={width}
          height={STRIP_HEIGHT}
          role="img"
          aria-label={`Elapsed time per execution in each of ${snapshots.length} AWR snapshots, one bar per plan`}
          onPointerLeave={() => setHover(null)}
          className="block"
        >
          <line x1={0} x2={width} y1={STRIP_TOP} y2={STRIP_TOP} stroke={ink.grid} />
          <text x={0} y={STRIP_TOP - 4} fontSize={10} fill={ink.text}>
            {formatMicros(max)}
          </text>
          {snapshots.map((snapshot, i) => {
            const x0 = i * slot;
            const bars = points[i].filter((p): p is { point: (typeof p)['point']; value: number } => p.value !== undefined);
            const gap = slot >= 8 ? 2 : slot >= 4 ? 1 : 0;
            const count = Math.max(1, bars.length);
            const barWidth = Math.max(1, Math.min(18, (slot - gap * count) / count));
            const start = x0 + (slot - (barWidth * count + gap * (count - 1))) / 2;
            return (
              <g key={snapshot.snapId}>
                {hover === i && <rect x={x0} y={0} width={slot} height={STRIP_HEIGHT} fill={ink.band} />}
                {changes.has(snapshot.snapId) && (
                  <line x1={x0} x2={x0} y1={STRIP_TOP} y2={base} stroke={ink.reference} strokeWidth={1} strokeDasharray="3 2" />
                )}
                {bars.map((bar, j) => (
                  <path
                    key={bar.point.planHash}
                    d={barPath(
                      start + j * (barWidth + gap),
                      base,
                      barWidth,
                      Math.max(2, max > 0 ? (bar.value / max) * (base - STRIP_TOP) : 2),
                    )}
                    fill={color(bar.point.planHash)}
                  />
                ))}
                {bars.length === 0 && <rect x={x0 + slot / 2 - 1} y={base - 2} width={2} height={2} fill={ink.idle} />}
                <rect
                  x={x0}
                  y={0}
                  width={slot}
                  height={STRIP_HEIGHT}
                  fill="transparent"
                  onPointerEnter={() => setHover(i)}
                  onPointerMove={() => setHover(i)}
                />
              </g>
            );
          })}
          <line x1={0} x2={width} y1={base + 0.5} y2={base + 0.5} stroke={ink.grid} />
        </svg>
      </div>
      <div className="mt-1 h-4 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap overflow-hidden">
        {hovered ? (
          <>
            <span>
              {hovered.snapId} · {formatStamp(hovered.endMs ?? hovered.beginMs)}
            </span>
            {hovered.plans.map((point) => (
              <span key={point.planHash} className="inline-flex items-center gap-1 text-slate-800 dark:text-slate-200">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color(point.planHash) }} aria-hidden="true" />
                {formatMicros(perExec(point, 'elapsedUs'))}
                <span className="text-slate-400 dark:text-slate-500">× {formatNumberShort(point.executions)}</span>
              </span>
            ))}
          </>
        ) : (
          <>
            <span>{formatStamp(summary.firstMs)}</span>
            <span className="ml-auto">{formatStamp(summary.lastMs)}</span>
          </>
        )}
      </div>
    </div>
  );
}

function isRetired(child: SqlChildCursor): boolean {
  return child.is_shareable === false || child.is_obsolete === true;
}

function childTitle(child: SqlChildCursor, totals: SqlWorkTotals, multiInstance: boolean): string {
  const state = [
    child.is_bind_aware ? 'bind-aware' : child.is_bind_sensitive ? 'bind-sensitive' : null,
    isRetired(child) ? 'retired' : null,
  ].filter(Boolean);
  return [
    multiInstance ? `Instance ${child.inst_id ?? '-'} · Child ${child.child_number}` : `Child ${child.child_number}`,
    ...state,
    `${formatNumberShort(totals.executions)} executions`,
    `${formatMicros(perExec(totals, 'elapsedUs'))} per execution`,
  ].join(' · ');
}

/**
 * The child cursors grouped by the plan they use: one chip per child (struck out when Oracle will
 * not pick it again, dotted when bind-aware) and what the plan cost per execution in the shared pool.
 * With several instances the chips of each instance follow its number.
 */
export function SharedPoolMap({
  summary,
  palette,
  loadedPlanHash,
}: {
  summary: SqlCursorsSummary;
  palette: PlanPalette;
  loadedPlanHash?: number;
}) {
  const groups = new Map<number | null, SqlChildCursor[]>();
  for (const child of summary.children) {
    const list = groups.get(child.plan_hash_value) ?? [];
    list.push(child);
    groups.set(child.plan_hash_value, list);
  }
  const rows = [...groups.entries()];
  return (
    <div className="min-w-0">
      <div className={`${CAPTION} mb-1.5`}>Children by plan</div>
      <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 text-[11px]">
        {rows.slice(0, MAX_ROWS).map(([planHash, children]) => {
          const totals = children.map(cursorTotals).reduce<SqlWorkTotals>(
            (sum, t) => {
              for (const key of Object.keys(sum) as (keyof SqlWorkTotals)[]) sum[key] += t[key];
              return sum;
            },
            { executions: 0, elapsedUs: 0, cpuUs: 0, bufferGets: 0, diskReads: 0, rowsProcessed: 0, ioWaitUs: 0 },
          );
          return (
            <li key={planHash ?? 'none'} className="contents">
              <span className="text-slate-700 dark:text-slate-300">
                <PlanHash planHash={planHash} color={palette.color(planHash)} loaded={planHash !== null && planHash === loadedPlanHash} />
              </span>
              <span className="flex flex-wrap items-center gap-1">
                {children.slice(0, MAX_CHILD_CHIPS).map((child, i) => (
                  <Fragment key={cursorKey(child)}>
                    {summary.multiInstance && (i === 0 || children[i - 1].inst_id !== child.inst_id) && (
                      <span
                        className={`font-mono text-slate-400 dark:text-slate-500 ${i > 0 ? 'ml-2' : ''}`}
                        title={`Instance ${child.inst_id ?? '-'}`}
                      >
                        i{child.inst_id ?? '-'}
                      </span>
                    )}
                    <span
                      title={childTitle(child, cursorTotals(child), summary.multiInstance)}
                      className={`inline-flex items-center justify-center gap-1 min-w-6 h-6 px-1.5 rounded border font-mono ${
                        isRetired(child)
                          ? 'border-dashed border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-500 line-through'
                          : 'border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {child.child_number}
                      {child.is_bind_aware && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400" aria-hidden="true" />
                      )}
                    </span>
                  </Fragment>
                ))}
                {children.length > MAX_CHILD_CHIPS && (
                  <span className="self-center text-slate-400 dark:text-slate-500">+{children.length - MAX_CHILD_CHIPS}</span>
                )}
              </span>
              <span
                className="text-right font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100"
                title="Elapsed time per execution over the plan's children"
              >
                {formatMicros(perExec(totals, 'elapsedUs'))}
              </span>
              <span className="text-right font-mono tabular-nums whitespace-nowrap text-slate-400 dark:text-slate-500">
                {formatNumberShort(totals.executions)} exec
              </span>
            </li>
          );
        })}
      </ul>
      <More count={rows.length - MAX_ROWS} what="plans" />
      <div className={`${CAPTION} mt-2 flex flex-wrap items-center gap-x-3 gap-y-1`}>
        {summary.retired > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3 h-3 rounded-sm border border-dashed border-slate-300 dark:border-slate-600" aria-hidden="true" />
            retired
          </span>
        )}
        {summary.bindAware > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400" aria-hidden="true" />
            bind-aware
          </span>
        )}
      </div>
    </div>
  );
}

/** The V$SQL_SHARED_CURSOR reasons by the number of children that set them. */
export function MismatchBars({ summary }: { summary: SqlCursorsSummary }) {
  const total = summary.children.length;
  if (summary.mismatchCounts.length === 0) return null;
  return (
    <div className="min-w-0">
      <div className={`${CAPTION} mb-1.5`}>Not shared because</div>
      <ul className="grid grid-cols-[auto_minmax(2rem,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-[11px]">
        {summary.mismatchCounts.slice(0, MAX_MISMATCH_ROWS).map((mismatch) => (
          <li key={mismatch.name} className="contents">
            <span className="font-mono text-slate-700 dark:text-slate-300" title={explainCursorMismatch(mismatch.name)}>
              {mismatch.name}
            </span>
            <span className={TRACK}>
              <span
                className="block h-full rounded-full bg-slate-400 dark:bg-slate-500"
                style={{ width: `${(mismatch.children / Math.max(1, total)) * 100}%` }}
              />
            </span>
            <span className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {mismatch.children}
              <span className="text-slate-400 dark:text-slate-500">/{total}</span>
            </span>
          </li>
        ))}
      </ul>
      <More count={summary.mismatchCounts.length - MAX_MISMATCH_ROWS} what="reasons" />
    </div>
  );
}
