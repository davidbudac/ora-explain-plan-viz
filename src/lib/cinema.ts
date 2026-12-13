// Cinema view: the "director" on top of the replay script (lib/replay.ts).
//
// The replay script says what every operation does at each moment. This module
// turns it into a film: the beats the camera stops at (the replay's chapters
// plus one "step" per operation as it first runs), a plain-language
// explanation of how each Oracle row source works, and the closing summary.
// No React, no DOM.

import { cardinalityRatioSeverity, formatNumberShort, nodeCardinalityRatio } from './format';
import type { ReplayChapterKind, ReplayScript, ReplayTrack } from './replay';

export type CinemaBeatKind = ReplayChapterKind | 'step';

export interface CinemaBeat {
  t: number;
  kind: CinemaBeatKind;
  title: string;
  caption: string;
  /** Operations the beat is about; the first one is the main subject. */
  focus: number[];
}

/** Most "step" beats a film gets; larger plans keep the operations that matter most. */
export const MAX_STEP_BEATS = 12;

const n0 = (v: number | undefined) => formatNumberShort(v === undefined ? undefined : Math.round(v)) ?? '0';

// ---------------------------------------------------------------------------
// How each row source works
// ---------------------------------------------------------------------------

interface ExplainCtx {
  /** Object name, or a generic stand-in. */
  obj: string;
  kids: number;
}

type Explain = string | ((c: ExplainCtx) => string);

