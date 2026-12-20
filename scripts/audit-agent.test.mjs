import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { auditOptions, planAudit, readIssueHistory, verifyPublication, runAuditAgent } from './audit-agent.mjs';
import { collectAudit } from './audit-collector.mjs';
import { auditMcp } from './audit-mcp.mjs';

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
  assert.throws(() => verifyPublication(partial, 'owner/repo'), /journal/i);
  const complete = planAudit({ metadata, findings, issues: [created, {
    number: 41, body: `${first.journalMarker}\n${first.resultMarker}\nConcise proof and links`, html_url: 'https://github.com/owner/repo/issues/41',
  }] });
  assert.equal(verifyPublication(complete, 'owner/repo').resultUrl, 'https://github.com/owner/repo/issues/41');
  assert.throws(() => verifyPublication(planAudit({ metadata, findings, issues: [{
    number: 41, body: `${first.journalMarker}\n${first.resultMarker}`,
  }] }), 'owner/repo'), /finding/i);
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
  const repeated = await runAuditAgent({ ...options, phase: 'search' });
  assert.equal(repeated.findings[0].existing, 40);
  await assert.rejects(runAuditAgent({ ...options, phase: 'search', gh: async () => { throw new Error('rate limited'); } }), /rate limited/);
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

test('model tool calls search and publish a fixture, recovering partial publication without duplicate writes', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-publication-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await collectAudit({ mode: 'fixture', outputDir, runUrl: metadata.runUrl });
  const analysis = {
    summary: 'The synthetic report shows the document title audit failed. mock-provider-key',
    findings: [{ auditId: 'document-title', title: 'Missing document title',
       evidence: 'Lighthouse gave document-title a score of 0.', action: 'Give the page a descriptive title. $(echo untrusted)' }],
  };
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
  const { redact } = auditOptions({ ROUTER_CHEAP_API_KEY: 'mock-provider-key' });
  const options = { outputDir, repo: 'owner/repo', mode: 'fixture', gh, redact, artifact: 'lighthouse-audit-1-1' };
  async function simulateModel({ fail = false } = {}) {
    const mcp = auditMcp(options);
    const request = (method, params) => mcp({ jsonrpc: '2.0', id: 1, method, params });
    const { result: { tools } } = await request('tools/list');
    assert.deepEqual(tools.map(tool => tool.name), ['search', 'publish']);
    const call = (name, args) => request('tools/call', { name, arguments: args });
    assert.equal((await call('publish', analysis)).result.isError, true);
    const search = await call('search', {});
    assert.equal(search.result.isError, undefined);
    assert.equal(JSON.parse(search.result.content[0].text).findings[0].auditId, 'document-title');
    const rejected = await call('publish', { ...analysis, repo: 'other/repo' });
    assert.equal(rejected.result.isError, true);
    const publication = await call('publish', analysis);
    if (fail) assert.equal(publication.result.isError, true);
    else assert.equal(publication.result.isError, undefined);
  }
  await simulateModel({ fail: true });
  assert.equal(issues.length, 1);
  assert.match(await readFile(join(outputDir, 'analysis.md'), 'utf8'), /score of 0/);
  failJournal = false;
  await simulateModel();
  await simulateModel();
  assert.equal(issues.length, 2);
  assert.match(issues[0].title, /^\[EDUCATIONAL\]/);
  assert.match(issues[0].body, /document-title a score of 0/);
  assert.match(issues[0].body, /\$\(echo untrusted\)/);
  assert.match(issues[0].body, /not a confirmed application defect/);
  assert.match(issues[1].body, /issues\/1/);
  assert.match(issues[1].body, /runs\/1/);
  assert.match(issues[1].body, /lighthouse-audit-1-1/);
  assert.doesNotMatch(issues[1].body, /mock-provider-key/);
  assert.doesNotMatch(await readFile(join(outputDir, 'analysis.json'), 'utf8'), /mock-provider-key/);
  await runAuditAgent({ ...options, phase: 'verify' });
});

