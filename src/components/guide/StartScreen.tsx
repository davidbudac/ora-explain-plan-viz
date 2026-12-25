import { useCallback, useState } from 'react';
import { guideSample, useFeatureGuide } from '../../hooks/useFeatureGuide';
import { usePlan } from '../../hooks/usePlanContext';
import { SAMPLE_PLANS } from '../../examples';
import { GUIDE_TOPICS, START_SCREEN_TOPICS } from '../../lib/featureGuide';
import type { GuideTopic, GuideTopicId } from '../../lib/featureGuide';
import { SUPPORTED_FORMATS } from '../../lib/formats';
import { describeRecentPlan } from '../../lib/session';
import type { RecentPlan } from '../../lib/session';
import { PrivacyBadge } from '../PrivacyBadge';
import { BTN_PRIMARY, BTN_SECONDARY, CopyButton, FOCUS_RING } from '../ui';
import { GuideGlyph } from './GuideGlyph';
import { PlanFigure } from './PlanFigure';

function RecentPlansList({
  entries,
  onOpen,
  onRemove,
}: {
  entries: RecentPlan[];
  onOpen: (entry: RecentPlan) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <ul className="flex flex-col gap-1.5">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex items-stretch rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
        >
          <button
            type="button"
            onClick={() => onOpen(entry)}
            className={`min-w-0 flex-1 px-3 py-2 text-left rounded-l-lg hover:bg-slate-50 dark:hover:bg-slate-700/50 ${FOCUS_RING}`}
          >
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{entry.label}</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400 truncate">{describeRecentPlan(entry)}</span>
          </button>
          <button
            type="button"
            onClick={() => onRemove(entry.id)}
            aria-label={`Remove ${entry.label} from recent plans`}
            title="Remove from recent plans"
            className={`shrink-0 w-9 flex items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 ${FOCUS_RING}`}
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}

const PLAN_SNIPPETS: Array<{ title: string; hint: string; sql: string }> = [
  {
    title: 'DBMS_XPLAN with runtime statistics',
    hint: 'Run the statement with the GATHER_PLAN_STATISTICS hint (or STATISTICS_LEVEL=ALL) first to get A-Rows / A-Time.',
    sql: "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(:sql_id, NULL, 'ALLSTATS LAST +PREDICATE +NOTE +OUTLINE'));",
  },
  {
    title: 'SQL Monitor XML report (richest)',
    hint: 'Needs the Tuning Pack. Includes actual rows, time, ASH activity and bind values.',
    sql: "SELECT DBMS_SQL_MONITOR.REPORT_SQL_MONITOR(sql_id => :sql_id, type => 'XML', report_level => 'ALL') FROM dual;",
  },
  {
    title: 'V$SQL_PLAN as CSV',
    hint: 'SQL*Plus, SQLcl and SQL Developer can all export this query as CSV. Use v$sql_plan for estimates only, or the _statistics_all view for actual rows and time.',
    sql: "set markup csv on\nselect * from v$sql_plan_statistics_all\n where sql_id = '&sql_id' and child_number = 0\n order by id;",
  },
];

function HowToGetAPlan() {
  return (
    <details className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-left">
      <summary
        className={`cursor-pointer select-none list-none flex items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-xl ${FOCUS_RING}`}
      >
        SQL to get a plan out of Oracle
        <svg className="w-4 h-4 text-slate-400 motion-safe:transition-transform group-open:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </summary>
      <div className="px-4 pb-4 flex flex-col gap-3">
        {PLAN_SNIPPETS.map((snippet) => (
          <div key={snippet.title}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">{snippet.title}</div>
              <CopyButton text={snippet.sql} label="Copy SQL" />
            </div>
            <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs px-2 py-1.5 rounded bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
              {snippet.sql}
            </pre>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{snippet.hint}</p>
          </div>
        ))}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Paste the output above — every format below is detected automatically:
        </p>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
          {SUPPORTED_FORMATS.map((format) => (
            <li key={format.id} className="text-slate-600 dark:text-slate-300">
              <span className="font-medium">{format.name}</span>
              <span className="text-slate-500 dark:text-slate-400"> — {format.hint}</span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function PlanToUrlCard() {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
        Or generate a link straight from the database
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
        Skip copy and paste: <code className="font-mono">plan_to_url.sql</code> fetches the
        plan for a <code className="font-mono">sql_id</code>, gzip-compresses and encodes it
        inside the database, and prints a link that opens the plan here. Want the schema
        metadata too? <code className="font-mono">plan_to_json.sql</code> prints the plan and its
        metadata bundle as one JSON to paste in.
      </p>
      <div className="mt-3 flex items-center justify-between gap-3 flex-wrap">
        <code className="font-mono text-xs px-2 py-1 rounded-md bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800">
          SQL&gt; @plan_to_url.sql an05rsj1up1k5
        </code>
        <div className="flex items-center gap-4 whitespace-nowrap">
          <a
            href="https://github.com/davidbudac/ora-explain-plan-viz/blob/main/scripts/plan_to_url.sql"
            target="_blank"
            rel="noreferrer"
            className={`text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline rounded ${FOCUS_RING}`}
          >
            Get the script
          </a>
          <a
            href="https://github.com/davidbudac/ora-explain-plan-viz/blob/main/scripts/README.md#plan_to_urlsql"
            target="_blank"
            rel="noreferrer"
            className={`text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline rounded ${FOCUS_RING}`}
          >
            Read the docs
          </a>
        </div>
      </div>
    </div>
  );
}

function QuestionCard({ topic, busy, disabled, onOpen }: {
  topic: GuideTopic; busy: boolean; disabled: boolean; onOpen: (topic: GuideTopic) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(topic)}
      disabled={disabled}
      className={`group flex flex-col rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-wait dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 ${FOCUS_RING}`}
    >
      <GuideGlyph topic={topic.id} />
      <span className="mt-4 text-[15px] font-medium text-slate-900 dark:text-slate-100">{topic.question}</span>
      <span className="mt-1.5 text-[13px] leading-5 text-slate-600 dark:text-slate-300">{topic.answer}</span>
      <span className="mt-auto pt-4 text-[13px] leading-5 text-slate-500 dark:text-slate-400">
        {busy ? 'Loading…' : topic.sampleNote}
      </span>
    </button>
  );
}

/**
 * Shown while no plan is loaded. It introduces the app by what it can answer:
 * the idea in one picture, then the questions people bring to a plan, each
 * opening a sample at the feature that answers it. Someone who has been here
 * before gets their recent plans in place of the picture.
 */
export function StartScreen() {
  const { recentPlans, openRecentPlan, removeRecentPlan, startWalkthrough, setFeatureGuideOpen } = usePlan();
  const { openSample } = useFeatureGuide();
  const [startingTour, setStartingTour] = useState(false);
  const [opening, setOpening] = useState<GuideTopicId | null>(null);

  const beginWalkthrough = useCallback(async () => {
    setStartingTour(true);
    try {
      await startWalkthrough();
    } finally {
      setStartingTour(false);
    }
  }, [startWalkthrough]);

  const openTopic = useCallback(
    async (topic: GuideTopic) => {
      setOpening(topic.id);
      try {
        await openSample(topic);
      } finally {
        setOpening(null);
      }
    },
    [openSample],
  );

  const figureTopic = GUIDE_TOPICS.find((topic) => topic.id === 'estimates')!;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-6xl px-6 py-10 text-slate-600 lg:px-8 lg:py-14 dark:text-slate-400">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
          <div className="flex flex-col gap-7">
            <div>
              <h2 className="text-3xl leading-tight font-medium text-balance text-slate-900 dark:text-slate-100">
                Paste a plan, see what went wrong
              </h2>
              <p className="mt-4 max-w-md text-[15px] leading-6 text-slate-600 dark:text-slate-300">
                Oracle prints execution plans as text. Here you get the picture: where the time and the rows went,
                where the optimizer guessed wrong, and what you can do about it.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void beginWalkthrough()}
                disabled={startingTour}
                className={`${BTN_PRIMARY} h-10 px-4 text-sm`}
              >
                {startingTour ? 'Loading the sample plan…' : 'Take the two-minute tour'}
              </button>
              <button
                type="button"
                onClick={() => setFeatureGuideOpen(true)}
                className={`${BTN_SECONDARY} h-10 px-4 text-sm`}
              >
                See everything it can do
              </button>
            </div>
            <PrivacyBadge />
          </div>

          {recentPlans.length > 0 ? (
            <section aria-labelledby="recent-plans-heading">
              <h3 id="recent-plans-heading" className="mb-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                Pick up where you left off
              </h3>
              <RecentPlansList
                entries={recentPlans}
                onOpen={(entry) => void openRecentPlan(entry)}
                onRemove={removeRecentPlan}
              />
            </section>
          ) : (
            <PlanFigure onOpen={() => void openTopic(figureTopic)} />
          )}
        </div>

        <section aria-labelledby="questions-heading" className="mt-14 lg:mt-16">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h3 id="questions-heading" className="text-lg font-medium text-slate-900 dark:text-slate-100">
              What do you want to know?
            </h3>
            <span className="text-[13px] text-slate-500 dark:text-slate-400">
              Each one opens a sample. All {SAMPLE_PLANS.length} are under Load example in the top bar.
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {START_SCREEN_TOPICS.filter((topic) => guideSample(topic)).map((topic) => (
              <QuestionCard
                key={topic.id}
                topic={topic}
                busy={opening === topic.id}
                disabled={opening !== null}
                onOpen={(picked) => void openTopic(picked)}
              />
            ))}
          </div>
        </section>

        <section aria-labelledby="own-plan-heading" className="mt-14 lg:mt-16">
          <h3 id="own-plan-heading" className="text-lg font-medium text-slate-900 dark:text-slate-100">
            Get your own plan in
          </h3>
          <p className="mt-1 mb-4 max-w-3xl text-[13px] leading-5">
            Paste it into the box at the top or drop a file anywhere on this page. The format is detected for you:{' '}
            {SUPPORTED_FORMATS.map((format, index) => (
              <span key={format.id}>
                {index > 0 && (index === SUPPORTED_FORMATS.length - 1 ? ' and ' : ', ')}
                <span title={format.hint} className="text-slate-700 dark:text-slate-300">{format.name}</span>
              </span>
            ))}
            .
          </p>
          <div className="grid items-start gap-3 lg:grid-cols-2">
            <HowToGetAPlan />
            <PlanToUrlCard />
          </div>
        </section>

        <div className="mt-12 border-t border-slate-200 dark:border-slate-800 pt-6 flex flex-col gap-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
          <p>Repeated DBMS_XPLAN sections with different plan hash values are imported as separate plan tabs.</p>
          <p className="max-w-3xl">
            Everything runs in your browser: plans are never uploaded. Your last session and recent plans are kept
            only in this browser&apos;s local storage. The hosted copy at davidbudac.github.io counts anonymous page
            views with GoatCounter and sends no plan data; self-hosted and downloaded copies load no analytics.
          </p>
        </div>
      </div>
    </div>
  );
}
