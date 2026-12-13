import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { usePlan } from '../../hooks/usePlanContext';
import type { MetadataBundle, SqlChildCursor } from '../../lib/metadata/bundle';
import { cursorKey, cursorName, cursorTotals, explainCursorMismatch, sqlFindings, summarizeCursors } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';
import { Card, Tag, formatBytes } from '../metadata/shared';
import {
  FindingChips,
  PlanHash,
  TD,
  TD_NUM,
  TH,
  WORK_METRICS,
  formatStamp,
  perExec,
  planPalette,
} from './shared';
import { FOCUS_RING_INSET } from '../ui';

/** The measures with a column of their own; the child's detail lists all of them. */
const TABLE_METRICS = WORK_METRICS.filter((m) => ['elapsedUs', 'bufferGets', 'rowsProcessed'].includes(m.key));

/** What V$SQL_CS_HISTOGRAM's three buckets count: executions by the number of rows they processed. */
const CS_BUCKET_LABELS = ['under 1K rows', '1K to 1M rows', 'over 1M rows'];

function isoToMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function Mismatch({ name }: { name: string }) {
  return (
    <span
      title={explainCursorMismatch(name)}
      className="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
    >
      {name}
    </span>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-[11px]">
      <span className="text-slate-400 dark:text-slate-500 shrink-0">{label}</span>
      <span className="font-mono text-slate-800 dark:text-slate-200 text-right break-all">{children}</span>
    </div>
  );
}

function BindValue({ value, included }: { value: string | null | undefined; included: boolean }) {
  if (value === undefined) return <span className="text-slate-300 dark:text-slate-600">-</span>;
  if (value === null) {
    return <span className="text-slate-400 dark:text-slate-500">{included ? 'NULL' : 'left out'}</span>;
  }
  return <span className="font-mono text-slate-800 dark:text-slate-200">{value}</span>;
}

