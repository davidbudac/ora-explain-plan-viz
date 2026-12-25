// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { SAMPLE_PLANS } from '../../../examples';
import { parsePlan } from '../../parser';
import { parseBundle } from '../../metadata/bundle';
import { runAdvisor } from '../engine';

// Rules added with the functional backlog plus the two they changed. Findings of other rules
// are deliberately left out so this snapshot only moves when these rules do.
const TRACKED = new Set([
  'cardinality-mismatch',
  'spill-to-disk',
  'nested-loop-volume',
  'per-row-reexecution',
  'index-rows-discarded',
  'buffer-gets-per-row',
  'function-on-indexed-column',
  'hash-join-build-side',
  'px-skew',
  'note-dynamic-sampling',
  'note-sql-plan-directive',
  'note-adaptive-plan',
  'note-sql-profile',
  'note-sql-baseline',
  'note-sql-patch',
  'note-stored-outline',
  'note-cardinality-feedback',
  'hint-syntax-error',
  'hint-unused',
  'hints-overridden',
]);

function trackedFindings(sample: (typeof SAMPLE_PLANS)[number]): string[] {
  const plan = parsePlan(sample.data);
  const bundle = sample.metadata ? parseBundle(sample.metadata) : null;
  return runAdvisor(plan, bundle).findings
    .filter((f) => TRACKED.has(f.ruleId))
    .map((f) => `${f.severity}:${f.ruleId}@${f.nodeIds.join(',')}`);
}

describe('advisor findings on the bundled examples', () => {
  it('matches the per-example finding list', () => {
    const actual = Object.fromEntries(SAMPLE_PLANS.map((s) => [s.name, trackedFindings(s)]));
    expect(actual).toMatchSnapshot();
  });
});
