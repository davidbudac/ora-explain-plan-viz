import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parseBundle } from '../bundle';
import type { SqlCursors, SqlHistory } from '../bundle';
import {
  cursorKey, cursorName, explainCursorMismatch, formatMicros, perExecution, sqlFindings, summarizeCursors,
  summarizeSqlHistory,
} from '../sqlDossier';

const fixture = (name: string) =>
  parseBundle(readFileSync(`src/lib/metadata/__tests__/fixtures/${name}`, 'utf8'));

// Real capture (dbmint, 19.27, PDB1, 2026-12-13): `@gather_plan_metadata.sql 043fkp2jcxrqg ""
// demo_bundle.json` as SYSDBA. One bind-variable count over SOE.ORDERS run from SQL*Plus in ten
// phases with a manual AWR snapshot after each: narrow binds on the index plan (2051936278), wide
// binds on the same plan, a session with optimizer_index_cost_adj = 10000 that got the full scan
// (3063183323), then a session where adaptive cursor sharing made bind-aware children.
const flip = fixture('gather-bundle-v4-plan-flip-19c.json');
// The earlier capture: one plan hash, four bind-aware children, three AWR rows.
const onePlan = fixture('gather-bundle-v4-cursors-19c.json');
// The plan-flip statement gathered again (same database and day) by the script that reads the
// GV$ views: `@gather_plan_metadata.sql 043fkp2jcxrqg "" gv_bundle.json` as SYSDBA. dbmint is a
// single instance, so every child is on instance 1.
const gv = fixture('gather-bundle-v4-gv-cursors-19c.json');

/**
 * The GV$ capture as a second instance would extend it. No RAC database was at hand, so this is
 * not a capture: instance 2 holds copies of the two full-scan children (as its children 0 and
 * 1), instance 3 is up and has never parsed the statement.
 */
function threeInstances(): SqlCursors {
  const cursors = gv.cursors!;
  const fullScan = cursors.children.filter((c) => c.plan_hash_value === 3063183323);
  return {
    ...cursors,
    instances: [
      { inst_id: 1, version_count: 7 },
      { inst_id: 2, version_count: 2 },
      { inst_id: 3, version_count: 0 },
    ],
    version_count: 9,
    children: [...fullScan.map((c, i) => ({ ...c, inst_id: 2, child_number: i })), ...cursors.children],
  };
}

describe('summarizeSqlHistory — real 19c plan flip', () => {
  const summary = summarizeSqlHistory(flip.sql_history);

  it('keeps the plans in order of first appearance and the snapshots oldest first', () => {
    expect(summary.plans.map((p) => p.planHash)).toEqual([2051936278, 3063183323]);
    expect(summary.snapshots.map((s) => s.snapId)).toEqual(
      [6152, 6153, 6154, 6155, 6156, 6157, 6158, 6159, 6160, 6161],
    );
    expect(summary.instances).toEqual([1]);
  });

  it('skips the rows AWR wrote for a child that sat idle through the interval', () => {
    // 15 rows in the bundle, 4 of them with no execution, no time and no buffer get.
    expect(flip.sql_history?.rows).toHaveLength(15);
    expect(summary.snapshots.reduce((n, s) => n + s.plans.length, 0)).toBe(11);
    expect(summary.snapshots.find((s) => s.snapId === 6157)?.plans.map((p) => p.planHash)).toEqual([3063183323]);
    // So the index plan was "seen" in 7 snapshots, not in all 10.
    expect(summary.plans[0].snapshots).toBe(7);
    expect(summary.plans[1].snapshots).toBe(4);
  });

  it('sums the work per plan', () => {
    const [index, full] = summary.plans;
    expect(index.executions).toBe(8111);
    expect(full.executions).toBe(368);
    // The full scan reads the same 32,239 blocks whatever the binds.
    expect(Math.round(perExecution(full, 'bufferGets')!)).toBe(32239);
    expect(index.elapsedShare + full.elapsedShare).toBeCloseTo(1, 6);
    expect(summary.totals.executions).toBe(8479);
  });

  it('finds the two plan changes: to the full scan and back', () => {
    expect(summary.changes.map((c) => [c.snapId, c.fromPlan, c.toPlan])).toEqual([
      [6157, 2051936278, 3063183323],
      [6160, 3063183323, 2051936278],
    ]);
  });

  it('orders the plans of one snapshot by elapsed time', () => {
    const last = summary.snapshots[summary.snapshots.length - 1];
    expect(last.plans.map((p) => p.planHash)).toEqual([2051936278, 3063183323]);
    expect(last.plans[0].elapsedUs).toBeGreaterThan(last.plans[1].elapsedUs);
  });
});

