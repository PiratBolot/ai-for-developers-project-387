# Scheduled Lighthouse audit (#26, #27)

Part of [#25](https://github.com/PiratBolot/ai-for-developers-project-387/issues/25).
Collection (#26) uses no model key or issue token. OpenCode analyzes validated reports;
publication (#27) also journals failed collection without calling OpenCode.

## Execution

`.github/workflows/opencode-audit.yml` has both triggers: Mondays at **03:17 UTC / 06:17 Moscow**
(`17 3 * * 1`) and `workflow_dispatch` with `live` (default) or `fixture`.
Schedule always forces `live`, also at the collector CLI boundary. A single fixed concurrency
group queues both modes without cancelling a running audit. The job has a 20-minute limit;
mise setup and CLI installation are each limited to 2 minutes, and collection to 10.
Preparation is bounded to 30 seconds, the agent to 170 seconds, publication to 50 seconds,
and verification to 25 seconds (each with up to 5 seconds kill grace). This leaves
approximately a minute for checkout, other short steps and upload. Hard runner termination
still cannot guarantee artifact upload.

Configure repository variable `APP_URL` to the deployed application origin, initially
`https://ai-for-developers-project-387-p4od.onrender.com`. Live requires an HTTP(S) origin:
no credentials, non-root path, query or fragment. It waits at most 5 minutes for GET
`/api/calendar/actuator/health` to return HTTP success and JSON `status: UP`, with each
request bounded to 15 seconds and retries 10 seconds apart. Then it checks GET `/`.
Lighthouse has a 4-minute process limit and 45-second load limit. No booking, data seeding,
E2E, clicking or form submission runs. The application itself loads its ordinary read-only
homepage resources/API requests. A final URL different from the configured homepage is
treated as no data (including redirects to another origin or login).

Lighthouse is pinned in `mise.toml` (currently 13.0.1). Profile: desktop preset, simulated
throttling and default viewport/user agent/cache reset for that version; performance,
accessibility, best-practices and SEO categories. Chrome is the GitHub Ubuntu runner's
installed `google-chrome`; its version is captured in `browser-version.txt`, and the raw
Lighthouse report records environment/config settings. Chrome/runner and live content
can change, so results are not bit-for-bit reproducible; this is not a performance gate.

Raw reports, logs and agent output live in ignored `.audit-results/` inside the
checkout so the existing agent external-directory restriction need not be relaxed.
The artifact `lighthouse-audit-<run_id>-<run_attempt>` is retained **30 days** and uploaded
with `always()`, including partial `.report.json`/`.report.html` and logs after failures.
There is a setup diagnostic before tool installation. No working report is committed.
Only the fixed synthetic input `scripts/fixtures/lighthouse-educational.json` is tracked.

Local deterministic check: `mise run audit:test` (also included in `mise run check`).
Fixture CLI, in PowerShell:

```powershell
$env:AUDIT_MODE = 'fixture'
node scripts/audit-collector.mjs
```

Live CLI is intended for the Linux Actions runner with Lighthouse on PATH and Chrome
installed; use `APP_URL` and `AUDIT_MODE=live`. No deployed audit or GitHub workflow run
is claimed by these local tests. Publishing to main, setting repository variables and
running the workflow from main remain separate owner-approved steps (#28).

## Collector report contract (schemaVersion: 1)

Read `metadata.json` **first**. It contains `mode` (`live`/`fixture`), `educational`,
UTC `startedAt`/`finishedAt`, `runUrl`, source `sha`, `requestedUrl`, `finalUrl`,
`lighthouseVersion`, `profile`, `selectedAuditIds` and `status`:

- `no-data`: collection failed or evidence incomplete. `error` explains why; CLI exits 1.
  Never infer absence of problems or that a defect is fixed. Ignore any partial findings.
- `valid-no-findings`: validated source, no failures among selected audits. CLI exits 0.
  This does **not** mean the whole application is defect-free.
- `valid-findings`: validated source and at least one selected failure. CLI exits 0.

Valid results also include `reportFetchTime` and `runWarnings` from Lighthouse. A setup
failure can leave only `setup.txt` and no metadata: likewise no data, never a valid audit.

Live source files: `lighthouse.json` and `lighthouse.html`. Fixture source: `fixture.json`,
a synthetic Lighthouse-shaped input explicitly labelled EDUCATIONAL, with address
`https://educational.invalid/` and a fixed failing `document-title`. It makes **no claim**
about the deployed calendar; APP_URL is deliberately irrelevant to this mode.

`findings.json` is an array of failing audit objects (original Lighthouse fields including
title, description, score and any details/items), each augmented with `auditId`.
Selection is deliberately narrow: **score === 0**, `scoreDisplayMode: binary`, among:

- `document-title`
- `html-has-lang`
- `meta-description`
- `image-alt`
- `button-name`
- `link-name`
- `color-contrast`

Score 1 and explicit `notApplicable`/null are valid non-findings. Missing selected audits,
missing scores, audit errors, unsupported score modes, runtimeError, unexpected tool
version, missing/malformed JSON or HTML, failed homepage/health or a nonzero tool exit
are no data. Low category/performance scores alone must **not** create an issue.

## Analysis and publication

The workflow shares the checksum-verified OpenCode CLI installer with triage and runs
the same model.
The full trusted instruction is `.github/prompts/audit.md`, passed on stdin to
`opencode run`, separately from untrusted report/issue data. The audit agent cannot ask
questions, run shell commands, or write outside its single JSON output. The job needs
`contents: read` and `issues: write`. `ROUTER_CHEAP_API_KEY` is passed to OpenCode, and
`GH_TOKEN=GITHUB_TOKEN` is passed to the workflow's `gh` commands. The OpenCode process
does not receive `GH_TOKEN`. Issues created with this token do not trigger issue triage.

The wording «агент через gh» in #25 is implemented through the workflow publisher:
OpenCode supplies the decision and evidence, and only the publisher calls `gh` after
validation. A literal tool call would require a separate credential-holding broker
to keep the token out of the OpenCode process and limit each request to this audit's
validated writes. The workflow keeps the current token boundary and independently
verifies publication; a literal agent call remains an owner decision.

OpenCode reads the validated status and relevant evidence, then authors `analysis.json`
with the summary, finding titles, concrete evidence and proposed actions. The workflow
validates that output, renders `analysis.md`, and publishes findings and the journal
through `gh issue create` and `gh issue comment`. It reuses closed issues without reopening
them. OpenCode can nominate a markerless live task. The publisher requires a normalized
homepage URL or an explicit homepage reference, together with the exact audit ID or a
specific matching symptom. A different URL on the same application host rules out
adoption. An uncorroborated nomination is recorded in `analysis.md` and does not block the
new finding. The publisher uses `gh api` for the body-only edit that appends a marker to
an adopted issue, with a structured URL response. Fixture
titles start `[EDUCATIONAL]` and explicitly disclose that the evidence is synthetic.
Evidence, page, proposed action, source filename, artifact name and run link are stored
in issue text, where they remain accessible after the artifact expires.

`scripts/audit-agent.mjs prepare` reads the collector output and GitHub history:

- Reads metadata first; ignores partial findings for `no-data`. Missing/malformed input,
  unreadable JSON source, invalid contract or mode mismatch becomes explicit no-data.
  The collector owns full Lighthouse validation; the guard trusts its validated contract.
- Reads issues via `gh api --paginate --slurp` with `state=all`, excludes PRs and loads
  **all** journal comment pages. There is no title search limit or search-index dependency.
  A GitHub/JSON read failure aborts publication, never means an empty history.
- Uses audit-level identities (one issue per audit, not unstable DOM element):
  `<!-- lighthouse-finding:v1:<mode>:<SHA256(JSON-encoded normalized page URL)>:<audit ID> -->`.
  Mode is `live` or `fixture`. Markers must occupy their own line in the issue body.
  Titles, scores, run IDs and timestamps cannot change an identity. Multiple matching
  issues or duplicate journal results require manual reconciliation; the guard never
  guesses which one to use or deletes existing entries.
- There is **one** automatically bootstrapped journal across both modes, identified by
  `<!-- lighthouse-journal:v1 -->`. Its first result goes in the body; later changed
  results go in comments. A closed journal still counts as the journal.
- Results use `<!-- lighthouse-result:v1:<fingerprint> -->`. The fingerprint covers mode,
  normalized page, collector status, error for no-data, and audit-ID-sorted findings with
  canonicalized `details` proof and Lighthouse's `explanation` when present. Object key
  order and the order of top-level Lighthouse item rows are irrelevant. Generic audit
  titles/descriptions, model wording, run timestamps, source SHA, run URL and artifact name
  are excluded.
  A meaningful proof/status/error change gets a new entry; an identical result anywhere
  in the journal is reused, even after an intervening result. Known tasks receive no
  routine comments; changed proof is summarized in the journal instead.

`scripts/audit-agent.mjs publish` refreshes the plan immediately before publication.
If an issue write fails or times out it stops; the next workflow attempt refreshes
history before writing, so a task created before a journal failure is reused, including
if it has since been closed. Both triggers share the workflow concurrency group.

`scripts/audit-agent.mjs verify` reads GitHub again, requires nonempty local `analysis.md`,
all expected finding markers and the durable journal result marker, writes `publication.json`
and links the existing result in the Actions summary. A missing publication is an error,
even when the OpenCode CLI returns success. Verification exits 2 for no-data
**even when its diagnostic journal entry was successfully published**. No-data never
removes findings or confirms a fix. The publisher writes deterministic no-data diagnostics
without an OpenCode install, provider key, or `analysis.json`. A GitHub outage can prevent a journal entry; local
reasoning, `analysis-error.txt`, `analysis-step-error.txt` and available source data remain
in the artifact instead. A model failure is analysis/publication failure, not no-findings.

Other artifact files: `agent-plan.json` (pre-analysis plan), `verified-plan.json`
(post-publication history), and `agent.log` (available streamed CLI output). The artifact
is limited to `.audit-results/`; no working report or publication output is committed.

## Checks and #28 handoff

`mise run audit:test` runs collector and publication tests using only
Node built-ins and temporary directories. Tests cover stable IDs despite title/time/URL
format changes, mode separation, closed duplicates, all history/comment pages, unchanged
journal reuse, meaningful proof changes, missing/damaged evidence, empty-valid vs no-data,
no-data without model output, human-written nominations and mismatched pages or audit IDs,
GitHub failures, incomplete publication and two fixture publications with only one write
per finding and journal. `mise run workflows:lint` checks the Actions configuration; shellcheck coverage
depends on shellcheck being installed. These checks do not test model decisions or actually
publish issues. Model/API/runner behavior remains an explicit acceptance limitation.

For #28, after separately authorized publication to main and repository configuration:
run fixture twice, compare finding/journal issue and comment counts and follow the reused
summary URL; run live and inspect JSON/HTML, analysis, durable proof and token behavior;
exercise valid-no-findings and no-data without claiming either happened during local tests.
Record real run/issue links in README and collect the owner's personal conclusions.
No live dispatch, repository setting changes, push, PR, main merge or ticket closure is
part of the local #27 implementation.