test('an incompatible or negated nomination does not suppress a new homepage finding', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-adoption-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(metadata));
  await writeFile(join(outputDir, 'lighthouse.json'), JSON.stringify({ requestedUrl: metadata.requestedUrl }));
  const cases = [
    { title: 'Fix document-title', body: 'Page: https://calendar.example/faq' },
    { title: 'Homepage has no document title', body: 'Page: `/faq`' },
    { title: 'Homepage document title missing', body: 'Affected page: [FAQ](/faq)' },
    { title: 'Fix document-titles', body: 'Page: https://calendar.example/' },
    { title: 'Homepage: no missing meta description; favicon is missing', auditId: 'meta-description' },
  ];
  for (const { title, body = '', auditId = 'document-title' } of cases) {
    await t.test(title, async () => {
      await writeFile(join(outputDir, 'findings.json'), JSON.stringify([{ ...findings[0], auditId }]));
      const draft = {
        summary: `Lighthouse found a failing ${auditId} audit.`,
        findings: [{ auditId, title: `Failing ${auditId} audit`, evidence: 'The audit scored 0.',
          action: 'Address the failed homepage audit.', existingIssueNumber: 27 }],
      };
      const issue = { number: 27, title, body, html_url: 'https://github.com/owner/repo/issues/27' };
      const writes = [];
      const gh = async args => {
        if (args.includes('--paginate')) return JSON.stringify([args.at(-1).includes('/comments?') ? [] : [issue]]);
        writes.push(args);
        return 'https://github.com/owner/repo/issues/28\n';
      };
      const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, artifact: 'lighthouse-audit-1-1' };
      await runAuditAgent({ ...options, phase: 'publish', draft });
      assert.equal(writes.length, 2);
      assert.ok(writes.every(args => args[0] === 'issue' && args[1] === 'create'));
      assert.ok(writes[0].at(-1).includes(`:${auditId} -->`));
      assert.match(await readFile(join(outputDir, 'analysis.md'), 'utf8'), /Ignored uncorroborated nomination.*#27/);
    });
  }
});

test('live issue search exposes natural-language candidates without deciding adoption', async t => {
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
    { number: 16, title: 'У главной страницы нет заголовка документа', body: '' },
    { number: 17, title: 'Homepage has no document title', body: 'Page: `/faq`' },
  ];
  const gh = async args => JSON.stringify([args.at(-1).includes('/comments?') ? [] : issues]);
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, artifact: 'lighthouse-audit-1-1' };
  const promptInput = await runAuditAgent({ ...options, phase: 'search' });
  assert.deepEqual(promptInput.issueHistory.map(issue => issue.number), [1, 7, 8, 10, 13, 14, 16]);
});