describe('summarizeSqlHistory — edge cases', () => {
  const history = (rows: (number | string | null)[][]): SqlHistory => ({
    source: 'DBA_HIST_SQLSTAT', dbid: 1, snap_interval_minutes: 60, retention_days: 8, truncated: false,
    columns: ['snap_id', 'instance_number', 'begin_time', 'end_time', 'plan_hash_value', 'executions', 'elapsed_us', 'buffer_gets'],
    rows,
  });

  it('returns an empty summary for a missing or empty history', () => {
    for (const input of [null, undefined, history([])]) {
      const summary = summarizeSqlHistory(input);
      expect(summary.snapshots).toEqual([]);
      expect(summary.plans).toEqual([]);
      expect(summary.firstMs).toBeNull();
    }
  });

  it('adds the instances of one snapshot together', () => {
    const summary = summarizeSqlHistory(history([
      [10, 1, '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z', 111, 4, 4000, 40],
      [10, 2, '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z', 111, 6, 8000, 60],
    ]));
    expect(summary.snapshots).toHaveLength(1);
    expect(summary.snapshots[0].plans[0]).toMatchObject({ planHash: 111, executions: 10, elapsedUs: 12000, bufferGets: 100 });
    expect(summary.instances).toEqual([1, 2]);
  });

  it('has no per-execution value for an interval that only holds the tail of a long run', () => {
    const summary = summarizeSqlHistory(history([
      [10, 1, '2026-01-01T10:00:00Z', '2026-01-01T11:00:00Z', 111, 1, 3_000_000, 10],
      [11, 1, '2026-01-01T11:00:00Z', '2026-01-01T12:00:00Z', 111, 0, 9_000_000, 30],
    ]));
    expect(perExecution(summary.snapshots[1].plans[0], 'elapsedUs')).toBeUndefined();
    // Over the whole history the run still counts once: 12 s for one execution.
    expect(perExecution(summary.plans[0], 'elapsedUs')).toBe(12_000_000);
  });

  it('skips rows without a snapshot id or a plan hash', () => {
    const summary = summarizeSqlHistory(history([
      [null, 1, null, null, 111, 1, 1, 1],
      [10, 1, null, null, null, 1, 1, 1],
      [10, 1, 'not a date', null, 222, 1, 1, 1],
    ]));
    expect(summary.plans.map((p) => p.planHash)).toEqual([222]);
    expect(summary.snapshots[0].beginMs).toBeNull();
  });
});

