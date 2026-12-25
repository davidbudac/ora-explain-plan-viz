import type { ReactNode } from 'react';
import type { GuideTopicId } from '../../lib/featureGuide';

/**
 * A small picture per guide topic: a miniature of what the feature draws, not
 * an icon. Neutral strokes use `currentColor`; `ACCENT` and `ALERT` follow the
 * app palette and the hotspot red.
 */
const ACCENT = 'text-blue-600 dark:text-blue-400';
const ALERT = 'text-red-500 dark:text-red-400';

const box = (x: number, y: number, w = 18, h = 9) => (
  <rect x={x} y={y} width={w} height={h} rx={2} fill="none" stroke="currentColor" strokeWidth={1.25} />
);
const curve = (x1: number, y1: number, x2: number, y2: number, width: number) => (
  <path
    d={`M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`}
    fill="none"
    stroke="currentColor"
    strokeWidth={width}
    strokeLinecap="round"
  />
);

const GLYPHS: Record<GuideTopicId, ReactNode> = {
  time: (
    <>
      <path d="M2 8h20M2 20h12M2 32h6" stroke="currentColor" strokeWidth={5} strokeLinecap="round" opacity={0.45} />
      <path className={ALERT} d="M2 8h68" stroke="currentColor" strokeWidth={5} strokeLinecap="round" />
    </>
  ),
  estimates: (
    <>
      <path d="M6 10h2" stroke="currentColor" strokeWidth={8} strokeLinecap="round" />
      <path className={ALERT} d="M6 28h64" stroke="currentColor" strokeWidth={8} strokeLinecap="round" />
      <path d="M6 4v32" stroke="currentColor" strokeWidth={1.25} opacity={0.5} />
    </>
  ),
  run: (
    <>
      {box(28, 2)}
      {box(8, 29)}
      {box(48, 29)}
      <g opacity={0.45}>{curve(33, 12, 17, 28, 1.5)}</g>
      <g className={ALERT}>{curve(41, 12, 57, 28, 6)}</g>
      <path className={ACCENT} d="M71 14v12l9-6z" fill="currentColor" />
    </>
  ),
  rows: (
    <>
      <path d="M4 4h20c16 0 18 11 34 11h18v7H58C42 22 40 28 24 28H4z" fill="currentColor" opacity={0.35} />
      <path className={ACCENT} d="M4 32h20c16 0 18-8 34-8h18v2H58c-16 0-18 11-34 11H4z" fill="currentColor" />
    </>
  ),
  why: (
    <>
      <path d="M14 8h50M14 20h38M14 32h44" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" opacity={0.45} />
      <circle className="text-emerald-500" cx={5} cy={8} r={3.5} fill="currentColor" />
      <circle className="text-amber-500" cx={5} cy={20} r={3.5} fill="currentColor" />
      <circle className={ALERT} cx={5} cy={32} r={3.5} fill="currentColor" />
    </>
  ),
  metadata: (
    <>
      <path d="M4 36h72" stroke="currentColor" strokeWidth={1.25} opacity={0.5} />
      {[6, 9, 30, 12, 7, 5].map((height, index) => (
        <rect
          key={index}
          className={height > 20 ? ACCENT : undefined}
          x={6 + index * 12}
          y={35 - height}
          width={8}
          height={height}
          rx={1}
          fill="currentColor"
          opacity={height > 20 ? 1 : 0.45}
        />
      ))}
    </>
  ),
  compare: (
    <>
      {box(9, 2, 16)}
      {box(1, 29, 14)}
      {box(19, 29, 14)}
      {curve(15, 12, 8, 28, 1.5)}
      {curve(19, 12, 26, 28, 1.5)}
      <path d="M40 2v36" stroke="currentColor" strokeWidth={1.25} strokeDasharray="2 3" opacity={0.5} />
      {box(53, 2, 16)}
      <g className={ACCENT}>
        {curve(61, 12, 61, 28, 2.5)}
        {box(54, 29, 14)}
      </g>
    </>
  ),
  history: (
    <>
      <path d="M4 36h72" stroke="currentColor" strokeWidth={1.25} opacity={0.5} />
      {[4, 5, 4, 6].map((height, index) => (
        <rect key={index} className={ACCENT} x={5 + index * 9} y={35 - height} width={6} height={height} rx={1} fill="currentColor" />
      ))}
      <path d="M43 4v32" stroke="currentColor" strokeWidth={1.25} strokeDasharray="2 3" />
      {[24, 21, 26].map((height, index) => (
        <rect key={index} className="text-amber-500" x={48 + index * 9} y={35 - height} width={6} height={height} rx={1} fill="currentColor" />
      ))}
    </>
  ),
  fix: (
    <>
      <rect x={2} y={3} width={56} height={34} rx={3} fill="none" stroke="currentColor" strokeWidth={1.25} />
      <path d="M9 12l5 4-5 4M19 20h14M9 28h30" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" opacity={0.55} />
      <path className={ACCENT} d="M62 21l5 6 10-13" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  handover: (
    <>
      <path d="M8 3h20l8 8v26H8z" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinejoin="round" />
      <path d="M14 18h16M14 24h16M14 30h9" stroke="currentColor" strokeWidth={2} strokeLinecap="round" opacity={0.45} />
      <path className={ACCENT} d="M46 20h26m-8-8l8 8-8 8" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  agent: (
    <>
      <path d="M4 5h44a3 3 0 013 3v15a3 3 0 01-3 3H20l-8 8v-8H7a3 3 0 01-3-3z" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinejoin="round" />
      <path d="M12 13h28M12 19h18" stroke="currentColor" strokeWidth={2} strokeLinecap="round" opacity={0.45} />
      <path className={ACCENT} d="M67 8l2.4 7.6L77 18l-7.6 2.4L67 28l-2.4-7.6L57 18l7.6-2.4z" fill="currentColor" />
    </>
  ),
};

/** Empty space left of each drawing, taken out so they all start on the text's edge. */
const LEFT_BEARING: Partial<Record<GuideTopicId, number>> = {
  estimates: 2, run: 7, rows: 4, why: 1.5, metadata: 4, history: 4, fix: 1.5, handover: 7.5, agent: 3.5,
};

export function GuideGlyph({ topic, className = '' }: { topic: GuideTopicId; className?: string }) {
  return (
    <svg viewBox={`${LEFT_BEARING[topic] ?? 0} 0 80 40`} className={`h-10 w-20 text-slate-400 dark:text-slate-500 ${className}`} aria-hidden="true">
      {GLYPHS[topic]}
    </svg>
  );
}
