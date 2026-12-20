import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { auditIds, isHomepageUrl } from './audit-contract.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
function canonicalEvidence(details) {
  const evidence = canonical(details);
  if (Array.isArray(evidence?.items)) {
    evidence.items = evidence.items.map(item => JSON.stringify(item)).sort();
  }
  return evidence;
}
const journalMarker = '<!-- lighthouse-journal:v1 -->';
const findingMarkerLine = /^<!-- lighthouse-finding:v1:live:[a-f0-9]{64}:[a-z-]+ -->$/;
const githubActionsBotId = 41898282;
const contains = (body, marker) => (body ?? '').split(/\r?\n/).some(line => line.trim() === marker);
function uniqueIssue(issues, marker, { includeAdoptions = false } = {}) {
  const matches = issues.filter(issue => contains(issue.body, marker) ||
    (includeAdoptions && issue.adoptedMarkers?.includes(marker)));
  if (matches.length > 1) throw new Error(`Multiple issues have marker ${marker}; manual reconciliation required`);
  return matches[0] ?? null;
}

// OpenCode interprets the proof; identity and publication decisions use GitHub history.
export function planAudit({ metadata, findings, issues }) {
  if (metadata.schemaVersion !== 1 || !['live', 'fixture'].includes(metadata.mode) ||
      metadata.educational !== (metadata.mode === 'fixture') ||
      !['no-data', 'valid-findings', 'valid-no-findings'].includes(metadata.status)) throw new Error('Unsupported collector contract');
  let page = null;
  if (metadata.requestedUrl) {
    const url = new URL(metadata.requestedUrl);
    if (!isHomepageUrl(url)) throw new Error('Invalid collector page');
    page = url.href;
  }
  if (metadata.status === 'no-data') findings = [];
  else if (!page || !Array.isArray(findings) ||
      (metadata.status === 'valid-findings') !== (findings.length > 0) ||
      new Set(findings.map(finding => finding.auditId)).size !== findings.length ||
      findings.some(finding => !auditIds.includes(finding.auditId) || finding.score !== 0 || finding.scoreDisplayMode !== 'binary')) {
    throw new Error('Inconsistent collector findings');
  }
  const planned = findings.map(finding => ({
    auditId: finding.auditId,
    marker: `<!-- lighthouse-finding:v1:${metadata.mode}:${hash(page)}:${finding.auditId} -->`,
    evidence: finding.details ?? null,
    explanation: finding.explanation,
    existing: null,
  })).sort((a, b) => a.auditId.localeCompare(b.auditId));
  for (const finding of planned) finding.existing = uniqueIssue(issues, finding.marker, { includeAdoptions: true });
  const journal = uniqueIssue(issues, journalMarker);
  const error = metadata.status === 'no-data' ? metadata.error ?? 'Collection did not produce validated data' : null;
  const fingerprint = hash(canonical({ mode: metadata.mode, page, status: metadata.status, error,
    findings: planned.map(({ auditId, evidence, explanation }) => ({ auditId, evidence: canonicalEvidence(evidence), explanation })) }));
  const resultMarker = `<!-- lighthouse-result:v1:${fingerprint} -->`;
  const previousResults = journal ? [journal, ...(journal.comments ?? [])].filter(entry => contains(entry.body, resultMarker)) : [];
  if (previousResults.length > 1) throw new Error('Duplicate journal result; manual reconciliation required');
  const previousResult = previousResults[0] ?? null;
  return {
    mode: metadata.mode, page, status: metadata.status, error, findings: planned,
    fingerprint, journalMarker, resultMarker, journal, previousResult,
  };
}

