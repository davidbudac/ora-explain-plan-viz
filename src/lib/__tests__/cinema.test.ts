// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { SAMPLE_PLANS } from '../../examples';
import { buildCinemaBeats, buildCinemaFinale, describeMisestimate, explainOperation, MAX_STEP_BEATS, workDoneAt } from '../cinema';
import { parsePlan } from '../parser';
import { buildReplayScript } from '../replay';
import type { ReplayScript } from '../replay';
import { buildPlan } from './fixtures/buildPlan';

function script(plan: Parameters<typeof buildReplayScript>[0]): ReplayScript {
  const s = buildReplayScript(plan);
  if (!s) throw new Error('no script');
  return s;
}
const example = (name: string) => script(parsePlan(SAMPLE_PLANS.find((x) => x.name.includes(name))!.data));

// SELECT ← SORT ORDER BY (spills) ← HASH JOIN (DIM build, FACT probe)
const SPILL_PLAN = buildPlan({
  id: 0, op: 'SELECT STATEMENT', actualRows: 1000, starts: 1,
  kids: [{
    id: 1, op: 'SORT ORDER BY', rows: 1000, actualRows: 1000, starts: 1, tempUsed: 50 * 1024 * 1024, memoryUsed: 5 * 1024 * 1024,
    kids: [{
      id: 2, op: 'HASH JOIN', rows: 1000, actualRows: 1000, starts: 1,
      kids: [
        { id: 3, op: 'TABLE ACCESS FULL', objectName: 'DIM', rows: 50, actualRows: 50, starts: 1 },
        { id: 4, op: 'TABLE ACCESS FULL', objectName: 'FACT', rows: 1000, actualRows: 1000, starts: 1 },
      ],
    }],
  }],
});

describe('explainOperation', () => {
  const s = script(SPILL_PLAN);
  const explain = (id: number) => explainOperation(s.tracks.get(id)!);

  it('names the object and says how the row source works', () => {
    expect(explain(3)).toContain('every block of DIM below its high-water mark');
    expect(explain(2)).toContain('hash table in memory (the build)');
    expect(explain(1)).toContain('Nothing comes out until the last input row has arrived');
    expect(explain(0)).toContain('hands them to the client');
  });

  it('adds how often an operation on the inner side of a loop was started', () => {
    const nl = example('Cardinality Trap');
    const inner = nl.order.find((tr) => tr.perStart && tr.node.operation.startsWith('INDEX RANGE SCAN'))!;
    expect(explainOperation(inner)).toMatch(/walks along the leaf blocks.*started once per incoming row: 20\.0K times\./);
    const driver = nl.order.find((tr) => tr.node.operation === 'TABLE ACCESS FULL')!;
    expect(explainOperation(driver)).not.toContain('inner side of a loop');
  });

  it('falls back to a generic sentence for operations it has no entry for', () => {
    const s2 = script(buildPlan({
      id: 0, op: 'SELECT STATEMENT', kids: [{ id: 1, op: 'XMLTABLE EVALUATION', kids: [{ id: 2, op: 'SOME NEW SCAN', objectName: 'T' }] }],
    }));
    expect(explainOperation(s2.tracks.get(1)!)).toBe('Takes the rows from below and passes its result up to its parent.');
    expect(explainOperation(s2.tracks.get(2)!)).toBe('Reads T.');
  });
});

