# Oracle Execution Plan Visualizer

**See your execution plans. Don't read them.**

Paste DBMS_XPLAN or SQL Monitor output and get the picture: where the time and the rows went, where the optimizer guessed wrong, and what you can do about it.

### [**→ Open the app**](https://davidbudac.github.io/ora-explain-plan-viz/) &nbsp;·&nbsp; [Take the two-minute tour](https://davidbudac.github.io/ora-explain-plan-viz/?example=22&tour=1)

[![A plan as a tree. The full scan of ORDERS is selected: the optimizer expected 32 rows and got 20,000.](site/assets/hero.png)](https://davidbudac.github.io/ora-explain-plan-viz/?example=22&node=4)

It runs in your browser and your plans never leave it. Use the [hosted copy](https://davidbudac.github.io/ora-explain-plan-viz/) (installable, works offline once visited), or download `oraplanviz-vX.Y.Z.html` from the [latest release](https://github.com/davidbudac/ora-explain-plan-viz/releases): one file that opens from disk and loads nothing from the network.

It reads DBMS_XPLAN output (including `ALLSTATS` and `ADVANCED`), SQL Monitor reports (text, XML or the ACTIVE HTML page), V$SQL_PLAN as JSON or CSV, and Tanel Poder's xbi.sql output.

[What it answers](#what-do-you-want-to-know) · [Get your plan in](#get-your-plan-in) · [Run it yourself](#run-it-yourself) · [Documentation](https://davidbudac.github.io/ora-explain-plan-viz/welcome/docs.html) · [SQL scripts](scripts/README.md)

## What do you want to know?

People come to a plan with a question. These are the ones the app is built around, and each opens on a real plan from Oracle 19c.

| Find the problem | Understand why | Do something about it |
|---|---|---|
| [Where did the time go?](#where-did-the-time-go) | [What did the optimizer know?](#what-did-the-optimizer-know) | [How do I pin or patch it?](#how-do-i-pin-or-patch-it) |
| [Where did the optimizer guess wrong?](#where-did-the-optimizer-guess-wrong) | [Why did it pick this plan?](#why-did-it-pick-this-plan) | [How do I show it to someone?](#how-do-i-show-it-to-someone) |
| [How did it actually run?](#how-did-it-actually-run) | [What changed between two plans?](#what-changed-between-two-plans) | [Can my coding agent help?](#can-my-coding-agent-help) |
| [Which step moves the most data?](#which-step-moves-the-most-data) | [Why was it fast yesterday?](#why-was-it-fast-yesterday) | |

### Where did the time go?

The operation that did the most work gets a red ring. Time is counted per operation, without its children, so the top of the plan is not blamed for what happens below it. Beside the tree, the advisor lists what it found, worst first: its 18 rules look for misestimates, spills to disk, Cartesian joins, implicit conversions, missed partition pruning, skewed parallel servers and more. Click a finding to jump to its operation.

![Findings and hotspots](site/assets/hotspots.gif)

[Open a sort that spilled to disk](https://davidbudac.github.io/ora-explain-plan-viz/?example=23)

### Where did the optimizer guess wrong?

Every operation puts the estimate next to what came back. A slider hides everything except the bad guesses, so a plan of 200 lines becomes a plan of five.

The comparison is done the way Oracle counts. E-Rows is for one start and A-Rows is for all of them, so an index scan with E-Rows 4 and A-Rows 80,000 is fine if it started 20,000 times. The app multiplies before it compares, and leaves that line alone.

[Open a plan that expected 32 rows and got 20,000](https://davidbudac.github.io/ora-explain-plan-viz/?example=22&node=4)

### How did it actually run?

Cinema plays the execution as a short film. Rows rise through the plan between two thin banks, which are the estimate. A flow that breaks out of its banks turns red. Captions explain each operation as it starts to work.

[![Cinema: the rows from the ORDERS scan burst out of their estimate and turn red](site/assets/cinema.gif)](https://davidbudac.github.io/ora-explain-plan-viz/?example=22&view=cinema)

The timing is real when the plan has it: SQL Monitor reports give each operation's active window, and the film says so. Plans with estimates only still play, labelled as simulated. SQL Monitor reports also get a [timeline](https://davidbudac.github.io/ora-explain-plan-viz/?example=23&view=timeline) of when each operation was active, coloured by wait class.

### Which step moves the most data?

In the Sankey view, the width of a band is the number of rows that pass through it. Switch it to cost or time and the same plan can look quite different.

[![Sankey of a star query: a million rows leave SALES and 25 reach the client](site/assets/sankey.png)](https://davidbudac.github.io/ora-explain-plan-viz/?example=21&view=sankey)

### What did the optimizer know?

So why did it expect 32 rows? The query filters on ship country, currency and language, and each of those columns has 25 values:

> 500,000 orders ÷ 25 ÷ 25 ÷ 25 = **32**

But in this table the country decides the other two, so dividing once was enough: 500,000 ÷ 25 is the 20,000 that came. Without column-group statistics, the optimizer could not know.

A plan shows none of that. A metadata bundle does: table, column and index statistics, partitioning, constraints, and any baselines, SQL profiles, patches or directives on the statement. With one attached:

- operations are marked for stale or missing statistics, and for misestimates on columns without a histogram
- the details panel shows the object and column statistics next to the predicates
- the Metadata tab browses the tables, indexes and columns, and pops out into its own window
- the advisor rules that need it (unused index, statistics issues, function on an indexed column) switch on

Get a bundle from [`plan_to_json.sql`](#plan-and-metadata-in-one-paste-plan_to_jsonsql), from the [DB connector](#optional-connect-to-the-database), or from [`scripts/gather_plan_metadata.sql`](scripts/README.md#gather_plan_metadatasql). The app's *Gather script* button fills in the SQL ID for you.

[Open this plan's metadata](https://davidbudac.github.io/ora-explain-plan-viz/?example=22&view=metadata)

### Why did it pick this plan?

The SQL tab marks each hint as used, not used or misspelt, with the reason Oracle gives. Below it, the plan's decisions are sorted into the ones your hints made and the ones the optimizer made by itself. The *Hints* button in the tree pins every hint to the operation it acts on. The reasons come from the hint report that DBMS_XPLAN prints since 19c.

[![A hinted statement: used hints in green, a misspelt one in red, and the list of plan decisions below](site/assets/hints.png)](https://davidbudac.github.io/ora-explain-plan-viz/?example=29&view=sql)

### What changed between two plans?

Load the plan from before and the plan from after. The Compare tab matches operations even when their Ids have moved, and shows the difference in cost, rows, time, starts and memory for each. The trees and the tables also open side by side.

[![Compare before and after plans](site/assets/compare.gif)](https://davidbudac.github.io/ora-explain-plan-viz/?example=31)

### Why was it fast yesterday?

A plan is one execution. A bundle gathered for a SQL ID also records the statement over time, and the **Diagnostics** tab shows it:

- AWR history per plan hash value: which plan ran when, where it changed, and how much slower one plan is than another
- the child cursors in the shared pool (on RAC, of every instance): why each was not shared, the binds it was built with, adaptive cursor sharing ranges

[![Diagnostics for one SQL ID: two plans, one of them 4.5 times slower](site/assets/diagnostics.png)](https://davidbudac.github.io/ora-explain-plan-viz/?example=30)

Run `@plan_to_json.sql <sql_id>` and paste its output, or load the plan and drop the `bundle.json` from `@gather_plan_metadata.sql <sql_id>` onto it. The AWR history needs the Diagnostics Pack; the child cursors don't. [More in the docs](https://davidbudac.github.io/ora-explain-plan-viz/welcome/docs.html#diagnostics).

### How do I pin or patch it?

Pin the good plan with a **SQL Plan Baseline** (DBMS_SPM), or steer the statement with a **SQL Patch** (DBMS_SQLDIAG) whose hints come from the plan's own outline. The app writes the script with the SQL ID and plan hash filled in, and with checks to run before and after. You read it, and you run it. [More in the docs](https://davidbudac.github.io/ora-explain-plan-viz/welcome/docs.html#baseline).

### How do I show it to someone?

Highlight an operation and write a note on it. Then send a link that holds the whole plan and your notes, or export a report for a client: the plan, your notes and the findings in one HTML file, or printed to PDF.

![Highlight an operation, add a note and share the plan as a link](site/assets/annotate.gif)

### Can my coding agent help?

*Agent handoff* builds one Markdown prompt for Claude Code, Codex, ChatGPT or another agent: the plan, the app's findings, your question, how to read Oracle's numbers, and the SQL to fetch whatever is missing. It goes nowhere until you paste it.

The [`oracle-plan-analysis`](skills/oracle-plan-analysis/SKILL.md) skill teaches the agent the workflow. Install it with `npx skills add davidbudac/ora-explain-plan-viz`, or download it from the dialog.

### And while you work

- **Views**: a sortable table, the raw text, SQL Monitor's activity and binds, and an *Experimental* tab with an E-Rows vs A-Rows scatter and a wasted-work waterfall
- **Filters** by operation, predicate, cost, rows, time and size of the misestimate
- **Keyboard**: arrow keys walk the tree, `Cmd+K` (`Ctrl+K`) finds any command, `Z` clears everything but the plan
- **Appearance**: light and dark themes, 5 palettes, 8 node colour schemes, three densities

## Get your plan in

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/ways-in-dark.png">
  <img alt="Four ways from an Oracle database into the app: plan_to_url.sql prints a link, plan_to_json.sql prints plan and metadata for one paste, DBMS_XPLAN or SQL Monitor output can be pasted or dropped, and the optional DB connector loads plans over a local HTTP API." src="docs/diagrams/ways-in.png" width="960">
</picture>

### One click from SQL*Plus: `plan_to_url.sql`

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/plan-to-url-dark.png">
  <img alt="Run @plan_to_url.sql with a sql_id, it prints a link with the compressed plan, click the link and the plan is drawn in your browser." src="docs/diagrams/plan-to-url.png" width="960">
</picture>

[`scripts/plan_to_url.sql`](scripts/plan_to_url.sql) compresses the plan for a `sql_id` inside the database and prints a link that opens the app with the plan loaded. On 19c:

```text
SQL> @plan_to_url.sql 6967f7q140w9t
Building a share URL for sql_id 6967f7q140w9t ...

https://davidbudac.github.io/ora-explain-plan-viz/#gz=H4sIAAAAAAACA81da2_bNhf-nl9BeAWc9H…

sql_id: 6967f7q140w9t   child: 0   source: CURSOR
plan lines: 243
raw bytes: 26850   gzip bytes: 3333   ratio: 8.1x
URL length: 4498 chars
```

```sql
@plan_to_url.sql <sql_id>                         -- cursor cache, child 0, ALLSTATS LAST
@plan_to_url.sql <sql_id> 1                       -- child cursor 1
@plan_to_url.sql <sql_id> "" MONITOR [exec_id]    -- SQL Monitor report (Tuning Pack license)
@plan_to_url.sql <sql_id> "" AWR [plan_hash]      -- from AWR after the cursor aged out (Diagnostics Pack license)
```

`QUIET` prints the URL alone: `sqlplus -s user@db @plan_to_url.sql <sql_id> QUIET | pbcopy`. The script is read-only; other sessions' cursors need read access to `V$SQL_PLAN` (e.g. `SELECT_CATALOG_ROLE`). Self-hosting? Change `base_url` at the top.

The plan rides in the URL fragment (`#gz=…`), which browsers never send to the server, so the web host never sees it. The link does carry the SQL text: share it as you would the plan.

### Plan and metadata in one paste: `plan_to_json.sql`

[`scripts/plan_to_json.sql`](scripts/plan_to_json.sql) takes the same arguments and prints the plan plus the [metadata](#what-did-the-optimizer-know) of the objects it touches as one JSON block. Paste the terminal output into the app, or save it and drop the file. Its `CURSOR` source reads `ADVANCED ALLSTATS LAST`, so outline, peeked binds and hint report come along. `NOMETA` skips the metadata.

### Paste or drop

Paste any supported format into the input box and press `Cmd+Enter` (`Ctrl+Enter`), drop a file anywhere on the window, or press `Cmd+O` (`Ctrl+O`). [docs/input-formats.md](docs/input-formats.md) has the query for each format.

![Paste a plan and explore the tree](site/assets/explore.gif)

### Optional: connect to the database

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/db-connector-dark.png">
  <img alt="Inside your machine, the Plan Visualizer calls the oraplanviz-agent connector on 127.0.0.1:8521 over HTTP with a bearer token; the connector reaches the Oracle database over Oracle Net with python-oracledb in thin mode." src="docs/diagrams/db-connector.png" width="960">
</picture>

[`oraplanviz-db-connector`](https://github.com/davidbudac/oraplanviz-db-connector) is a small Python program on your machine that lets the app list recent statements and load plans straight from the database. It uses python-oracledb in thin mode (no Oracle Client), listens on `127.0.0.1` only, requires a bearer token and keeps credentials in memory. The DB Connect panel is not in the hosted copy or the release file, so build the app with it:

1. `VITE_ENABLE_DB_AGENT=1 npm run dev`, or `docker compose --profile agent up --build` (served on port 8081).
2. `pipx install git+https://github.com/davidbudac/oraplanviz-db-connector.git` (Python 3.9+).
3. Run `oraplanviz-agent` (add `--allow-origin http://localhost:8081` for the Docker build) and copy the token it prints.
4. Open **DB Connect** in the app, paste the token, connect, and pick a statement. Leave **Attach DB metadata** checked to load the schema metadata as well.

Details: the connector's [Quick start](https://github.com/davidbudac/oraplanviz-db-connector#quick-start) and the [site docs](https://davidbudac.github.io/ora-explain-plan-viz/welcome/docs.html#db-connector).

## Run it yourself

```bash
git clone https://github.com/davidbudac/ora-explain-plan-viz.git
cd ora-explain-plan-viz && npm install && npm run dev      # http://localhost:5173
```

`docker compose up --build` serves this checkout on port 8080 (`PORT` changes it, `APP_BASE_PATH=/sub/path/` serves it under a sub-path, `APP_SOURCE=https://github.com/davidbudac/ora-explain-plan-viz.git#v1.6.1` builds a release without cloning). `npm run build:single` writes the single-file build to `dist-single/index.html`.

Parsers, plan types, analysis helpers and the advisor live in [`packages/ora-plan-core`](packages/ora-plan-core/README.md) (unpublished, no React or DOM), so tools such as [modern-tkprof](https://github.com/davidbudac/modern-tkprof) can reuse them.

## License

[MIT](LICENSE)
