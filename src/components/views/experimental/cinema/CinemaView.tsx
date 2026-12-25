// Experimental → Cinema: the execution as a short film. The plan tree is the
// set; rows flow up it as light, and the camera moves from beat to beat while a
// caption explains what each operation is doing and why it matters.
//
// It plays the same script as Replay (lib/replay.ts) with the same clock; the
// beats, explanations and closing summary come from lib/cinema.ts.
//
// Keys: Space play/pause · [ / ] previous/next beat · F full screen.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlan } from '../../../../hooks/usePlanContext';
import { buildCinemaBeats, buildCinemaFinale, describeMisestimate, workDoneAt } from '../../../../lib/cinema';
import type { CinemaBeat, CinemaBeatKind, CinemaFinale } from '../../../../lib/cinema';
import { formatBytes, formatTimeCompact } from '../../../../lib/format';
import { buildReplayScript, formatReplayTime, replayRoleAt, replayStateAt } from '../../../../lib/replay';
import type { ReplayScript, ReplayTier, ReplayTrack } from '../../../../lib/replay';
import type { ParsedPlan } from '../../../../lib/types';
import { usePrefersReducedMotion } from '../../../nodes/usePrefersReducedMotion';
import { FOCUS_RING } from '../../../ui';
import { CHAPTER_LABEL, fmtFull, fmtRows, isAlertChapter, misestimateVisible, ownsKeys, ownsSpace, roleLabel } from '../replay/replayUi';
import { useElementSize } from '../replay/useElementSize';
import { useReplayClock } from '../replay/useReplayClock';
import type { ReplayClock } from '../replay/useReplayClock';
import { CinemaCanvas } from './CinemaCanvas';
import { ALARM, EMBER, LIGHT, rgba, STAGE_BG } from './drawCinema';

const BEAT_LABEL: Record<CinemaBeatKind, string> = { ...CHAPTER_LABEL, step: 'Operation' };
const isAlertBeat = (kind: CinemaBeatKind) => kind !== 'step' && isAlertChapter(kind);

const TIER_LABEL: Record<ReplayTier, string> = {
  measured: 'Measured timing',
  weighted: 'Approximate timing · actual rows',
  simulated: 'Simulated from estimates',
};

const SPEEDS = [1, 2, 4, 0.5];
/** Stage width from which the narration gets its own column. */
const SIDE_LAYOUT_MIN = 900;
const SIDE_W = 372;
const NO_FOCUS: readonly number[] = [];

export function CinemaView() {
  const { parsedPlan } = usePlan();
  const script = useMemo(() => (parsedPlan ? buildReplayScript(parsedPlan) : null), [parsedPlan]);
  // A new plan gets a fresh stage, which rewinds the clock.
  const [stage, setStage] = useState({ script, key: 0 });
  if (stage.script !== script) setStage({ script, key: stage.key + 1 });

  if (!script || !parsedPlan) {
    return (
      <div className="h-full grid place-items-center text-sm text-slate-500 dark:text-slate-400">
        This plan has no operations to show.
      </div>
    );
  }
  return <CinemaStage key={stage.key} script={script} plan={parsedPlan} />;
}

