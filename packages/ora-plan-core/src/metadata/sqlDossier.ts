import { sqlHistoryRows } from './bundle.ts';
import type { MetadataBundle, SqlChildCursor, SqlCursors, SqlHistory } from './bundle.ts';

/**
 * What the statement did in the bundle's two SQL_ID sections: the AWR history summed per plan and
 * per snapshot, the child cursors compared, and the few plain statements both support (the plan
 * changed, one plan is slower, the binds differ). Pure functions over the bundle, no Oracle access.
 */

/** Statistics that add up across instances, snapshots and child cursors. Times in microseconds. */
export interface SqlWorkTotals {
  executions: number;
  elapsedUs: number;
  cpuUs: number;
  bufferGets: number;
  diskReads: number;
  rowsProcessed: number;
  ioWaitUs: number;
}

export type SqlWorkMetric = keyof SqlWorkTotals;

const ZERO: SqlWorkTotals = {
  executions: 0, elapsedUs: 0, cpuUs: 0, bufferGets: 0, diskReads: 0, rowsProcessed: 0, ioWaitUs: 0,
};

function addTotals(into: SqlWorkTotals, more: SqlWorkTotals): void {
  for (const key of Object.keys(ZERO) as SqlWorkMetric[]) into[key] += more[key];
}

/**
 * A total per execution, or `undefined` when nothing executed. An interval can hold time and no
 * execution: Oracle counts an execution when it starts, so a long run spills into later snapshots.
 */
export function perExecution(totals: SqlWorkTotals, metric: Exclude<SqlWorkMetric, 'executions'>): number | undefined {
  return totals.executions > 0 ? totals[metric] / totals.executions : undefined;
}

/** One plan's work in one snapshot, summed over the instances. */
export interface SqlHistoryPoint extends SqlWorkTotals {
  planHash: number;
}

export interface SqlHistorySnapshot {
  snapId: number;
  /** Epoch milliseconds; `null` when the bundle's timestamp does not parse. */
  beginMs: number | null;
  endMs: number | null;
  /** One entry per plan that ran in the interval, the one with the most elapsed time first. */
  plans: SqlHistoryPoint[];
}

export interface SqlPlanHistory extends SqlWorkTotals {
  planHash: number;
  /** Number of snapshots the plan appears in. */
  snapshots: number;
  firstSeenMs: number | null;
  lastSeenMs: number | null;
  /** Share of the statement's elapsed time in the history, 0..1. */
  elapsedShare: number;
  sqlProfiles: string[];
}

/** The plan that took most of the elapsed time changed from one snapshot to the next one with data. */
export interface SqlPlanChange {
  snapId: number;
  atMs: number | null;
  fromPlan: number;
  toPlan: number;
  /** Elapsed time per execution of each plan over the whole history, microseconds. */
  fromElapsedPerExecUs: number | undefined;
  toElapsedPerExecUs: number | undefined;
}

export interface SqlHistorySummary {
  /** Oldest first. */
  snapshots: SqlHistorySnapshot[];
  /** In order of first appearance: a plan keeps its position (and colour) whatever is filtered. */
  plans: SqlPlanHistory[];
  changes: SqlPlanChange[];
  totals: SqlWorkTotals;
  firstMs: number | null;
  lastMs: number | null;
  instances: number[];
}

