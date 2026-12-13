/* eslint-disable react-refresh/only-export-components */
import type { MetadataBundle } from '../../lib/metadata/bundle';
import { formatMicros, summarizeCursors, summarizeSqlHistory } from '../../lib/metadata/sqlDossier';
import type { SqlFinding, SqlWorkMetric, SqlWorkTotals } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';

/**
 * Categorical colours for plan hash values, light and dark step of the same eight hues. The order
 * is the colour-blind-safety mechanism (adjacent slots stay apart under CVD simulation), so slots
 * are handed out in order and never recycled: a ninth plan is grey.
 */
const PLAN_COLORS: { light: string; dark: string }[] = [
  { light: '#257de0', dark: '#338ced' },
  { light: '#f47230', dark: '#e76624' },
  { light: '#00b894', dark: '#00a888' },
  { light: '#f2a600', dark: '#d28e05' },
  { light: '#ee7fac', dark: '#e24d8b' },
  { light: '#008a17', dark: '#0aac23' },
  { light: '#6a4ce2', dark: '#9887ef' },
  { light: '#ec4647', dark: '#eb6263' },
];
const OTHER_PLAN_COLOR = { light: '#94a3b8', dark: '#64748b' };

export interface PlanPalette {
  /** Colour of a plan hash value in the current theme. */
  color: (planHash: number | null | undefined) => string;
  /** Plans that got a colour of their own, in slot order. */
  plans: number[];
  /** Number of plans that share the grey "other" colour. */
  otherCount: number;
}

/**
 * One colour per plan hash for the whole bundle, so a plan has the same colour in the history
 * chart and in the child cursor table. History plans come first (in order of first appearance),
 * then plans only the shared pool knows.
 */
export function planPalette(bundle: MetadataBundle, theme: 'light' | 'dark'): PlanPalette {
  const order: number[] = [];
  for (const plan of summarizeSqlHistory(bundle.sql_history).plans) order.push(plan.planHash);
  for (const hash of summarizeCursors(bundle.cursors).planHashes) if (!order.includes(hash)) order.push(hash);
  const slots = new Map(order.slice(0, PLAN_COLORS.length).map((hash, i) => [hash, PLAN_COLORS[i][theme]]));
  return {
    color: (planHash) => (planHash != null && slots.get(planHash)) || OTHER_PLAN_COLOR[theme],
    plans: order.slice(0, PLAN_COLORS.length),
    otherCount: Math.max(0, order.length - PLAN_COLORS.length),
  };
}

/** Plan hash with its colour key. The text keeps the text colour; the dot carries the identity. */
export function PlanHash({ planHash, color, loaded }: { planHash: number | null; color: string; loaded?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
      <span className="font-mono">{planHash ?? '-'}</span>
      {loaded && (
        <span
          title="The plan loaded in the app has this plan hash value"
          className="px-1 py-px text-[10px] font-medium rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300"
        >
          loaded
        </span>
      )}
    </span>
  );
}

const FINDING_STYLE: Record<SqlFinding['level'], { box: string; label: string; icon: string }> = {
  warning: {
    box: 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-900/20',
    label: 'Warning',
    icon: 'M12 9v4m0 4h.01M10.3 3.9L2.5 17.5A2 2 0 004.2 20.5h15.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  },
  notice: {
    box: 'border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-900/20',
    label: 'Notice',
    icon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  },
  info: {
    box: 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950',
    label: 'Note',
    icon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  },
};

/** The findings of one pane (or of both, on the overview), each with an optional "show me" action. */
export function FindingsList({ findings, onOpen }: { findings: SqlFinding[]; onOpen?: (finding: SqlFinding) => void }) {
  if (findings.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {findings.map((finding) => {
        const style = FINDING_STYLE[finding.level];
        return (
          <li key={finding.id} className={`flex gap-2 rounded-md border p-2 text-[11px] leading-relaxed ${style.box}`}>
            <svg
              className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${finding.level === 'warning' ? 'text-amber-600 dark:text-amber-400' : finding.level === 'notice' ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={style.icon} />
            </svg>
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800 dark:text-slate-100">
                <span className="sr-only">{style.label}: </span>
                {finding.title}
              </div>
              <div className="text-slate-600 dark:text-slate-400">{finding.detail}</div>
            </div>
            {onOpen && (
              <button
                type="button"
                onClick={() => onOpen(finding)}
                className="shrink-0 self-start text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 rounded"
              >
                {finding.section === 'history' ? 'Open history' : 'Open cursors'}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A count that may be a fraction (rows per execution): `0.25`, `7.5`, `1,234`, `1.2M`. */
export function formatAmount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '-';
  if (value >= 1000) return formatNumberShort(Math.round(value)) ?? '-';
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(value < 10 ? 2 : 1);
}

export interface WorkMetricOption {
  key: Exclude<SqlWorkMetric, 'executions'>;
  label: string;
  /** Formats a value of this metric, per execution or in total. */
  format: (value: number | undefined) => string;
}

/** The per-execution measures both panes offer, in the order of the pickers and table columns. */
export const WORK_METRICS: WorkMetricOption[] = [
  { key: 'elapsedUs', label: 'Elapsed time', format: (v) => formatMicros(v) },
  { key: 'cpuUs', label: 'CPU time', format: (v) => formatMicros(v) },
  { key: 'ioWaitUs', label: 'I/O wait time', format: (v) => formatMicros(v) },
  { key: 'bufferGets', label: 'Buffer gets', format: formatAmount },
  { key: 'diskReads', label: 'Disk reads', format: formatAmount },
  { key: 'rowsProcessed', label: 'Rows', format: formatAmount },
];

export function perExec(totals: SqlWorkTotals, key: WorkMetricOption['key']): number | undefined {
  return totals.executions > 0 ? totals[key] / totals.executions : undefined;
}

/** `12-09 22:26` in UTC: the short stamp for table cells and axis ticks. */
export function formatStamp(ms: number | null | undefined, withDate = true): string {
  if (ms === null || ms === undefined) return '-';
  const iso = new Date(ms).toISOString();
  return withDate ? `${iso.slice(5, 10)} ${iso.slice(11, 16)}` : iso.slice(11, 16);
}

export const TH = 'px-2 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap';
export const TD = 'px-2 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap';
export const TD_NUM = `${TD} text-right font-mono tabular-nums`;