// REST, not search: no search-index delay, state/limit truncation or capped search results.
export async function readIssueHistory(repo, gh, { includeAdoptions = false } = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Invalid repository');
  const readPages = async endpoint => {
    const pages = JSON.parse(await gh(['api', '--paginate', '--slurp', endpoint]));
    if (!Array.isArray(pages) || !pages.every(Array.isArray) || pages.flat().some(entry =>
      !entry || typeof entry !== 'object' || !(entry.body === null || typeof entry.body === 'string'))) {
      throw new Error('Unexpected GitHub history response');
    }
    return pages.flat();
  };
  const issues = (await readPages(`repos/${repo}/issues?state=all&per_page=100`)).filter(issue => !issue.pull_request);
  if (issues.some(issue => !Number.isSafeInteger(issue.number) || issue.number < 1)) throw new Error('Unexpected GitHub issue number');
  for (const journal of issues.filter(issue => contains(issue.body, journalMarker))) {
    journal.comments = await readPages(`repos/${repo}/issues/${journal.number}/comments?per_page=100`);
  }
  if (includeAdoptions) {
    const issuesByApiUrl = new Map(issues.map(issue =>
      [`https://api.github.com/repos/${repo.toLowerCase()}/issues/${issue.number}`, issue]));
    for (const comment of await readPages(`repos/${repo}/issues/comments?per_page=100`)) {
      if (comment.user?.id !== githubActionsBotId || comment.user?.type !== 'Bot' ||
          comment.performed_via_github_app?.slug !== 'github-actions') continue;
      const issue = issuesByApiUrl.get(comment.issue_url?.toLowerCase());
      const marker = comment.body?.split(/\r?\n/, 1)[0];
      if (issue && findingMarkerLine.test(marker)) (issue.adoptedMarkers ??= []).push(marker);
    }
  }
  return issues;
}

function publicationUrl(value, repo, { number, comment = false } = {}) {
  const url = typeof value === 'string' && URL.canParse(value) && new URL(value);
  const prefix = `/${repo.toLowerCase()}/issues/`;
  if (!url || url.origin !== 'https://github.com' || url.username || url.password || url.search ||
      !url.pathname.toLowerCase().startsWith(prefix)) {
    throw new Error('GitHub did not return a publication URL for this repository');
  }
  const issue = url.pathname.slice(prefix.length);
  if (!/^[1-9]\d*$/.test(issue) || (number && issue !== String(number)) ||
      (comment ? !/^#issuecomment-[1-9]\d*$/.test(url.hash) : url.hash)) {
    throw new Error('Unexpected GitHub issue or comment URL');
  }
  return url.href;
}

export function verifyPublication(plan, repo) {
  if (plan.findings.some(finding => !finding.existing)) throw new Error('Finding publication incomplete');
  if (!plan.journal || !plan.previousResult) throw new Error('Journal publication incomplete');
  return { status: plan.status,
    resultUrl: publicationUrl(plan.previousResult.html_url, repo, { number: plan.journal.number, comment: plan.previousResult !== plan.journal }),
    findingUrls: plan.findings.map(({ existing }) => publicationUrl(existing.html_url, repo, { number: existing.number })) };
}

async function readCollectorInput(outputDir, mode) {
  try {
    const metadata = JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8'));
    if (metadata.mode !== mode) throw new Error('Collector mode does not match workflow mode');
    const findings = metadata.status === 'no-data' ? [] : JSON.parse(await readFile(join(outputDir, 'findings.json'), 'utf8'));
    planAudit({ metadata, findings, issues: [] });
    if (metadata.status !== 'no-data') {
      const source = JSON.parse(await readFile(join(outputDir, mode === 'fixture' ? 'fixture.json' : 'lighthouse.json'), 'utf8'));
      if (source.runtimeError) throw new Error('Source report contains runtimeError');
    }
    return { metadata, findings };
  } catch (error) {
    const reason = error.code && error.path ? `${basename(error.path)} (${error.code})` : error.message;
    return { metadata: { schemaVersion: 1, mode, educational: mode === 'fixture', status: 'no-data',
      requestedUrl: null, error: `Collector evidence unavailable: ${reason}` }, findings: [] };
  }
}

function checkedText(value, name, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /\x00|<!--\s*lighthouse-/i.test(value)) {
    throw new Error(`Missing or invalid OpenCode ${name}`);
  }
  return value.trim();
}