function toMs(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Sums the history per snapshot and per plan. Rows with no snapshot id or plan hash are skipped,
 * and so are rows with no activity at all.
 */
export function summarizeSqlHistory(history: SqlHistory | null | undefined): SqlHistorySummary {
  const snapshots = new Map<number, SqlHistorySnapshot>();
  const plans = new Map<number, SqlPlanHistory>();
  const totals: SqlWorkTotals = { ...ZERO };
  const instances = new Set<number>();

  for (const row of sqlHistoryRows(history)) {
    if (row.snap_id === null || row.plan_hash_value === null) continue;
    const work: SqlWorkTotals = {
      executions: row.executions ?? 0,
      elapsedUs: row.elapsed_us ?? 0,
      cpuUs: row.cpu_us ?? 0,
      bufferGets: row.buffer_gets ?? 0,
      diskReads: row.disk_reads ?? 0,
      rowsProcessed: row.rows_processed ?? 0,
      ioWaitUs: row.io_wait_us ?? 0,
    };
    if (row.instance_number !== null) instances.add(row.instance_number);
    // AWR also writes a row for a child cursor that sat idle through the interval.
    if (work.executions === 0 && work.elapsedUs === 0 && work.bufferGets === 0) continue;
    const beginMs = toMs(row.begin_time);
    const endMs = toMs(row.end_time);

    let snapshot = snapshots.get(row.snap_id);
    if (!snapshot) {
      snapshot = { snapId: row.snap_id, beginMs, endMs, plans: [] };
      snapshots.set(row.snap_id, snapshot);
    }
    let point = snapshot.plans.find((p) => p.planHash === row.plan_hash_value);
    if (!point) {
      point = { planHash: row.plan_hash_value, ...ZERO };
      snapshot.plans.push(point);
    }
    addTotals(point, work);

    let plan = plans.get(row.plan_hash_value);
    if (!plan) {
      plan = {
        planHash: row.plan_hash_value, ...ZERO, snapshots: 0,
        firstSeenMs: null, lastSeenMs: null, elapsedShare: 0, sqlProfiles: [],
      };
      plans.set(row.plan_hash_value, plan);
    }
    addTotals(plan, work);
    addTotals(totals, work);
    if (row.sql_profile && !plan.sqlProfiles.includes(row.sql_profile)) plan.sqlProfiles.push(row.sql_profile);
  }

  const ordered = [...snapshots.values()].sort((a, b) => a.snapId - b.snapId);
  for (const snapshot of ordered) {
    snapshot.plans.sort((a, b) => b.elapsedUs - a.elapsedUs || a.planHash - b.planHash);
    const at = snapshot.endMs ?? snapshot.beginMs;
    for (const point of snapshot.plans) {
      const plan = plans.get(point.planHash)!;
      plan.snapshots += 1;
      if (at !== null) {
        if (plan.firstSeenMs === null) plan.firstSeenMs = at;
        plan.lastSeenMs = at;
      }
    }
  }

  // First appearance, oldest snapshot first; within one snapshot the busier plan first.
  const planOrder: SqlPlanHistory[] = [];
  for (const snapshot of ordered) {
    for (const point of snapshot.plans) {
      const plan = plans.get(point.planHash)!;
      if (!planOrder.includes(plan)) planOrder.push(plan);
    }
  }
  for (const plan of planOrder) plan.elapsedShare = totals.elapsedUs > 0 ? plan.elapsedUs / totals.elapsedUs : 0;

  const changes: SqlPlanChange[] = [];
  let previous: number | undefined;
  for (const snapshot of ordered) {
    const dominant = snapshot.plans[0]?.planHash;
    if (dominant === undefined) continue;
    if (previous !== undefined && dominant !== previous) {
      changes.push({
        snapId: snapshot.snapId,
        atMs: snapshot.endMs ?? snapshot.beginMs,
        fromPlan: previous,
        toPlan: dominant,
        fromElapsedPerExecUs: perExecution(plans.get(previous)!, 'elapsedUs'),
        toElapsedPerExecUs: perExecution(plans.get(dominant)!, 'elapsedUs'),
      });
    }
    previous = dominant;
  }

  const times = ordered.flatMap((s) => [s.beginMs, s.endMs]).filter((t): t is number => t !== null);
  return {
    snapshots: ordered,
    plans: planOrder,
    changes,
    totals,
    firstMs: times.length > 0 ? Math.min(...times) : null,
    lastMs: times.length > 0 ? Math.max(...times) : null,
    instances: [...instances].sort((a, b) => a - b),
  };
}

/** A child cursor's cumulative statistics in the shape the history uses. */
export function cursorTotals(child: SqlChildCursor): SqlWorkTotals {
  return {
    executions: child.executions ?? 0,
    elapsedUs: child.elapsed_us ?? 0,
    cpuUs: child.cpu_us ?? 0,
    bufferGets: child.buffer_gets ?? 0,
    diskReads: child.disk_reads ?? 0,
    rowsProcessed: child.rows_processed ?? 0,
    ioWaitUs: child.io_wait_us ?? 0,
  };
}

/** One bind across the child cursors: the value each child's plan was built with. */
export interface SqlBindComparison {
  name: string;
  position: number;
  datatype: string;
  /** `values[i]` belongs to `children[i]` of the summary; `undefined` when that child has no such bind. */
  values: (string | null | undefined)[];
  /** True when the children were not all built with the same value. */
  differs: boolean;
}

/** The statement in one instance's shared pool. */
export interface SqlInstanceCursors {
  instId: number;
  /** Child cursors the instance holds; 0 when the statement is not in its shared pool. */
  versionCount: number;
  /** Plans of the children Oracle can still pick (of all its children when none is left), in child order. */
  planHashes: number[];
}

/** Identifies a child across instances: child numbers repeat from one instance to the next. */
export function cursorKey(child: Pick<SqlChildCursor, 'inst_id' | 'child_number'>): string {
  return `${child.inst_id ?? 0}:${child.child_number}`;
}

/** `3` on one instance, `2/3` (instance/child) when the bundle covers several. */
export function cursorName(child: Pick<SqlChildCursor, 'inst_id' | 'child_number'>, multiInstance: boolean): string {
  return multiInstance && child.inst_id != null ? `${child.inst_id}/${child.child_number}` : String(child.child_number);
}

export interface SqlCursorsSummary {
  /** By instance, then by child number. */
  children: SqlChildCursor[];
  /**
   * One entry per instance the gather read, by instance number. Empty for a bundle that does not
   * name the instances (gathered from V$SQL, before the script read GV$).
   */
  instances: SqlInstanceCursors[];
  /** True when children of more than one instance can appear: show the instance beside the child. */
  multiInstance: boolean;
  /** The largest number of children on one instance: what a parse on that instance walks through. */
  maxVersions: number;
  /** The instance holding that many, when the bundle names instances. */
  maxVersionsInstId: number | null;
  /** Distinct plan hash values, in child order. */
  planHashes: number[];
  /** V$SQL_SHARED_CURSOR mismatch columns with the number of children that set them, most common first. */
  mismatchCounts: { name: string; children: number }[];
  /** Peeked binds side by side. Empty when no child has any. */
  peekedBinds: SqlBindComparison[];
  /** True when the bundle carries the bind values (not gathered with NOBINDS, not stripped). */
  bindValuesIncluded: boolean;
  bindAware: number;
  bindSensitive: number;
  /** Children Oracle will not pick again (`IS_SHAREABLE = N` or obsolete). */
  retired: number;
}

export function summarizeCursors(cursors: SqlCursors | null | undefined): SqlCursorsSummary {
  const children = [...(cursors?.children ?? [])].sort(
    (a, b) => (a.inst_id ?? 0) - (b.inst_id ?? 0) || a.child_number - b.child_number,
  );
  const planHashes: number[] = [];
  const mismatches = new Map<string, number>();
  for (const child of children) {
    if (child.plan_hash_value !== null && !planHashes.includes(child.plan_hash_value)) {
      planHashes.push(child.plan_hash_value);
    }
    for (const name of child.mismatches ?? []) mismatches.set(name, (mismatches.get(name) ?? 0) + 1);
  }

  const binds = new Map<string, SqlBindComparison>();
  children.forEach((child, i) => {
    for (const bind of child.peeked_binds ?? []) {
      const key = `${bind.position}\u0000${bind.name}`;
      let entry = binds.get(key);
      if (!entry) {
        entry = {
          name: bind.name, position: bind.position, datatype: bind.datatype,
          values: children.map(() => undefined), differs: false,
        };
        binds.set(key, entry);
      }
      entry.values[i] = bind.value;
    }
  });
  const peekedBinds = [...binds.values()].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  for (const bind of peekedBinds) {
    const seen = bind.values.filter((v) => v !== undefined);
    bind.differs = new Set(seen).size > 1;
  }

  const instIds = new Set<number>();
  for (const inst of cursors?.instances ?? []) instIds.add(inst.inst_id);
  for (const child of children) if (child.inst_id != null) instIds.add(child.inst_id);
  const instances: SqlInstanceCursors[] = [...instIds]
    .sort((a, b) => a - b)
    .map((instId) => {
      const own = children.filter((c) => c.inst_id === instId);
      const usable = own.filter((c) => c.is_shareable !== false && c.is_obsolete !== true);
      const hashes: number[] = [];
      for (const child of usable.length > 0 ? usable : own) {
        if (child.plan_hash_value !== null && !hashes.includes(child.plan_hash_value)) hashes.push(child.plan_hash_value);
      }
      return {
        instId,
        // The count the gather made over the whole view; the listed children when it made none.
        versionCount: cursors?.instances?.find((i) => i.inst_id === instId)?.version_count ?? own.length,
        planHashes: hashes,
      };
    });
  const busiest = instances.reduce<SqlInstanceCursors | undefined>(
    (max, inst) => (!max || inst.versionCount > max.versionCount ? inst : max),
    undefined,
  );

  return {
    children,
    instances,
    multiInstance: instances.length > 1,
    maxVersions: busiest ? busiest.versionCount : (cursors?.version_count ?? children.length),
    maxVersionsInstId: busiest ? busiest.instId : null,
    planHashes,
    mismatchCounts: [...mismatches.entries()]
      .map(([name, count]) => ({ name, children: count }))
      .sort((a, b) => b.children - a.children || a.name.localeCompare(b.name)),
    peekedBinds,
    bindValuesIncluded: cursors?.bind_values_included !== false,
    bindAware: children.filter((c) => c.is_bind_aware === true).length,
    bindSensitive: children.filter((c) => c.is_bind_sensitive === true).length,
    retired: children.filter((c) => c.is_shareable === false || c.is_obsolete === true).length,
  };
}

/**
 * What a V$SQL_SHARED_CURSOR column means, for the ones met in practice. A column not listed
 * here is shown by name only.
 */
const MISMATCH_EXPLANATIONS: Record<string, string> = {
  OPTIMIZER_MISMATCH:
    'The optimizer environment differs: a session parsed the statement with other optimizer parameters (optimizer_mode, optimizer_index_cost_adj, an ALTER SESSION, …).',
  OPTIMIZER_MODE_MISMATCH: 'The optimizer mode differs (ALL_ROWS, FIRST_ROWS_n, …).',
  BIND_MISMATCH: 'The bind variables differ in datatype or declared length.',
  BIND_LENGTH_UPGRADEABLE:
    'A bind value was longer than the length bucket the existing child was built for (32, 128, 2000, 4000 bytes).',
  BIND_EQUIV_FAILURE:
    'Adaptive cursor sharing: the bind values have a selectivity the existing child was not optimized for.',
  USER_BIND_PEEK_MISMATCH: 'The peeked bind values do not match the ones the existing child was built with.',
  LOAD_OPTIMIZER_STATS:
    'The existing child was marked for a re-optimization (adaptive cursor sharing or statistics feedback).',
  USE_FEEDBACK_STATS:
    'Statistics feedback: the actual row counts differed from the estimates, so the statement was optimized again.',
  ROLL_INVALID_MISMATCH:
    'Rolling invalidation: statistics were gathered and the existing child reached the end of its invalidation window.',
  LANGUAGE_MISMATCH: 'The NLS settings (language, sort, comparison) differ.',
  AUTH_CHECK_MISMATCH: 'The authorization check failed: another user or other privileges.',
  TRANSLATION_MISMATCH: 'The object names resolve to other objects, for example the same table name in another schema.',
  INSUFF_PRIVS: 'The parsing user lacks privileges on objects of the existing child.',
  INSUFF_PRIVS_REM: 'The parsing user lacks privileges on remote objects of the existing child.',
  ROW_LEVEL_SEC_MISMATCH: 'The row-level security (VPD) policies differ.',
  PX_MISMATCH: 'The parallel execution environment differs.',
  MULTI_PX_MISMATCH: 'The parallel execution environment differs (several slave SQL cursors).',
  STB_OBJECT_MISMATCH: 'A SQL plan baseline was created or changed after the existing child was built.',
  PURGED_CURSOR: 'The existing child was purged.',
  HASH_MATCH_FAILED:
    'No existing child has the literal-replacement binds this parse needs (cursor_sharing) or the matching selectivity (adaptive cursor sharing).',
  EDITION_MISMATCH: 'The session edition differs.',
  FLASHBACK_CURSOR: 'A flashback query: its cursor is never shared.',
  TOP_LEVEL_RPI_CURSOR: 'The statement ran as top-level recursive SQL.',
  DIFFERENT_LONG_LENGTH: 'The length of a LONG value differs.',
  PQ_SLAVE_MISMATCH: 'A parallel execution server could not share the existing child.',
  CURSOR_PARTS_MISMATCH: 'The cursor was compiled with other subexecution parts.',
  STATS_ROW_MISMATCH: 'Row source statistics collection differs (statistics_level, sql_trace, gather_plan_statistics).',
  DIFF_CALL_DURN: 'The call durations differ.',
  UNBOUND_CURSOR: 'The existing child was not fully built.',
  SQL_TYPE_MISMATCH: 'The SQL type does not match the existing child.',
  REMOTE_TRANS_MISMATCH: 'The remote base objects do not match.',
  LOGMINER_SESSION_MISMATCH: 'The LogMiner session parameters differ.',
  INCOMP_LTRL_MISMATCH: 'A literal was replaced by a bind in one parse and not in the other (cursor_sharing).',
  OVERLAP_TIME_MISMATCH: 'The error_on_overlap_time setting differs.',
  SQL_REDIRECT_MISMATCH: 'The SQL redirection differs.',
  MV_QUERY_GEN_MISMATCH: 'The cursor was generated for a materialized view refresh.',
  USER_BIND_PEEK_MISMATCH_2: 'The peeked bind values do not match the ones the existing child was built with.',
  TYPCHK_DEP_MISMATCH: 'A type-check dependency differs.',
  NO_TRIGGER_MISMATCH: 'The trigger setting differs.',
  LITREP_COMP_MISMATCH: 'The literal replacement differs.',
  PLSQL_CMP_SWITCHS_DIFF: 'The PL/SQL compiler switches differ.',
  CURSOR_SHARING_MISMATCH: 'The cursor_sharing setting differs.',
  MULTI_TENANT_MISMATCH: 'The container (PDB) differs.',
};

export function explainCursorMismatch(name: string): string | undefined {
  return MISMATCH_EXPLANATIONS[name];
}

export type SqlFindingLevel = 'info' | 'notice' | 'warning';

/** One statement about the SQL_ID that the bundle's numbers support. */
export interface SqlFinding {
  id: string;
  level: SqlFindingLevel;
  /** Two or three words naming what the finding is about, for a chip: `Slower plan`. */
  label: string;
  /** The number or name the finding turns on, beside the label: `4.5×`, `2`, `OPTIMIZER_MISMATCH`. */
  value?: string;
  /** The finding as one sentence. */
  title: string;
  /** The numbers behind it, read on demand. */
  detail: string;
  /** Which pane shows the evidence. */
  section: 'history' | 'cursors';
}

function ratioText(ratio: number): string {
  return ratio >= 10 ? `${Math.round(ratio)}×` : `${ratio.toFixed(1)}×`;
}

/** Microseconds as text: `812 us`, `4.2 ms`, `1.25 s`, `3m 12s`. */
export function formatMicros(us: number | undefined | null): string {
  if (us === undefined || us === null || !Number.isFinite(us)) return '-';
  if (us < 1000) return `${Math.round(us)} us`;
  const ms = us / 1000;
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${ms.toFixed(ms < 100 ? 1 : 0)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(2)} s`;
  const whole = Math.round(s);
  if (whole < 3600) return `${Math.floor(whole / 60)}m ${whole % 60}s`;
  return `${Math.floor(whole / 3600)}h ${Math.floor((whole % 3600) / 60)}m`;
}

/** A plan needs this many executions in the history before its average is compared with another. */
const MIN_EXECUTIONS_TO_COMPARE = 2;
/** Plans closer than this in elapsed time per execution are not called slower or faster. */
const SLOWER_PLAN_RATIO = 2;
/** Rows per execution further apart than this: the plans did not do the same work. */
const DIFFERENT_WORK_RATIO = 5;
/** One plan this much slower in one snapshot than in another is worth a line. */
const SAME_PLAN_VARIANCE_RATIO = 5;
/** Buffer gets per execution up by this much: the slow snapshot did more work, it did not wait more. */
const SAME_PLAN_MORE_WORK_RATIO = 2;

interface SamePlanVariance {
  planHash: number;
  ratio: number;
  bestUs: number;
  worstUs: number;
  bestSnapId: number;
  worstSnapId: number;
  bestGets: number;
  worstGets: number;
}

/** The plan whose elapsed time per execution differs most between two of its own snapshots. */
function widestSamePlanVariance(history: SqlHistorySummary): SamePlanVariance | undefined {
  let widest: SamePlanVariance | undefined;
  for (const plan of history.plans) {
    let best: { us: number; snapId: number; gets: number } | undefined;
    let worst: typeof best;
    for (const snapshot of history.snapshots) {
      const point = snapshot.plans.find((p) => p.planHash === plan.planHash);
      const us = point ? perExecution(point, 'elapsedUs') : undefined;
      if (!point || us === undefined || us <= 0) continue;
      const entry = { us, snapId: snapshot.snapId, gets: perExecution(point, 'bufferGets') ?? 0 };
      if (!best || us < best.us) best = entry;
      if (!worst || us > worst.us) worst = entry;
    }
    if (!best || !worst || best.snapId === worst.snapId) continue;
    const ratio = worst.us / best.us;
    if (ratio >= SAME_PLAN_VARIANCE_RATIO && (!widest || ratio > widest.ratio)) {
      widest = {
        planHash: plan.planHash, ratio,
        bestUs: best.us, worstUs: worst.us,
        bestSnapId: best.snapId, worstSnapId: worst.snapId,
        bestGets: best.gets, worstGets: worst.gets,
      };
    }
  }
  return widest;
}

/**
 * Findings from the history and the child cursors, most important first. Every finding rests on
 * numbers in the bundle; none is a recommendation.
 */
export function sqlFindings(
  bundle: Pick<MetadataBundle, 'sql_history' | 'cursors'>,
  summaries?: { history?: SqlHistorySummary; cursors?: SqlCursorsSummary },
): SqlFinding[] {
  const findings: SqlFinding[] = [];

  if (bundle.sql_history) {
    const history = summaries?.history ?? summarizeSqlHistory(bundle.sql_history);
    const comparable = history.plans.filter((p) => p.executions >= MIN_EXECUTIONS_TO_COMPARE);
    const byTime = [...comparable].sort(
      (a, b) => perExecution(a, 'elapsedUs')! - perExecution(b, 'elapsedUs')!,
    );
    const fastest = byTime[0];
    const slowest = byTime[byTime.length - 1];

    if (history.plans.length > 1 && fastest && slowest && fastest !== slowest) {
      const fast = perExecution(fastest, 'elapsedUs')!;
      const slow = perExecution(slowest, 'elapsedUs')!;
      const ratio = fast > 0 ? slow / fast : Infinity;
      if (ratio >= SLOWER_PLAN_RATIO) {
        const fastRows = perExecution(fastest, 'rowsProcessed') ?? 0;
        const slowRows = perExecution(slowest, 'rowsProcessed') ?? 0;
        const rowRatio = Math.max(fastRows, 1) / Math.max(slowRows, 1);
        const differentWork = rowRatio >= DIFFERENT_WORK_RATIO || rowRatio <= 1 / DIFFERENT_WORK_RATIO;
        findings.push({
          id: 'history-slower-plan',
          level: 'warning',
          section: 'history',
          label: 'Slower plan',
          value: Number.isFinite(ratio) ? ratioText(ratio) : undefined,
          title: `Plan ${slowest.planHash} is ${Number.isFinite(ratio) ? ratioText(ratio) : 'far'} slower per execution than plan ${fastest.planHash}`,
          detail:
            `${formatMicros(slow)} against ${formatMicros(fast)} per execution over the AWR history ` +
            `(${slowest.executions.toLocaleString('en-US')} and ${fastest.executions.toLocaleString('en-US')} executions).` +
            (differentWork
              ? ` The two did not do the same work: ${formatCount(slowRows)} against ${formatCount(fastRows)} rows per execution, so other bind values may explain part of the gap.`
              : ' An average hides the bind values each plan ran with: the chart shows when each one ran and what it cost then.'),
        });
      }
    }

    if (history.changes.length > 0) {
      const last = history.changes[history.changes.length - 1];
      const when = last.atMs !== null ? ` at ${formatUtc(last.atMs)}` : '';
      let effect = '';
      let slowerNow = false;
      if (last.fromElapsedPerExecUs !== undefined && last.toElapsedPerExecUs !== undefined && last.fromElapsedPerExecUs > 0) {
        const ratio = last.toElapsedPerExecUs / last.fromElapsedPerExecUs;
        slowerNow = ratio >= SLOWER_PLAN_RATIO;
        if (slowerNow) effect = ` On average the new plan is ${ratioText(ratio)} slower per execution.`;
        else if (ratio <= 1 / SLOWER_PLAN_RATIO) effect = ` On average the new plan is ${ratioText(1 / ratio)} faster per execution.`;
        else effect = ' Both plans average about the same elapsed time per execution.';
      }
      findings.push({
        id: 'history-plan-change',
        level: slowerNow ? 'warning' : 'notice',
        section: 'history',
        label: history.changes.length === 1 ? 'Plan change' : 'Plan changes',
        value: String(history.changes.length),
        title:
          history.changes.length === 1
            ? `The plan changed once in the AWR history`
            : `The plan changed ${history.changes.length} times in the AWR history`,
        detail: `Last change${when}: plan ${last.fromPlan} gave way to plan ${last.toPlan}.${effect}`,
      });
    } else if (history.plans.length === 1 && history.snapshots.length > 0) {
      findings.push({
        id: 'history-one-plan',
        level: 'info',
        section: 'history',
        label: 'One plan throughout',
        title: 'One plan in the whole AWR history',
        detail: `Plan ${history.plans[0].planHash} ran in all ${history.snapshots.length} snapshots that captured the statement. A slowdown here is not a plan change.`,
      });
    }
  }

  if (bundle.sql_history) {
    const history = summaries?.history ?? summarizeSqlHistory(bundle.sql_history);
    const variance = widestSamePlanVariance(history);
    if (variance) {
      const moreWork = variance.bestGets > 0 ? variance.worstGets / variance.bestGets : 1;
      findings.push({
        id: 'history-same-plan-varies',
        level: 'notice',
        section: 'history',
        label: 'Same plan, spread',
        value: ratioText(variance.ratio),
        title: `Plan ${variance.planHash} itself ran ${ratioText(variance.ratio)} slower in one snapshot than in another`,
        detail:
          `${formatMicros(variance.worstUs)} per execution in snapshot ${variance.worstSnapId} against ${formatMicros(variance.bestUs)} in snapshot ${variance.bestSnapId}, on the same plan. ` +
          (moreWork >= SAME_PLAN_MORE_WORK_RATIO
            ? `It read ${ratioText(moreWork)} the buffers per execution, so it did more work: other bind values or more data, not a plan change.`
            : 'The buffer gets per execution stayed about the same, so the extra time went into waiting (I/O, locks, CPU queue), not into more work.'),
      });
    }
  }

  if (bundle.cursors) {
    const cursors = summaries?.cursors ?? summarizeCursors(bundle.cursors);
    // A parse walks the children of its own instance: the longest list is what costs.
    const versions = cursors.maxVersions;
    const holding = cursors.instances.filter((i) => i.versionCount > 0);
    if (holding.length > 1 && new Set(holding.map((i) => [...i.planHashes].sort().join(','))).size > 1) {
      findings.push({
        id: 'cursors-plans-by-instance',
        level: 'notice',
        section: 'cursors',
        label: 'Plans differ by instance',
        value: `${holding.length} instances`,
        title: 'The instances do not run this statement with the same plans',
        detail:
          holding.map((i) => `Instance ${i.instId}: plan ${i.planHashes.join(', ') || 'unknown'}`).join('. ') +
          '. Each instance has its own shared pool and parses the statement for itself, with the binds and statistics it sees then.',
      });
    }
    if (holding.length > 0 && holding.length < cursors.instances.length) {
      const without = cursors.instances.filter((i) => i.versionCount === 0).map((i) => i.instId);
      findings.push({
        id: 'cursors-not-on-every-instance',
        level: 'info',
        section: 'cursors',
        label: 'In shared pool',
        value: `${holding.length} of ${cursors.instances.length} instances`,
        title: `The statement is not in the shared pool of instance ${without.join(', ')}`,
        detail: 'It never ran there, or its cursor aged out. The next execution on that instance is a hard parse and may get another plan.',
      });
    }
    if (cursors.planHashes.length > 1) {
      const differing = cursors.peekedBinds.filter((b) => b.differs).map((b) => b.name);
      findings.push({
        id: 'cursors-several-plans',
        level: 'notice',
        section: 'cursors',
        label: 'Plans in shared pool',
        value: String(cursors.planHashes.length),
        title: `${cursors.planHashes.length} different plans are in the shared pool right now`,
        detail:
          `The ${cursors.children.length} child cursors use plans ${cursors.planHashes.join(', ')}.` +
          (differing.length > 0
            ? ` They were built with different values for ${differing.join(', ')}: which plan a session gets depends on the binds.`
            : ''),
      });
    }
    if (cursors.bindAware > 0) {
      findings.push({
        id: 'cursors-bind-aware',
        level: 'info',
        section: 'cursors',
        label: 'Bind-aware',
        value: `${cursors.bindAware} of ${cursors.children.length}`,
        title: 'Adaptive cursor sharing is active for this statement',
        detail: `${cursors.bindAware} of ${cursors.children.length} child cursors are bind-aware: Oracle picks a child by the selectivity of the bind values.`,
      });
    }
    if (versions >= 20) {
      const top = cursors.mismatchCounts[0];
      findings.push({
        id: 'cursors-many-versions',
        level: 'warning',
        section: 'cursors',
        label: 'Child cursors',
        value: String(versions),
        title:
          cursors.multiInstance && cursors.maxVersionsInstId !== null
            ? `${versions} child cursors for one statement on instance ${cursors.maxVersionsInstId}`
            : `${versions} child cursors for one statement`,
        detail:
          'Every parse walks the list of children, which costs CPU and library cache mutex time.' +
          (top ? ` The most common reason here is ${top.name} (${top.children} children).` : ''),
      });
    }
    const top = cursors.mismatchCounts[0];
    if (top && versions < 20 && cursors.children.length > 1) {
      findings.push({
        id: 'cursors-why-not-shared',
        level: 'info',
        section: 'cursors',
        label: 'Not shared',
        value: top.name,
        title: `Children were not shared mostly because of ${top.name}`,
        detail: explainCursorMismatch(top.name) ?? `${top.children} child cursors set ${top.name} in V$SQL_SHARED_CURSOR.`,
      });
    }
  }

  const rank: Record<SqlFindingLevel, number> = { warning: 0, notice: 1, info: 2 };
  return findings.sort((a, b) => rank[a.level] - rank[b.level]);
}

function formatCount(value: number): string {
  if (value >= 100 || Number.isInteger(value)) return Math.round(value).toLocaleString('en-US');
  return value.toFixed(value < 10 ? 2 : 1);
}

/** `2026-12-09 22:26 UTC`. Bundle timestamps are UTC. */
export function formatUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}
