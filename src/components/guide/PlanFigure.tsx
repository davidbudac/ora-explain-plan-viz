/**
 * The idea of the app in one picture: five lines of a plan as Oracle prints
 * them, and the same five lines drawn. The numbers are those of the bundled
 * "Cardinality Trap (NL)" example, which clicking the figure opens.
 */
import { FOCUS_RING } from '../ui';

const LINES: Array<{ id: number; text: string; estimated: string; actual: string }> = [
  { id: 2, text: ' NESTED LOOPS', estimated: '126', actual: '80000' },
  { id: 3, text: '  NESTED LOOPS', estimated: '128', actual: '80000' },
  { id: 4, text: '   TABLE ACCESS FULL', estimated: '32', actual: '20000' },
  { id: 5, text: '   INDEX RANGE SCAN', estimated: '4', actual: '80000' },
  { id: 6, text: '  TABLE ACCESS BY INDEX ROWID', estimated: '4', actual: '80000' },
];

function FigureNode({ x, y, w, title, object, note, alert }: {
  x: number; y: number; w: number; title: string; object?: string; note: string; alert?: boolean;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect
        width={w}
        height={42}
        rx={6}
        className={
          alert
            ? 'fill-red-50 stroke-red-500 dark:fill-red-950 dark:stroke-red-500'
            : 'fill-white stroke-slate-300 dark:fill-slate-900 dark:stroke-slate-600'
        }
        strokeWidth={alert ? 2 : 1.25}
      />
      <text x={10} y={17} className="fill-slate-900 dark:fill-slate-100" fontSize={10.5} fontWeight={600}>
        {title}
        {object && <tspan className="fill-slate-500 dark:fill-slate-400" fontWeight={400}>{` ${object}`}</tspan>}
      </text>
      <text
        x={10}
        y={32}
        fontSize={10.5}
        className={alert ? 'fill-red-700 dark:fill-red-300' : 'fill-slate-500 dark:fill-slate-400'}
        fontWeight={alert ? 600 : 400}
      >
        {note}
      </text>
    </g>
  );
}

export function PlanFigure({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open the sample plan shown here: the optimizer expected 32 rows from ORDERS and got 20,000"
      className={`group block w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 ${FOCUS_RING}`}
    >
      <div className="overflow-hidden border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <pre className="font-mono text-[clamp(7px,2.25vw,13px)] leading-[1.6] text-slate-500 dark:text-slate-400">
          {'| Id | Operation                      | E-Rows | A-Rows |\n'}
          {LINES.map((line) => (
            <span key={line.id}>
              {`|  ${line.id} | ${line.text.padEnd(30)} | ${line.estimated.padStart(6)} | ${line.actual.padStart(6)} |\n`}
            </span>
          ))}
        </pre>
      </div>
      <div className="bg-slate-50 px-3 pt-3 pb-2 dark:bg-slate-950/40">
        <svg viewBox="0 0 520 214" className="block w-full" aria-hidden="true">
          <g fill="none" strokeLinecap="round" className="stroke-slate-300 dark:stroke-slate-600">
            <path d="M288 0V14" strokeWidth={12} />
            <path d="M175 86C175 72 270 74 270 58" strokeWidth={12} />
            <path d="M416 86C416 72 306 74 306 58" strokeWidth={12} />
            <path d="M314 158C314 142 194 146 194 130" strokeWidth={12} />
            <path d="M95 158C95 142 158 146 158 130" strokeWidth={7} className="stroke-red-500 dark:stroke-red-500" />
          </g>
          <FigureNode x={220} y={16} w={136} title="NESTED LOOPS" note="80,000 rows" />
          <FigureNode x={108} y={88} w={136} title="NESTED LOOPS" note="80,000 rows" />
          <FigureNode x={320} y={88} w={192} title="BY INDEX ROWID" object="ORDER_ITEMS" note="80,000 rows" />
          <FigureNode x={8} y={160} w={184} title="TABLE ACCESS FULL" object="ORDERS" note="32 expected, 20,000 came" alert />
          <FigureNode x={204} y={160} w={220} title="INDEX RANGE SCAN" object="ORDER_ITEMS_IX" note="80,000 rows" />
        </svg>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-slate-200 px-4 py-2.5 text-[13px] dark:border-slate-800">
        <span className="text-slate-600 dark:text-slate-300">The same five lines, as text and as a picture</span>
        <span className="shrink-0 font-medium text-blue-600 group-hover:underline dark:text-blue-400">Open this plan</span>
      </div>
    </button>
  );
}
