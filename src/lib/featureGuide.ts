/**
 * The feature guide: what the app can do, told as the questions people bring to
 * a plan. One list feeds the start screen's question cards and the "What it can
 * do" dialog, so the two never drift apart. The README and the landing page
 * (`site/index.html`) tell the same story in the same order.
 *
 * Pure: no React, no DOM. Opening a topic lives in `hooks/useFeatureGuide.ts`.
 */

import type { AdvisorReport } from './advisor/types';
import { nodeCardinalityRatio } from './format';
import type { MetadataBundle } from './metadata/bundle';
import type { ExperimentalSubView, ParsedPlan, SankeyMetric, ViewMode } from './types';
import { computeWorstNodes } from './worstNodes';

export type GuideGroupId = 'find' | 'explain' | 'act';

export type GuideTopicId =
  | 'time'
  | 'estimates'
  | 'run'
  | 'rows'
  | 'why'
  | 'metadata'
  | 'compare'
  | 'history'
  | 'fix'
  | 'handover'
  | 'agent';

export type GuideDialog = 'baseline' | 'report' | 'handoff';

/** Where a topic takes the user once a plan is open. */
export interface GuideDestination {
  view?: ViewMode;
  subView?: ExperimentalSubView;
  /** What the Sankey bands measure. */
  flow?: SankeyMetric;
  /** Turn the hints lens on. */
  hintLens?: boolean;
  /** Operation to select. */
  node?: number;
  dialog?: GuideDialog;
}

/** What the guide knows about the workspace when it asks "does this work on my plan?". */
export interface GuidePlanContext {
  plan: ParsedPlan | null;
  report: AdvisorReport | null;
  bundle: MetadataBundle | null;
  hottestNodeId: number | null;
  parsedPlanCount: number;
}

export interface GuideTopic {
  id: GuideTopicId;
  group: GuideGroupId;
  /** The question, in the user's words. */
  question: string;
  /** What the app does about it. */
  answer: string;
  /** What the bundled sample shows, with its real numbers. */
  sampleNote: string;
  /** Two-digit prefix of the bundled example that demonstrates it (`src/examples/NN-…`). */
  example: string;
  /** Where to land in that example. */
  destination: GuideDestination;
  /** Shown on the start screen (the dialog lists every topic). */
  onStartScreen?: boolean;
  /** Same feature on the plan that is open now; null when this plan lacks the data for it. */
  onPlan: (ctx: GuidePlanContext) => GuideDestination | null;
  /** What a plan needs for it, shown when `onPlan` returns null. */
  needs?: string;
}

export const GUIDE_GROUPS: ReadonlyArray<{ id: GuideGroupId; title: string }> = [
  { id: 'find', title: 'Find the problem' },
  { id: 'explain', title: 'Understand why' },
  { id: 'act', title: 'Do something about it' },
];

/** The operation whose row estimate was furthest off, in either direction (3x or more). */
export function worstEstimateNodeId(plan: ParsedPlan | null): number | null {
  let worst: { id: number; deviation: number } | null = null;
  for (const node of plan?.allNodes ?? []) {
    if (node.inactive) continue;
    const ratio = nodeCardinalityRatio(node);
    if (ratio === undefined || ratio <= 0) continue;
    const deviation = ratio >= 1 ? ratio : 1 / ratio;
    if (deviation >= 3 && (!worst || deviation > worst.deviation)) worst = { id: node.id, deviation };
  }
  return worst?.id ?? null;
}

const tree = (node?: number): GuideDestination => ({ view: 'hierarchical', ...(node === undefined ? {} : { node }) });