/** First match wins, so the specific patterns come before the general ones. */
const EXPLANATIONS: [RegExp, Explain][] = [
  [/^SELECT STATEMENT/, 'The cursor itself: it pulls rows from the operation below and hands them to the client, one fetch at a time.'],
  [/^(INSERT|UPDATE|DELETE|MERGE|CREATE TABLE|CREATE INDEX) STATEMENT/, 'The statement itself: it drives the operations below.'],

  [/^TABLE ACCESS.*INMEMORY FULL/, (c) => `Scans ${c.obj} in the In-Memory column store, reading only the columns the query needs.`],
  [/^TABLE ACCESS.*STORAGE FULL/, (c) => `Reads every block of ${c.obj} below its high-water mark with multiblock reads. On Exadata the storage cells can filter rows before they reach the database.`],
  [/^TABLE ACCESS.*FULL/, (c) => `Reads every block of ${c.obj} below its high-water mark with multiblock reads. A row is filtered only after its block has been read.`],
  [/^TABLE ACCESS.*BY (GLOBAL |LOCAL )?INDEX ROWID BATCHED/, (c) => `Takes rowids from the index below and fetches those rows from ${c.obj}, batching the rowids so that visits to the same block happen together.`],
  [/^TABLE ACCESS.*BY (GLOBAL |LOCAL )?INDEX ROWID/, (c) => `Takes each rowid from the index below and fetches that row from ${c.obj}: one table block visit per rowid.`],
  [/^TABLE ACCESS.*BY USER ROWID/, (c) => `Fetches rows from ${c.obj} directly by rowids the statement supplies.`],

  [/^INDEX UNIQUE SCAN/, (c) => `Descends the B-tree of ${c.obj} to a single key: at most one rowid per start.`],
  [/^INDEX RANGE SCAN \(MIN\/MAX\)/, (c) => `Descends ${c.obj} to the lowest or highest matching key and stops: the answer sits at the edge of the range.`],
  [/^INDEX RANGE SCAN/, (c) => `Descends the B-tree of ${c.obj} to the first matching key, then walks along the leaf blocks while the keys still match.`],
  [/^INDEX FAST FULL SCAN/, (c) => `Reads all blocks of ${c.obj} with multiblock reads, in no particular order: the index serves as a narrow copy of the table.`],
  [/^INDEX FULL SCAN \(MIN\/MAX\)/, (c) => `Goes straight to the first or last leaf of ${c.obj}: the minimum or maximum is at the edge of the index.`],
  [/^INDEX FULL SCAN/, (c) => `Reads ${c.obj} leaf by leaf in key order, one block at a time, so the rows come out sorted.`],
  [/^INDEX SKIP SCAN/, (c) => `Probes ${c.obj} once per distinct value of its leading column, which the statement does not filter on.`],

  [/^HASH JOIN.*ANTI/, 'Reads its first child completely into a hash table in memory (the build), then streams the second child past it (the probe). An anti join: it returns the rows that find no match.'],
  [/^HASH JOIN.*SEMI/, 'Reads its first child completely into a hash table in memory (the build), then streams the second child past it (the probe). A semi join: a row is returned once if any match exists.'],
  [/^HASH JOIN.*OUTER/, 'Reads its first child completely into a hash table in memory (the build), then streams the second child past it (the probe). An outer join: rows without a match are kept.'],
  [/^HASH JOIN/, 'Reads its first child completely into a hash table in memory (the build), then streams the second child past it (the probe) and returns the matches.'],
  [/^NESTED LOOPS/, 'For every row from its first child it runs its second child to find the matching rows. Cheap while the first child returns few rows; the work multiplies with every extra row.'],
  [/^MERGE JOIN CARTESIAN/, 'Pairs every row of its first child with every row of the second: the row counts multiply.'],
  [/^MERGE JOIN/, 'Takes both inputs in join-key order and walks through them in step, returning the matches.'],

  [/^SORT AGGREGATE/, 'Computes the aggregate in a single pass and returns one row. Despite the name, nothing is sorted.'],
  [/^SORT GROUP BY NOSORT/, 'Groups rows that already arrive in GROUP BY order, so no sort is needed: each group is returned as soon as it ends.'],
  [/^SORT GROUP BY/, 'Sorts its input by the GROUP BY columns and aggregates each group. Nothing comes out until the whole input has been read.'],
  [/^SORT ORDER BY STOPKEY/, 'Keeps only the top rows that the row limit asks for while it reads its input, then returns them in order.'],
  [/^SORT ORDER BY/, 'Sorts the whole result for ORDER BY. Nothing comes out until the last input row has arrived.'],
  [/^SORT UNIQUE/, 'Sorts its input and drops the duplicates.'],
  [/^SORT JOIN/, 'Sorts one input of the merge join above by the join key.'],
  [/^SORT/, 'Sorts its input in a work area before returning it.'],
  [/^HASH GROUP BY/, 'Aggregates its input into a hash table keyed by the GROUP BY columns. The groups come out once the input ends, in no particular order.'],
  [/^HASH UNIQUE/, 'Removes duplicates with a hash table. Nothing comes out until the input ends.'],
  [/^WINDOW.*NOSORT/, 'Evaluates an analytic function over rows that already arrive in the right order.'],
  [/^WINDOW.*BUFFER/, 'Buffers rows that already arrive in order and evaluates the analytic function over each window.'],
  [/^WINDOW/, "Sorts the rows by the analytic function's PARTITION BY and ORDER BY, then evaluates the function over each window."],
  [/^BUFFER SORT/, 'Keeps a copy of its input in a work area so the rows can be re-read without running the operation below again. No ordering is implied.'],

  [/^FILTER/, (c) => (c.kids >= 2
    ? 'For each row from its first child it runs the subquery below to decide whether the row stays. Results are cached per distinct input value.'
    : 'Passes on only the rows that satisfy its predicate.')],
  [/^COUNT STOPKEY/, 'Counts the rows it passes on and stops asking for more once the ROWNUM limit is reached.'],
  [/^COUNT/, 'Numbers the rows as they pass (ROWNUM).'],
  [/^VIEW/, 'The boundary of an inline view or subquery that was not merged: rows pass through unchanged.'],
  [/^UNION ALL \(RECURSIVE WITH\)/, 'Runs the anchor branch once, then the recursive branch again and again until an iteration returns no rows.'],
  [/^RECURSIVE WITH PUMP/, 'Feeds the rows of the previous iteration back into the recursive branch.'],
  [/^UNION[- ]ALL/, 'Runs its children one after another and returns all of their rows.'],
  [/^CONCATENATION/, 'Runs each branch of an OR-expansion in turn and returns their rows.'],
  [/^CONNECT BY/, "Builds the hierarchy level by level: each level's rows are used to find their children."],

  [/^PX COORDINATOR/, 'The query coordinator: it collects the rows the parallel servers produce. The film shows parallel work as if one process ran it.'],
  [/^PX SEND/, 'Hands rows to the next set of parallel servers, or to the coordinator, through a table queue.'],
  [/^PX RECEIVE/, 'Receives rows from a table queue.'],
  [/^PX BLOCK ITERATOR/, 'Splits the scan below into block ranges and hands one to each parallel server.'],
  [/^(PX )?PARTITION/, 'Runs the operation below once for each partition that survives pruning.'],
  [/^INLIST ITERATOR/, 'Runs the operation below once for each value of the IN-list.'],

  [/^JOIN FILTER CREATE/, 'Builds a Bloom filter from the join keys passing through, so the other side of the join can discard rows early.'],
  [/^JOIN FILTER USE/, 'Applies the Bloom filter built on the other side of the join: rows that cannot match are dropped here.'],
  [/^STATISTICS COLLECTOR/, 'Part of an adaptive plan: it counts the rows passing through so Oracle can pick the join method at run time.'],
  [/^TEMP TABLE TRANSFORMATION/, 'Materialises a WITH subquery into a temporary table first, then runs the main query against it.'],
  [/^LOAD (AS SELECT|TABLE CONVENTIONAL)/, 'Writes the rows it receives into the target segment.'],
  [/^RESULT CACHE/, 'Returns a cached result when one exists; otherwise it runs the operations below and caches what they return.'],
  [/^FAST DUAL/, 'Returns the single row of DUAL without visiting a block.'],
  [/^FIXED TABLE/, (c) => `Reads ${c.obj}, an in-memory structure of the instance rather than a table on disk.`],
  [/^(UPDATE|DELETE|INSERT|MERGE)\b/, 'Applies the change to each row it receives.'],
  [/^FOR UPDATE/, 'Locks each row it receives before passing it on.'],
];

