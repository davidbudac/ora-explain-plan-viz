import { useMemo, useState } from 'react';
import { usePlan } from '../../hooks/usePlanContext';
import type { MetadataBundle } from '../../lib/metadata/bundle';
import { formatUtc, sqlFindings, summarizeSqlHistory } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';
import { Card } from '../metadata/shared';
import { SqlHistoryChart } from './SqlHistoryChart';
import {
  FindingsList,
  PlanHash,
  TD,
  TD_NUM,
  TH,
  WORK_METRICS,
  formatStamp,
  perExec,
  planPalette,
} from './shared';
import { FOCUS_RING } from '../ui';

/** Rows of the per-snapshot table shown before "Show all". */
const SNAPSHOT_ROWS_PREVIEW = 200;

/**
 * AWR history of the bundle's SQL_ID: what each plan cost per execution over time, where the plan
 * changed, and the same numbers as tables.
 */
export function SqlHistoryPane({ bundle }: { bundle: MetadataBundle }) {
  const { theme, parsedPlan } = usePlan();
  const history = bundle.sql_history;
  const summary = useMemo(() => summarizeSqlHistory(history), [history]);
  const palette = useMemo(() => planPalette(bundle, theme), [bundle, theme]);
  const findings = useMemo(
    () => sqlFindings({ sql_history: history, cursors: null }, { history: summary }),
    [history, summary],
  );
  const [metricKey, setMetricKey] = useState(WORK_METRICS[0].key);
  const [logScale, setLogScale] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [showAllSnapshots, setShowAllSnapshots] = useState(false);
  const metric = WORK_METRICS.find((m) => m.key === metricKey) ?? WORK_METRICS[0];
  const loadedPlanHash = parsedPlan?.planHashValue ? Number(parsedPlan.planHashValue) : undefined;

  if (!history) return null;

  const fastest = summary.plans
    .map((p) => perExec(p, 'elapsedUs'))
    .filter((v): v is number => v !== undefined && v > 0)
    .reduce<number | undefined>((min, v) => (min === undefined || v < min ? v : min), undefined);

  const snapshotRows = summary.snapshots
    .flatMap((snapshot) => snapshot.plans.map((point) => ({ snapshot, point })))
    .reverse();
  const visibleRows = showAllSnapshots ? snapshotRows : snapshotRows.slice(0, SNAPSHOT_ROWS_PREVIEW);

  return (
    <div className="p-4 space-y-3 max-w-6xl">
      <div>
        <h3 className="text-sm font-medium text-slate-800 dark:text-slate-100">Performance history</h3>
        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          {bundle.plan_ref.sql_id && <span className="font-mono">{bundle.plan_ref.sql_id} · </span>}
          AWR ({history.source})
          {summary.snapshots.length > 0 && (
            <>
              {' · '}
              {summary.snapshots.length} {summary.snapshots.length === 1 ? 'snapshot' : 'snapshots'}
              {summary.firstMs !== null && summary.lastMs !== null && (
                <>
                  {' · '}
                  {formatUtc(summary.firstMs).replace(' UTC', '')} to {formatUtc(summary.lastMs)}
                </>
              )}
            </>
          )}
          {history.snap_interval_minutes !== null && ` · ${history.snap_interval_minutes} min interval`}
          {history.retention_days !== null && ` · ${history.retention_days} days kept`}
          {summary.instances.length > 1 && ` · instances ${summary.instances.join(', ')}`}
        </p>
      </div>

      {summary.snapshots.length === 0 ? (
        <Card title="No AWR rows">
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
            AWR holds nothing for this statement. It keeps only the top statements of each snapshot, so a
            statement that was never among them, or that ran before the retention window, leaves no history.
          </p>
        </Card>
      ) : (
        <>
          {history.truncated && (
            <div className="p-2 text-[11px] rounded border bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
              The history was cut to its newest rows to keep the bundle small. Older snapshots exist in AWR.
            </div>
          )}

          <FindingsList findings={findings} />

          <Card title="Over time">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                Measure
                <select
                  value={metricKey}
                  onChange={(e) => setMetricKey(e.target.value as typeof metricKey)}
                  className={`h-7 px-1.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 ${FOCUS_RING}`}
                >
                  {WORK_METRICS.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label} per execution
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <input type="checkbox" checked={logScale} onChange={(e) => setLogScale(e.target.checked)} />
                Log scale
              </label>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700 dark:text-slate-300 ml-auto">
                {palette.plans
                  .filter((hash) => summary.plans.some((p) => p.planHash === hash))
                  .map((hash) => (
                    <PlanHash key={hash} planHash={hash} color={palette.color(hash)} loaded={hash === loadedPlanHash} />
                  ))}
                {summary.plans.length > palette.plans.length && (
                  <PlanHash planHash={null} color={palette.color(null)} />
                )}
                {summary.changes.length > 0 && summary.changes.length <= 12 && (
                  <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <svg width="14" height="10" aria-hidden="true">
                      <line x1="7" x2="7" y1="0" y2="10" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2" />
                    </svg>
                    plan change
                  </span>
                )}
              </div>
            </div>
            <SqlHistoryChart summary={summary} metric={metric} logScale={logScale} color={palette.color} theme={theme} />
            {summary.plans.length > palette.plans.length && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {summary.plans.length} plans: the first {palette.plans.length} have a colour of their own, the grey ones are
                told apart in the table below.
              </p>
            )}
          </Card>

          <Card title={`Plans (${summary.plans.length})`}>
            <div className="overflow-x-auto -mx-1">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left">
                    <th className={TH}>Plan hash</th>
                    <th className={`${TH} text-right`}>Snapshots</th>
                    <th className={TH}>First seen</th>
                    <th className={TH}>Last seen</th>
                    <th className={`${TH} text-right`}>Executions</th>
                    {WORK_METRICS.map((m) => (
                      <th key={m.key} className={`${TH} text-right`}>
                        {m.label} / exec
                      </th>
                    ))}
                    <th className={`${TH} text-right`}>Share of elapsed</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.plans.map((plan) => {
                    const elapsed = perExec(plan, 'elapsedUs');
                    const slower = elapsed !== undefined && fastest !== undefined ? elapsed / fastest : undefined;
                    return (
                      <tr key={plan.planHash} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                        <td className={TD}>
                          <PlanHash
                            planHash={plan.planHash}
                            color={palette.color(plan.planHash)}
                            loaded={plan.planHash === loadedPlanHash}
                          />
                          {plan.sqlProfiles.length > 0 && (
                            <span className="ml-1.5 text-slate-400 dark:text-slate-500" title="SQL profile in use">
                              profile {plan.sqlProfiles.join(', ')}
                            </span>
                          )}
                        </td>
                        <td className={TD_NUM}>{plan.snapshots}</td>
                        <td className={`${TD} font-mono`}>{formatStamp(plan.firstSeenMs)}</td>
                        <td className={`${TD} font-mono`}>{formatStamp(plan.lastSeenMs)}</td>
                        <td className={TD_NUM}>{formatNumberShort(plan.executions)}</td>
                        {WORK_METRICS.map((m) => (
                          <td key={m.key} className={TD_NUM}>
                            {m.format(perExec(plan, m.key))}
                            {m.key === 'elapsedUs' && slower !== undefined && slower >= 1.5 && (
                              <span
                                className="ml-1.5 px-1 py-px rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-sans"
                                title="Against the plan with the lowest elapsed time per execution"
                              >
                                {slower >= 10 ? Math.round(slower) : slower.toFixed(1)}× slower
                              </span>
                            )}
                          </td>
                        ))}
                        <td className={TD_NUM}>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="inline-block w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <span
                                className="block h-full rounded-full"
                                style={{ width: `${Math.round(plan.elapsedShare * 100)}%`, backgroundColor: palette.color(plan.planHash) }}
                              />
                            </span>
                            {(plan.elapsedShare * 100).toFixed(plan.elapsedShare < 0.1 ? 1 : 0)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Averages over every snapshot the plan appears in. Compare the rows per execution before blaming a plan:
              plans that return very different row counts ran for different bind values.
            </p>
          </Card>

          <Card title="Snapshots">
            {!showSnapshots ? (
              <button
                type="button"
                onClick={() => setShowSnapshots(true)}
                className={`text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline rounded ${FOCUS_RING}`}
              >
                Show the {snapshotRows.length} rows behind the chart
              </button>
            ) : (
              <>
                <div className="overflow-x-auto -mx-1 max-h-96 overflow-y-auto">
                  <table className="w-full border-collapse">
                    <thead className="sticky top-0 bg-white dark:bg-slate-900">
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-left">
                        <th className={`${TH} text-right`}>Snapshot</th>
                        <th className={TH}>Interval end (UTC)</th>
                        <th className={TH}>Plan hash</th>
                        <th className={`${TH} text-right`}>Executions</th>
                        {WORK_METRICS.map((m) => (
                          <th key={m.key} className={`${TH} text-right`}>
                            {m.label} / exec
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map(({ snapshot, point }) => (
                        <tr
                          key={`${snapshot.snapId}-${point.planHash}`}
                          className="border-b border-slate-100 dark:border-slate-800/60 last:border-0"
                        >
                          <td className={TD_NUM}>{snapshot.snapId}</td>
                          <td className={`${TD} font-mono`}>{formatStamp(snapshot.endMs)}</td>
                          <td className={TD}>
                            <PlanHash planHash={point.planHash} color={palette.color(point.planHash)} />
                          </td>
                          <td className={TD_NUM}>{formatNumberShort(point.executions)}</td>
                          {WORK_METRICS.map((m) => (
                            <td key={m.key} className={TD_NUM}>
                              {m.format(perExec(point, m.key))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!showAllSnapshots && snapshotRows.length > visibleRows.length && (
                  <button
                    type="button"
                    onClick={() => setShowAllSnapshots(true)}
                    className={`mt-2 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline rounded ${FOCUS_RING}`}
                  >
                    Show all {snapshotRows.length} rows
                  </button>
                )}
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
