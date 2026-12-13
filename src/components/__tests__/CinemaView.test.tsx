import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedPlan } from '../../lib/types';
import { buildPlan } from '../../lib/__tests__/fixtures/buildPlan';

const ctx = vi.hoisted(() => ({
  parsedPlan: null as unknown,
  selectNode: vi.fn(),
  selectedNodeIds: [] as number[],
}));

vi.mock('../../hooks/usePlanContext', () => ({
  usePlan: () => ({
    parsedPlan: ctx.parsedPlan,
    selectedNodeIds: ctx.selectedNodeIds,
    selectNode: ctx.selectNode,
  }),
}));

import { CinemaView } from '../views/experimental/cinema/CinemaView';
import { buttonByText, cleanup, click, press, render } from '../ui/__tests__/testUtils';

// SELECT ← SORT ORDER BY (spills) ← HASH JOIN (DIM build, FACT probe)
const PLAN: ParsedPlan = {
  ...buildPlan({
    id: 0, op: 'SELECT STATEMENT', actualRows: 1000, starts: 1,
    kids: [{
      id: 1, op: 'SORT ORDER BY', rows: 1000, actualRows: 1000, starts: 1, tempUsed: 50 * 1024 * 1024, memoryUsed: 5 * 1024 * 1024,
      kids: [{
        id: 2, op: 'HASH JOIN', rows: 1000, actualRows: 1000, starts: 1,
        kids: [
          { id: 3, op: 'TABLE ACCESS FULL', objectName: 'DIM', rows: 50, actualRows: 50, starts: 1, filterPredicates: '"D"."ACTIVE"=1' },
          { id: 4, op: 'TABLE ACCESS FULL', objectName: 'FACT', rows: 1000, actualRows: 1000, starts: 1 },
        ],
      }],
    }],
  }),
  sqlId: 'abc123def4567',
  sqlText: 'SELECT *\n  FROM fact JOIN dim USING (id)\n ORDER BY 1',
};

const narration = () => document.querySelector('[aria-live="polite"]')?.textContent ?? '';
const playButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="Play"], button[aria-label="Pause"]')!;
const slider = () => document.querySelector<HTMLElement>('[role="slider"]')!;
const operationCard = () => document.querySelector('[aria-label="Operation in focus"]')?.textContent ?? '';

beforeAll(() => {
  // jsdom has no canvas; the stage skips drawing without a context.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
});

beforeEach(() => {
  ctx.parsedPlan = PLAN;
  ctx.selectedNodeIds = [];
  ctx.selectNode.mockReset();
});
afterEach(cleanup);

describe('CinemaView', () => {
  it('opens on a title card with the statement and what kind of timing it has', () => {
    render(<CinemaView />);
    expect(narration()).toContain('SQL ID abc123def4567');
    expect(narration()).toContain('How this statement ran');
    expect(narration()).toContain('5 operations · 1,000 rows returned');
    expect(narration()).toContain('SELECT * FROM fact JOIN dim USING (id) ORDER BY 1');
    expect(document.body.textContent).toContain('Approximate timing');
    expect(playButton().getAttribute('aria-label')).toBe('Play');
    expect(slider().getAttribute('aria-valuenow')).toBe('0');
    expect(operationCard()).toBe('');
  });

  it('calls a plan without runtime statistics a simulation', () => {
    ctx.parsedPlan = buildPlan({ id: 0, op: 'SELECT STATEMENT', kids: [{ id: 1, op: 'TABLE ACCESS FULL', objectName: 'T', rows: 10 }] }, 'dbms_xplan');
    render(<CinemaView />);
    expect(narration()).toContain('How this plan would run');
    expect(narration()).toContain('Execution plan');
    expect(document.body.textContent).toContain('Simulated from estimates');
    // No estimate to compare against, so the legend does not mention one.
    expect(document.querySelector('[aria-label="Legend"]')?.textContent).not.toContain('estimate');
  });

  it('starts and pauses with the button and with Space', () => {
    render(<CinemaView />);
    click([...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Play the execution'))!);
    expect(playButton().getAttribute('aria-label')).toBe('Pause');
    press(document.body, ' ');
    expect(playButton().getAttribute('aria-label')).toBe('Play');
  });

  it('steps from beat to beat, explaining each operation as it comes on', () => {
    render(<CinemaView />);
    press(document.body, ']');
    expect(narration()).toContain('HASH JOIN');
    expect(narration()).toContain('Reads its first child completely into a hash table');
    expect(operationCard()).toContain('#2HASH JOIN');
    press(document.body, '[');
    press(document.body, ']');
    press(document.body, ']');
    expect(narration()).toContain('Hash table built (#2)');
  });

  it('shows the predicates of the operation in focus', () => {
    render(<CinemaView />);
    click(playButton());
    click(playButton());
    // Paused just after the start: the opening beat is about DIM.
    press(slider(), 'ArrowRight');
    expect(narration()).toContain('Reading DIM');
    expect(operationCard()).toContain('DIM');
    expect(operationCard()).toContain('"D"."ACTIVE"=1');
  });

  it('ends on a summary whose rows select the operation', () => {
    render(<CinemaView />);
    press(slider(), 'End');
    expect(narration()).toContain('The end');
    expect(narration()).toContain('1,000 rows returned');
    expect(narration()).toContain('Where the work went');
    expect(narration()).toContain('Spilled to TEMP');
    const spill = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('written to TEMP and read back'))!;
    click(spill);
    expect(ctx.selectNode).toHaveBeenCalledWith(1);
    expect(operationCard()).toContain('#1SORT ORDER BY');
    click(buttonByText('Watch again'));
    expect(playButton().getAttribute('aria-label')).toBe('Pause');
  });

  it('goes full screen with F and the button', () => {
    const request = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = request as unknown as typeof HTMLElement.prototype.requestFullscreen;
    render(<CinemaView />);
    press(document.body, 'f');
    expect(request).toHaveBeenCalledTimes(1);
    click(document.querySelector<HTMLButtonElement>('button[aria-label="Full screen"]')!);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('has nothing to show for a plan without operations', () => {
    ctx.parsedPlan = { ...PLAN, rootNode: null, allNodes: [] };
    render(<CinemaView />);
    expect(document.body.textContent).toContain('This plan has no operations to show.');
  });
});
