import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planAudit, readIssueHistory, verifyPublication, runAuditAgent } from './audit-agent.mjs';
import { collectAudit } from './audit-collector.mjs';

const metadata = {
  schemaVersion: 1, mode: 'live', educational: false, status: 'valid-findings',
  requestedUrl: 'https://CALENDAR.example:443', finalUrl: 'https://calendar.example/',
  runUrl: 'https://github.com/owner/repo/actions/runs/1',
};
const findings = [{ auditId: 'document-title', title: 'Missing title', score: 0,
  scoreDisplayMode: 'binary', details: { items: [{ node: { selector: 'html' } }] } }];

test('a concrete audit has a stable identity independent of title and run time', () => {
  const first = planAudit({ metadata, findings, issues: [] });
  const repeat = planAudit({ metadata: { ...metadata, requestedUrl: 'https://calendar.example/',
    runUrl: 'another run', startedAt: 'tomorrow' },
  findings: [{ ...findings[0], title: 'Changed wording' }], issues: [] });
  assert.equal(first.findings[0].marker, repeat.findings[0].marker);
  assert.equal(first.fingerprint, repeat.fingerprint);
  assert.equal(first.findings[0].existing, null);
  assert.match(first.findings[0].marker, /^<!-- lighthouse-finding:v1:live:[a-f0-9]{64}:document-title -->$/);
});

test('closed issues suppress duplicates and journal comments suppress unchanged results', () => {
  const first = planAudit({ metadata, findings, issues: [] });
  const issues = [
    { number: 40, state: 'closed', body: first.findings[0].marker, html_url: 'https://github.com/owner/repo/issues/40' },
    { number: 41, body: first.journalMarker, html_url: 'https://github.com/owner/repo/issues/41',
      comments: [{ body: first.resultMarker, html_url: 'https://github.com/owner/repo/issues/41#issuecomment-1' }] },
  ];
  const repeat = planAudit({ metadata, findings, issues });
  assert.equal(repeat.findings[0].existing.number, 40);
  assert.equal(repeat.journal.number, 41);
  assert.equal(repeat.previousResult.html_url, 'https://github.com/owner/repo/issues/41#issuecomment-1');
  const fixture = planAudit({ metadata: { ...metadata, mode: 'fixture', educational: true }, findings, issues });
  assert.equal(fixture.findings[0].existing, null);
  assert.notEqual(fixture.fingerprint, first.fingerprint);
  assert.equal(fixture.journal.number, 41); // one journal, distinct mode-specific results
});

test('no data never consumes partial findings or claims a valid empty audit', () => {
  const empty = planAudit({ metadata: { ...metadata, status: 'valid-no-findings' }, findings: [], issues: [] });
  const unavailable = planAudit({ metadata: { ...metadata, requestedUrl: null, status: 'no-data', error: 'APP_URL is required' }, findings, issues: [] });
  assert.equal(empty.status, 'valid-no-findings');
  assert.equal(unavailable.status, 'no-data');
  assert.deepEqual(unavailable.findings, []);
  assert.equal(unavailable.error, 'APP_URL is required');
  assert.notEqual(empty.fingerprint, unavailable.fingerprint);
  assert.throws(() => planAudit({ metadata: { ...metadata, status: 'valid-no-findings' }, findings, issues: [] }), /inconsistent/i);
  assert.throws(() => planAudit({ metadata: { ...metadata, schemaVersion: 99 }, findings, issues: [] }), /contract/i);
});

test('GitHub history includes every page, closed issues and every journal comment page; failure is not absence', async () => {
  const calls = [];
  const gh = async args => {
    calls.push(args);
    return JSON.stringify(args.at(-1).includes('/comments?') ? [[{ body: 'old' }], [{ body: 'new' }]] :
      [[{ number: 40, state: 'closed', body: '<!-- lighthouse-journal:v1 -->' }],
        [{ number: 41, body: 'finding' }, { number: 42, pull_request: {}, body: 'not an issue' }]]);
  };
  const history = await readIssueHistory('owner/repo', gh);
  assert.equal(history.length, 2);
  assert.deepEqual(history[0].comments.map(comment => comment.body), ['old', 'new']);
  assert.deepEqual(calls[0], ['api', '--paginate', '--slurp', 'repos/owner/repo/issues?state=all&per_page=100']);
  assert.deepEqual(calls[1], ['api', '--paginate', '--slurp', 'repos/owner/repo/issues/40/comments?per_page=100']);
  await assert.rejects(readIssueHistory('owner/repo', async () => { throw new Error('API unavailable'); }), /API unavailable/);
  await assert.rejects(readIssueHistory('owner/repo', async () => 'invalid JSON'), /JSON/);
  await assert.rejects(readIssueHistory('owner/repo', async () => '[[{}]]'), /Unexpected GitHub/);
});