describe('summarizeCursors — real 19c captures', () => {
  it('compares the peeked binds of the seven children', () => {
    const summary = summarizeCursors(flip.cursors);
    expect(summary.children.map((c) => c.child_number)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(summary.planHashes).toEqual([2051936278, 3063183323]);
    expect(summary.bindValuesIncluded).toBe(true);
    const [w1, w2] = summary.peekedBinds;
    expect([w1.name, w2.name]).toEqual([':W1', ':W2']);
    expect(w1.values).toEqual(['138', '813', '417', '88', '1', '733', '256']);
    expect(w2.values[4]).toBe('900');
    expect(w1.differs && w2.differs).toBe(true);
  });

  it('counts the mismatch reasons and the cursor states', () => {
    const summary = summarizeCursors(flip.cursors);
    expect(summary.mismatchCounts[0]).toEqual({ name: 'OPTIMIZER_MISMATCH', children: 6 });
    expect(summary.mismatchCounts.map((m) => m.name)).toContain('BIND_EQUIV_FAILURE');
    expect(summary.bindAware).toBe(4);
    expect(summary.bindSensitive).toBe(7);
    expect(summary.retired).toBe(3);
  });

  it('reports binds that are the same in every child as not differing', () => {
    const summary = summarizeCursors(onePlan.cursors);
    expect(summary.planHashes).toEqual([3063183323]);
    expect(summary.peekedBinds.find((b) => b.name === ':N')?.differs).toBe(false);
    expect(summary.peekedBinds.find((b) => b.name === ':D1')?.differs).toBe(true);
  });

  it('is empty for a bundle without the section', () => {
    const summary = summarizeCursors(null);
    expect(summary.children).toEqual([]);
    expect(summary.peekedBinds).toEqual([]);
  });
});

describe('summarizeCursors — instances', () => {
  it('reads the instance of every child from a GV$ capture', () => {
    expect(gv.cursors?.scope).toBe('cluster');
    expect(gv.cursors?.instance_number).toBe(1);
    expect(gv.cursors?.instances).toEqual([{ inst_id: 1, version_count: 7 }]);
    expect(gv.cursors?.children.map((c) => c.inst_id)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    // The same children, reasons and binds as the V$ capture of the same statement.
    const strip = (cursors: SqlCursors) =>
      cursors.children.map((c) => [c.child_number, c.plan_hash_value, c.mismatches, c.reasons, c.peeked_binds, c.cs_selectivity]);
    expect(strip(gv.cursors!)).toEqual(strip(flip.cursors!));

    const summary = summarizeCursors(gv.cursors);
    expect(summary.instances).toEqual([{ instId: 1, versionCount: 7, planHashes: [2051936278, 3063183323] }]);
    expect(summary.multiInstance).toBe(false);
    expect(summary.maxVersions).toBe(7);
    expect(sqlFindings(gv).map((f) => f.id)).toEqual(sqlFindings(flip).map((f) => f.id));
  });

  it('names no instance for a bundle gathered from V$SQL', () => {
    const summary = summarizeCursors(flip.cursors);
    expect(summary.instances).toEqual([]);
    expect(summary.multiInstance).toBe(false);
    expect(summary.maxVersions).toBe(7);
    expect(cursorName(flip.cursors!.children[4], summary.multiInstance)).toBe('4');
  });

  it('keeps the children of several instances apart', () => {
    const summary = summarizeCursors(threeInstances());
    expect(summary.multiInstance).toBe(true);
    expect(summary.children.map((c) => cursorName(c, true))).toEqual(
      ['1/0', '1/1', '1/2', '1/3', '1/4', '1/5', '1/6', '2/0', '2/1'],
    );
    expect(new Set(summary.children.map(cursorKey)).size).toBe(9);
    expect(summary.instances).toEqual([
      { instId: 1, versionCount: 7, planHashes: [2051936278, 3063183323] },
      { instId: 2, versionCount: 2, planHashes: [3063183323] },
      { instId: 3, versionCount: 0, planHashes: [] },
    ]);
    expect([summary.maxVersions, summary.maxVersionsInstId]).toEqual([7, 1]);
    // A bind is compared across every child, whatever its instance.
    expect(summary.peekedBinds[0].values).toHaveLength(9);
  });
});

describe('sqlFindings', () => {
  it('says when the instances run different plans, or do not all hold the statement', () => {
    const byId = Object.fromEntries(sqlFindings({ cursors: threeInstances() }).map((f) => [f.id, f]));
    expect([byId['cursors-plans-by-instance'].label, byId['cursors-plans-by-instance'].value]).toEqual(
      ['Plans differ by instance', '2 instances'],
    );
    expect(byId['cursors-plans-by-instance'].detail).toContain(
      'Instance 1: plan 2051936278, 3063183323. Instance 2: plan 3063183323.',
    );
    expect(byId['cursors-not-on-every-instance'].value).toBe('2 of 3 instances');
    expect(byId['cursors-not-on-every-instance'].title).toBe('The statement is not in the shared pool of instance 3');
  });

  it('counts a version list per instance: a parse walks only its own', () => {
    const child = (inst: number, n: number) => ({
      inst_id: inst, child_number: n, plan_hash_value: 1, executions: 1, elapsed_us: 1, cpu_us: 1, buffer_gets: 1,
      disk_reads: 0, rows_processed: 1,
    });
    const children = [1, 2].flatMap((inst) => Array.from({ length: 15 }, (_, n) => child(inst, n)));
    const spread: SqlCursors = {
      scope: 'cluster', version_count: 30, truncated: false, children,
      instances: [{ inst_id: 1, version_count: 15 }, { inst_id: 2, version_count: 15 }],
    };
    expect(sqlFindings({ cursors: spread }).map((f) => f.id)).not.toContain('cursors-many-versions');
    const long: SqlCursors = { ...spread, instances: [{ inst_id: 1, version_count: 15 }, { inst_id: 2, version_count: 40 }] };
    expect(sqlFindings({ cursors: long }).find((f) => f.id === 'cursors-many-versions')?.title).toBe(
      '40 child cursors for one statement on instance 2',
    );
  });

  it('names the slower plan, the plan changes and the same-plan slowdown of the plan flip', () => {
    const findings = sqlFindings(flip);
    const byId = Object.fromEntries(findings.map((f) => [f.id, f]));

    expect(byId['history-slower-plan'].title).toMatch(/^Plan 3063183323 is \d+(\.\d)?× slower per execution than plan 2051936278$/);
    expect(byId['history-plan-change'].title).toBe('The plan changed 2 times in the AWR history');
    // What a chip shows: a short label and the number the finding turns on.
    expect(findings.map((f) => [f.label, f.value])).toEqual([
      ['Slower plan', '4.5×'],
      ['Plan changes', '2'],
      ['Same plan, spread', '437×'],
      ['Plans in shared pool', '2'],
      ['Bind-aware', '4 of 7'],
      ['Not shared', 'OPTIMIZER_MISMATCH'],
    ]);
    expect(byId['history-plan-change'].detail).toContain('plan 3063183323 gave way to plan 2051936278');

    // The index plan ran wide binds in snapshot 6161: more buffers per execution, not more waiting.
    expect(byId['history-same-plan-varies'].title).toContain('Plan 2051936278 itself ran');
    expect(byId['history-same-plan-varies'].detail).toContain('snapshot 6161');
    expect(byId['history-same-plan-varies'].detail).toContain('did more work');

    expect(byId['cursors-several-plans'].detail).toContain(':W1, :W2');
    expect(byId['cursors-bind-aware']).toBeDefined();
    expect(byId['cursors-why-not-shared'].title).toContain('OPTIMIZER_MISMATCH');
    // Warnings first.
    expect(findings[0].level).toBe('warning');
  });

  it('says a single plan is not a plan change', () => {
    const findings = sqlFindings(onePlan);
    expect(findings.map((f) => f.id)).toContain('history-one-plan');
    expect(findings.map((f) => f.id)).not.toContain('history-plan-change');
    expect(findings.map((f) => f.id)).not.toContain('cursors-several-plans');
  });

  it('has nothing to say about a bundle without the two sections', () => {
    expect(sqlFindings({})).toEqual([]);
    expect(sqlFindings({ sql_history: null, cursors: null })).toEqual([]);
  });

  it('flags a long version list', () => {
    const children = Array.from({ length: 30 }, (_, i) => ({
      child_number: i, plan_hash_value: 1, executions: 1, elapsed_us: 1, cpu_us: 1, buffer_gets: 1,
      disk_reads: 0, rows_processed: 1, mismatches: i ? ['BIND_LENGTH_UPGRADEABLE'] : [],
    }));
    const findings = sqlFindings({ cursors: { version_count: 30, truncated: false, children } });
    const many = findings.find((f) => f.id === 'cursors-many-versions');
    expect(many?.level).toBe('warning');
    expect(many?.detail).toContain('BIND_LENGTH_UPGRADEABLE (29 children)');
  });
});

describe('helpers', () => {
  it('formats microseconds across the ranges', () => {
    expect(formatMicros(812)).toBe('812 us');
    expect(formatMicros(1230)).toBe('1.23 ms');
    expect(formatMicros(61_886)).toBe('61.9 ms');
    expect(formatMicros(484_727)).toBe('485 ms');
    expect(formatMicros(4_587_351)).toBe('4.59 s');
    expect(formatMicros(192_000_000)).toBe('3m 12s');
    expect(formatMicros(7_500_000_000)).toBe('2h 5m');
    expect(formatMicros(undefined)).toBe('-');
  });

  it('explains the common mismatch columns and leaves unknown ones alone', () => {
    expect(explainCursorMismatch('BIND_EQUIV_FAILURE')).toContain('Adaptive cursor sharing');
    expect(explainCursorMismatch('SOMETHING_NEW_IN_23AI')).toBeUndefined();
  });
});