test('adopting a human issue leaves its text intact, verifies the bot marker and survives a journal failure', async t => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-adoption-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(metadata));
  await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings));
  await writeFile(join(outputDir, 'lighthouse.json'), '{}');
  const draft = {
    summary: 'Lighthouse found a missing document title.',
    findings: [{ auditId: 'document-title', title: 'Missing document title', evidence: 'The audit scored 0.',
      action: 'Give the homepage a descriptive title.', existingIssueNumber: 16 }],
  };
  const plan = planAudit({ metadata, findings, issues: [] });
  const issueUrl = 'https://github.com/owner/repo/issues/16';
  const issueApiUrl = 'https://api.github.com/repos/owner/repo/issues/16';
  const humanBody = 'Контекст и обсуждение команды.';
  const issue = { number: 16, title: 'У главной страницы нет заголовка документа', state: 'closed',
    body: humanBody, html_url: issueUrl };
  const issues = [issue];
  const comments = [{ body: plan.findings[0].marker, issue_url: issueApiUrl, user: { login: 'someone', type: 'User' } }];
  let failJournal = true;
  const gh = async args => {
    if (args.includes('--paginate')) {
      const endpoint = args.at(-1);
      if (endpoint === 'repos/owner/repo/issues/comments?per_page=100') {
        return JSON.stringify(comments.map(comment => [comment]));
      }
      return JSON.stringify([endpoint.includes('/comments?') ? [] : issues]);
    }
    if (args[1] === 'comment') {
      assert.deepEqual(args.slice(0, 5), ['issue', 'comment', '16', '--repo', 'owner/repo']);
      const html_url = `${issueUrl}#issuecomment-2`;
      comments.push({ body: args.at(-1), issue_url: issueApiUrl, html_url,
        user: { login: 'github-actions[bot]', id: 41898282, type: 'Bot' },
        performed_via_github_app: { slug: 'github-actions' } });
      return html_url;
    }
    assert.deepEqual(args.slice(0, 4), ['issue', 'create', '--repo', 'owner/repo']);
    const body = args.at(-1);
    assert.match(body, /Existing task: .*issues\/16/);
    if (failJournal) throw new Error('GitHub refused the journal');
    const journalUrl = 'https://github.com/owner/repo/issues/17';
    issues.push({ number: 17, body, html_url: journalUrl });
    return journalUrl;
  };
  const options = { outputDir, repo: 'owner/repo', mode: 'live', gh, artifact: 'lighthouse-audit-1-1' };
  const search = await runAuditAgent({ ...options, phase: 'search' });
  assert.equal(search.findings[0].existing, null); // the copied marker in a human comment does not count
  await assert.rejects(runAuditAgent({ ...options, phase: 'publish', draft }), /refused the journal/);
  assert.equal(issue.body, humanBody);
  assert.ok(comments[1].body.includes(plan.findings[0].marker));
  issue.title = 'Retitled by a maintainer';
  failJournal = false;
  const repeat = await runAuditAgent({ ...options, phase: 'search' });
  assert.equal(repeat.findings[0].existing, issue.number);
  await runAuditAgent({ ...options, phase: 'publish', draft });
  await runAuditAgent({ ...options, phase: 'verify' });
  const published = JSON.parse(await readFile(join(outputDir, 'publication.json'), 'utf8'));
  assert.deepEqual(published.findingUrls, [issueUrl]);
  assert.equal(comments.length, 2); // one human comment and one bot marker, even after retry
  assert.equal(issues.length, 2);

  issues.push({ number: 18, body: plan.findings[0].marker });
  await assert.rejects(runAuditAgent({ ...options, phase: 'verify' }), /multiple issues have marker/i);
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
    artifact: 'lighthouse-audit-1-1' };
  await collectAudit({ mode: 'live', outputDir }); // missing APP_URL, no external request
  await runAuditAgent({ ...options, phase: 'no-data' });
  // A missing key can leave no output; a failed provider can leave invalid output.
  await writeFile(join(outputDir, 'analysis.json'), 'malformed');
  await runAuditAgent({ ...options, phase: 'no-data' });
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
  await assert.rejects(runAuditAgent({ ...options, phase: 'no-data' }), /requires a failed collection/);
  const publish = { ...options, phase: 'publish', draft: { summary: 'None of the selected audits failed.', findings: [] } };
  await runAuditAgent(publish);
  await runAuditAgent(publish);
  assert.equal(issues.length, 1);
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /\*\*valid-no-findings\*\*/);
  assert.match(comments[0].body, /valid report had no failures among the selected audits/);
});