test('partial publication retries find the created issue; completion requires durable journal evidence', () => {
  const first = planAudit({ metadata, findings, issues: [] });
  const created = { number: 40, body: first.findings[0].marker, html_url: 'https://github.com/owner/repo/issues/40' };
  const partial = planAudit({ metadata, findings, issues: [created] });
  assert.equal(partial.findings[0].existing.number, 40);
  assert.throws(() => verifyPublication(partial), /journal/i);
  const complete = planAudit({ metadata, findings, issues: [created, {
    number: 41, body: `${first.journalMarker}\n${first.resultMarker}\nConcise proof and links`, html_url: 'https://github.com/owner/repo/issues/41',
  }] });
  assert.equal(verifyPublication(complete).resultUrl, 'https://github.com/owner/repo/issues/41');
  assert.throws(() => verifyPublication(planAudit({ metadata, findings, issues: [{
    number: 41, body: `${first.journalMarker}\n${first.resultMarker}`,
  }] })), /finding/i);
});

test('meaningful proof changes journal result, not issue identity; ordering does not', () => {
  const input = { metadata, findings, issues: [] };
  const first = planAudit(input);
  const changed = planAudit({ ...input, findings: [{ ...findings[0], details: { items: [{ node: { selector: 'button' } }] } }] });
  assert.equal(changed.findings[0].marker, first.findings[0].marker);
  assert.notEqual(changed.fingerprint, first.fingerprint);
  const two = [...findings, { ...findings[0], auditId: 'html-has-lang' }];
  assert.equal(planAudit({ ...input, findings: two }).fingerprint,
    planAudit({ ...input, findings: [...two].reverse() }).fingerprint);
  assert.throws(() => planAudit({ ...input, issues: [
    { body: first.findings[0].marker }, { body: first.findings[0].marker },
  ] }), /multiple/i);
  assert.throws(() => planAudit({ ...input, issues: [
    { body: first.journalMarker }, { body: first.journalMarker },
  ] }), /multiple/i);
  assert.throws(() => planAudit({ ...input, issues: [{ body: first.journalMarker,
    comments: [{ body: first.resultMarker }, { body: first.resultMarker }],
  }] }), /duplicate journal/i);
});

test('reordered Lighthouse item rows are unchanged evidence, not another journal comment', () => {
  const items = [{ node: { selector: '#one' } }, { node: { selector: '#two' } }];
  const plan = rows => planAudit({ metadata, findings: [{ ...findings[0], details: { items: rows } }], issues: [] });
  assert.equal(plan(items).fingerprint, plan([...items].reverse()).fingerprint);
});

test('Lighthouse distinguishes a missing meta description from an empty one without opening another issue', () => {
  const audit = { auditId: 'meta-description', title: 'Document does not have a meta description',
    score: 0, scoreDisplayMode: 'binary' };
  const plan = (finding, run = metadata) => planAudit({ metadata: run, findings: [finding], issues: [] });
  const missing = plan(audit);
  const empty = { ...audit, explanation: 'Description text is empty.' };
  const emptyPlan = plan(empty);
  assert.equal(missing.findings[0].marker, emptyPlan.findings[0].marker);
  assert.notEqual(missing.resultMarker, emptyPlan.resultMarker);
  assert.equal(emptyPlan.resultMarker, plan(empty, { ...metadata, startedAt: 'tomorrow',
    reportFetchTime: 'tomorrow', runUrl: 'another run' }).resultMarker);
});

