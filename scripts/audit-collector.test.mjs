import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir as systemTmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectAudit } from './audit-collector.mjs';

const tmpdir = () => join(systemTmpdir(), 'opencode');
await mkdir(tmpdir(), { recursive: true });

test('educational input preserves source and produces a clearly separated concrete finding', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  const result = await collectAudit({ mode: 'fixture', outputDir, runUrl: 'https://github.com/example/actions/runs/1', sha: 'abc' });
  assert.equal(result.status, 'valid-findings');
  const metadata = JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8'));
  assert.equal(metadata.educational, true);
  assert.equal(metadata.runUrl, 'https://github.com/example/actions/runs/1');
  assert.equal(metadata.sha, 'abc');
  assert.equal(metadata.requestedUrl, 'https://educational.invalid/');
  const findings = JSON.parse(await readFile(join(outputDir, 'findings.json'), 'utf8'));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].auditId, 'document-title');
  assert.equal(findings[0].score, 0);
  assert.match(findings[0].title, /title/i);
  assert.match(await readFile(join(outputDir, 'fixture.json'), 'utf8'), /EDUCATIONAL/);
});

test('a Lighthouse runtimeError is no-data even when all selected audits look successful', async t => {
  const server = createServer((req, res) => res.end(req.url.includes('health') ? '{"status":"UP"}' : 'Calendar')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}/`;
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  const result = await collectAudit({ mode: 'live', appUrl, outputDir,
    runLighthouse: async ({ jsonPath, htmlPath }) => {
      const report = JSON.parse(await readFile(new URL('./fixtures/lighthouse-educational.json', import.meta.url), 'utf8'));
      report.requestedUrl = appUrl;
      report.finalDisplayedUrl = appUrl;
      report.audits['document-title'].score = 1;
      report.runtimeError = { code: 'NO_FCP', message: 'The page did not paint any content.' };
      await writeFile(jsonPath, JSON.stringify(report));
      await writeFile(htmlPath, 'Diagnostic report');
    },
  });
  assert.equal(result.status, 'no-data');
  assert.match(result.error, /NO_FCP/);
  assert.match(await readFile(join(outputDir, 'lighthouse.json'), 'utf8'), /NO_FCP/);
});

test('missing APP_URL produces durable no-data diagnostics rather than a successful empty audit', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  const result = await collectAudit({ mode: 'live', outputDir, appUrl: '' });
  assert.equal(result.status, 'no-data');
  assert.match(result.error, /APP_URL/);
  const metadata = JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8'));
  assert.equal(metadata.educational, false);
  assert.equal(metadata.status, 'no-data');
});

test('live waits for backend UP using only GET and keeps a valid zero-finding report', async t => {
  const requests = [];
  let healthAttempts = 0;
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    if (req.url === '/api/calendar/actuator/health') {
      res.end(JSON.stringify({ status: ++healthAttempts === 1 ? 'DOWN' : 'UP' }));
    } else res.end('<!doctype html><title>Calendar</title>');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}/`;
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  const result = await collectAudit({
    mode: 'live', appUrl, outputDir, healthPollMs: 1,
    runLighthouse: async ({ url, jsonPath, htmlPath }) => {
      assert.equal(url, appUrl);
      assert.ok(healthAttempts >= 2);
      const report = JSON.parse(await readFile(new URL('./fixtures/lighthouse-educational.json', import.meta.url), 'utf8'));
      report.requestedUrl = appUrl;
      report.finalDisplayedUrl = appUrl;
      report.audits['document-title'].score = 1;
      await writeFile(jsonPath, JSON.stringify(report));
      await writeFile(htmlPath, '<html>Lighthouse test report</html>');
    },
  });
  assert.equal(result.status, 'valid-no-findings');
  assert.equal(result.educational, false);
  assert.equal(result.finalUrl, appUrl);
  assert.deepEqual(JSON.parse(await readFile(join(outputDir, 'findings.json'), 'utf8')), []);
  assert.ok(requests.includes('GET /'));
  assert.ok(requests.every(request => request.startsWith('GET ')));
  assert.match(await readFile(join(outputDir, 'lighthouse.html'), 'utf8'), /Lighthouse/);
});