/**
 * How this row source works, in one or two sentences, followed by what this
 * execution adds (how often it was started).
 */
export function explainOperation(tr: ReplayTrack): string {
  const op = tr.node.operation.toUpperCase();
  const ctx: ExplainCtx = {
    obj: tr.node.objectName ?? (op.startsWith('INDEX') ? 'the index' : 'the table'),
    kids: tr.childIds.length,
  };
  let text: string | undefined;
  for (const [re, explain] of EXPLANATIONS) {
    if (re.test(op)) {
      text = typeof explain === 'string' ? explain : explain(ctx);
      break;
    }
  }
  text ??= tr.childIds.length === 0
    ? (tr.node.objectName ? `Reads ${tr.node.objectName}.` : 'Produces rows for its parent.')
    : 'Takes the rows from below and passes its result up to its parent.';
  if (tr.perStart && tr.startsTotal > 1) {
    text += ` Here it sits on the inner side of a loop, so it is started once per incoming row: ${n0(tr.startsTotal)} times.`;
  }
  return text;
}

// ---------------------------------------------------------------------------
// Beats
// ---------------------------------------------------------------------------

/** Post-order rank: an operation's inputs come before the operation itself. */
function postOrder(script: ReplayScript): Map<number, number> {
  const rank = new Map<number, number>();
  const walk = (id: number) => {
    for (const c of script.tracks.get(id)?.childIds ?? []) walk(c);
    rank.set(id, rank.size);
  };
  walk(script.rootId);
  return rank;
}