test('guard persists no-data diagnostics for missing input, verifies publication and links unchanged results', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-agent-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  let history = [];
  const gh = async args => JSON.stringify([args.at(-1).includes('/comments?') ? history[0].comments ?? [] : history]);
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh };
  const missing = await runAuditAgent({ ...options, phase: 'prepare' });
  assert.equal(missing.status, 'no-data');
  assert.deepEqual(missing.findings, []);
  assert.match(missing.error, /metadata.json/);
  assert.equal(JSON.parse(await readFile(join(outputDir, 'agent-plan.json'), 'utf8')).status, 'no-data');
  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(metadata));
  await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings));
  await writeFile(join(outputDir, 'lighthouse.json'), JSON.stringify({ requestedUrl: metadata.requestedUrl }));
  const plan = await runAuditAgent({ ...options, phase: 'prepare' });
  history = [{ number: 41, body: `${plan.journalMarker}\n${plan.resultMarker}`, html_url: 'https://github.com/owner/repo/issues/41' },
    { number: 40, body: plan.findings[0].marker, html_url: 'https://github.com/owner/repo/issues/40' }];
  const summaryPath = join(outputDir, 'summary.md');
  await assert.rejects(runAuditAgent({ ...options, phase: 'verify', summaryPath }), /analysis.md/);
  await writeFile(join(outputDir, 'analysis.md'), 'Concrete evidence and proposed action, analyzed by OpenCode.');
  await runAuditAgent({ ...options, phase: 'verify', summaryPath });
  assert.match(await readFile(summaryPath, 'utf8'), /https:\/\/github.com\/owner\/repo\/issues\/41/);
  const repeated = await runAuditAgent({ ...options, phase: 'prepare' });
  assert.equal(repeated.previousResult.html_url, history[0].html_url);
  await assert.rejects(runAuditAgent({ ...options, phase: 'prepare', gh: async () => { throw new Error('rate limited'); } }), /rate limited/);
  assert.match(await readFile(join(outputDir, 'analysis-error.txt'), 'utf8'), /rate limited/);
});

test('collector-to-guard contract preserves fixture evidence and fails safely for damaged sources', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-contract-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await collectAudit({ mode: 'fixture', outputDir });
  const options = { outputDir, repo: 'owner/repo', mode: 'fixture', gh: async () => '[[]]', phase: 'prepare' };
  const valid = await runAuditAgent(options);
  assert.equal(valid.status, 'valid-findings');
  assert.equal(valid.page, 'https://educational.invalid/');
  assert.match(valid.findings[0].marker, /:fixture:/);
  const wrongMode = await runAuditAgent({ ...options, mode: 'live' });
  assert.equal(wrongMode.status, 'no-data');
  assert.equal(wrongMode.mode, 'live');
  await writeFile(join(outputDir, 'fixture.json'), 'broken');
  const broken = await runAuditAgent(options);
  assert.equal(broken.status, 'no-data');
  assert.deepEqual(broken.findings, []);
  assert.notEqual(broken.fingerprint, valid.fingerprint);
});

test('publishing a reviewed fixture twice creates one finding and one journal without another write', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-publication-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await collectAudit({ mode: 'fixture', outputDir, runUrl: metadata.runUrl });
  await writeFile(join(outputDir, 'analysis.json'), JSON.stringify({
    summary: 'The synthetic report shows the document title audit failed.',
    findings: [{ auditId: 'document-title', title: 'Missing document title',
      evidence: 'Lighthouse gave document-title a score of 0.', action: 'Give the page a descriptive title.' }],
  }));
  const issues = [];
  let failJournal = true;
  const gh = async args => {
    if (args.includes('--paginate')) return JSON.stringify([args.at(-1).includes('/comments?') ? [] : issues]);
    assert.deepEqual(args.slice(0, 5), ['issue', 'create', '--repo', 'owner/repo', '--title']);
    const [, , , , , title, , body] = args;
    if (title.includes('journal') && failJournal) throw new Error('GitHub refused the journal');
    const number = issues.length + 1;
    issues.push({ number, title, body, html_url: `https://github.com/owner/repo/issues/${number}` });
    return `${issues.at(-1).html_url}\n`;
  };
  const options = { outputDir, repo: 'owner/repo', mode: 'fixture', gh, artifact: 'lighthouse-audit-1-1' };
  await assert.rejects(runAuditAgent({ ...options, phase: 'publish' }), /refused the journal/);
  assert.equal(issues.length, 1);
  assert.match(await readFile(join(outputDir, 'analysis.md'), 'utf8'), /score of 0/);
  failJournal = false;
  await runAuditAgent({ ...options, phase: 'publish' });
  await runAuditAgent({ ...options, phase: 'publish' });
  assert.equal(issues.length, 2);
  assert.match(issues[0].title, /^\[EDUCATIONAL\]/);
  assert.match(issues[0].body, /document-title a score of 0/);
  assert.match(issues[0].body, /not a confirmed application defect/);
  assert.match(issues[1].body, /issues\/1/);
  assert.match(issues[1].body, /runs\/1/);
  assert.match(issues[1].body, /lighthouse-audit-1-1/);
  await runAuditAgent({ ...options, phase: 'verify' });
});