test('incomplete or mismatched Lighthouse evidence cannot claim a successful audit', async t => {
  const server = createServer((req, res) => res.end(req.url.includes('health') ? '{"status":"UP"}' : 'Calendar')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}/`;
  for (const invalid of ['wrong-version', 'wrong-page', 'audit-error', 'missing-score', 'missing-html']) {
    await t.test(invalid, async () => {
      const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
      const result = await collectAudit({ mode: 'live', appUrl, outputDir,
        runLighthouse: async ({ jsonPath, htmlPath }) => {
          const report = JSON.parse(await readFile(new URL('./fixtures/lighthouse-educational.json', import.meta.url), 'utf8'));
          report.requestedUrl = appUrl;
          report.finalDisplayedUrl = appUrl;
          if (invalid === 'wrong-version') report.lighthouseVersion = '12.0.0';
          if (invalid === 'wrong-page') report.finalDisplayedUrl = `${appUrl}login`;
          if (invalid === 'audit-error') report.audits['document-title'].scoreDisplayMode = 'error';
          if (invalid === 'missing-score') delete report.audits['document-title'].score;
          await writeFile(jsonPath, JSON.stringify(report));
          if (invalid !== 'missing-html') await writeFile(htmlPath, 'Diagnostic report');
        },
      });
      assert.equal(result.status, 'no-data');
      assert.ok(result.error);
    });
  }
});

test('CLI succeeds for fixture but schedule forcibly uses live and exits nonzero without APP_URL', async () => {
  for (const event of ['workflow_dispatch', 'schedule']) {
    const outputDir = await mkdtemp(join(tmpdir(), 'audit-cli-'));
    let exitCode = 0;
    try {
      await promisify(execFile)(process.execPath, ['scripts/audit-collector.mjs'], {
        env: { ...process.env, GITHUB_EVENT_NAME: event, AUDIT_MODE: 'fixture', AUDIT_OUTPUT_DIR: outputDir, APP_URL: '' },
      });
    } catch (error) { exitCode = error.code; }
    assert.equal(exitCode, event === 'schedule' ? 1 : 0);
    const metadata = JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8'));
    assert.equal(metadata.mode, event === 'schedule' ? 'live' : 'fixture');
  }
});

test('invalid URL and unavailable backend never invoke Lighthouse', async t => {
  for (const appUrl of ['', 'file:///calendar', 'https://user:secret@example.com/', 'https://example.com/owner', 'http://127.0.0.1:1/']) {
    await t.test(appUrl || 'empty', async () => {
      const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
      let invoked = false;
      const result = await collectAudit({ mode: 'live', appUrl, outputDir, healthTimeoutMs: 20, requestTimeoutMs: 10, healthPollMs: 1,
        runLighthouse: async () => { invoked = true; },
      });
      assert.equal(result.status, 'no-data');
      assert.equal(invoked, false);
      assert.ok(result.startedAt);
      assert.ok(result.finishedAt);
    });
  }
});

test('collection exit and absent or malformed JSON preserve no-data diagnostics', async t => {
  const server = createServer((req, res) => res.end(req.url.includes('health') ? '{"status":"UP"}' : 'Calendar')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const appUrl = `http://127.0.0.1:${server.address().port}/`;
  for (const failure of ['exit', 'missing-json', 'malformed-json']) {
    await t.test(failure, async () => {
      const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
      const result = await collectAudit({ mode: 'live', appUrl, outputDir,
        runLighthouse: async ({ jsonPath }) => {
          if (failure === 'exit') throw new Error('Lighthouse exited 1');
          if (failure === 'malformed-json') await writeFile(jsonPath, '{broken');
        },
      });
      assert.equal(result.status, 'no-data');
      assert.ok(result.error);
      assert.equal(JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8')).status, 'no-data');
    });
  }
});

test('failure to persist findings does not leave a valid status in metadata', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
  await mkdir(join(outputDir, 'findings.json'));
  const result = await collectAudit({ mode: 'fixture', outputDir });
  assert.equal(result.status, 'no-data');
  assert.equal(JSON.parse(await readFile(join(outputDir, 'metadata.json'), 'utf8')).status, 'no-data');
});

test('HTTP success without backend UP and a failed homepage remain no-data', async t => {
  for (const scenario of ['backend-down', 'homepage-error', 'health-timeout']) {
    await t.test(scenario, async t => {
      const server = createServer((req, res) => {
        if (scenario === 'health-timeout') return;
        if (req.url.includes('health')) res.end(JSON.stringify({ status: scenario === 'backend-down' ? 'DOWN' : 'UP' }));
        else { res.statusCode = 503; res.end('Not ready'); }
      }).listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => { server.closeAllConnections(); server.close(); });
      const outputDir = await mkdtemp(join(tmpdir(), 'audit-test-'));
      let invoked = false;
      const result = await collectAudit({ mode: 'live', outputDir,
        appUrl: `http://127.0.0.1:${server.address().port}/`,
        healthTimeoutMs: 50, requestTimeoutMs: 20, healthPollMs: 1,
        runLighthouse: async () => { invoked = true; },
      });
      assert.equal(result.status, 'no-data');
      assert.equal(invoked, false);
      assert.ok(result.error);
      if (scenario !== 'homepage-error') assert.ok((await readFile(join(outputDir, 'health.log'), 'utf8')).length > 0);
    });
  }
});
