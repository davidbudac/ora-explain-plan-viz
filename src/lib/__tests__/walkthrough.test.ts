// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TOUR_SAMPLE_NAME,
  computeCardPosition,
  describeTourNode,
  pickTourNodeId,
  pickWalkthroughSample,
  resolveWalkthroughSteps,
  spotlightRect,
  type WalkthroughContext,
} from '../walkthrough';
import { runAdvisor } from '../advisor';
import { computeSelfTimes } from '../analysis';
import { parsePlan } from '../parser';
import type { AdvisorReport, Finding } from '../advisor/types';
import { buildPlan } from './fixtures/buildPlan';

const VIEWPORT = { width: 1200, height: 800 };
const CARD = { width: 340, height: 200 };

const example = (stem: string) => readFileSync(join(__dirname, '../../examples', `${stem}.txt`), 'utf-8');

const context = (overrides: Partial<WalkthroughContext> = {}): WalkthroughContext => ({
  plan: null,
  report: null,
  hasMetadata: true,
  isTourSample: true,
  ...overrides,
});

describe('resolveWalkthroughSteps', () => {
  const steps = resolveWalkthroughSteps(context());

  it('has unique ids and non-empty copy', () => {
    const ids = steps.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const step of steps) {
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.body.trim().length).toBeGreaterThan(0);
    }
  });

  it('opens and closes with an untargeted (centred) card', () => {
    expect(steps.length).toBeGreaterThanOrEqual(9);
    expect(steps[0].target).toBeUndefined();
    expect(steps[steps.length - 1].target).toBeUndefined();
  });

  it('selects the hot node on exactly one step', () => {
    expect(steps.filter((s) => s.action === 'selectHotNode')).toHaveLength(1);
  });

  it('shows the metadata step only when a bundle is attached', () => {
    const ids = (hasMetadata: boolean) => resolveWalkthroughSteps(context({ hasMetadata })).map((s) => s.id);
    expect(ids(true)).toContain('metadata');
    expect(ids(false)).not.toContain('metadata');
  });

  it("quotes the sample's own numbers on the details step", () => {
    const plan = parsePlan(example(`22-sql_monitor-${TOUR_SAMPLE_NAME}`));
    const details = resolveWalkthroughSteps(context({ plan, report: runAdvisor(plan, null) })).find((s) => s.id === 'details');
    expect(details?.body).toContain('TABLE ACCESS FULL on ORDERS');
    expect(details?.body).toContain('expected 32 rows and got 20,000');
  });

  it("does not talk about the sample on the user's own plan", () => {
    const own = resolveWalkthroughSteps(context({ isTourSample: false }));
    const text = own.map((s) => s.body).join(' ');
    expect(own[0].body).toContain('the plan you have open');
    expect(text).not.toMatch(/ship country|32 rows|join of two tables/);
  });

  it('says so when the timing is simulated', () => {
    const plan = parsePlan(example('01-dbms_xplan-Simple Plan'));
    const cinema = resolveWalkthroughSteps(context({ plan, isTourSample: false })).find((s) => s.id === 'cinema');
    expect(cinema?.body).toContain('simulated');
  });
});

describe('describeTourNode', () => {
  const plan = buildPlan({
    id: 0, op: 'SELECT STATEMENT', actualRows: 1, kids: [
      { id: 1, op: 'TABLE ACCESS FULL', rows: 10, actualRows: 11, starts: 1 },
    ],
  });
  const node = plan.allNodes.find((n) => n.id === 1)!;

  it('names the hottest operation when its estimate was fine', () => {
    expect(describeTourNode(node, true)).toMatch(/did more of the work/);
  });

  it('stays generic otherwise, and without a node', () => {
    expect(describeTourNode(node, false)).toMatch(/good place to start/);
    expect(describeTourNode(null, false)).toMatch(/Click any operation/);
  });
});

