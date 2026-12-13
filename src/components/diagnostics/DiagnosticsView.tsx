import { useMemo, useState } from 'react';
import { usePlan } from '../../hooks/usePlanContext';
import type { MetadataBundle } from '../../lib/metadata/bundle';
import { formatUtc, sqlFindings, summarizeCursors, summarizeSqlHistory } from '../../lib/metadata/sqlDossier';
import { formatNumberShort } from '../../lib/format';
import { FOCUS_RING } from '../ui';
import { SqlHistoryPane } from './SqlHistoryPane';
import { SqlCursorsPane } from './SqlCursorsPane';
import { MismatchBars, PlanBars, PlanTimeline, SharedPoolMap } from './SummaryVisuals';
import { FindingChips, LinkButton, Panel, planPalette } from './shared';

type Section = 'summary' | 'history' | 'cursors';

/** True when the bundle holds something the Diagnostics tab can show. */
// eslint-disable-next-line react-refresh/only-export-components
export function hasSqlDiagnostics(bundle: MetadataBundle | null | undefined): boolean {
  return Boolean(bundle && (bundle.sql_history || bundle.cursors));
}

// The section last looked at, kept while the app is open so that switching to the tree and back
// returns to the same place.
let lastSection: Section = 'summary';
function rememberSection(section: Section) {
  lastSection = section;
}

/**
 * The Diagnostics tab: what a SQL_ID bundle knows about the statement beyond the loaded plan.
 * A summary of findings, the AWR history per plan and the child cursors in the shared pool.
 */
export function DiagnosticsView() {
  const { metadataBundle: bundle, theme, parsedPlan } = usePlan();
  const [section, setSectionState] = useState<Section>(() => lastSection);
  const setSection = (next: Section) => {
    rememberSection(next);
    setSectionState(next);
  };

  const history = useMemo(() => summarizeSqlHistory(bundle?.sql_history), [bundle?.sql_history]);
  const cursors = useMemo(() => summarizeCursors(bundle?.cursors), [bundle?.cursors]);
  const findings = useMemo(
    () => (bundle ? sqlFindings(bundle, { history, cursors }) : []),
    [bundle, history, cursors],
  );
  const palette = useMemo(() => (bundle ? planPalette(bundle, theme) : null), [bundle, theme]);
  const loadedPlanHash = parsedPlan?.planHashValue ? Number(parsedPlan.planHashValue) : undefined;

  if (!bundle || !palette || !hasSqlDiagnostics(bundle)) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-center p-8 bg-slate-50 dark:bg-slate-950">
        <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">No statement diagnostics for this plan</h3>
        <p className="max-w-md text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Attach a metadata bundle gathered for the plan's SQL_ID.
        </p>
      </div>
    );
  }

  const gatheredMs = Date.parse(bundle.captured_at);
  const gatheredAt = Number.isNaN(gatheredMs) ? bundle.captured_at : formatUtc(gatheredMs);
  const sections: { id: Section; label: string; count?: number; available: boolean }[] = [
    { id: 'summary', label: 'Summary', available: true },
    { id: 'history', label: 'Performance history', available: Boolean(bundle.sql_history) },
    { id: 'cursors', label: 'Child cursors', count: bundle.cursors?.version_count, available: Boolean(bundle.cursors) },
  ];
  // A section the bundle does not hold (a share link to "history" opened on a bundle without it).
  const active = sections.find((s) => s.id === section && s.available)?.id ?? 'summary';

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900">
      <div className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-4 flex-wrap">
        <div role="tablist" aria-label="Diagnostics sections" className="flex items-center gap-1">
          {sections
            .filter((s) => s.available)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active === s.id}
                onClick={() => setSection(s.id)}
                className={`h-7 px-2.5 text-[11px] font-medium rounded inline-flex items-center gap-1.5 transition-colors ${FOCUS_RING} ${
                  active === s.id
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {s.label}
                {s.count !== undefined && (
                  <span className="px-1 py-px rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                    {s.count}
                  </span>
                )}
              </button>
            ))}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 min-w-0 overflow-hidden ml-auto">
          {bundle.plan_ref.sql_id && (
            <span className="font-mono font-medium text-slate-800 dark:text-slate-200 shrink-0">{bundle.plan_ref.sql_id}</span>
          )}
          <span className="font-mono truncate">
            {bundle.source.db_name} · {bundle.source.oracle_version} · {bundle.source.container_name}
          </span>
          <span className="shrink-0 hidden sm:inline">
            Gathered {gatheredAt}
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 dark:bg-slate-950" role="tabpanel">
        {active === 'history' && <SqlHistoryPane bundle={bundle} />}
        {active === 'cursors' && <SqlCursorsPane bundle={bundle} />}
        {active === 'summary' && (
          <div className="p-4 space-y-3 max-w-6xl">
            <FindingChips findings={findings} onOpen={(f) => setSection(f.section)} />

            {bundle.sql_history && (
              <Panel
                title="AWR history"
                meta={
                  history.snapshots.length > 0
                    ? `Elapsed time per execution · ${history.snapshots.length} snapshots · ${formatNumberShort(history.totals.executions) ?? '0'} executions`
                    : 'No rows for this statement'
                }
                action={<LinkButton onClick={() => setSection('history')}>Details</LinkButton>}
              >
                {history.snapshots.length > 0 && (
                  <div className="grid gap-x-10 gap-y-4 lg:grid-cols-2">
                    <PlanBars summary={history} palette={palette} loadedPlanHash={loadedPlanHash} />
                    <PlanTimeline summary={history} color={palette.color} theme={theme} />
                  </div>
                )}
              </Panel>
            )}

            {bundle.cursors && (
              <Panel
                title="Shared pool"
                meta={
                  cursors.children.length > 0
                    ? `${bundle.cursors.version_count} child cursors · ${cursors.planHashes.length} ${cursors.planHashes.length === 1 ? 'plan' : 'plans'}${cursors.multiInstance ? ` · ${cursors.instances.length} instances` : ''}`
                    : 'No child cursor when gathered'
                }
                action={<LinkButton onClick={() => setSection('cursors')}>Details</LinkButton>}
              >
                {cursors.children.length > 0 && (
                  <div className="grid gap-x-10 gap-y-4 lg:grid-cols-2">
                    <SharedPoolMap summary={cursors} palette={palette} loadedPlanHash={loadedPlanHash} />
                    <MismatchBars summary={cursors} />
                  </div>
                )}
              </Panel>
            )}

            {(!bundle.sql_history || !bundle.cursors) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Not in this bundle:{' '}
                {!bundle.sql_history && (
                  <span title="Needs the Diagnostics Pack (control_management_pack_access) and read access to DBA_HIST_SQLSTAT">
                    AWR history
                  </span>
                )}
                {!bundle.cursors && (
                  <span title="V$SQL was not readable for the gathering user">child cursors</span>
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