const homepageMention = /\b(?:home\s?page|main page|root page)\b|главн\p{L}*\s+страниц\p{L}*/iu;
const issueUrls = /(^|[\s(<`"'])(https?:\/\/\S+)/gi;
const missingBefore = /(?:\b(?:missing|empty|absent|no|blank|without|lacks?|does not have)\b(?:\s+(?:a|an|the))?|(?<!\p{L})(?:нет|без|пуст\p{L}*|отсутств\p{L}*))\s+`?$/iu;
const missingAfter = /^`?\s+(?:(?:is|are|was)\s+)?(?:\b(?:missing|empty|absent|blank)\b|пуст\p{L}*|отсутств\p{L}*)/iu;
const deniesDefect = /\b(?:no|not)\s+(?:a\s+)?(?:missing|empty|absent|blank|low|poor|insufficient)\b/i;
const issueSymptoms = {
  'document-title': /<title\s*>|\b(?:document|page|(?:browser )?tab) title\b|заголов\p{L}*\s+(?:вкладк|документ)\p{L}*/giu,
  'html-has-lang': /\b(?:html lang|lang attribute)\b|атрибут\p{L}*\s+`?lang\b/giu,
  'meta-description': /\bmeta description\b|<meta\b[^>]*\bname=["']description["']|метаописани\p{L}*/giu,
  'image-alt': /\b(?:image alt|alt (?:text|attribute))\b|альтернативн\p{L}*\s+текст\p{L}*/giu,
  'button-name': /\b(?:accessible names?|aria-label)\b/giu,
  'link-name': /\b(?:accessible names?|aria-label)\b/giu,
  'color-contrast': /\b(?:low|poor|insufficient) (?:colou?r |text )?contrast\b|недостаточн\p{L}*\s+контраст\p{L}*/giu,
};

function describesSymptom(line, auditId) {
  if (auditId === 'button-name' && !/\bbuttons?\b/i.test(line)) return false;
  if (auditId === 'link-name' && !/\blinks?\b/i.test(line)) return false;
  return line.matchAll(issueSymptoms[auditId]).some(({ 0: symptom, index }) =>
    auditId === 'color-contrast' || missingBefore.test(line.slice(0, index)) ||
    missingAfter.test(line.slice(index + symptom.length)));
}

function candidateDescription(issue, plan) {
  const text = `${issue.title}\n${issue.body}`;
  if (plan.mode !== 'live' || issue.adoptedMarkers?.length || /educational|<!--\s*lighthouse-/i.test(text)) return null;

  // Parse complete URL tokens before comparing canonical hrefs. An explicit
  // subpage on this application contradicts a semantic homepage nomination.
  const hostname = new URL(plan.page).hostname;
  let mentionsPage = false;
  const closingDelimiters = { '(': ')', '<': '>', '`': '`', '"': '"', "'": "'" };
  for (const [, opener, token] of text.matchAll(issueUrls)) {
    const closer = closingDelimiters[opener];
    const url = URL.parse(closer && token.endsWith(closer) ? token.slice(0, -1) : token);
    if (url?.href === plan.page) mentionsPage = true;
    else if (url?.hostname === hostname) return null;
  }
  const description = text.replace(issueUrls, '$1');
  if (/(?:^|[\s(`"'])\/[\w-]/.test(description)) return null;
  return mentionsPage || homepageMention.test(description) ? description : null;
}

function corroboratesNomination(issue, plan, finding) {
  const description = candidateDescription(issue, plan);
  if (!description) return false;
  return description.split(/[;\r\n]/).some(clause => {
    if (deniesDefect.test(clause)) return false;
    const identifiers = clause.match(/[\p{L}\p{M}\p{N}_-]+/gu);
    return identifiers?.includes(finding.auditId) || describesSymptom(clause, finding.auditId);
  });
}

function readAnalysis(analysis, plan, issues) {
  if (!analysis || typeof analysis !== 'object' || Object.keys(analysis).some(key => !['summary', 'findings'].includes(key))) {
    throw new Error('Expected only a summary and selected findings');
  }
  const summary = checkedText(analysis.summary, 'summary', 2_000);
  if (!Array.isArray(analysis.findings) || analysis.findings.length !== plan.findings.length) {
    throw new Error('OpenCode must analyze exactly the selected findings');
  }
  const claimedIssues = new Set();
  const warnings = [];
  if (analysis.findings.some(entry => !entry || typeof entry !== 'object' ||
      Object.keys(entry).some(key => !['auditId', 'title', 'evidence', 'action', 'existingIssueNumber'].includes(key)) ||
      (entry.existingIssueNumber != null && (!Number.isSafeInteger(entry.existingIssueNumber) || entry.existingIssueNumber < 1)))) {
    throw new Error('Invalid OpenCode finding fields');
  }
  const findings = plan.findings.map(finding => {
    const matches = analysis.findings.filter(entry => entry.auditId === finding.auditId);
    if (matches.length !== 1) throw new Error(`Missing or duplicate analysis for ${finding.auditId}`);
    const entry = matches[0];
    const title = checkedText(entry.title, 'title', 120);
    if (/[\r\n]/.test(title)) throw new Error('OpenCode title must be one line');
    const evidence = checkedText(entry.evidence, 'evidence', 2_000);
    const action = checkedText(entry.action, 'action', 2_000);
    let equivalent;
    if (!finding.existing && entry.existingIssueNumber != null) {
      const candidate = issues.find(issue => issue.number === entry.existingIssueNumber);
      // An uncorroborated nomination cannot veto publishing a selected finding.
      if (candidate && corroboratesNomination(candidate, plan, finding) && !claimedIssues.has(candidate.number)) {
        equivalent = candidate;
        claimedIssues.add(candidate.number);
      } else {
        const number = Number.isSafeInteger(entry.existingIssueNumber) ? ` #${entry.existingIssueNumber}` : '';
        warnings.push(`Ignored uncorroborated nomination${number} for ${finding.auditId}.`);
      }
    }
    return { ...finding, title, evidence, action, equivalent };
  });
  return { summary, findings, warnings };
}

async function publishAudit({ plan, analysis, repo, gh, runUrl, artifact }) {
  if (!runUrl || !artifact) throw new Error('A workflow run link and artifact name are required');
  const createIssue = async (title, body) => publicationUrl(await gh(['issue', 'create', '--repo', repo, '--title', title, '--body', body]), repo);
  const commentOnIssue = async (number, body) => publicationUrl(
    await gh(['issue', 'comment', String(number), '--repo', repo, '--body', body]), repo, { number, comment: true });

  const educational = plan.mode === 'fixture';
  const fixtureNotice = educational ? '\n\nEDUCATIONAL synthetic input; not a confirmed application defect.' : '';
  const source = plan.status === 'no-data' ? 'Available collection diagnostics' :
    plan.mode === 'fixture' ? '`fixture.json`' : '`lighthouse.json` and `lighthouse.html`';
  const context = `Mode: ${plan.mode}\n\nPage: ${plan.page ?? 'Unavailable'}${fixtureNotice}\n\nSource: ${source} in \`${artifact}\`. [Workflow run](${runUrl}).`;
  const results = [];
  for (const finding of analysis.findings) {
    let issueUrl = finding.existing && publicationUrl(finding.existing.html_url, repo, { number: finding.existing.number });
    let disposition = 'Existing task';
    if (!issueUrl && finding.equivalent) {
      const issue = finding.equivalent;
      issueUrl = publicationUrl(issue.html_url, repo, { number: issue.number });
      await commentOnIssue(issue.number, `${finding.marker}\n\nThe scheduled Lighthouse audit linked this existing task to \`${finding.auditId}\` on ${plan.page}. [Workflow run](${runUrl}).`);
    } else if (!issueUrl) {
      disposition = 'New finding';
      const title = `${educational ? '[EDUCATIONAL]' : '[Lighthouse]'} ${finding.title}`;
      const body = `${finding.marker}\n\nAudit: \`${finding.auditId}\` (binary score 0)\n\nEvidence: ${finding.evidence}\n\nProposed action: ${finding.action}\n\n${context}`;
      issueUrl = await createIssue(title, body);
    }
    results.push(`- ${disposition}: [\`${finding.auditId}\`](${issueUrl}) — ${finding.evidence}`);
  }

  if (plan.previousResult) return;
  const error = (plan.error ?? 'Unknown').split(/\r?\n/).map(line => `> ${line}`).join('\n');
  const conclusions = {
    'valid-findings': results.join('\n'),
    'valid-no-findings': 'A valid report had no failures among the selected audits.',
    'no-data': `Collection did not yield validated evidence; this run cannot assess or confirm fixes.\n\nReason:\n${error}`,
  };
  const body = `${plan.resultMarker}\n\nResult: **${plan.status}**\n\n${conclusions[plan.status]}\n\n${analysis.summary}\n\n${context}`;
  if (plan.journal) await commentOnIssue(plan.journal.number, body);
  else await createIssue('Scheduled Lighthouse audit journal', `${plan.journalMarker}\n\n${body}`);
}

export async function runAuditAgent({ phase, outputDir, repo, mode, gh, summaryPath, runUrl, artifact, draft, redact = value => value }) {
  await mkdir(outputDir, { recursive: true });
  try {
    if (!['prepare', 'search', 'publish', 'no-data', 'verify'].includes(phase)) throw new Error('Unknown audit phase');
    const input = await readCollectorInput(outputDir, mode);
    if (phase === 'prepare') return planAudit({ ...input, issues: [] });
    if (input.metadata.status === 'no-data' && ['search', 'publish'].includes(phase)) throw new Error('No validated audit evidence');
    if (phase === 'no-data' && input.metadata.status !== 'no-data') throw new Error('No-data fallback requires a failed collection');
    const issues = await readIssueHistory(repo, gh, { includeAdoptions: mode === 'live' && input.findings.length > 0 });
    const plan = planAudit({ ...input, issues });
    if (phase === 'search') {
      // Search offers plausible homepage issues for semantic review. Only publication checks the nominated symptom.
      const issueHistory = plan.findings.some(finding => !finding.existing) ? issues
        .filter(issue => candidateDescription(issue, plan))
        .map(({ number, title, body, state }) => ({ number, title, body, state })) : [];
      const search = { mode: plan.mode, page: plan.page, status: plan.status, issueHistory,
        findings: plan.findings.map(({ auditId, existing }) => ({ auditId, existing: existing?.number ?? null })) };
      await writeFile(join(outputDir, 'agent-plan.json'), redact(JSON.stringify(search, null, 2)));
      return search;
    }
    if (phase === 'publish' || phase === 'no-data') {
      const analysis = plan.status === 'no-data' ? {
        summary: 'No validated Lighthouse evidence to analyze.', findings: [], warnings: [],
      } : readAnalysis(draft, plan, issues);
      if (phase === 'publish') await writeFile(join(outputDir, 'analysis.json'), JSON.stringify(draft, null, 2));
      const details = analysis.findings.map(finding => `### ${finding.auditId}\n\n${finding.evidence}\n\nProposed action: ${finding.action}`);
      if (plan.status === 'no-data') details.push(`Collection diagnostic: ${plan.error}`);
      await writeFile(join(outputDir, 'analysis.md'), `# ${plan.mode}: ${plan.status}\n\n${analysis.summary}\n\n${[...details, ...analysis.warnings].join('\n\n')}\n`);
      await publishAudit({ plan, analysis, repo, gh, runUrl: runUrl ?? input.metadata.runUrl, artifact });
    }
    if (phase === 'verify') {
      await writeFile(join(outputDir, 'verified-plan.json'), redact(JSON.stringify(plan, null, 2)));
      if (!(await readFile(join(outputDir, 'analysis.md'), 'utf8')).trim()) throw new Error('Empty analysis.md: agent analysis incomplete');
      const publication = verifyPublication(plan, repo);
      await writeFile(join(outputDir, 'publication.json'), JSON.stringify(publication, null, 2));
      const summary = `## OpenCode audit publication\n\nMode: ${plan.mode}${plan.mode === 'fixture' ? ' (EDUCATIONAL; not application evidence)' : ''}\n\nResult: ${plan.status}\n\n[Durable result](${publication.resultUrl})\n\n${publication.findingUrls.map(url => `- ${url}`).join('\n')}\n\nUnchanged results reuse the existing entry; no-data never confirms a fix.\n`;
      if (summaryPath) await writeFile(summaryPath, summary, { flag: 'a' });
      console.log(summary);
    }
    return plan;
  } catch (error) {
    await writeFile(join(outputDir, 'analysis-error.txt'), redact(`${error.stack}\n`));
    throw error;
  }
}

export function auditOptions(env) {
  const { ROUTER_CHEAP_API_KEY, GH_DEBUG, ...ghEnv } = env;
  const credentials = [ROUTER_CHEAP_API_KEY, env.GH_TOKEN].filter(Boolean);
  return {
    outputDir: env.AUDIT_OUTPUT_DIR ?? '.audit-results', repo: env.GH_REPO,
    mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'live' : (env.AUDIT_MODE ?? 'live'),
    summaryPath: env.GITHUB_STEP_SUMMARY,
    runUrl: env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
    artifact: env.GITHUB_RUN_ID ? `lighthouse-audit-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}` : null,
    redact: text => credentials.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), text),
    gh: async args => {
      if (!env.GH_TOKEN) throw new Error('GH_TOKEN is required for audit issue operations');
      try {
        return (await promisify(execFile)('gh', args, { env: { ...ghEnv, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1' },
          timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })).stdout;
      } catch {
        throw new Error(`GitHub CLI failed during ${args[0] === 'issue' ? args[1] : 'history lookup'}`);
      }
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const phase = process.argv[2];
  const options = auditOptions(env);
  try {
    if (!['prepare', 'no-data', 'verify'].includes(phase)) throw new Error('Expected prepare, no-data or verify');
    const plan = await runAuditAgent({ phase, ...options });
    if (phase === 'prepare' && env.GITHUB_OUTPUT) {
      await writeFile(env.GITHUB_OUTPUT, `status=${plan.status}\n`, { flag: 'a' });
    }
    if (phase === 'verify' && plan.status === 'no-data') process.exitCode = 2;
  } catch (error) {
    console.error(options.redact(error.message));
    process.exitCode = 1;
  }
}
