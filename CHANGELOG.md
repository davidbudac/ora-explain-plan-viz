# Changelog

Notable changes per release. Each [GitHub release](https://github.com/davidbudac/ora-explain-plan-viz/releases) also attaches the whole app as one self-contained `oraplanviz-vX.Y.Z.html`.

## 1.6.1 — 2026-12-17

- Docker: `APP_BASE_PATH` now works in the container (the app is served at the sub-path and `/` redirects there). The compose file gains `AGENT_PORT` and `APP_SOURCE`; the image gains a health check, gzip and cache headers, and runs nginx 1.30 ([#154](https://github.com/davidbudac/ora-explain-plan-viz/pull/154)).
- Dependencies: DOMPurify 3.5.1 (security fixes; the app does not use the affected `SAFE_FOR_TEMPLATES` option), marked 18.4.1, TanStack Virtual 3.14.33, and cross-spawn 7.1.2 for development tooling ([#144](https://github.com/davidbudac/ora-explain-plan-viz/pull/144), [#147](https://github.com/davidbudac/ora-explain-plan-viz/pull/147)).

## 1.6.0 — 2026-12-14

- **Diagnostics tab**: SQL_ID bundle v4 adds AWR history and child cursors, from every RAC instance via GV$; DB Connect plans get it from connector 0.2.1 ([#148](https://github.com/davidbudac/ora-explain-plan-viz/pull/148), [#149](https://github.com/davidbudac/ora-explain-plan-viz/pull/149), [#150](https://github.com/davidbudac/ora-explain-plan-viz/pull/150), [#151](https://github.com/davidbudac/ora-explain-plan-viz/pull/151)).
- **Cinema view** (Experimental): the execution as a short film. `?view=<sub-view>` deep-links Experimental sub-views; Cinema opens first.
- Flame graph removed from Experimental ([#152](https://github.com/davidbudac/ora-explain-plan-viz/pull/152)).
- Single-file build loads nothing from the network (system fonts, no Google Fonts); share links made from a page off the web point at the public app.
- SQL Monitor fidelity: statement duration kept apart from summed elapsed time, SQL Text and temp estimates read from text and XML reports, last-run spill no longer taken from MAX_TEMPSEG_SIZE; Replay follows ASH activity ([#137](https://github.com/davidbudac/ora-explain-plan-viz/pull/137), [#138](https://github.com/davidbudac/ora-explain-plan-viz/pull/138), [#140](https://github.com/davidbudac/ora-explain-plan-viz/pull/140)).
- Parser fixes: ADVANCED sections across SQL*Plus page headings, V$SQL_PLAN JSON/CSV ordered by POSITION, estimate-only imports leave elapsed time undefined ([#140](https://github.com/davidbudac/ora-explain-plan-viz/pull/140), [#142](https://github.com/davidbudac/ora-explain-plan-viz/pull/142)).
- Compare keeps self-join sides and temp estimate vs. spill apart; Starts/rows/bytes deltas neutral ([#141](https://github.com/davidbudac/ora-explain-plan-viz/pull/141)).
- xbi.sql imports use the shared estimate-total rules and cumulative I/O ([#139](https://github.com/davidbudac/ora-explain-plan-viz/pull/139)).
- Sharing keeps the saved workspace, ASH samples and outline; metadata bundles pair by plan hash and resolve objects by owner; baseline script scoped to its statement ([#136](https://github.com/davidbudac/ora-explain-plan-viz/pull/136), [#140](https://github.com/davidbudac/ora-explain-plan-viz/pull/140), [#142](https://github.com/davidbudac/ora-explain-plan-viz/pull/142)).
- Dependencies: minor/patch group, nginx 1.29 ([#134](https://github.com/davidbudac/ora-explain-plan-viz/pull/134), [#131](https://github.com/davidbudac/ora-explain-plan-viz/pull/131)).

## 1.5.0 — 2026-11-26

- **Plan Replay** animates execution in the tree using row-source timing when available ([#133](https://github.com/davidbudac/ora-explain-plan-viz/pull/133)).
- More accurate advisor findings for repeated full scans and adaptive plans. SQL Monitor active windows no longer count as measured self time or drive hotspot selection ([#129](https://github.com/davidbudac/ora-explain-plan-viz/pull/129)).
- Improved plan parsing, including pasted plans with Windows line endings, prefixed plan tables, and SQL text with blank lines or leading numbers ([#129](https://github.com/davidbudac/ora-explain-plan-viz/pull/129)).
- AI API keys are stored only in session storage. Page-view analytics are limited to the hosted GitHub Pages build ([#129](https://github.com/davidbudac/ora-explain-plan-viz/pull/129)).

## 1.4.0 — 2026-11-08

- **Client report is a facts-only handover** ([#121](https://github.com/davidbudac/ora-explain-plan-viz/pull/121)): no client / prepared-by fields (and they are no longer remembered), no executive summary or stat cards, advisor findings without recommendation text; optimizer-note tags moved into Execution Details.
- Dependencies: React 19.3, @xyflow/react 12.12, Tailwind 4.3, marked 18.1, highlight.js 11.12, Anthropic SDK 0.137 and more ([#119](https://github.com/davidbudac/ora-explain-plan-viz/pull/119), [#120](https://github.com/davidbudac/ora-explain-plan-viz/pull/120)); GitHub Actions to current majors ([#113](https://github.com/davidbudac/ora-explain-plan-viz/pull/113)).
- Lint clean under eslint-plugin-react-hooks 7.1 (refs no longer written during render) ([#119](https://github.com/davidbudac/ora-explain-plan-viz/pull/119)).
- Dev-only security fix: `minimatch` ≥ 11.0.1 under typescript-eslint ([#122](https://github.com/davidbudac/ora-explain-plan-viz/pull/122)). Dependabot no longer proposes major-version upgrades.
- README leads with the single self-contained HTML file ([#123](https://github.com/davidbudac/ora-explain-plan-viz/pull/123)).

## 1.3.1 — 2026-11-08

- MIT `LICENSE` file; `CONTRIBUTING.md`, `SECURITY.md`, issue and PR templates, Dependabot.
- Security: `dompurify` 3.4.17 (DOM XSS advisories) and `zod` 4.6.7.
- Docker: one `docker-compose.yml` (the extra `compose.yaml` hid the `agent` profile); `PORT` and `APP_BASE_PATH` are configurable.
- Promo-video tooling moved out of the repository.

## 1.3.0 — 2026-11-08

- Hints lens on the SQL tab is a stay-put toggle ([#104](https://github.com/davidbudac/ora-explain-plan-viz/pull/104)).
- Removed the hosted AI provider; the Anthropic, OpenAI-compatible and local-connector providers remain ([#105](https://github.com/davidbudac/ora-explain-plan-viz/pull/105)).
- Repository slimmed for public release: history rewritten without large media and internal docs; `packages/ora-plan-core/dist` is built, not committed.

## 1.2.0 — 2026-11-06

- Open a schema object in the Metadata view straight from the node details panel ([#103](https://github.com/davidbudac/ora-explain-plan-viz/pull/103)).

## 1.1.1 — 2026-10-27

- Metadata gather script prints valid JSON; import keeps only the JSON ([#102](https://github.com/davidbudac/ora-explain-plan-viz/pull/102)).

## 1.1.0 — 2026-10-26

First GitHub release, and the first with the single-file `oraplanviz-v1.1.0.html` build. It collects everything merged up to then; see the [release notes](https://github.com/davidbudac/ora-explain-plan-viz/releases/tag/v1.1.0) for the full PR list.