/**
 * The film's beats: every replay chapter, plus a "step" for each operation as
 * it first runs, explaining what that row source does. Larger plans keep the
 * steps for the operations that did most of the work and for the joins.
 */
export function buildCinemaBeats(script: ReplayScript): CinemaBeat[] {
  const { duration } = script;
  const beats: (CinemaBeat & { rank: number })[] = script.chapters.map((c) => ({ ...c, focus: [...c.focus], rank: 0 }));
  const rank = postOrder(script);

  // The replay's "start" chapter already introduces the first leaf, and the
  // "first row" chapter the root; both still get their explanation as a caption.
  const startBeat = beats.find((b) => b.kind === 'start');
  const startTrack = startBeat ? script.tracks.get(startBeat.focus[0]) : undefined;
  if (startBeat && startTrack) startBeat.caption = `${explainOperation(startTrack)} Every row starts at a leaf like this one and is pulled upward, one parent at a time.`;
  const introduced = new Set<number>(startBeat ? [startBeat.focus[0]] : []);
  if (beats.some((b) => b.kind === 'first-row')) introduced.add(script.rootId);

  let steps = script.order.filter((tr) => tr.spans.length > 0 && !introduced.has(tr.id));
  if (steps.length > MAX_STEP_BEATS) {
    const weight = (tr: ReplayTrack) =>
      tr.work + (tr.kind === 'hashjoin' || tr.kind === 'nestedloop' || tr.kind === 'merge' ? 0.05 : 0) + (tr.kind === 'blocking' ? 0.03 : 0);
    steps = [...steps].sort((a, b) => weight(b) - weight(a)).slice(0, MAX_STEP_BEATS);
  }
  for (const tr of steps) {
    const around = tr.childIds.length > 0 ? tr.childIds : tr.parentId !== undefined ? [tr.parentId] : [];
    beats.push({
      t: tr.firstActive,
      kind: 'step',
      title: tr.label,
      caption: explainOperation(tr),
      focus: [tr.id, ...around],
      rank: 1 + (rank.get(tr.id) ?? 0),
    });
  }

  // Same instant: the opening chapter, then what the replay reports there (a
  // finished hash build is why the probe side starts), then the operations that
  // start, inputs first. The first row and the end close their instant.
  const tie = (b: CinemaBeat & { rank: number }) =>
    b.kind === 'start' ? -1 : b.kind === 'step' ? b.rank : b.kind === 'first-row' ? 1e6 : b.kind === 'done' ? 2e6 : 0;
  const eps = duration * 1e-6;
  beats.sort((a, b) => (Math.abs(a.t - b.t) > eps ? a.t - b.t : tie(a) - tie(b)));
  // "Done" always closes the film.
  const doneAt = beats.findIndex((b) => b.kind === 'done');
  if (doneAt >= 0 && doneAt !== beats.length - 1) beats.push(...beats.splice(doneAt, 1));

  // Beats at the same instant get a sliver of script time each; the player's
  // pacing then gives every one its own moment on screen.
  const sliver = duration * 0.004;
  for (let i = 1; i < beats.length; i++) {
    if (beats[i].t - beats[i - 1].t < sliver) beats[i].t = beats[i - 1].t + sliver;
  }
  const lastT = beats.length ? beats[beats.length - 1].t : 0;
  if (lastT > duration) {
    // Squeeze the tail back inside the script, keeping the order.
    const pivot = duration * 0.9;
    const k = (duration - pivot) / (lastT - pivot);
    for (const b of beats) if (b.t > pivot) b.t = pivot + (b.t - pivot) * k;
  }
  return beats.map(({ t, kind, title, caption, focus }) => ({ t, kind, title, caption, focus }));
}

// ---------------------------------------------------------------------------
// Heat: the share of all work an operation has done so far
// ---------------------------------------------------------------------------