function CinemaStage({ script, plan }: { script: ReplayScript; plan: ParsedPlan }) {
  const { selectedNodeIds, selectNode } = usePlan();
  const beats = useMemo(() => buildCinemaBeats(script), [script]);
  const clockScript = useMemo(() => ({ duration: script.duration, order: script.order, chapters: beats }), [script, beats]);
  const clock = useReplayClock(clockScript);
  const finale = useMemo(() => buildCinemaFinale(script), [script]);
  const hasActual = useMemo(() => script.order.some((tr) => tr.node.actualRows !== undefined), [script]);
  const reducedMotion = usePrefersReducedMotion();
  const selectedIds = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  const idx = clock.chapterIndex;
  const beat = idx >= 0 ? beats[idx] : undefined;
  const idle = !clock.playing && clock.t === 0;
  const ended = beat?.kind === 'done';

  const [follow, setFollow] = useState(true);
  // An operation picked from the closing summary; the camera goes there until the film moves on.
  const [pin, setPin] = useState<{ id: number; idx: number } | null>(null);
  const pinned = pin && pin.idx === idx && !clock.playing ? pin.id : undefined;
  const focusIds = useMemo(() => (pinned !== undefined ? [pinned] : beat?.focus ?? NO_FOCUS), [pinned, beat]);
  const overview = pinned === undefined && (idle || !beat || ended);
  const subject = pinned ?? (idle || ended ? undefined : beat?.focus[0]);
  const subjectTrack = subject !== undefined ? script.tracks.get(subject) : undefined;

  const onSelect = useCallback((id: number) => selectNode(id), [selectNode]);
  const onTakeControl = useCallback(() => setFollow(false), []);
  const showOperation = (id: number) => {
    selectNode(id);
    setPin({ id, idx });
    setFollow(true);
  };

  // Full screen: the stage itself, so the overlays come along.
  const stageRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current && stageRef.current !== null);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) void document.exitFullscreen?.();
    else void el.requestFullscreen?.()?.catch?.(() => {
      // Refused (embedded frame, permissions policy): the stage just stays in the page.
    });
  }, []);

  const { toggle, nextChapter, prevChapter } = clock;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || ownsKeys(event.target)) return;
      if (event.key === ' ') {
        if (ownsSpace(event.target)) return;
        event.preventDefault();
        toggle();
      } else if (event.key === ']') {
        event.preventDefault();
        nextChapter();
      } else if (event.key === '[') {
        event.preventDefault();
        prevChapter();
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggle, nextChapter, prevChapter, toggleFullscreen]);

  // Wide stages put the narration in a column on the left and give the plan the rest.
  const size = useElementSize(stageRef);
  const side = size.w >= SIDE_LAYOUT_MIN;
  const insets = useMemo(() => (side ? { left: SIDE_W, top: 44, bottom: 72 } : { left: 0, top: 44, bottom: 204 }), [side]);
  const scrim = 'rgba(4, 7, 12, 0.97)';
  const clear = 'rgba(4, 7, 12, 0)';

  return (
    <div ref={stageRef} data-tour="cinema" className="relative h-full w-full overflow-hidden select-none text-white" style={{ background: STAGE_BG }}>
      <CinemaCanvas
        script={script}
        clock={clock}
        focusIds={focusIds}
        overview={overview}
        selectedIds={selectedIds}
        onSelect={onSelect}
        follow={follow}
        onTakeControl={onTakeControl}
        reducedMotion={reducedMotion}
        hasActual={hasActual}
        insets={insets}
      />
      {/* Vignette, and scrims behind the text. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 95% at 55% 45%, transparent 55%, rgba(0, 0, 0, 0.55) 100%)' }} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-24" style={{ background: `linear-gradient(to bottom, ${scrim} 30%, ${clear})` }} />
      {side ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0" style={{ width: SIDE_W + 120, background: `linear-gradient(to right, ${scrim} 76%, ${clear})` }} />
      ) : (
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-80" style={{ background: `linear-gradient(to top, ${scrim} 30%, ${clear})` }} />
      )}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-24" style={{ background: `linear-gradient(to top, ${scrim} 35%, ${clear})` }} />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 p-3">
        <div className="shrink-0" style={side ? { width: SIDE_W - 24 } : undefined}>
          <span
            title={script.tierReason}
            className="pointer-events-auto inline-block rounded-full border border-white/15 bg-black/40 px-2.5 py-1 text-[11px] font-medium text-white/80"
          >
            {TIER_LABEL[script.tier]}
          </span>
        </div>
        {size.w >= 760 && <Legend hasActual={hasActual} />}
        <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1">
          {!follow && (
            <button
              type="button"
              onClick={() => setFollow(true)}
              className={`rounded-full border border-white/20 bg-black/50 px-3 py-1 text-[11px] font-medium text-white/90 hover:bg-white/10 ${FOCUS_RING}`}
            >
              Follow the action
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Full screen (F)"
            aria-label={fullscreen ? 'Leave full screen' : 'Full screen'}
            aria-pressed={fullscreen}
            className={`grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white ${FOCUS_RING}`}
          >
            <Icon d={fullscreen ? ICON_SHRINK : ICON_EXPAND} />
          </button>
        </div>
      </div>

      <div
        className="pointer-events-none absolute left-0 flex flex-col justify-end px-5"
        style={side ? { width: SIDE_W, top: 56, bottom: 78 } : { right: 0, bottom: 66 }}
      >
        <div className={`min-h-0 ${side ? 'overflow-y-auto' : 'max-w-[640px]'}`} aria-live="polite">
          {idle ? (
            <Opening script={script} plan={plan} finale={finale} beats={beats.length} onPlay={clock.play} />
          ) : ended && side ? (
            <FinalePanel finale={finale} script={script} onShow={showOperation} onReplay={clock.restart} reducedMotion={reducedMotion} />
          ) : beat ? (
            <BeatCaption key={idx} beat={beat} index={idx} count={beats.length} reducedMotion={reducedMotion} />
          ) : null}
        </div>
        {side && subjectTrack && (
          <div className="pointer-events-auto mt-4 shrink-0">
            <OperationCard track={subjectTrack} t={clock.t} hasActual={hasActual} />
          </div>
        )}
      </div>
      {ended && !side && pinned === undefined && (
        <div className="absolute right-3 top-14 max-h-[calc(100%-280px)] w-[320px] max-w-[calc(100%-1.5rem)] overflow-auto rounded-xl border border-white/10 bg-black/70 p-3 backdrop-blur-sm">
          <FinalePanel finale={finale} script={script} onShow={showOperation} onReplay={clock.restart} reducedMotion={reducedMotion} />
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0">
        <Transport script={script} beats={beats} clock={clock} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

function Legend({ hasActual }: { hasActual: boolean }) {
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-white/55" aria-label="Legend">
      <li className="flex items-center gap-1.5">
        <span className="h-1 w-5 rounded-full" style={{ background: rgba(LIGHT, 0.8) }} />
        rows{hasActual ? ' that flowed' : ' the optimizer expects'}
      </li>
      {hasActual && (
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-5 border-y" style={{ borderColor: 'rgba(160, 185, 215, 0.6)' }} />
          the optimizer's estimate
        </li>
      )}
      {hasActual && (
        <li className="flex items-center gap-1.5">
          <span className="h-1 w-5 rounded-full" style={{ background: rgba(ALARM, 0.9) }} />
          beyond the estimate, or spilled to TEMP
        </li>
      )}
      <li className="flex items-center gap-1.5">
        <span className="h-1 w-5 rounded-full" style={{ background: rgba(EMBER, 0.9) }} />
        share of the work
      </li>
    </ul>
  );
}

function Opening({ script, plan, finale, beats, onPlay }: { script: ReplayScript; plan: ParsedPlan; finale: CinemaFinale; beats: number; onPlay: () => void }) {
  const measured = script.tier !== 'simulated';
  const took = finale.durationMs !== undefined ? formatTimeCompact(finale.durationMs) : undefined;
  const facts = [
    `${script.order.length} operation${script.order.length === 1 ? '' : 's'}`,
    measured ? `${fmtFull(finale.rows)} row${Math.floor(finale.rows) === 1 ? '' : 's'} returned` : `${fmtRows(finale.rows)} rows expected`,
    ...(took ? [took] : []),
    `${beats} beats`,
  ];
  const sql = plan.sqlText?.replace(/\s+/g, ' ').trim();
  return (
    <div className="pb-1">
      <p className="text-[11px] font-medium text-white/50">{plan.sqlId ? `SQL ID ${plan.sqlId}` : 'Execution plan'}</p>
      <h3 className="mt-1 text-[26px] font-semibold leading-tight text-white">
        {measured ? 'How this statement ran' : 'How this plan would run'}
      </h3>
      <p className="mt-1.5 text-[13px] text-white/60">{facts.join(' · ')}</p>
      {sql && <p className="mt-2 line-clamp-2 font-mono text-[11px] leading-relaxed text-white/40" title={sql.length > 200 ? sql : undefined}>{sql}</p>}
      <button
        type="button"
        onClick={onPlay}
        className={`pointer-events-auto mt-4 inline-flex items-center gap-2.5 rounded-full bg-white py-2 pl-3.5 pr-4 text-[13px] font-semibold text-slate-950 hover:bg-white/90 ${FOCUS_RING}`}
      >
        <Icon d={ICON_PLAY} />
        Play the execution
        <kbd className="rounded bg-slate-950/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-950/60">Space</kbd>
      </button>
    </div>
  );
}

function BeatCaption({ beat, index, count, reducedMotion }: { beat: CinemaBeat; index: number; count: number; reducedMotion: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Each beat arrives like a title card.
  useEffect(() => {
    if (reducedMotion) return;
    ref.current?.animate?.(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
    );
  }, [reducedMotion]);
  const alert = isAlertBeat(beat.kind);
  return (
    <div ref={ref} className="pb-1">
      <p className="flex items-center gap-2 text-[11px] font-medium text-white/50">
        <span className="tabular-nums">{index + 1} / {count}</span>
        <span
          className="rounded-full border px-2 py-0.5"
          style={alert ? { color: rgba(ALARM, 1), borderColor: rgba(ALARM, 0.5), background: rgba(ALARM, 0.12) } : { borderColor: 'rgba(255, 255, 255, 0.18)' }}
        >
          {BEAT_LABEL[beat.kind]}
        </span>
      </p>
      <h3 className="mt-1.5 text-[22px] font-semibold leading-tight text-white">{beat.title}</h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-white/70">{beat.caption}</p>
    </div>
  );
}

/** The operation the beat is about: live numbers, and what the plan says about it. */
function OperationCard({ track, t, hasActual }: { track: ReplayTrack; t: number; hasActual: boolean }) {
  const st = replayStateAt(track, t);
  const work = workDoneAt(track, t);
  const alert = misestimateVisible(track, st.rows, st.done);
  const node = track.node;
  const spilled = track.spillAt !== undefined && track.tempBytes !== undefined && t >= track.spillAt;
  const totals = [
    node.logicalReads !== undefined ? `${fmtRows(node.logicalReads)} buffer gets` : undefined,
    node.physicalReads !== undefined && node.physicalReads > 0 ? `${fmtRows(node.physicalReads)} disk reads` : undefined,
    node.selfTime !== undefined && node.selfTime > 0 ? `${formatTimeCompact(node.selfTime)} own time` : undefined,
    node.memoryUsed !== undefined ? `${formatBytes(node.memoryUsed)} memory` : undefined,
  ].filter((x): x is string => x !== undefined);
  const dt = 'text-white/45';
  return (
    <section className="rounded-xl border border-white/10 bg-black/55 p-3.5 text-[11px] backdrop-blur-sm" aria-label="Operation in focus">
      <p className="truncate text-[13px] font-semibold text-white" title={track.label}>
        <span className="mr-1.5 font-mono text-[11px] font-normal text-white/45">#{track.id}</span>
        {node.operation}
      </p>
      {node.objectName && <p className="truncate text-white/60">{node.objectName}</p>}
      <p className="mt-1 text-white/55">{st.role ? roleLabel(track, st.role) : st.done ? 'finished' : 'not started yet'}</p>
      <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className={dt}>Rows</dt>
        <dd className="font-mono tabular-nums">
          <span className="font-semibold" style={alert ? { color: rgba(ALARM, 1) } : undefined}>{fmtFull(st.rows)}</span>
          {hasActual && track.rowsEstimate !== undefined && <span className="text-white/45"> · estimated {fmtFull(track.rowsEstimate)}</span>}
        </dd>
        {track.perStart && track.startsTotal > 1 && (
          <>
            <dt className={dt}>Starts</dt>
            <dd className="font-mono tabular-nums">
              <span className="font-semibold">{fmtFull(st.starts)}</span>
              {hasActual && <span className="text-white/45"> · planned ≈ {fmtFull(track.plannedStarts)}</span>}
            </dd>
          </>
        )}
        <dt className={dt}>Work</dt>
        <dd className="flex items-center gap-2 font-mono tabular-nums">
          <span className="font-semibold" style={{ color: rgba(EMBER, 1) }}>{(work * 100).toFixed(work >= 0.1 ? 0 : 1)}%</span>
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full" style={{ width: `${Math.min(100, work * 100)}%`, background: rgba(EMBER, 0.9) }} />
          </span>
        </dd>
        {spilled && (
          <>
            <dt className={dt}>TEMP</dt>
            <dd className="font-mono font-semibold" style={{ color: rgba(ALARM, 1) }}>
              {track.spillPredicted ? '~' : ''}{formatBytes(track.tempBytes)}
            </dd>
          </>
        )}
        {node.accessPredicates && (
          <>
            <dt className={dt}>Access</dt>
            <dd className="line-clamp-2 break-words font-mono text-[10.5px] text-white/75" title={node.accessPredicates}>{node.accessPredicates}</dd>
          </>
        )}
        {node.filterPredicates && (
          <>
            <dt className={dt}>Filter</dt>
            <dd className="line-clamp-2 break-words font-mono text-[10.5px] text-white/75" title={node.filterPredicates}>{node.filterPredicates}</dd>
          </>
        )}
      </dl>
      {totals.length > 0 && (
        <p className="mt-2 border-t border-white/10 pt-2 text-white/45">
          Whole run: <span className="text-white/70">{totals.join(' · ')}</span>
        </p>
      )}
    </section>
  );
}

function FinalePanel({ finale, script, onShow, onReplay, reducedMotion }: { finale: CinemaFinale; script: ReplayScript; onShow: (id: number) => void; onReplay: () => void; reducedMotion: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (reducedMotion) return;
    ref.current?.animate?.(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 520, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
    );
  }, [reducedMotion]);
  const took = finale.durationMs !== undefined ? formatTimeCompact(finale.durationMs) : undefined;
  const rows = `${fmtFull(finale.rows)} row${Math.floor(finale.rows) === 1 ? '' : 's'}`;
  const headline = script.tier === 'simulated'
    ? `${rows} expected`
    : finale.stillRunning
      ? `${rows} so far${took ? `, ${took} in` : ''}`
      : `${rows} returned${took ? ` in ${took}` : ''}`;
  const row = `block w-full rounded-md px-2 py-1.5 text-left hover:bg-white/10 ${FOCUS_RING}`;
  const heading = 'mt-3 px-2 text-[11px] font-medium text-white/45';
  const maxShare = Math.max(0.0001, ...finale.work.map((w) => w.share));
  return (
    <aside ref={ref} aria-label="How it went" className="pointer-events-auto -mx-2 text-[12px]">
      <p className="px-2 pt-1 text-[11px] font-medium text-white/45">{finale.stillRunning ? 'End of the report' : 'The end'}</p>
      <p className="px-2 text-[17px] font-semibold leading-snug text-white">{headline}</p>
      <button
        type="button"
        onClick={onReplay}
        className={`mx-2 mt-2.5 inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1.5 text-[12px] font-medium text-white/90 hover:bg-white/10 ${FOCUS_RING}`}
      >
        <Icon d={ICON_RESTART} />
        Watch again
      </button>

      {finale.work.length > 0 && <p className={heading}>Where the work went</p>}
      {finale.work.map((w) => (
        <button key={w.id} type="button" className={row} onClick={() => onShow(w.id)}>
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-white/90"><span className="font-mono text-[11px] text-white/45">#{w.id}</span> {w.label}</span>
            <span className="font-mono tabular-nums" style={{ color: rgba(EMBER, 1) }}>{Math.round(w.share * 100)}%</span>
          </span>
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full" style={{ width: `${(w.share / maxShare) * 100}%`, background: rgba(EMBER, 0.9) }} />
          </span>
        </button>
      ))}

      {finale.estimates.length > 0 && <p className={heading}>Where the estimates went wrong</p>}
      {finale.estimates.map((e) => (
        <button key={e.id} type="button" className={row} onClick={() => onShow(e.id)}>
          <span className="block truncate text-white/90"><span className="font-mono text-[11px] text-white/45">#{e.id}</span> {e.label}</span>
          <span className="block text-[11px]" style={{ color: rgba(ALARM, 1) }}>
            {fmtRows(e.actual)} rows, estimated {fmtRows(e.estimate)}: {describeMisestimate(e.ratio)}
          </span>
          {e.inherited > 0 && (
            <span className="block text-[11px] text-white/50">
              {e.inherited === 1 ? 'The operation above inherits' : `${e.inherited} operations above inherit`} the error
            </span>
          )}
        </button>
      ))}

      {finale.spills.length > 0 && <p className={heading}>Spilled to TEMP</p>}
      {finale.spills.map((s) => (
        <button key={s.id} type="button" className={row} onClick={() => onShow(s.id)}>
          <span className="block truncate text-white/90"><span className="font-mono text-[11px] text-white/45">#{s.id}</span> {s.label}</span>
          <span className="block text-[11px]" style={{ color: rgba(ALARM, 1) }}>
            {s.predicted ? 'expected to need ' : ''}{formatBytes(s.bytes)}{s.predicted ? ' of TEMP' : ' written to TEMP and read back'}
          </span>
        </button>
      ))}

      {finale.loop && (
        <>
          <p className={heading}>Busiest loop</p>
          <button type="button" className={row} onClick={() => onShow(finale.loop!.id)}>
            <span className="block truncate text-white/90"><span className="font-mono text-[11px] text-white/45">#{finale.loop.id}</span> {finale.loop.label}</span>
            <span className="block text-[11px] text-white/60">
              started {fmtRows(finale.loop.starts)} times{script.tier !== 'simulated' && finale.loop.planned > 0 ? ` · planned ≈ ${fmtRows(finale.loop.planned)}` : ''}
            </span>
          </button>
        </>
      )}

    </aside>
  );
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON_PLAY = 'M4 2.5v11l9-5.5z';
const ICON_PAUSE = 'M4 2.5h3v11H4zM9 2.5h3v11H9z';
const ICON_PREV = 'M3 2.5h2v11H3zM14 2.5v11L6 8z';
const ICON_NEXT = 'M11 2.5h2v11h-2zM2 2.5v11L10 8z';
const ICON_RESTART = 'M8 2.5a5.5 5.5 0 1 1-5.2 3.7l1.6.6A3.8 3.8 0 1 0 8 4.2V6L4.8 3.4 8 .8z';
const ICON_EXPAND = 'M2 2h5v1.6H3.6V7H2zM14 2v5h-1.6V3.6H9V2zM2 14V9h1.6v3.4H7V14zM14 14H9v-1.6h3.4V9H14z';
const ICON_SHRINK = 'M7 7H2V5.4h3.4V2H7zM9 7V2h1.6v3.4H14V7zM7 9v5H5.4v-3.4H2V9zM9 9h5v1.6h-3.4V14H9z';

/** How many operations are busy at each moment, drawn behind the scrubber. */
function Activity({ script, filmTime }: { script: ReplayScript; filmTime: (position: number) => number }) {
  const bars = useMemo(() => {
    const N = 120;
    const counts: number[] = [];
    for (let i = 0; i < N; i++) {
      const t = filmTime((i + 0.5) / N);
      counts.push(script.order.filter((tr) => {
        const r = replayRoleAt(tr, t);
        return r !== undefined && r !== 'wait';
      }).length);
    }
    const max = Math.max(1, ...counts);
    return counts.map((c) => c / max);
  }, [script, filmTime]);
  const points = bars.map((h, i) => `${i},${1 - h * 0.7} ${i + 1},${1 - h * 0.7}`).join(' ');
  return (
    <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${bars.length} 1`} aria-hidden="true">
      <polygon points={`0,1 ${points} ${bars.length},1`} fill="rgba(255, 255, 255, 0.07)" />
    </svg>
  );
}

function Transport({ script, beats, clock }: { script: ReplayScript; beats: CinemaBeat[]; clock: ReplayClock }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const d = script.duration;
  const seekFromEvent = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0) clock.seek(clock.filmTime((clientX - r.left) / r.width));
  };
  const onScrubKey = (event: React.KeyboardEvent) => {
    const at = clock.filmPosition(clock.t);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') clock.seek(clock.filmTime(at - 0.01));
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') clock.seek(clock.filmTime(at + 0.01));
    else if (event.key === 'Home') clock.seek(0);
    else if (event.key === 'End') clock.seek(d);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const btn = `grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white ${FOCUS_RING}`;
  // The scrubber runs in film time, so the beats the pacing dwells on are spread out.
  const pct = clock.filmPosition(clock.t) * 100;
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(clock.speed) + 1) % SPEEDS.length];
  return (
    <div className="flex items-center gap-1.5 px-4 pb-3">
      <button type="button" className={btn} onClick={clock.prevChapter} title="Previous beat ( [ )" aria-label="Previous beat">
        <Icon d={ICON_PREV} />
      </button>
      <button
        type="button"
        onClick={clock.toggle}
        title="Play / pause (Space)"
        aria-label={clock.playing ? 'Pause' : 'Play'}
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-950 hover:bg-white/90 ${FOCUS_RING}`}
      >
        <Icon d={clock.playing ? ICON_PAUSE : ICON_PLAY} />
      </button>
      <button type="button" className={btn} onClick={clock.nextChapter} title="Next beat ( ] )" aria-label="Next beat">
        <Icon d={ICON_NEXT} />
      </button>
      <div className="min-w-[120px] flex-1 px-2">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Position in the film"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-valuetext={formatReplayTime(script, clock.t)}
          onKeyDown={onScrubKey}
          className={`relative h-8 cursor-pointer rounded ${FOCUS_RING}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            seekFromEvent(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) seekFromEvent(e.clientX);
          }}
        >
          <Activity script={script} filmTime={clock.filmTime} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/20" />
          <div className="pointer-events-none absolute bottom-0 left-0 h-0.5" style={{ width: `${pct}%`, background: rgba(LIGHT, 0.9) }} />
          {beats.map((b, i) => {
            const alert = isAlertBeat(b.kind);
            const step = b.kind === 'step';
            return (
              <div
                key={i}
                title={`${formatReplayTime(script, b.t)} · ${b.title}`}
                className={`absolute bottom-0 -ml-[3px] w-[7px] ${i <= clock.chapterIndex ? '' : 'opacity-45'}`}
                style={{ left: `${clock.filmPosition(b.t) * 100}%`, height: step ? 10 : 18 }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  clock.seek(b.t);
                }}
              >
                <span className="mx-auto block h-full w-px" style={{ width: step ? 1 : 2, background: alert ? rgba(ALARM, 1) : 'rgba(255, 255, 255, 0.75)' }} />
              </div>
            );
          })}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-white" style={{ left: `${pct}%` }} />
        </div>
      </div>
      <div className="w-32 shrink-0 whitespace-nowrap text-right font-mono text-[11px] leading-tight text-white/75 tabular-nums">
        {formatReplayTime(script, clock.t)} / {formatReplayTime(script, d)}
        <div className="text-[10px] text-white/40">
          {clock.slowMo && clock.playing ? 'slowed for the beat' : script.unit === '%' ? 'of the work' : 'elapsed'}
        </div>
      </div>
      <button
        type="button"
        onClick={() => clock.setSpeed(nextSpeed)}
        title="Playback speed"
        aria-label={`Playback speed ${clock.speed}×; switch to ${nextSpeed}×`}
        className={`h-8 shrink-0 rounded-full px-2.5 font-mono text-[11px] text-white/75 hover:bg-white/10 hover:text-white ${FOCUS_RING}`}
      >
        {clock.speed}×
      </button>
      <button type="button" className={btn} onClick={clock.restart} title="Play from the start" aria-label="Play from the start">
        <Icon d={ICON_RESTART} />
      </button>
    </div>
  );
}
