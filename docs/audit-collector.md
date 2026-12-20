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
Input validation is bounded to 30 seconds, the agent including GitHub operations to 170 seconds,
the no-data fallback to 50 seconds, and verification to 25 seconds (each with up to 5 seconds kill grace). This leaves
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
checkout, the only directory the agent can read.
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
installed; use `APP_URL` and `AUDIT_MODE=live`. See the
[README run links](../README.md#регулярный-lighthouse-аудит) for the separately approved
GitHub Actions runs from `main` (#28).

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
the same model (`routercheap/gpt-6.1-sol`).
The full trusted instruction is `.github/prompts/audit.md`, passed on stdin to
`opencode run`, separately from untrusted report/issue data. The audit agent's permissions
allow reads under `.audit-results/` and two tools, `audit_gh_search` and `audit_gh_publish`.
Shell, file edits, arbitrary network requests, and interactive `question` are denied.
The job needs `contents: read` and `issues: write`. The agent step receives
`ROUTER_CHEAP_API_KEY` and `GH_TOKEN=${{ github.token }}` (Actions' `GITHUB_TOKEN`).
The token authenticates the local GitHub tools without a model-visible token argument;
only the agent step needs the model key, and `gh` subprocesses do not inherit it. Issues
created with this token do not trigger issue triage.

`scripts/audit-mcp.mjs` connects OpenCode's two tool calls to fixed `gh` commands using
argument arrays, with the repository taken from the workflow. The model cannot supply
a command, repository, arbitrary issue body, marker, or filesystem path. It calls
`audit_gh_search` (`gh api` to load issue history) and then `audit_gh_publish` with a
summary and one structured analysis per selected audit. The tool refreshes history,
validates the analysis, preserves `analysis.json` and `analysis.md`, then invokes
`gh issue create` for new findings and the first journal entry, or `gh issue comment`
for changed journal results. A valid empty audit also needs this tool call to record its
outcome. Closed issues are reused without reopening them. For unmatched live findings,
search offers markerless homepage issues without requiring a symptom keyword match.
OpenCode can nominate one when the issue describes the same defect. Publication rereads
history and requires a normalized homepage URL or an explicit homepage reference,
together with the exact audit ID or a specific matching symptom. An explicitly different
page on the application host, a relative subpage, or wording that denies the symptom
can rule out adoption. An uncorroborated nomination is recorded in `analysis.md` and does
not block the new finding. A corroborated nomination gets one audit marker comment from
the Actions bot; the existing issue body remains intact. Fixture
titles start `[EDUCATIONAL]` and explicitly disclose that the evidence is synthetic.
Evidence, page, proposed action, source filename, artifact name and run link are stored
in issue text, where they remain accessible after the artifact expires.

`scripts/audit-agent.mjs prepare` validates the collector files without the model or GitHub.
The same report and identity rules apply in both agent tools and in verification:

- Reads metadata first; ignores partial findings for `no-data`. Missing/malformed input,
  unreadable JSON source, invalid contract or mode mismatch becomes explicit no-data.
  The collector owns full Lighthouse validation; the guard trusts its validated contract.
- Reads issues via `gh api --paginate --slurp` with `state=all`, excludes PRs and loads
  **all** journal comment pages. When live findings need checking, it also reads the
  repository issue-comment pages to find adoption markers even if a task has since been
  renamed or closed. There is no title search limit or search-index dependency. A
  GitHub/JSON read failure aborts publication, never means an empty history.
- Uses audit-level identities (one issue per audit, not unstable DOM element):
  `<!-- lighthouse-finding:v1:<mode>:<SHA256(JSON-encoded normalized page URL)>:<audit ID> -->`.
  Mode is `live` or `fixture`. Existing standalone body markers still count. Adoption
  comments must start with the exact marker and come from the GitHub Actions bot and app;
  pasting the marker in a human comment does not count.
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

The tool accepts one publication attempt per session after a successful search. If a write
fails or times out, the next workflow attempt refreshes history before writing, so a task
created before a journal failure is reused, including if it has since been closed. Both
triggers share the workflow concurrency group.

`scripts/audit-agent.mjs verify` reads GitHub again, requires nonempty local `analysis.md`,
all expected finding markers and the durable journal result marker, writes `publication.json`
and links the existing result in the Actions summary. A missing publication is an error,
even when the OpenCode CLI returns success. Verification exits 2 for no-data
**even when its diagnostic journal entry was successfully published**. No-data never
removes findings or confirms a fix. If validation returns `no-data`, there is no evidence
for OpenCode to analyze. In this exceptional path, the workflow skips CLI setup and model
analysis. A deterministic fallback uses `GITHUB_TOKEN` to record or reuse only the
diagnostic journal entry and writes `analysis.md` from the validation error. It does not
create finding issues and needs no provider key or `analysis.json`. When collection
succeeded but the model is unavailable, the job fails analysis and preserves the evidence.
A GitHub outage can prevent a journal entry; available source data, analysis, and local
failure diagnostics are still uploaded.

Other artifact files: `agent-plan.json` (search result), `verified-plan.json`
(post-publication history), and `agent.log` (CLI output filtered for the agent step's
credential values). Debug logs, credential configuration and raw `gh` error output
are not uploaded. The artifact is limited to `.audit-results/`.

## Checks and #28 evidence

`mise run audit:test` runs collector and publication tests using only
Node built-ins and temporary directories. Tests cover stable IDs despite title/time/URL
format changes, mode separation, closed duplicates, all history/comment pages, unchanged
journal reuse, meaningful proof changes, missing/damaged evidence, empty-valid vs no-data,
no-data without model output, human-written nominations and mismatched pages or audit IDs,
GitHub failures and partial publication. A simulated model invokes the two scoped tools
with mocked `gh`, checking that repeated fixture runs make only one finding and journal
write. Set `AUDIT_OPENCODE_TEST_CLI` to an absolute path to OpenCode 2.6.4 when running
`mise run audit:test` to also exercise actual CLI tool dispatch with a local mock provider
and mocked GitHub history. `mise run workflows:lint` checks the Actions configuration;
shellcheck coverage depends on shellcheck being installed.

The workflow was enabled and exercised from `main` (`d50910c`) for #28: the approved live
run created a real finding and journal, the first fixture run created the educational issue,
and the repeat reused the same issue and journal result without another comment. The
[README](../README.md#регулярный-lighthouse-аудит) records the run, artifact and issue
links and the owner's conclusions. `valid-no-findings`, `no-data`, and the markerless
adoption changes described here are covered by local tests; those three runs did not
exercise these paths.