/** Share of the whole execution's work (0..1) this operation has done by time t. */
export function workDoneAt(tr: ReplayTrack, t: number): number {
  let total = 0;
  let done = 0;
  for (const s of tr.spans) {
    if (s.role === 'wait') continue;
    const len = s.to - s.from;
    total += len;
    done += Math.max(0, Math.min(len, t - s.from));
  }
  return total > 0 ? tr.work * (done / total) : 0;
}

// ---------------------------------------------------------------------------
// Closing summary
// ---------------------------------------------------------------------------

export interface CinemaFinale {
  rows: number;
  durationMs?: number;
  stillRunning: boolean;
  /** Operations that did most of the work, largest first. */
  work: { id: number; label: string; share: number }[];
  /**
   * Where the estimates went wrong: operations off by 10× or more whose own
   * inputs were estimated fine, worst first. `inherited` counts the operations
   * above that carry the same error upward.
   */
  estimates: { id: number; label: string; actual: number; estimate: number; ratio: number; inherited: number }[];
  spills: { id: number; label: string; bytes: number; predicted: boolean }[];
  /** The operation that was started most often, when a loop drove it. */
  loop?: { id: number; label: string; starts: number; planned: number };
}

export function buildCinemaFinale(script: ReplayScript): CinemaFinale {
  const root = script.tracks.get(script.rootId)!;
  const work = script.order
    .filter((tr) => tr.work >= 0.03)
    .sort((a, b) => b.work - a.work)
    .slice(0, 3)
    .map((tr) => ({ id: tr.id, label: tr.label, share: tr.work }));
  const deviation = (r: number) => (r >= 1 ? r : 1 / r);
  // +1: more rows than estimated, -1: fewer, 0: not off by 10× or more.
  const miss = (tr: ReplayTrack | undefined): number => {
    const ratio = tr && tr.rowsEstimate !== undefined ? nodeCardinalityRatio(tr.node) : undefined;
    if (ratio === undefined || cardinalityRatioSeverity(ratio) !== 'bad') return 0;
    return ratio >= 1 ? 1 : -1;
  };
  const estimates = script.order
    .filter((tr) => miss(tr) !== 0 && !tr.childIds.some((c) => miss(script.tracks.get(c)) === miss(tr)))
    .map((tr) => {
      // An error travels upward for as long as the operations above are off in the same direction.
      let inherited = 0;
      for (let up = tr.parentId; up !== undefined && miss(script.tracks.get(up)) === miss(tr); up = script.tracks.get(up)!.parentId) inherited++;
      return { id: tr.id, label: tr.label, actual: tr.rowsTotal, estimate: tr.rowsEstimate!, ratio: nodeCardinalityRatio(tr.node)!, inherited };
    })
    .sort((a, b) => deviation(b.ratio) - deviation(a.ratio))
    .slice(0, 3);
  const spills = script.order
    .filter((tr) => tr.spillAt !== undefined && tr.tempBytes)
    .map((tr) => ({ id: tr.id, label: tr.label, bytes: tr.tempBytes!, predicted: tr.spillPredicted === true }));
  const looper = script.order
    .filter((tr) => tr.perStart && tr.startsTotal >= 50)
    .sort((a, b) => b.startsTotal - a.startsTotal)[0];
  return {
    rows: root.rowsTotal,
    durationMs: script.durationMs,
    stillRunning: script.stillRunning === true,
    work,
    estimates,
    spills,
    loop: looper ? { id: looper.id, label: looper.label, starts: looper.startsTotal, planned: looper.plannedStarts } : undefined,
  };
}

/** "625× more rows than estimated" / "40× fewer rows than estimated". */
export function describeMisestimate(ratio: number): string {
  const dev = ratio >= 1 ? ratio : 1 / ratio;
  const times = dev === Infinity ? '∞' : dev >= 100 ? Math.round(dev).toLocaleString('en-US') : dev.toFixed(1).replace(/\.0$/, '');
  return `${times}× ${ratio >= 1 ? 'more' : 'fewer'} rows than estimated`;
}