test('OpenCode dispatches the simulated provider’s scoped GH tool calls', {
  skip: !process.env.AUDIT_OPENCODE_TEST_CLI,
  timeout: 60_000,
}, async t => {
  const location = await mkdtemp(join(tmpdir(), 'audit-opencode-'));
  t.after(() => rm(location, { recursive: true, force: true }));
  const outputDir = join(location, '.audit-results');
  await collectAudit({ mode: 'fixture', outputDir, runUrl: metadata.runUrl });
  const statePath = join(location, 'mock-github.json');
  await writeFile(statePath, JSON.stringify({ issues: [], calls: [] }));
  const broker = `
    import { createInterface } from 'node:readline';
    import { readFile, writeFile } from 'node:fs/promises';
    import { auditOptions } from ${JSON.stringify(new URL('./audit-agent.mjs', import.meta.url).href)};
    import { serveAuditMcp } from ${JSON.stringify(new URL('./audit-mcp.mjs', import.meta.url).href)};
    const gh = async args => {
      const state = JSON.parse(await readFile(${JSON.stringify(statePath)}, 'utf8'));
      state.calls.push(args.slice(0, 2));
      let response;
      if (args[0] === 'api' && args[1] === '--paginate') {
        response = JSON.stringify([args.at(-1).includes('/comments?') ? [] : state.issues]);
      } else if (args[0] === 'issue' && args[1] === 'create' && args[3] === 'owner/repo') {
        const number = state.issues.length + 1;
        response = 'https://github.com/owner/repo/issues/' + number;
        state.issues.push({ number, body: args.at(-1), html_url: response });
      } else throw Error('Unexpected gh invocation');
      await writeFile(${JSON.stringify(statePath)}, JSON.stringify(state));
      return response;
    };
    await serveAuditMcp(createInterface({ input: process.stdin }), { ...auditOptions(process.env), gh });
  `;
  const modelCalls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    const tools = (body.tools ?? []).map(tool => tool.name);
    const roleTools = body.input.filter(item => item.type === 'function_call_output').length;
    if (tools.length) modelCalls.push({ tools, roleTools });
    const name = roleTools === 0 ? 'audit_gh_search' : 'audit_gh_publish';
    const args = roleTools === 0 ? {} : { summary: 'Synthetic missing document title.', findings: [
      { auditId: 'document-title', title: 'Missing title', evidence: 'The synthetic audit gives a binary score of 0.', action: 'Supply a title.' },
    ] };
    const call = tools.includes(name) && roleTools < 2;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    let sequence = 0;
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: sequence++, ...data })}\n\n`);
    const response = { id: `resp_${roleTools}`, object: 'response', created_at: 0, status: 'in_progress',
      model: 'gpt-6.1-sol', output: [] };
    send('response.created', { response });
    let item;
    if (call) {
      item = { type: 'function_call', id: `fc_${name}`, call_id: `call_${name}`, name, arguments: '', status: 'in_progress' };
      send('response.output_item.added', { output_index: 0, item });
      item.arguments = JSON.stringify(args);
      send('response.function_call_arguments.delta', { output_index: 0, item_id: item.id, delta: item.arguments });
      send('response.function_call_arguments.done', { output_index: 0, item_id: item.id, name, arguments: item.arguments });
    } else {
      const part = { type: 'output_text', text: '', annotations: [] };
      item = { type: 'message', id: 'msg_audit', role: 'assistant', content: [], status: 'in_progress' };
      send('response.output_item.added', { output_index: 0, item });
      send('response.content_part.added', { output_index: 0, content_index: 0, item_id: item.id, part });
      part.text = 'Audit simulation finished.';
      send('response.output_text.delta', { output_index: 0, content_index: 0, item_id: item.id, delta: part.text, logprobs: [] });
      send('response.content_part.done', { output_index: 0, content_index: 0, item_id: item.id, part });
      item.content = [part];
    }
    item.status = 'completed';
    send('response.output_item.done', { output_index: 0, item });
    send('response.completed', { response: { ...response, status: 'completed', output: [item],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const config = JSON.parse(await readFile(new URL('../.github/opencode-audit-mcp.json', import.meta.url), 'utf8'));
  await mkdir(join(location, 'scripts'));
  await writeFile(join(location, 'scripts', 'audit-mcp.mjs'), broker);
  const shared = JSON.parse(await readFile(new URL('../.github/opencode.json', import.meta.url), 'utf8'));
  const provider = shared.providers.routercheap;
  provider.settings.baseURL = `http://127.0.0.1:${server.address().port}/v1`;
  const agents = join(location, '.opencode', 'agents');
  await mkdir(agents, { recursive: true });
  await writeFile(join(agents, 'audit.md'), await readFile(new URL('../.github/agents/audit.md', import.meta.url)));
  await writeFile(join(location, '.opencode', 'opencode.json'), JSON.stringify({ ...shared, ...config }));
  const env = { ...process.env, ROUTER_CHEAP_API_KEY: 'mock-provider-key', GH_TOKEN: 'mock-github-token',
    AUDIT_MODE: 'fixture', AUDIT_OUTPUT_DIR: outputDir, GH_REPO: 'owner/repo', GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1',
    XDG_CONFIG_HOME: location, XDG_DATA_HOME: location, XDG_STATE_HOME: location, XDG_CACHE_HOME: location };
  const prompt = await readFile(new URL('../.github/prompts/audit.md', import.meta.url));
  for (let run = 0; run < 2; run += 1) {
    const result = promisify(execFile)(process.env.AUDIT_OPENCODE_TEST_CLI,
      ['run', '--standalone', '--auto', '--archived', '--log-level', 'none', '--agent', 'audit', '--model', 'routercheap/gpt-6.1-sol'],
      { cwd: location, env, timeout: 25_000 });
    result.child.stdin.end(prompt);
    const { stdout, stderr } = await result;
    const { issues, calls } = JSON.parse(await readFile(statePath, 'utf8'));
    assert.equal(issues.length, 2, `${stdout}\n${stderr}\n${JSON.stringify(modelCalls)}`);
    assert.equal(calls.filter(([verb]) => verb === 'issue').length, 2);
  }
  assert.equal(modelCalls.filter(({ roleTools }) => roleTools === 2).length, 2);
  assert.ok(modelCalls.every(({ tools }) => tools.includes('audit_gh_search') && tools.includes('audit_gh_publish') &&
    !tools.some(tool => ['shell', 'bash', 'execute', 'edit', 'write', 'question'].includes(tool))));
});
