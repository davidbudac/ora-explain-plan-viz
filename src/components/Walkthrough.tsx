import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePlan } from '../hooks/usePlanContext';
import { SAMPLE_PLANS } from '../examples';
import {
  TOUR_SAMPLE_NAME,
  computeCardPosition,
  pickTourNodeId,
  resolveWalkthroughSteps,
  spotlightRect,
  type Rect,
  type Size,
  type WalkthroughStep,
  type WalkthroughView as TourView,
} from '../lib/walkthrough';
import type { ViewMode } from '../lib/types';
import { BTN_PRIMARY, BTN_SECONDARY, FOCUS_RING, Z_WALKTHROUGH } from './ui';

const CARD_WIDTH = 360;

const TOUR_VIEW_MODES: Record<TourView, ViewMode> = {
  tree: 'hierarchical',
  cinema: 'experimental',
  metadata: 'metadata',
  sankey: 'sankey',
};
/** Used for the first paint, before the card has been measured. */
const FALLBACK_CARD_HEIGHT = 200;
const MEASURE_INTERVAL_MS = 250;

function readViewport(): Size {
  return { width: window.innerWidth, height: window.innerHeight };
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

/** First on-screen element carrying `data-tour="<name>"` (a hidden or zero-sized match is skipped). */
function findTourRect(names: Array<string | undefined>): Rect | null {
  for (const name of names) {
    if (!name) continue;
    const elements = document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`);
    for (const element of Array.from(elements)) {
      const r = element.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { top: r.top, left: r.left, width: r.width, height: r.height };
      }
    }
  }
  return null;
}

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'));
}

/** The four rectangles that cover the viewport around `hole`. */
function rectsAround(hole: Rect, viewport: Size): Rect[] {
  const bottom = hole.top + hole.height;
  const right = hole.left + hole.width;
  return [
    { top: 0, left: 0, width: viewport.width, height: hole.top },
    { top: bottom, left: 0, width: viewport.width, height: Math.max(0, viewport.height - bottom) },
    { top: hole.top, left: 0, width: hole.left, height: hole.height },
    { top: hole.top, left: right, width: Math.max(0, viewport.width - right), height: hole.height },
  ];
}

export interface WalkthroughViewProps {
  steps: WalkthroughStep[];
  index: number;
  onNext: () => void;
  onBack: () => void;
  /** Skip tour, Escape and Finish all end the tour. */
  onClose: () => void;
  /** Offered on the last card: end the tour and list every feature. */
  onExplore?: () => void;
}

/**
 * The tour overlay: dimmed backdrop, spotlight over the current step's
 * `data-tour` anchor, and a card with the copy and controls. Props-only so it
 * can be tested without the plan context.
 */
export function WalkthroughView({ steps, index, onNext, onBack, onClose, onExplore }: WalkthroughViewProps) {
  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;
  const titleId = useId();
  const bodyId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [viewport, setViewport] = useState<Size>(() => readViewport());
  const [cardSize, setCardSize] = useState<Size>({ width: CARD_WIDTH, height: FALLBACK_CARD_HEIGHT });

  // Keep the latest handlers reachable from the document listener without
  // re-subscribing on every render.
  const handlers = useRef({ onNext, onBack, onClose, isFirst, isLast });
  useEffect(() => {
    handlers.current = { onNext, onBack, onClose, isFirst, isLast };
  });

  const measure = useCallback(() => {
    const next = step ? findTourRect([step.target, step.fallbackTarget]) : null;
    setTargetRect((prev) => (sameRect(prev, next) ? prev : next));
    const vp = readViewport();
    setViewport((prev) => (prev.width === vp.width && prev.height === vp.height ? prev : vp));
  }, [step]);

  // Anchors appear late (the example is still loading, React Flow measures
  // after mount), so re-measure on a timer as well as on resize / scroll.
  useEffect(() => {
    // Syncing with the DOM (an external system): read the anchor right away so
    // a step change never paints one frame at the old position.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    measure();
    const timer = window.setInterval(measure, MEASURE_INTERVAL_MS);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      setCardSize((prev) => (prev.width === r.width && prev.height === r.height ? prev : { width: r.width, height: r.height }));
    }
    // The card's content only changes with the step; its width with the viewport.
  }, [index, viewport.width]);

  // Remember where focus was (declared first so it runs before the focus move
  // below), focus the primary button on every step, and give focus back on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      if (previous && previous.isConnected && typeof previous.focus === 'function') previous.focus();
    };
  }, []);
  useEffect(() => {
    primaryRef.current?.focus();
  }, [index]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const h = handlers.current;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        h.onClose();
        return;
      }
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      // Only when focus is in the card or nowhere in particular; never inside
      // a text field or other control of the page underneath.
      const target = event.target as Node | null;
      const inCard = !!target && !!cardRef.current && cardRef.current.contains(target);
      const onBody = target === document.body || target === document.documentElement || target === null;
      if (!inCard && !onBody) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'ArrowRight') {
        if (h.isLast) h.onClose();
        else h.onNext();
      } else if (!h.isFirst) {
        h.onBack();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Keep Tab inside the card (the page underneath is dimmed and inert in spirit).
  const onCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // An interactive step invites the user to press something outside the card.
    if (event.key !== 'Tab' || !cardRef.current || step.interactive) return;
    const items = focusableIn(cardRef.current);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!step) return null;

  const position = computeCardPosition(targetRect, cardSize, viewport, step.placement ?? 'auto');
  const spotlight = targetRect ? spotlightRect(targetRect, viewport) : null;

  return createPortal(
    <div className="fixed inset-0 pointer-events-none" style={{ zIndex: Z_WALKTHROUGH }} data-walkthrough-layer>
      {/* Clicks never reach the page, except through the spotlight of an interactive step. */}
      {(spotlight && step.interactive ? rectsAround(spotlight, viewport) : [{ top: 0, left: 0, ...viewport }]).map((r, i) => (
        <div key={i} aria-hidden="true" data-walkthrough-blocker className="absolute pointer-events-auto" style={r} />
      ))}
      {spotlight ? (
        <div
          aria-hidden="true"
          data-walkthrough-spotlight
          className="absolute rounded-lg pointer-events-none motion-safe:transition-[top,left,width,height] motion-safe:duration-200 motion-safe:ease-out"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            boxShadow: '0 0 0 2px rgba(59,130,246,0.9), 0 0 0 9999px rgba(15,23,42,0.55)',
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-slate-900/55" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal={!step.interactive}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-placement={position.placement}
        onKeyDown={onCardKeyDown}
        className="pointer-events-auto absolute rounded-xl border border-slate-200 bg-white p-4 text-slate-700 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 motion-safe:transition-[top,left] motion-safe:duration-200 motion-safe:ease-out"
        style={{ top: position.top, left: position.left, width: `min(${CARD_WIDTH}px, calc(100vw - 16px))` }}
      >
        <div className="mb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Step {index + 1} of {steps.length}
        </div>
        <h2 id={titleId} className="text-sm font-medium text-slate-900 dark:text-slate-100">
          {step.title}
        </h2>
        <p id={bodyId} className="mt-1.5 text-[13px] leading-snug text-slate-600 dark:text-slate-300">
          {step.body}
        </p>

        <div className="mt-3 flex items-center gap-1" aria-hidden="true">
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={`h-1.5 rounded-full ${
                i === index ? 'w-4 bg-blue-600 dark:bg-blue-400' : 'w-1.5 bg-slate-300 dark:bg-slate-600'
              }`}
            />
          ))}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className={`rounded px-1 py-0.5 text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-100 ${FOCUS_RING}`}
          >
            {isLast ? 'Close' : 'Skip tour'}
          </button>
          <div className="flex items-center gap-2">
            {!isFirst && !(isLast && onExplore) && (
              <button type="button" onClick={onBack} className={BTN_SECONDARY}>
                Back
              </button>
            )}
            {isLast && onExplore && (
              <button type="button" onClick={onExplore} className={BTN_SECONDARY}>
                See everything it can do
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              onClick={isLast ? onClose : onNext}
              className={BTN_PRIMARY}
            >
              {isLast ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const TOUR_SAMPLE_TEXT = SAMPLE_PLANS.find((sample) => sample.name === TOUR_SAMPLE_NAME)?.data;

/** Context-wired tour: owns the step index and the per-step side effects (view, selection). */
export function Walkthrough() {
  const {
    setWalkthroughOpen, setFeatureGuideOpen, rawInput, parsedPlan, advisorReport, metadataBundle,
    selectNode, setDetailPanelCollapsed,
    setViewMode, experimentalSubView, setExperimentalSubView, sankeyMetric, setSankeyMetric,
  } = usePlan();
  const [index, setIndex] = useState(0);
  const steps = useMemo(
    () => resolveWalkthroughSteps({
      plan: parsedPlan,
      report: advisorReport,
      hasMetadata: metadataBundle !== null,
      isTourSample: rawInput === TOUR_SAMPLE_TEXT,
    }),
    [parsedPlan, advisorReport, metadataBundle, rawInput],
  );
  const step = steps[index];

  // These choices are remembered across visits; the tour only borrows them.
  const [original] = useState({ experimentalSubView, sankeyMetric });
  const close = useCallback(() => {
    setExperimentalSubView(original.experimentalSubView);
    setSankeyMetric(original.sankeyMetric);
    setViewMode('hierarchical');
    setWalkthroughOpen(false);
  }, [original, setExperimentalSubView, setSankeyMetric, setViewMode, setWalkthroughOpen]);
  const explore = useCallback(() => {
    close();
    setFeatureGuideOpen(true);
  }, [close, setFeatureGuideOpen]);
  const lastIndex = steps.length - 1;
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, lastIndex)), [lastIndex]);
  const back = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  const view = step?.view;
  const hasActualStats = Boolean(parsedPlan?.hasActualStats);
  useEffect(() => {
    if (!view) return;
    if (view === 'cinema') setExperimentalSubView('cinema');
    if (view === 'sankey') setSankeyMetric(hasActualStats ? 'actualRows' : 'rows');
    setViewMode(TOUR_VIEW_MODES[view]);
  }, [view, index, hasActualStats, setExperimentalSubView, setSankeyMetric, setViewMode]);

  // Entering a step with an action runs it once per step (not on every re-render).
  const selectionRef = useRef({ parsedPlan, advisorReport, selectNode, setDetailPanelCollapsed });
  useEffect(() => {
    selectionRef.current = { parsedPlan, advisorReport, selectNode, setDetailPanelCollapsed };
  });
  const action = step?.action;
  useEffect(() => {
    if (action !== 'selectHotNode') return;
    const { parsedPlan: plan, advisorReport: report, selectNode: select, setDetailPanelCollapsed: expand } = selectionRef.current;
    expand(false);
    // The card describes this operation, so it is selected even when another one was.
    const target = pickTourNodeId(plan, report);
    if (target !== null) select(target);
  }, [action, index]);

  return <WalkthroughView steps={steps} index={index} onNext={next} onBack={back} onClose={close} onExplore={explore} />;
}