test('an unrelated nomination for /faq and document-titles does not suppress a new homepage finding', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-adoption-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(metadata));
  await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings));
  await writeFile(join(outputDir, 'lighthouse.json'), JSON.stringify({ requestedUrl: metadata.requestedUrl }));
  await writeFile(join(outputDir, 'analysis.json'), JSON.stringify({
    summary: 'Lighthouse found a missing document title.',
    findings: [{ auditId: 'document-title', title: 'Missing document title', evidence: 'The audit scored 0.',
      action: 'Give the homepage a descriptive title.', existingIssueNumber: 27 }],
  }));
  const issue = { number: 27, title: 'Fix document-titles', body: 'Page: https://calendar.example/faq',
    html_url: 'https://github.com/owner/repo/issues/27' };
  const writes = [];
  const gh = async args => {
    if (args.includes('--paginate')) return JSON.stringify([[issue]]);
    writes.push(args);
    return 'https://github.com/owner/repo/issues/28\n';
  };
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, artifact: 'lighthouse-audit-1-1' };
  await runAuditAgent({ ...options, phase: 'publish' });
  assert.equal(writes.length, 2);
  assert.ok(writes.every(args => args[0] === 'issue' && args[1] === 'create'));
  assert.match(writes[0].at(-1), /lighthouse-finding:v1:live:.*:document-title/);
  assert.match(await readFile(join(outputDir, 'analysis.md'), 'utf8'), /Ignored uncorroborated nomination.*#27/);
});

test('live issue search keeps an exact Markdown link and audit ID but excludes partial matches', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-search-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(metadata));
  await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings));
  await writeFile(join(outputDir, 'lighthouse.json'), JSON.stringify({ requestedUrl: metadata.requestedUrl }));
  const equivalent = { number: 1, state: 'closed', title: 'Fix `document-title`',
    body: '[Calendar homepage](HTTPS://CALENDAR.example:443)', html_url: 'https://github.com/owner/repo/issues/1' };
  const issues = [equivalent,
    ...['https://calendar.example/faq', 'https://calendar.example/?page=faq', 'https://calendar.example/#faq',
      'HTTPS://other.example/(https://calendar.example/)', "https://calendar.example/'faq"].map((body, index) => ({
      number: index + 2, title: equivalent.title, body,
    })),
    { number: 7, title: 'Fix document-titles', body: 'Page: https://calendar.example/' },
    { number: 8, title: 'Fix custom-document-title', body: 'Page: https://calendar.example/' },
    { number: 9, title: '[EDUCATIONAL] Fix document-title', body: 'Page: https://calendar.example/' },
    { number: 10, title: 'У главной страницы нет заголовка вкладки', body: 'У Календаря в браузере пустой `<title>`.' },
    { number: 11, title: 'Missing browser tab title', body: 'Page: https://calendar.example/faq' },
    { number: 12, title: 'Missing browser tab title on the homepage', body: 'Page: https://calendar.example/faq' },
    { number: 13, title: 'Homepage header is missing', body: 'The text above the calendar is not rendered.' },
    { number: 14, title: 'Homepage icon missing, but browser tab title is correct', body: '' },
    { number: 15, title: 'Missing browser tab title', body: 'Page: https://other.example/homepage' },
  ];
  let adoptedBody;
  const gh = async args => {
    if (args.includes('--paginate')) return JSON.stringify([issues]);
    if (args[2] === 'PATCH') {
      assert.equal(args[3], 'repos/owner/repo/issues/1');
      adoptedBody = args.at(-1).replace(/^body=/, '');
      return JSON.stringify({ ...equivalent, body: adoptedBody });
    }
    assert.match(args.at(-1), /Existing task: .*issues\/1/);
    return 'https://github.com/owner/repo/issues/10\n';
  };
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, artifact: 'lighthouse-audit-1-1' };
  const plan = await runAuditAgent({ ...options, phase: 'prepare' });
  const promptInput = JSON.parse(await readFile(join(outputDir, 'agent-plan.json'), 'utf8'));
  assert.deepEqual(promptInput.issueHistory.map(issue => issue.number), [1, 10]);

  await writeFile(join(outputDir, 'analysis.json'), JSON.stringify({
    summary: 'Lighthouse found a missing document title.',
    findings: [{ auditId: 'document-title', title: 'Missing document title', evidence: 'The audit scored 0.',
      action: 'Give the homepage a descriptive title.', existingIssueNumber: 1 }],
  }));
  await runAuditAgent({ ...options, phase: 'publish' });
  assert.equal(adoptedBody, `${equivalent.body}\n\n${plan.findings[0].marker}`);
  const analysisPath = join(outputDir, 'analysis.json');
  const analysis = JSON.parse(await readFile(analysisPath, 'utf8'));
  analysis.findings[0].existingIssueNumber = 10;
  await writeFile(analysisPath, JSON.stringify(analysis));
  const semanticIssue = issues.find(issue => issue.number === 10);
  semanticIssue.html_url = 'https://github.com/owner/repo/issues/10';
  await runAuditAgent({ ...options, phase: 'publish', gh: async args => {
    if (args.includes('--paginate')) return JSON.stringify([[semanticIssue]]);
    if (args[2] === 'PATCH') {
      assert.equal(args[3], 'repos/owner/repo/issues/10');
      assert.equal(args.at(-1), `body=${semanticIssue.body}\n\n${plan.findings[0].marker}`);
      return JSON.stringify(semanticIssue);
    }
    assert.match(args.at(-1), /Existing task: .*issues\/10/);
    return 'https://github.com/owner/repo/issues/14\n';
  } });
});

