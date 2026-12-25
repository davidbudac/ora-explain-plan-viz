// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { SAMPLE_PLANS_WITH_ORDER } from '../../examples';
import { computeHottestNodeId } from '../analysis';
import { GUIDE_GROUPS, GUIDE_TOPICS, START_SCREEN_TOPICS, worstEstimateNodeId } from '../featureGuide';
import type { GuidePlanContext, GuideTopicId } from '../featureGuide';
import { nodeCardinalityRatio } from '../format';
import { parsePlan } from '../parser';
import { buildPlan } from './fixtures/buildPlan';

const topic = (id: GuideTopicId) => GUIDE_TOPICS.find((t) => t.id === id)!;
const sampleOf = (order: number) => SAMPLE_PLANS_WITH_ORDER.find((s) => s.order === order)!;
const planOf = (order: number) => parsePlan(sampleOf(order).data);

const context = (overrides: Partial<GuidePlanContext> = {}): GuidePlanContext => ({
  plan: null, report: null, bundle: null, hottestNodeId: null, parsedPlanCount: 0, ...overrides,
});

describe('GUIDE_TOPICS', () => {
  it('has unique ids, and every group has topics', () => {
    expect(new Set(GUIDE_TOPICS.map((t) => t.id)).size).toBe(GUIDE_TOPICS.length);
    for (const group of GUIDE_GROUPS) expect(GUIDE_TOPICS.some((t) => t.group === group.id)).toBe(true);
  });

  it('points every topic at a bundled example', () => {
    for (const t of GUIDE_TOPICS) expect(sampleOf(Number(t.example)), t.id).toBeDefined();
  });

  it('selects operations that exist in the example', () => {
    for (const t of GUIDE_TOPICS) {
      if (t.destination.node === undefined) continue;
      expect(planOf(Number(t.example)).allNodes.some((n) => n.id === t.destination.node), t.id).toBe(true);
    }
  });

  it('fills whole rows of three on the start screen', () => {
    expect(START_SCREEN_TOPICS.length % 3).toBe(0);
  });

  it('says what is needed whenever a topic can be unavailable', () => {
    const estimatesOnly = context({ plan: buildPlan({ id: 0, op: 'SELECT STATEMENT', cost: 1 }), parsedPlanCount: 1 });
    for (const t of GUIDE_TOPICS) {
      if (t.onPlan(estimatesOnly) === null) expect(t.needs, t.id).toBeTruthy();
    }
  });
});

// The sample notes quote numbers; these fail if an example is ever swapped.
describe('sample notes', () => {
  it('estimates: 32 rows expected, 20,000 returned', () => {
    const node = planOf(22).allNodes.find((n) => n.id === topic('estimates').destination.node)!;
    expect(node.estimatedRowsTotal).toBe(32);
    expect(node.actualRows).toBe(20000);
  });

  it('time: the selected sort is the hottest operation and spilled', () => {
    const plan = planOf(23);
    const node = plan.allNodes.find((n) => n.id === topic('time').destination.node)!;
    expect(computeHottestNodeId(plan)).toBe(node.id);
    expect(node.operation).toContain('SORT');
    expect(node.tempUsed).toBeGreaterThan(0);
    expect(node.activityPercent).toBeGreaterThan(60);
    expect(node.activityPercent).toBeLessThan(75);
  });

  it('rows: about a million in, 25 out', () => {
    const plan = planOf(21);
    expect(plan.rootNode?.actualRows).toBe(25);
    expect(Math.max(...plan.allNodes.map((n) => n.actualRows ?? 0))).toBeGreaterThan(900_000);
  });
});

describe('worstEstimateNodeId', () => {
  const planWith = (rows: number, actualRows: number) =>
    buildPlan({
      id: 0, op: 'SELECT STATEMENT', actualRows: 1, kids: [
        { id: 1, op: 'TABLE ACCESS FULL', rows: 100, actualRows: 110, estimatedRowsTotal: 100, starts: 1 },
        { id: 2, op: 'INDEX RANGE SCAN', rows, actualRows, estimatedRowsTotal: rows, starts: 1 },
      ],
    });

  it('finds under- and over-estimates alike', () => {
    expect(worstEstimateNodeId(planWith(10, 5000))).toBe(2);
    expect(worstEstimateNodeId(planWith(5000, 10))).toBe(2);
  });

  it('returns null when every estimate is close, or there is no plan', () => {
    expect(worstEstimateNodeId(planWith(100, 120))).toBeNull();
    expect(worstEstimateNodeId(null)).toBeNull();
  });

  it('picks the operation the start screen talks about', () => {
    const plan = planOf(22);
    const id = worstEstimateNodeId(plan)!;
    expect(nodeCardinalityRatio(plan.allNodes.find((n) => n.id === id)!)).toBeGreaterThanOrEqual(100);
  });
});

describe('onPlan', () => {
  it('compare needs two plans, history needs diagnostics', () => {
    const plan = planOf(22);
    expect(topic('compare').onPlan(context({ plan, parsedPlanCount: 1 }))).toBeNull();
    expect(topic('compare').onPlan(context({ plan, parsedPlanCount: 2 }))).toEqual({ view: 'compare' });
    expect(topic('history').onPlan(context({ plan, parsedPlanCount: 1 }))).toBeNull();
  });

  it('is unavailable everywhere without a plan', () => {
    for (const t of GUIDE_TOPICS) expect(t.onPlan(context()), t.id).toBeNull();
  });
});
