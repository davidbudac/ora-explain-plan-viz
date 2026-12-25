/**
 * Walkthrough ("guided tour") content and layout math. Pure — no React, no DOM
 * — so the step list and the card/spotlight placement are unit-testable. The
 * overlay itself lives in `components/Walkthrough.tsx`.
 *
 * The tour works through one plan from start to finish instead of naming parts
 * of the screen: read the shape, find the operation that went wrong, watch it
 * run, write it up. Copy that quotes numbers is computed from the open plan, so
 * the same steps work on the sample and on the user's own plan.
 */

import type { AdvisorReport } from './advisor/types';
import { computeHottestNodeId } from './analysis';
import { cardinalityRatioSeverity, nodeCardinalityRatio } from './format';
import type { ParsedPlan, PlanNode } from './types';

export type WalkthroughPlacement = 'top' | 'bottom' | 'left' | 'right' | 'auto';
export type ResolvedPlacement = 'top' | 'bottom' | 'left' | 'right' | 'center';

/** The view a step needs behind it. Steps without one leave the view alone. */
export type WalkthroughView = 'tree' | 'cinema' | 'metadata' | 'sankey';

export interface WalkthroughStep {
  id: string;
  title: string;
  body: string;
  /** Value of a `data-tour` attribute on the element to spotlight. Omit for a centred card. */
  target?: string;
  /** Used when `target` is not on screen (e.g. the action cluster folded into a menu). */
  fallbackTarget?: string;
  placement?: WalkthroughPlacement;
  /** Side effect performed when the step is entered. */
  action?: 'selectHotNode';
  view?: WalkthroughView;
  /** Let clicks through to the spotlighted element (e.g. to press play). */
  interactive?: boolean;
}

/** What the tour knows about the plan it runs on. */
export interface WalkthroughContext {
  plan: ParsedPlan | null;
  report: AdvisorReport | null;
  /** A metadata bundle is attached to the plan. */
  hasMetadata: boolean;
  /** The plan is the tour's own sample, not something the user brought. */
  isTourSample: boolean;
}

type Copy = string | ((ctx: WalkthroughContext) => string);

