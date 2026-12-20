import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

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
const contains = (body, marker) => (body ?? '').split(/\r?\n/).some(line => line.trim() === marker);
const auditIds = ['document-title', 'html-has-lang', 'meta-description', 'image-alt', 'button-name', 'link-name', 'color-contrast'];
function uniqueIssue(issues, marker) {
  const matches = issues.filter(issue => contains(issue.body, marker));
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
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid collector page');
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
    existing: null,
  })).sort((a, b) => a.auditId.localeCompare(b.auditId));
  for (const finding of planned) finding.existing = uniqueIssue(issues, finding.marker);
  const journal = uniqueIssue(issues, journalMarker);
  const error = metadata.status === 'no-data' ? metadata.error ?? 'Collection did not produce validated data' : null;
  const fingerprint = hash(canonical({ mode: metadata.mode, page, status: metadata.status, error,
    findings: planned.map(({ auditId, evidence }) => ({ auditId, evidence: canonicalEvidence(evidence) })) }));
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
export async function readIssueHistory(repo, gh) {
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
  return issues;
}

export function verifyPublication(plan) {
  if (plan.findings.some(finding => !finding.existing)) throw new Error('Finding publication incomplete');
  if (!plan.journal || !plan.previousResult) throw new Error('Journal publication incomplete');
  return { status: plan.status, resultUrl: plan.previousResult.html_url,
    findingUrls: plan.findings.map(finding => finding.existing.html_url) };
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
    return { metadata: { schemaVersion: 1, mode, educational: mode === 'fixture', status: 'no-data',
      requestedUrl: null, error: `Collector evidence unavailable: ${error.message}` }, findings: [] };
  }
}

function checkedText(value, name, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /\x00|<!--\s*lighthouse-/i.test(value)) {
    throw new Error(`Missing or invalid OpenCode ${name}`);
  }
  return value.trim();
}