export const GUIDE_TOPICS: readonly GuideTopic[] = [
  {
    id: 'time',
    group: 'find',
    question: 'Where did the time go?',
    answer: 'The slowest operation gets a red ring, and the advisor lists what it found, worst first.',
    sampleNote: 'One sort did two thirds of the work and spilled to disk.',
    example: '23',
    destination: tree(4),
    onStartScreen: true,
    onPlan: ({ plan, hottestNodeId }) => {
      if (!plan) return null;
      const node = hottestNodeId ?? computeWorstNodes(plan).byCost[0]?.id;
      return tree(node);
    },
  },
  {
    id: 'estimates',
    group: 'find',
    question: 'Where did the optimizer guess wrong?',
    answer: 'Every operation shows estimated next to actual rows. The worst gaps are flagged.',
    sampleNote: 'It expected 32 rows and got 20,000.',
    example: '22',
    destination: tree(4),
    onStartScreen: true,
    onPlan: ({ plan }) => {
      if (!plan?.allNodes.some((node) => nodeCardinalityRatio(node) !== undefined)) return null;
      return tree(worstEstimateNodeId(plan) ?? undefined);
    },
    needs: 'Needs actual rows: SQL Monitor, or DBMS_XPLAN with ALLSTATS',
  },
  {
    id: 'run',
    group: 'find',
    question: 'How did it actually run?',
    answer: 'Cinema plays the execution as a short film. Rows flow up the tree and turn red when they pass the estimate.',
    sampleNote: 'Press play and watch 20,000 rows burst out of a 32-row estimate.',
    example: '22',
    destination: { view: 'experimental', subView: 'cinema' },
    onStartScreen: true,
    onPlan: ({ plan }) => (plan ? { view: 'experimental', subView: 'cinema' } : null),
  },
  {
    id: 'rows',
    group: 'find',
    question: 'Which step moves the most data?',
    answer: 'The Sankey view draws rows, cost or time as the width of a band.',
    sampleNote: 'A million rows go in and 25 come out.',
    example: '21',
    destination: { view: 'sankey', flow: 'actualRows' },
    onPlan: ({ plan }) => (plan ? { view: 'sankey', flow: plan.hasActualStats ? 'actualRows' : 'rows' } : null),
  },
  {
    id: 'metadata',
    group: 'explain',
    question: 'What did the optimizer know?',
    answer:
      'Attach the statistics, indexes and constraints behind the plan. Stale stats, missing histograms and unused indexes then show up on the operations they affect.',
    sampleNote: 'A partitioned table with its metadata already attached.',
    example: '28',
    destination: { view: 'metadata' },
    onPlan: ({ plan, bundle }) => (plan && bundle ? { view: 'metadata' } : null),
    needs: 'Needs a metadata bundle: use Gather script, or plan_to_json.sql',
  },
  {
    id: 'why',
    group: 'explain',
    question: 'Why did it pick this plan?',
    answer:
      "The SQL tab marks each hint as used, not used or misspelt, with Oracle's reason, and lists which plan decisions were yours and which were the optimizer's.",
    sampleNote: 'A hinted join from 19c, including a hint that does not exist.',
    example: '29',
    destination: { view: 'sql', hintLens: true },
    onPlan: ({ plan }) => (plan?.sqlText ? { view: 'sql', hintLens: true } : null),
    needs: 'Needs the SQL text in the plan output',
  },
  {
    id: 'compare',
    group: 'explain',
    question: 'What changed between two plans?',
    answer: 'Load both. Matching operations are lined up, with the difference in cost, rows, time, starts and memory.',
    sampleNote: 'The same join with and without one hint.',
    example: '31',
    destination: { view: 'compare' },
    onStartScreen: true,
    onPlan: ({ parsedPlanCount }) => (parsedPlanCount >= 2 ? { view: 'compare' } : null),
    needs: 'Needs a second plan: press + next to the plan tab',
  },
  {
    id: 'history',
    group: 'explain',
    question: 'Why was it fast yesterday?',
    answer:
      'See which plan ran when in AWR, and why each child cursor was not shared, for one SQL ID.',
    sampleNote: 'One statement, two plans, one of them 4.5× slower.',
    example: '30',
    destination: { view: 'diagnostics' },
    onStartScreen: true,
    onPlan: ({ plan, bundle }) =>
      plan && bundle && (bundle.sql_history || bundle.cursors) ? { view: 'diagnostics' } : null,
    needs: 'Needs a metadata bundle gathered for the SQL ID',
  },
  {
    id: 'fix',
    group: 'act',
    question: 'How do I pin or patch it?',
    answer:
      'Generate a SQL Plan Baseline or SQL Patch script for the plan you are looking at, with checks to run before and after. The app never runs it for you.',
    sampleNote: 'A baseline script filled in with the SQL ID and plan hash value.',
    example: '30',
    destination: { view: 'hierarchical', dialog: 'baseline' },
    onPlan: ({ plan }) => (plan ? { dialog: 'baseline' } : null),
  },
  {
    id: 'handover',
    group: 'act',
    question: 'How do I show it to someone?',
    answer: 'Add notes and highlights, then send a link that holds the whole plan, or a report in one HTML file.',
    sampleNote: 'The report dialog on a sample plan.',
    example: '22',
    destination: { view: 'hierarchical', dialog: 'report' },
    onStartScreen: true,
    onPlan: ({ plan }) => (plan ? { dialog: 'report' } : null),
  },
  {
    id: 'agent',
    group: 'act',
    question: 'Can my coding agent help?',
    answer:
      'Agent handoff writes one prompt for Claude Code, Codex or ChatGPT: the plan, the findings, how to read the numbers, and the SQL to fetch what is missing.',
    sampleNote: 'The handoff dialog on a sample plan.',
    example: '22',
    destination: { view: 'hierarchical', dialog: 'handoff' },
    onPlan: ({ plan }) => (plan ? { dialog: 'handoff' } : null),
  },
];

export const START_SCREEN_TOPICS: readonly GuideTopic[] = GUIDE_TOPICS.filter((topic) => topic.onStartScreen);
