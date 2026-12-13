import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiagnosticsView, hasSqlDiagnostics } from '../DiagnosticsView';
import { ViewTabStrip } from '../../NavRibbon';
import { MetadataExplorer } from '../../metadata/MetadataExplorer';
import { parseBundle, withoutBindValues } from '../../../lib/metadata/bundle';
import type { MetadataBundle } from '../../../lib/metadata/bundle';
import { cleanup, click } from '../../ui/__tests__/testUtils';
import { loadPlan, renderPlanContext } from '../../ui/__tests__/planContext';
import type { PlanHandle } from '../../ui/__tests__/planContext';

// Real 19c capture, described in src/lib/metadata/__tests__/sqlDossier.test.ts.
const flip = parseBundle(
  readFileSync('src/lib/metadata/__tests__/fixtures/gather-bundle-v4-plan-flip-19c.json', 'utf8'),
);
const withoutSections = { ...flip, sql_history: undefined, cursors: undefined } as MetadataBundle;

/** Loads a plan, attaches `bundle` to it and switches to the Diagnostics tab. */
async function setup(bundle: MetadataBundle = flip, ui = <DiagnosticsView />): Promise<PlanHandle> {
  const handle = renderPlanContext(ui);
  await loadPlan(handle);
  await act(async () => {
    const result = handle.current().attachMetadataBundleToSlot(bundle, 0);
    expect(result.ok).toBe(true);
    handle.current().setViewMode('diagnostics');
  });
  return handle;
}

afterEach(cleanup);

const text = () => document.body.textContent ?? '';
const differsTags = () => [...document.querySelectorAll('span')].filter((s) => s.textContent === 'differs').length;
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.startsWith(label))!;
const open = async (label: string) => {
  await act(async () => {
    click(button(label));
  });
};