function isEquivalentCandidate(issue, plan, finding) {
  const text = `${issue.title}\n${issue.body}`;
  if (plan.mode !== 'live' || !issue.body || /educational|<!--\s*lighthouse-/i.test(text)) return false;

  // Match full URL tokens: an audit of the homepage does not cover a subpage,
  // query, fragment, or an address embedded inside another URL.
  const urls = issue.body.matchAll(/(^|[\s(<`"'])(https?:\/\/\S+)/gi);
  const closingDelimiters = { '(': ')', '<': '>', '`': '`', '"': '"', "'": "'" };
  const mentionsPage = urls.some(([, opener, url]) =>
    url === plan.page || url === `${plan.page}${closingDelimiters[opener] ?? ''}`);
  const identifiers = text.match(/[\p{L}\p{M}\p{N}_-]+/gu);
  return mentionsPage && (identifiers?.includes(finding.auditId) ?? false);
}

function readAnalysis(analysis, plan, issues) {
  const summary = checkedText(analysis.summary, 'summary', 2_000);
  if (!Array.isArray(analysis.findings) || analysis.findings.length !== plan.findings.length) {
    throw new Error('OpenCode must analyze exactly the selected findings');
  }
  const claimedIssues = new Set();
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
      equivalent = issues.find(issue => issue.number === entry.existingIssueNumber);
      // Only adopt a task with evidence of the same page, audit and mode in its text.
      if (!equivalent || !isEquivalentCandidate(equivalent, plan, finding) || claimedIssues.has(equivalent.number)) {
        throw new Error(`Cannot adopt issue ${entry.existingIssueNumber} for ${finding.auditId}`);
      }
      claimedIssues.add(equivalent.number);
    }
    return { ...finding, title, evidence, action, equivalent };
  });
  return { summary, findings };
}

async function publishAudit({ plan, analysis, repo, gh, runUrl, artifact }) {
  if (!runUrl || !artifact) throw new Error('A workflow run link and artifact name are required');
  const issuesEndpoint = `repos/${repo}/issues`;
  const writeIssue = async (method, endpoint, fields) => {
    const args = Object.entries(fields).flatMap(([key, value]) => ['-f', `${key}=${value}`]);
    const result = JSON.parse(await gh(['api', '--method', method, endpoint, ...args]));
    if (!result.html_url) throw new Error('GitHub did not return a publication URL');
    return result.html_url;
  };

  const educational = plan.mode === 'fixture';
  const fixtureNotice = educational ? '\n\nEDUCATIONAL synthetic input; not a confirmed application defect.' : '';
  const source = plan.status === 'no-data' ? 'Available collection diagnostics' :
    plan.mode === 'fixture' ? '`fixture.json`' : '`lighthouse.json` and `lighthouse.html`';
  const context = `Mode: ${plan.mode}\n\nPage: ${plan.page ?? 'Unavailable'}${fixtureNotice}\n\nSource: ${source} in \`${artifact}\`. [Workflow run](${runUrl}).`;
  const results = [];
  for (const finding of analysis.findings) {
    let issueUrl = finding.existing?.html_url;
    let disposition = 'Existing task';
    if (!issueUrl && finding.equivalent) {
      const issue = finding.equivalent;
      issueUrl = await writeIssue('PATCH', `${issuesEndpoint}/${issue.number}`, { body: `${issue.body}\n\n${finding.marker}` });
    } else if (!issueUrl) {
      disposition = 'New finding';
      issueUrl = await writeIssue('POST', issuesEndpoint, {
        title: `${educational ? '[EDUCATIONAL]' : '[Lighthouse]'} ${finding.title}`,
        body: `${finding.marker}\n\nAudit: \`${finding.auditId}\` (binary score 0)\n\nEvidence: ${finding.evidence}\n\nProposed action: ${finding.action}\n\n${context}`,
      });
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
  if (plan.journal) await writeIssue('POST', `${issuesEndpoint}/${plan.journal.number}/comments`, { body });
  else await writeIssue('POST', issuesEndpoint, { title: 'Scheduled Lighthouse audit journal', body: `${plan.journalMarker}\n\n${body}` });
}

export async function runAuditAgent({ phase, outputDir, repo, mode, gh, summaryPath, runUrl, artifact }) {
  await mkdir(outputDir, { recursive: true });
  try {
    if (!['prepare', 'publish', 'verify'].includes(phase)) throw new Error('Expected prepare, publish or verify');
    const input = await readCollectorInput(outputDir, mode);
    const issues = await readIssueHistory(repo, gh);
    const plan = planAudit({ ...input, issues });
    if (phase === 'prepare') {
      const issueHistory = issues
        .filter(issue => plan.findings.some(finding => !finding.existing && isEquivalentCandidate(issue, plan, finding)))
        .map(({ number, title, body, state }) => ({ number, title, body, state }));
      await writeFile(join(outputDir, 'agent-plan.json'), JSON.stringify({ ...plan, issueHistory }, null, 2));
    }
    if (phase === 'publish') {
      const json = JSON.parse(await readFile(join(outputDir, 'analysis.json'), 'utf8'));
      const analysis = readAnalysis(json, plan, issues);
      const details = analysis.findings.map(finding => `### ${finding.auditId}\n\n${finding.evidence}\n\nProposed action: ${finding.action}`);
      await writeFile(join(outputDir, 'analysis.md'), `# ${plan.mode}: ${plan.status}\n\n${analysis.summary}\n\n${details.join('\n\n')}\n`);
      await publishAudit({ plan, analysis, repo, gh, runUrl: runUrl ?? input.metadata.runUrl, artifact });
    }
    if (phase === 'verify') {
      await writeFile(join(outputDir, 'verified-plan.json'), JSON.stringify(plan, null, 2));
      if (!(await readFile(join(outputDir, 'analysis.md'), 'utf8')).trim()) throw new Error('Empty analysis.md: agent analysis incomplete');
      const publication = verifyPublication(plan);
      await writeFile(join(outputDir, 'publication.json'), JSON.stringify(publication, null, 2));
      const summary = `## OpenCode audit publication\n\nMode: ${plan.mode}${plan.mode === 'fixture' ? ' (EDUCATIONAL; not application evidence)' : ''}\n\nResult: ${plan.status}\n\n[Durable result](${publication.resultUrl})\n\n${publication.findingUrls.map(url => `- ${url}`).join('\n')}\n\nUnchanged results reuse the existing entry; no-data never confirms a fix.\n`;
      if (summaryPath) await writeFile(summaryPath, summary, { flag: 'a' });
      console.log(summary);
    }
    return plan;
  } catch (error) {
    await writeFile(join(outputDir, 'analysis-error.txt'), `${error.stack}\n`);
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  try {
    const plan = await runAuditAgent({ phase: process.argv[2], outputDir: env.AUDIT_OUTPUT_DIR ?? '.audit-results',
      repo: env.GH_REPO, mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'live' : (env.AUDIT_MODE ?? 'live'),
      summaryPath: env.GITHUB_STEP_SUMMARY,
      runUrl: env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
      artifact: env.GITHUB_RUN_ID ? `lighthouse-audit-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}` : null,
      gh: async args => (await promisify(execFile)('gh', args, { timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })).stdout,
    });
    if (process.argv[2] === 'verify' && plan.status === 'no-data') process.exitCode = 2;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