/** A step as written: copy may depend on the plan, and a step may not apply to every plan. */
export interface WalkthroughStepDefinition extends Omit<WalkthroughStep, 'title' | 'body'> {
  title: Copy;
  body: Copy;
  when?: (ctx: WalkthroughContext) => boolean;
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
const MOD = IS_MAC ? '⌘' : 'Ctrl';

/** The example the tour loads: a correlated-columns estimate gone wrong, with actual rows and metadata. */
export const TOUR_SAMPLE_NAME = 'Cardinality Trap (NL)';

const count = (value: number) => Math.round(value).toLocaleString('en-US');
const rows = (value: number) => `${count(value)} ${Math.round(value) === 1 ? 'row' : 'rows'}`;

function operationLabel(node: PlanNode): string {
  return node.objectName ? `${node.operation} on ${node.objectName}` : node.operation;
}

/** What is notable about the operation the tour selects, in the plan's own numbers. */
export function describeTourNode(node: PlanNode | null, isHottest: boolean): string {
  if (!node) return 'Click any operation to see its details here.';
  const label = `Operation ${node.id}, ${operationLabel(node)}`;
  const ratio = nodeCardinalityRatio(node);
  if (cardinalityRatioSeverity(ratio) !== 'good' && node.estimatedRowsTotal !== undefined && node.actualRows !== undefined) {
    return `${label}: the optimizer expected ${rows(node.estimatedRowsTotal)} and got ${count(node.actualRows)}.`;
  }
  if (isHottest) return `${label}, did more of the work than any other operation.`;
  return `${label}, is a good place to start.`;
}

function tourNode(ctx: WalkthroughContext): { node: PlanNode | null; isHottest: boolean } {
  const id = pickTourNodeId(ctx.plan, ctx.report);
  const node = id === null ? null : ctx.plan?.allNodes.find((n) => n.id === id) ?? null;
  return { node, isHottest: id !== null && ctx.plan !== null && computeHottestNodeId(ctx.plan) === id };
}

export const WALKTHROUGH_STEPS: WalkthroughStepDefinition[] = [
  {
    id: 'welcome',
    title: "Let's read a plan together",
    body: ({ isTourSample }) =>
      isTourSample
        ? 'This is a real SQL Monitor report from Oracle 19c: a join of two tables that went differently than the optimizer expected. In two minutes we find out where, watch it run and see how to pass it on. Use the buttons or the ← → keys.'
        : "We'll use the plan you have open: find the operation that matters, watch it run and see how to pass it on. It takes two minutes. Use the buttons or the ← → keys.",
  },
  {
    id: 'tree',
    title: 'Start with the shape',
    target: 'tree',
    placement: 'auto',
    view: 'tree',
    body:
      'Rows flow from the bottom up. The thicker the line, the more rows went through it, and each card puts the estimate next to what happened. Drag to pan, scroll to zoom, and use the arrow keys to walk from one operation to the next.',
  },
  {
    id: 'details',
    title: 'Find where it went wrong',
    target: 'details',
    placement: 'left',
    view: 'tree',
    action: 'selectHotNode',
    body: (ctx) => {
      const { node, isHottest } = tourNode(ctx);
      return `${describeTourNode(node, isHottest)} This panel has the advisor's findings, the predicates and the runtime numbers.`;
    },
  },
  {
    id: 'cinema',
    title: 'Watch it run',
    target: 'cinema',
    placement: 'right',
    view: 'cinema',
    interactive: true,
    body: ({ plan }) =>
      plan?.hasActualStats
        ? 'Cinema plays the execution as a short film. Press Play: rows rise through the plan, the thin banks beside each flow are the estimate, and a flow that breaks out of them turns red.'
        : 'Cinema plays the plan as a short film. Press Play: rows rise through the tree in the order Oracle would run it. This plan has estimates only, so the timing is simulated.',
  },
  {
    id: 'metadata',
    title: 'See what the optimizer knew',
    target: 'metadata',
    placement: 'right',
    view: 'metadata',
    when: ({ hasMetadata }) => hasMetadata,
    body: ({ isTourSample }) =>
      isTourSample
        ? 'Here is the cause. The query filters on ship country, currency and language, with 25 values each, so the optimizer divided 500,000 orders by 25 three times: 32 rows. In this table they always go together, and dividing once gives the 20,000 that came. Column-group statistics would tell it so. Oracle noted the miss itself, as the directive on these columns. One script gathers all this for your own statement.'
        : 'This plan has a metadata bundle: statistics, indexes and constraints for the objects it touches. The advisor uses it to explain bad estimates and spot unused indexes.',
  },
  {
    id: 'view-tabs',
    title: 'Look at it another way',
    target: 'view-tabs',
    placement: 'bottom',
    view: 'sankey',
    body:
      'This is the same plan as a Sankey: the wider the band, the more rows went through. There is also a sortable table, the raw text and the SQL with its hints. Some tabs only appear when your plan has the data for them.',
  },
  {
    id: 'plan-tabs',
    title: 'Compare before and after',
    target: 'plan-tabs',
    placement: 'bottom',
    view: 'tree',
    body:
      'Changed an index, a hint or the statistics? Press + to load the new plan next to this one. The Compare tab lines up the operations and shows what got better or worse.',
  },
  {
    id: 'filters',
    title: 'Cut a big plan down to size',
    target: 'filters',
    placement: 'bottom',
    view: 'tree',
    body:
      'With 200 operations you want to see ten. Search, or keep only operations above a cost, a row count or a time. The mismatch slider leaves just the bad estimates.',
  },
  {
    id: 'actions',
    title: 'Pass it on',
    target: 'actions',
    placement: 'bottom',
    view: 'tree',
    body:
      'Hover an operation to add a note or a highlight. Then send a link that holds the whole plan, export a report, generate a baseline or SQL patch script, or hand the plan to your coding agent.',
  },
  {
    id: 'input',
    title: 'Now bring your own',
    target: 'input',
    placement: 'bottom',
    view: 'tree',
    body:
      'Open the input here and paste DBMS_XPLAN, SQL Monitor, V$SQL_PLAN or xbi.sql output, or drop a file anywhere on the page. It is all read in your browser and never uploaded.',
  },
  {
    id: 'done',
    title: "That's the tour",
    view: 'tree',
    body: `Press ${MOD}+K to find any command and ? for the keyboard shortcuts. The tour and the full list of features are in the Help menu.`,
  },
];

const resolveCopy = (copy: Copy, ctx: WalkthroughContext) => (typeof copy === 'function' ? copy(ctx) : copy);

/** The steps that apply to this plan, with their copy filled in. */
export function resolveWalkthroughSteps(ctx: WalkthroughContext): WalkthroughStep[] {
  const steps: WalkthroughStep[] = [];
  for (const { when, title, body, ...step } of WALKTHROUGH_STEPS) {
    if (when && !when(ctx)) continue;
    steps.push({ ...step, title: resolveCopy(title, ctx), body: resolveCopy(body, ctx) });
  }
  return steps;
}

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export const VIEWPORT_MARGIN = 8;

function clamp(value: number, min: number, max: number): number {
  // When the box is larger than the room, pin it to the start edge.
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/** The highlight box around a target: the rect grown by `padding`, kept inside the viewport. */
export function spotlightRect(target: Rect, viewport: Size, padding = 6): Rect {
  const left = Math.max(0, target.left - padding);
  const top = Math.max(0, target.top - padding);
  const right = Math.min(viewport.width, target.left + target.width + padding);
  const bottom = Math.min(viewport.height, target.top + target.height + padding);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * Where to put the tour card. No target → centred. `auto` prefers the side
 * with room in the order bottom, right, top, left; an explicit placement that
 * does not fit flips to the opposite side (and falls back to `auto`). The
 * result is always clamped to the viewport with an 8px margin.
 */
export function computeCardPosition(
  target: Rect | null,
  card: Size,
  viewport: Size,
  placement: WalkthroughPlacement = 'auto',
  gap = 12,
): { top: number; left: number; placement: ResolvedPlacement } {
  const m = VIEWPORT_MARGIN;
  const maxLeft = viewport.width - card.width - m;
  const maxTop = viewport.height - card.height - m;

  if (!target) {
    return {
      top: clamp((viewport.height - card.height) / 2, m, maxTop),
      left: clamp((viewport.width - card.width) / 2, m, maxLeft),
      placement: 'center',
    };
  }

  const room = {
    bottom: viewport.height - (target.top + target.height) - gap - m,
    top: target.top - gap - m,
    right: viewport.width - (target.left + target.width) - gap - m,
    left: target.left - gap - m,
  };
  const fits = (side: 'top' | 'bottom' | 'left' | 'right') =>
    side === 'top' || side === 'bottom' ? room[side] >= card.height : room[side] >= card.width;
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;

  let side: 'top' | 'bottom' | 'left' | 'right' | null = null;
  if (placement !== 'auto') {
    if (fits(placement)) side = placement;
    else if (fits(opposite[placement])) side = opposite[placement];
  }
  if (!side) {
    side = (['bottom', 'right', 'top', 'left'] as const).find(fits) ?? null;
  }
  if (!side) {
    // Nothing fits cleanly (small viewport, big target): take the roomiest side.
    side = (['bottom', 'right', 'top', 'left'] as const).reduce((best, s) => (room[s] > room[best] ? s : best), 'bottom');
  }

  const centerX = target.left + target.width / 2 - card.width / 2;
  const centerY = target.top + target.height / 2 - card.height / 2;
  let top: number;
  let left: number;
  switch (side) {
    case 'bottom':
      top = target.top + target.height + gap;
      left = centerX;
      break;
    case 'top':
      top = target.top - gap - card.height;
      left = centerX;
      break;
    case 'right':
      top = centerY;
      left = target.left + target.width + gap;
      break;
    default:
      top = centerY;
      left = target.left - gap - card.width;
      break;
  }
  return {
    top: clamp(top, m, maxTop),
    left: clamp(left, m, maxLeft),
    placement: side,
  };
}

export interface WalkthroughSampleLike {
  name: string;
  category: string;
  featured?: boolean;
}

/**
 * The operation the tour selects on its "details" step: the hotspot when the plan has one, else
 * the operation of the advisor's top finding, else the first operation under the statement.
 * (A SQL Monitor report without ASH samples has no hotspot.)
 */
export function pickTourNodeId(plan: ParsedPlan | null, report: AdvisorReport | null): number | null {
  if (!plan) return null;
  return computeHottestNodeId(plan)
    ?? report?.findings.find((f) => f.nodeIds.length > 0)?.nodeIds[0]
    ?? plan.rootNode?.children[0]?.id
    ?? null;
}

/**
 * The example the tour loads when no plan is open: it needs actual runtime
 * stats (so there is a hot node and A-Rows), which in practice means a SQL
 * Monitor sample. Prefers "Cardinality Trap (NL)", then any featured SQL
 * Monitor sample, then any featured example, then the first SQL Monitor one.
 */
export function pickWalkthroughSample<T extends WalkthroughSampleLike>(
  byCategory: { sql_monitor: T[] },
  featured: T[],
): T | null {
  const monitor = byCategory.sql_monitor;
  return (
    monitor.find((s) => s.name === TOUR_SAMPLE_NAME) ??
    monitor.find((s) => s.featured) ??
    featured[0] ??
    monitor[0] ??
    null
  );
}