describe('buildCinemaBeats', () => {
  it('keeps every replay chapter and adds a step per operation the chapters do not introduce', () => {
    const s = script(SPILL_PLAN);
    const beats = buildCinemaBeats(s);
    for (const c of s.chapters) expect(beats.some((b) => b.kind === c.kind && b.title === c.title)).toBe(true);
    const steps = beats.filter((b) => b.kind === 'step');
    // DIM opens the film (the "start" chapter) and the root arrives with "first row".
    expect(steps.map((b) => b.focus[0]).sort()).toEqual([1, 2, 4]);
    expect(beats[0].kind).toBe('start');
    expect(beats[0].caption).toContain('high-water mark');
    expect(beats[beats.length - 1].kind).toBe('done');
  });

  it('orders the beats in time, inside the script, each with its own moment', () => {
    for (const name of ['Cardinality Trap', 'Window Sort Spill', 'Skewed Parallel', 'Complex Plan']) {
      const s = example(name);
      const beats = buildCinemaBeats(s);
      for (let i = 1; i < beats.length; i++) expect(beats[i].t).toBeGreaterThan(beats[i - 1].t);
      expect(beats[0].t).toBeGreaterThanOrEqual(0);
      expect(beats[beats.length - 1].t).toBeLessThanOrEqual(s.duration + 1e-9);
      for (const b of beats) for (const id of b.focus) expect(s.tracks.has(id)).toBe(true);
    }
  });

  it('introduces inputs before the operation that consumes them', () => {
    const s = example('Cardinality Trap');
    const steps = buildCinemaBeats(s).filter((b) => b.kind === 'step').map((b) => b.focus[0]);
    for (const id of steps) {
      for (const child of s.tracks.get(id)!.childIds) {
        if (steps.includes(child)) expect(steps.indexOf(child)).toBeLessThan(steps.indexOf(id));
      }
    }
  });

  it('caps the steps of a large plan', () => {
    const s = example('Skewed Parallel');
    expect(s.order.length).toBeGreaterThan(MAX_STEP_BEATS + 2);
    expect(buildCinemaBeats(s).filter((b) => b.kind === 'step')).toHaveLength(MAX_STEP_BEATS);
  });
});

describe('workDoneAt', () => {
  it('grows from nothing to the operation\'s share of the work', () => {
    const s = script(SPILL_PLAN);
    let total = 0;
    for (const tr of s.order) {
      expect(workDoneAt(tr, 0)).toBe(0);
      expect(workDoneAt(tr, s.duration)).toBeCloseTo(tr.work, 9);
      expect(workDoneAt(tr, s.duration / 2)).toBeLessThanOrEqual(tr.work + 1e-9);
      total += workDoneAt(tr, s.duration);
    }
    expect(total).toBeCloseTo(1, 6);
  });
});

describe('buildCinemaFinale', () => {
  it('reports the result, the busiest operations and the spill', () => {
    const f = buildCinemaFinale(script(SPILL_PLAN));
    expect(f.rows).toBe(1000);
    expect(f.stillRunning).toBe(false);
    expect(f.work.length).toBeGreaterThan(0);
    expect(f.work.map((w) => w.share)).toEqual([...f.work.map((w) => w.share)].sort((a, b) => b - a));
    expect(f.spills).toEqual([{ id: 1, label: 'SORT ORDER BY', bytes: 50 * 1024 * 1024, predicted: false }]);
    expect(f.estimates).toEqual([]);
  });

  it('names where a misestimate starts, not every operation that inherits it', () => {
    const f = buildCinemaFinale(example('Cardinality Trap'));
    // ORDERS returns 625× the estimate and both joins above carry that upward; they are not listed again.
    expect(f.estimates[0]).toMatchObject({ label: 'TABLE ACCESS FULL ORDERS', actual: 20000, estimate: 32, inherited: 2 });
    expect(f.estimates.map((e) => e.label)).not.toContain('NESTED LOOPS');
    expect(f.loop).toMatchObject({ starts: 80000 });
  });

  it('has no estimates to judge on a plan without runtime statistics', () => {
    const f = buildCinemaFinale(example('Complex Plan'));
    expect(f.estimates).toEqual([]);
    expect(f.durationMs).toBeUndefined();
  });
});

describe('describeMisestimate', () => {
  it('says which way and by how much', () => {
    expect(describeMisestimate(625)).toBe('625× more rows than estimated');
    expect(describeMisestimate(12.5)).toBe('12.5× more rows than estimated');
    expect(describeMisestimate(1 / 40)).toBe('40× fewer rows than estimated');
    expect(describeMisestimate(Infinity)).toBe('∞× more rows than estimated');
  });
});