/** Everything about one child that does not fit a table row. */
function ChildDetail({ child, bindValuesIncluded }: { child: SqlChildCursor; bindValuesIncluded: boolean }) {
  const mismatches = child.mismatches ?? [];
  const reasons = child.reasons ?? [];
  const peeked = child.peeked_binds ?? [];
  const captured = child.captured_binds ?? [];
  const bindNames = [...new Map([...peeked, ...captured].map((b) => [b.position, b])).values()].sort(
    (a, b) => a.position - b.position,
  );
  const histogram = child.cs_histogram ?? [];
  const histogramMax = Math.max(1, ...histogram.map((b) => b.count));
  const selectivity = child.cs_selectivity ?? [];
  const totals = cursorTotals(child);

  return (
    <div className="grid gap-4 lg:grid-cols-2 p-3 bg-slate-50 dark:bg-slate-950">
      <div className="space-y-3 min-w-0">
        <div>
          <h5 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Why this child was created</h5>
          {mismatches.length === 0 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">No mismatch recorded (first child).</p>
          ) : (
            <ul className="space-y-1">
              {mismatches.map((name) => (
                <li key={name} className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <Mismatch name={name} />
                  <span className="min-w-0 truncate" title={explainCursorMismatch(name)}>
                    {explainCursorMismatch(name)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {reasons.length > 0 && (
          <div>
            <h5 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Why a later parse could not reuse it
            </h5>
            <ul className="text-[11px] font-mono text-slate-700 dark:text-slate-300 space-y-0.5">
              {reasons.map((reason, i) => (
                <li key={i}>{reason}</li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h5 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Per execution</h5>
          {WORK_METRICS.map((m) => (
            <Detail key={m.key} label={m.label}>
              {m.format(perExec(totals, m.key))}
            </Detail>
          ))}
        </div>
        <div>
          <h5 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Cursor</h5>
          <Detail label="First load">{formatStamp(isoToMs(child.first_load_time))}</Detail>
          <Detail label="Last load">{formatStamp(isoToMs(child.last_load_time))}</Detail>
          <Detail label="Last active">{formatStamp(isoToMs(child.last_active_time))}</Detail>
          <Detail label="Loads / invalidations">
            {child.loads ?? '-'} / {child.invalidations ?? '-'}
          </Detail>
          <Detail label="Parse calls">{formatNumberShort(child.parse_calls ?? undefined)}</Detail>
          <Detail label="Optimizer mode">{child.optimizer_mode}</Detail>
          <Detail label="Optimizer cost">{child.optimizer_cost}</Detail>
          <Detail label="Optimizer env hash">{child.optimizer_env_hash_value}</Detail>
          <Detail label="Full plan hash">{child.full_plan_hash_value}</Detail>
          <Detail label="Parsing schema">{child.parsing_schema_name}</Detail>
          <Detail label="Sharable memory">{formatBytes(child.sharable_mem ?? undefined)}</Detail>
          <Detail label="SQL profile">{child.sql_profile}</Detail>
          <Detail label="SQL plan baseline">{child.sql_plan_baseline}</Detail>
          <Detail label="SQL patch">{child.sql_patch}</Detail>
          {child.object_status && child.object_status !== 'VALID' && <Detail label="Status">{child.object_status}</Detail>}
        </div>
      </div>

      <div className="space-y-3 min-w-0">
        {bindNames.length > 0 && (
          <div>
            <h5 className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Bind values</h5>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left">
                    <th className={TH}>Bind</th>
                    <th className={TH}>Type</th>
                    <th className={TH} title="The value the optimizer saw when it built this child's plan">
                      Peeked
                    </th>
                    <th className={TH} title="The value last sampled by bind capture: not necessarily a slow run's">
                      Last captured
                    </th>
                    <th className={TH}>Captured at</th>
                  </tr>
                </thead>
                <tbody>
                  {bindNames.map((bind) => {
                    const p = peeked.find((b) => b.position === bind.position);
                    const c = captured.find((b) => b.position === bind.position);
                    return (
                      <tr key={bind.position} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                        <td className={`${TD} font-mono`}>{bind.name}</td>
                        <td className={`${TD} font-mono text-slate-500 dark:text-slate-400`}>{(c ?? p)?.datatype}</td>
                        <td className={TD}>
                          <BindValue value={p ? p.value : undefined} included={bindValuesIncluded} />
                        </td>
                        <td className={TD}>
                          <BindValue value={c ? c.value : undefined} included={bindValuesIncluded} />
                        </td>
                        <td className={`${TD} font-mono`}>{c ? formatStamp(isoToMs(c.captured_at)) : '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {(histogram.length > 0 || selectivity.length > 0) && (
          <div>
            <h5
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              title="Executions by the rows they processed, and the selectivity ranges Oracle reuses this child for"
            >
              Adaptive cursor sharing
            </h5>
            {histogram.length > 0 && (
              <div className="space-y-1 mb-2">
                {histogram.map((bucket) => (
                  <div key={bucket.bucket} className="flex items-center gap-2 text-[11px]">
                    <span className="w-28 shrink-0 text-slate-500 dark:text-slate-400">
                      {CS_BUCKET_LABELS[bucket.bucket] ?? `bucket ${bucket.bucket}`}
                    </span>
                    <span className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <span
                        className="block h-full rounded-full bg-slate-500 dark:bg-slate-400"
                        style={{ width: `${(bucket.count / histogramMax) * 100}%` }}
                      />
                    </span>
                    <span className="w-20 shrink-0 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatNumberShort(bucket.count)} exec
                    </span>
                  </div>
                ))}
              </div>
            )}
            {selectivity.length > 0 && (
              <div className="space-y-1">
                {selectivity.map((s, i) => {
                  const low = Math.min(1, Math.max(0, s.low ?? 0));
                  const high = Math.min(1, Math.max(low, s.high ?? 1));
                  return (
                    <div key={i} className="flex items-center gap-2 text-[11px]">
                      <span className="w-28 shrink-0 font-mono text-slate-500 dark:text-slate-400 truncate" title={s.predicate ?? undefined}>
                        {s.predicate}
                      </span>
                      <span
                        className="relative flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800"
                        title="Selectivity range, on a scale from 0 to 1, this child is reused for"
                      >
                        <span
                          className="absolute inset-y-0 rounded-full bg-indigo-500 dark:bg-indigo-400"
                          style={{ left: `${low * 100}%`, width: `${Math.max(1.5, (high - low) * 100)}%` }}
                        />
                      </span>
                      <span className="w-44 shrink-0 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {s.low ?? '-'} to {s.high ?? '-'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The child cursors of the bundle's SQL_ID: what each costs per execution, which plan it uses, why
 * it exists beside the others, and the bind values it was built with.
 */
export function SqlCursorsPane({ bundle }: { bundle: MetadataBundle }) {
  const { theme, parsedPlan } = usePlan();
  const cursors = bundle.cursors;
  const summary = useMemo(() => summarizeCursors(cursors), [cursors]);
  const palette = useMemo(() => planPalette(bundle, theme), [bundle, theme]);
  const findings = useMemo(() => sqlFindings({ sql_history: null, cursors }, { cursors: summary }), [cursors, summary]);
  const [open, setOpen] = useState<string | null>(null);
  const loadedPlanHash = parsedPlan?.planHashValue ? Number(parsedPlan.planHashValue) : undefined;

  if (!cursors) return null;
  const { children, multiInstance } = summary;
  const holding = summary.instances.filter((i) => i.versionCount > 0).length;
  const maxElapsed = Math.max(0, ...children.map((c) => perExec(cursorTotals(c), 'elapsedUs') ?? 0));

  return (
    <div className="p-4 space-y-3 max-w-6xl">
      <div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {cursors.scope === 'cluster' ? (
            <span title="Every instance of the database; statistics since each child was loaded">
              GV$SQL
              {summary.instances.length > 1 && ` · in ${holding} of ${summary.instances.length} instances`}
            </span>
          ) : (
            <span title="The instance the gather ran on; statistics since each child was loaded">V$SQL, local instance</span>
          )}
          {' · '}
          {cursors.version_count} {cursors.version_count === 1 ? 'child cursor' : 'child cursors'}
          {summary.planHashes.length > 0 && ` · ${summary.planHashes.length} ${summary.planHashes.length === 1 ? 'plan' : 'plans'}`}
        </p>
      </div>

      {children.length === 0 ? (
        <Card title="Not in the shared pool">
          <p className="text-[11px] text-slate-600 dark:text-slate-400">
            Aged out, flushed, or ran on another instance.
          </p>
        </Card>
      ) : (
        <>
          {cursors.truncated && (
            <div className="p-2 text-[11px] rounded border bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
              The {children.length} most recently active of {cursors.version_count} child cursors.
            </div>
          )}

          <FindingChips findings={findings} />

          <Card title={`Children (${children.length})`}>
            <div className="overflow-x-auto -mx-1">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left">
                    {multiInstance && <th className={`${TH} text-right`}>Inst</th>}
                    <th className={TH}>Child</th>
                    <th className={TH}>Plan hash</th>
                    <th className={`${TH} text-right`}>Executions</th>
                    {TABLE_METRICS.map((m) => (
                      <th key={m.key} className={`${TH} text-right`}>
                        {m.label} / exec
                      </th>
                    ))}
                    <th className={TH}>State</th>
                    <th className={TH}>Not shared because</th>
                  </tr>
                </thead>
                <tbody>
                  {children.map((child) => {
                    const totals = cursorTotals(child);
                    const key = cursorKey(child);
                    const isOpen = open === key;
                    const retired = child.is_shareable === false || child.is_obsolete === true;
                    return (
                      <Fragment key={key}>
                        <tr
                          className={`border-b border-slate-100 dark:border-slate-800/60 ${retired ? 'opacity-70' : ''}`}
                        >
                          {multiInstance && <td className={TD_NUM}>{child.inst_id ?? '-'}</td>}
                          <td className={`${TD} p-0`}>
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => setOpen(isOpen ? null : key)}
                              className={`w-full flex items-center gap-1 px-2 py-1.5 font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline ${FOCUS_RING_INSET}`}
                            >
                              <svg
                                className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-90' : ''}`}
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                aria-hidden="true"
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                              </svg>
                              <span className="sr-only">Child </span>
                              {child.child_number}
                            </button>
                          </td>
                          <td className={TD}>
                            <PlanHash
                              planHash={child.plan_hash_value}
                              color={palette.color(child.plan_hash_value)}
                              loaded={child.plan_hash_value !== null && child.plan_hash_value === loadedPlanHash}
                            />
                          </td>
                          <td className={TD_NUM}>{formatNumberShort(totals.executions)}</td>
                          {TABLE_METRICS.map((m) => {
                            const value = perExec(totals, m.key);
                            return (
                              <td key={m.key} className={TD_NUM}>
                                {m.key === 'elapsedUs' ? (
                                  <span className="inline-flex items-center justify-end gap-2">
                                    <span className="inline-block w-14 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                      <span
                                        className="block h-full rounded-full"
                                        style={{
                                          width: value !== undefined && maxElapsed > 0 ? `${Math.max(2, (value / maxElapsed) * 100)}%` : 0,
                                          backgroundColor: palette.color(child.plan_hash_value),
                                        }}
                                      />
                                    </span>
                                    <span className="inline-block min-w-16">{m.format(value)}</span>
                                  </span>
                                ) : (
                                  m.format(value)
                                )}
                              </td>
                            );
                          })}
                          <td className={TD}>
                            <span className="inline-flex gap-1">
                              {child.is_bind_aware ? (
                                <Tag>Bind-aware</Tag>
                              ) : child.is_bind_sensitive ? (
                                <Tag>Bind-sensitive</Tag>
                              ) : null}
                              {child.is_shareable === false && (
                                <span title="IS_SHAREABLE = N: Oracle will not pick this child again">
                                  <Tag color="amber">Retired</Tag>
                                </span>
                              )}
                              {child.is_obsolete && <Tag color="amber">Obsolete</Tag>}
                              {child.is_reoptimizable && (
                                <span title="IS_REOPTIMIZABLE = Y: the next execution is optimized again with the row counts seen">
                                  <Tag color="amber">Reoptimizable</Tag>
                                </span>
                              )}
                              {child.sql_plan_baseline && <Tag>Baseline</Tag>}
                              {child.sql_profile && <Tag>Profile</Tag>}
                              {child.sql_patch && <Tag>Patch</Tag>}
                            </span>
                          </td>
                          <td className={`${TD} whitespace-normal`}>
                            <span className="inline-flex flex-wrap gap-1">
                              {(child.mismatches ?? []).map((name) => (
                                <Mismatch key={name} name={name} />
                              ))}
                            </span>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-slate-100 dark:border-slate-800/60">
                            <td colSpan={5 + TABLE_METRICS.length + (multiInstance ? 1 : 0)} className="p-0">
                              <ChildDetail child={child} bindValuesIncluded={summary.bindValuesIncluded} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {summary.peekedBinds.length > 0 && (
            <Card title="Peeked bind values by child">
              {/* The dot is the child's plan: the same colour means the same plan. */}
              {!summary.bindValuesIncluded && (
                <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Bind values left out (NOBINDS or a share link).
                </p>
              )}
              <div className="overflow-x-auto -mx-1">
                <table className="border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left">
                      <th className={TH}>Bind</th>
                      <th className={TH}>Type</th>
                      {children.map((child) => (
                        <th
                          key={cursorKey(child)}
                          className={TH}
                          title={multiInstance ? `Instance ${child.inst_id ?? '-'}, child ${child.child_number}` : undefined}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: palette.color(child.plan_hash_value) }}
                              aria-hidden="true"
                            />
                            Child {cursorName(child, multiInstance)}
                          </span>
                        </th>
                      ))}
                      <th className={TH} />
                    </tr>
                  </thead>
                  <tbody>
                    {summary.peekedBinds.map((bind) => (
                      <tr key={`${bind.position}-${bind.name}`} className="border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                        <td className={`${TD} font-mono`}>{bind.name}</td>
                        <td className={`${TD} font-mono text-slate-500 dark:text-slate-400`}>{bind.datatype}</td>
                        {bind.values.map((value, i) => (
                          <td key={i} className={TD}>
                            <BindValue value={value} included={summary.bindValuesIncluded} />
                          </td>
                        ))}
                        <td className={TD}>{bind.differs && <Tag color="amber">differs</Tag>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