describe('Diagnostics tab', () => {
  it('starts on the summary: a chip per finding, and charts in place of sentences', async () => {
    await setup();
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Summary');
    expect(button('Child cursors').textContent).toBe('Child cursors7');
    const chips = [...document.querySelectorAll('[aria-label="Findings"] button')].map((b) => b.textContent);
    expect(chips).toEqual([
      'Warning: Slower plan4.5×',
      'Notice: Plan changes2',
      'Notice: Same plan, spread437×',
      'Notice: Plans in shared pool2',
      'Note: Bind-aware4 of 7',
      'Note: Not sharedOPTIMIZER_MISMATCH',
    ]);
    // No finding is spelled out until its chip is opened.
    expect(text()).not.toContain('slower per execution than');

    expect(text()).toContain('10 snapshots');
    expect(text()).toContain('7 child cursors · 2 plans');
    // One bar per plan per snapshot it ran in, and a dashed line at each of the two plan changes.
    const strip = document.querySelector('svg[role="img"]')!;
    expect(strip.querySelectorAll('path').length).toBe(11);
    expect(new Set([...strip.querySelectorAll('path')].map((b) => b.getAttribute('fill'))).size).toBe(2);
    expect(strip.querySelectorAll('line[stroke-dasharray]').length).toBe(2);
    // The seven children as chips under their two plans, and the reasons as bars.
    expect(document.querySelectorAll('span[title^="Child "]').length).toBe(7);
    expect(text()).toContain('OPTIMIZER_MISMATCH6/7');
  });

  it('spells a finding out when its chip is opened', async () => {
    await setup();
    await open('Warning: Slower plan');
    expect(button('Warning: Slower plan').getAttribute('aria-expanded')).toBe('true');
    expect(text()).toContain('Plan 3063183323 is 4.5× slower per execution than plan 2051936278');
    expect(text()).toContain('103 ms against 22.9 ms per execution');
    await open('Warning: Slower plan');
    expect(text()).not.toContain('slower per execution than');
  });

  it('has nothing to show without the two sections, and says what to do', async () => {
    expect(hasSqlDiagnostics(flip)).toBe(true);
    expect(hasSqlDiagnostics(withoutSections)).toBe(false);
    expect(hasSqlDiagnostics(null)).toBe(false);
    renderPlanContext(<DiagnosticsView />);
    expect(text()).toContain('No statement diagnostics for this plan');
  });

  it('offers only the sections the bundle holds', async () => {
    await setup({ ...flip, sql_history: null } as MetadataBundle);
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['Summary', 'Child cursors7']);
    expect(text()).toContain('Not in this bundle: AWR history');
  });

  it('opens the history from a finding: chart, plans table and the rows behind it', async () => {
    await setup();
    await open('Notice: Plan changes');
    await open('Open history');

    expect(text()).toContain('10 snapshots');
    expect(text()).toContain('15 min interval');
    const chart = document.querySelector('svg[role="img"]')!;
    expect(chart.getAttribute('aria-label')).toContain('Elapsed time per execution');
    // Two plans: two lines' worth of markers and stacked bars in both colours.
    expect(new Set([...chart.querySelectorAll('circle')].map((c) => c.getAttribute('fill'))).size).toBe(2);
    expect(chart.querySelectorAll('rect').length).toBe(11);
    // Two plan changes, two dashed reference lines.
    expect(chart.querySelectorAll('line[stroke-dasharray]').length).toBe(2);

    const planRows = [...document.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '');
    expect(planRows).toHaveLength(2);
    expect(planRows[0]).toContain('2051936278');
    expect(planRows[0]).toContain('8.1K');
    expect(planRows[1]).toContain('4.5× slower');

    await open('Show the 11 rows behind the chart');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2 + 11);
  });

  it('reads one snapshot with the arrow keys', async () => {
    await setup();
    await open('Performance history');
    const chart = document.querySelector<SVGSVGElement>('svg[role="img"]')!;
    await act(async () => {
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Snapshot 6152');
    await act(async () => {
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    // Clamped at the first snapshot.
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Snapshot 6152');
  });

  it('shows the children, why they were not shared and their binds', async () => {
    await setup();
    await open('Child cursors');

    expect(text()).toContain('7 child cursors');
    expect(text()).toContain('2 plans');
    expect(text()).toContain('BIND_EQUIV_FAILURE');
    expect(text()).toContain('Retired');
    expect(text()).toContain('Peeked bind values by child');
    expect(differsTags()).toBe(2);

    const child4 = [...document.querySelectorAll<HTMLButtonElement>('td button[aria-expanded]')][4];
    expect(child4.textContent).toContain('4');
    await act(async () => {
      click(child4);
    });
    expect(child4.getAttribute('aria-expanded')).toBe('true');
    expect(text()).toContain('Why this child was created');
    expect(text()).toContain('Adaptive cursor sharing: the bind values have a selectivity');
    expect(text()).toContain('over 1M rows');
    // The selectivity ranges as bars on a 0 to 1 scale.
    expect(text()).toContain('0.811622 to 0.991983');
    expect(text()).toContain('Last captured');
  });

  it('says so when the bind values were left out', async () => {
    await setup(withoutBindValues(flip) as MetadataBundle);
    await open('Child cursors');
    expect(text()).toContain('Bind values left out');
    expect(text()).toContain('left out');
    expect(differsTags()).toBe(0);
  });
});

describe('Diagnostics tab — reaching it', () => {
  const tabLabels = () => [...document.querySelectorAll('[data-view-tab]')].map((t) => t.textContent);

  it('appears in the top bar only for a bundle with statement data', async () => {
    const handle = await setup(withoutSections, <ViewTabStrip />);
    expect(tabLabels()).not.toContain('Diagnostics');
    // The view it was asked to show does not exist for this bundle: back to the tree.
    expect(handle.current().viewMode).toBe('hierarchical');

    await act(async () => {
      handle.current().attachMetadataBundleToSlot(flip, 0);
    });
    expect(tabLabels()).toContain('Diagnostics');
  });

  it('is linked from the Metadata overview, which no longer shows the statement itself', async () => {
    const handle = await setup(flip, <MetadataExplorer bundle={flip} />);
    await act(async () => {
      handle.current().setViewMode('metadata');
    });
    expect(text()).not.toContain('Performance history');
    expect(text()).not.toContain('slower per execution');
    await open('Open Diagnostics');
    expect(handle.current().viewMode).toBe('diagnostics');
  });
});