test('the same journal records no data and a valid empty report as different results', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-journal-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const issues = [];
  const comments = [];
  const journalUrl = 'https://github.com/owner/repo/issues/1';
  const gh = async args => {
    if (args.includes('--paginate')) return JSON.stringify([args.at(-1).includes('/comments?') ? comments : issues]);
    const body = args.at(-1);
    if (args[1] === 'create') {
      assert.deepEqual(args.slice(0, 4), ['issue', 'create', '--repo', 'owner/repo']);
      issues.push({ number: 1, body, html_url: journalUrl });
      return `${journalUrl}\n`;
    }
    assert.deepEqual(args.slice(0, 5), ['issue', 'comment', '1', '--repo', 'owner/repo']);
    comments.push({ body, html_url: `${journalUrl}#issuecomment-1` });
    return `${comments.at(-1).html_url}\n`;
  };
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, runUrl: metadata.runUrl,
    artifact: 'lighthouse-audit-1-1', phase: 'publish' };
  const saveAnalysis = summary => writeFile(join(outputDir, 'analysis.json'), JSON.stringify({ summary, findings: [] }));
  await collectAudit({ mode: 'live', outputDir }); // missing APP_URL, no external request
  await runAuditAgent(options);
  // A missing key can leave no output; a failed provider can leave invalid output.
  await writeFile(join(outputDir, 'analysis.json'), 'malformed');
  await runAuditAgent(options);
  assert.equal(comments.length, 0);
  assert.match(issues[0].body, /\*\*no-data\*\*/);
  assert.match(issues[0].body, /APP_URL is required/);
  assert.doesNotMatch(issues[0].body, /no failures/);
  const verified = await runAuditAgent({ ...options, phase: 'verify' });
  assert.equal(verified.status, 'no-data');
  assert.match(await readFile(join(outputDir, 'analysis.md'), 'utf8'), /APP_URL is required/);

  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify({ ...metadata, status: 'valid-no-findings' }));
  await writeFile(join(outputDir, 'findings.json'), '[]');
  await writeFile(join(outputDir, 'lighthouse.json'), JSON.stringify({ requestedUrl: metadata.requestedUrl }));
  await saveAnalysis('None of the selected audits failed.');
  await runAuditAgent(options);
  await runAuditAgent(options);
  assert.equal(issues.length, 1);
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /\*\*valid-no-findings\*\*/);
  assert.match(comments[0].body, /valid report had no failures among the selected audits/);
});