describe('computeCardPosition', () => {
  it('centres the card when there is no target', () => {
    const pos = computeCardPosition(null, CARD, VIEWPORT);
    expect(pos.placement).toBe('center');
    expect(pos.left).toBe((VIEWPORT.width - CARD.width) / 2);
    expect(pos.top).toBe((VIEWPORT.height - CARD.height) / 2);
  });

  it('auto prefers below the target when there is room', () => {
    const target = { top: 100, left: 400, width: 200, height: 40 };
    const pos = computeCardPosition(target, CARD, VIEWPORT, 'auto');
    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBe(100 + 40 + 12);
    expect(pos.left).toBe(400 + 100 - CARD.width / 2);
  });

  it('flips to the opposite side when the requested one does not fit', () => {
    const target = { top: 700, left: 400, width: 200, height: 40 };
    const pos = computeCardPosition(target, CARD, VIEWPORT, 'bottom');
    expect(pos.placement).toBe('top');
    expect(pos.top).toBe(700 - 12 - CARD.height);
  });

  it('auto falls through to the right, then left, when top and bottom are full', () => {
    const tall = { top: 20, left: 20, width: 200, height: 760 };
    expect(computeCardPosition(tall, CARD, VIEWPORT, 'auto').placement).toBe('right');
    const tallRight = { top: 20, left: 980, width: 200, height: 760 };
    expect(computeCardPosition(tallRight, CARD, VIEWPORT, 'auto').placement).toBe('left');
  });

  it('honours a placement that fits', () => {
    const target = { top: 300, left: 700, width: 100, height: 100 };
    const pos = computeCardPosition(target, CARD, VIEWPORT, 'left');
    expect(pos.placement).toBe('left');
    expect(pos.left).toBe(700 - 12 - CARD.width);
  });

  it('clamps the card inside the viewport with an 8px margin', () => {
    const target = { top: 10, left: 0, width: 40, height: 20 };
    const pos = computeCardPosition(target, CARD, VIEWPORT, 'bottom');
    expect(pos.left).toBe(8);
    const edge = { top: 10, left: 1180, width: 20, height: 20 };
    const pos2 = computeCardPosition(edge, CARD, VIEWPORT, 'bottom');
    expect(pos2.left).toBe(VIEWPORT.width - CARD.width - 8);
    expect(pos2.top).toBeLessThanOrEqual(VIEWPORT.height - CARD.height - 8);
  });

  it('never leaves the viewport even when the card is larger than it', () => {
    const pos = computeCardPosition({ top: 5, left: 5, width: 10, height: 10 }, { width: 500, height: 500 }, { width: 300, height: 300 });
    expect(pos.left).toBe(8);
    expect(pos.top).toBe(8);
  });
});

describe('spotlightRect', () => {
  it('pads the target', () => {
    expect(spotlightRect({ top: 100, left: 100, width: 50, height: 30 }, VIEWPORT)).toEqual({
      top: 94, left: 94, width: 62, height: 42,
    });
  });

  it('clamps to the viewport', () => {
    const rect = spotlightRect({ top: 2, left: 2, width: 1300, height: 900 }, VIEWPORT, 6);
    expect(rect).toEqual({ top: 0, left: 0, width: 1200, height: 800 });
  });
});

describe('pickWalkthroughSample', () => {
  const mk = (name: string, featured = false) => ({ name, category: 'sql_monitor', featured });
  it('prefers the Cardinality Trap sample', () => {
    const trap = mk('Cardinality Trap (NL)');
    expect(pickWalkthroughSample({ sql_monitor: [mk('Other', true), trap] }, [mk('Simple')])).toBe(trap);
  });
  it('falls back to a featured monitor sample, then any featured, then any monitor sample', () => {
    const featuredMonitor = mk('A', true);
    expect(pickWalkthroughSample({ sql_monitor: [mk('B'), featuredMonitor] }, [])).toBe(featuredMonitor);
    const featured = mk('F', true);
    expect(pickWalkthroughSample({ sql_monitor: [mk('B')] }, [featured])).toBe(featured);
    const only = mk('B');
    expect(pickWalkthroughSample({ sql_monitor: [only] }, [])).toBe(only);
    expect(pickWalkthroughSample({ sql_monitor: [] }, [])).toBeNull();
  });
});

describe('pickTourNodeId', () => {
  const finding = (nodeIds: number[]): Finding => ({
    ruleId: 'cardinality-mismatch', severity: 'warning', nodeIds, title: 't', explanation: 'e', suggestion: 's',
  });
  const report = (findings: Finding[]): AdvisorReport => ({
    findings,
    findingsByNodeId: new Map(),
    counts: { critical: 0, warning: findings.length, info: 0 },
    maxSeverityByNodeId: new Map(),
  });
  // 0 SELECT -> 1 HASH JOIN -> 2 scan (fast), 3 scan (slow)
  const plan = (activeWindow: boolean) => {
    const p = buildPlan({
      id: 0, op: 'SELECT STATEMENT', actualRows: 1, actualTime: 3000, kids: [{
        id: 1, op: 'HASH JOIN', actualRows: 1, actualTime: 3000, kids: [
          { id: 2, op: 'TABLE ACCESS FULL', actualRows: 10, actualTime: 1000 },
          { id: 3, op: 'TABLE ACCESS FULL', actualRows: 10, actualTime: 2000 },
        ],
      }],
    }, activeWindow ? 'sql_monitor_xml' : 'dbms_xplan');
    if (activeWindow) p.timeIsActiveWindow = true;
    computeSelfTimes(p);
    return p;
  };

  it('picks the hotspot when the plan has one', () => {
    expect(pickTourNodeId(plan(false), report([finding([2])]))).toBe(3);
  });

  it('falls back to the top finding when there is no hotspot (SQL Monitor report without ASH)', () => {
    expect(pickTourNodeId(plan(true), report([finding([]), finding([2, 3])]))).toBe(2);
  });

  it('falls back to the first operation under the statement when there are no findings', () => {
    expect(pickTourNodeId(plan(true), report([]))).toBe(1);
    expect(pickTourNodeId(plan(true), null)).toBe(1);
  });

  it('returns null without a plan', () => {
    expect(pickTourNodeId(null, null)).toBeNull();
  });
});
