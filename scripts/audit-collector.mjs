import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const fixture = new URL('./fixtures/lighthouse-educational.json', import.meta.url);
const auditIds = ['document-title', 'html-has-lang', 'meta-description', 'image-alt', 'button-name', 'link-name', 'color-contrast'];
const lighthouseVersion = (await readFile(new URL('../mise.toml', import.meta.url), 'utf8')).match(/^"npm:lighthouse" = "([^"]+)"$/m)[1];

export async function collectAudit({ mode, outputDir, appUrl, runUrl = null, sha = null,
  runLighthouse, healthTimeoutMs = 300_000, requestTimeoutMs = 15_000, healthPollMs = 10_000 }) {
  await mkdir(outputDir, { recursive: true });
  const result = {
    schemaVersion: 1, mode, educational: mode === 'fixture', runUrl, sha,
    startedAt: new Date().toISOString(), status: 'no-data',
    requestedUrl: null, finalUrl: null,
    lighthouseVersion, profile: 'desktop preset; simulated throttling; Lighthouse defaults pinned by version',
    selectedAuditIds: auditIds,
  };
  const save = async () => {
    await writeFile(join(outputDir, 'metadata.json'), JSON.stringify(result, null, 2));
  };
  await save();
  try {
    let reportPath;
    if (mode === 'fixture') {
      reportPath = join(outputDir, 'fixture.json');
      await copyFile(fixture, reportPath);
    } else if (mode === 'live') {
      if (!appUrl) throw new Error('APP_URL is required');
      const url = new URL(appUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('APP_URL must be an HTTP(S) application origin without credentials, path, query or fragment');
      }
      result.requestedUrl = url.href;
      await save();
      const deadline = Date.now() + healthTimeoutMs;
      let ready = false;
      while (Date.now() < deadline) {
        try {
          const health = await fetch(new URL('/api/calendar/actuator/health', url), {
            signal: AbortSignal.timeout(Math.max(1, Math.min(requestTimeoutMs, deadline - Date.now()))),
          });
          if (!health.ok || (await health.json()).status !== 'UP') throw new Error(`Backend not UP (HTTP ${health.status})`);
          ready = true;
          break;
        } catch (error) {
          await writeFile(join(outputDir, 'health.log'), `${new Date().toISOString()} ${error.message}\n`, { flag: 'a' });
          await delay(Math.max(0, Math.min(healthPollMs, deadline - Date.now())));
        }
      }
      if (!ready) throw new Error('Backend readiness deadline exceeded');
      const home = await fetch(url, { signal: AbortSignal.timeout(requestTimeoutMs) });
      await home.body?.cancel();
      if (!home.ok) throw new Error(`Homepage HTTP ${home.status}`);
      reportPath = join(outputDir, 'lighthouse.json');
      await runLighthouse({ url: url.href, jsonPath: reportPath, htmlPath: join(outputDir, 'lighthouse.html') });
    } else throw new Error('Unknown audit mode');
    const report = JSON.parse(await readFile(reportPath, 'utf8'));
    if (report.runtimeError) throw new Error(`Lighthouse runtimeError: ${report.runtimeError.code}: ${report.runtimeError.message}`);
    if (report.lighthouseVersion !== lighthouseVersion || !Number.isFinite(Date.parse(report.fetchTime))) {
      throw new Error('Invalid Lighthouse version or fetchTime');
    }
    const finalUrl = new URL(report.finalDisplayedUrl ?? report.finalUrl);
    if (mode === 'live') {
      if (report.requestedUrl !== result.requestedUrl || finalUrl.href !== result.requestedUrl) {
        throw new Error('Lighthouse report does not describe the requested application homepage');
      }
      if (!(await readFile(join(outputDir, 'lighthouse.html'), 'utf8')).trim()) throw new Error('Empty Lighthouse HTML');
    }
    for (const id of auditIds) {
      const audit = report.audits?.[id];
      if (!audit || audit.id !== id || typeof audit.title !== 'string' ||
          !((audit.scoreDisplayMode === 'binary' && [0, 1].includes(audit.score)) ||
            (audit.scoreDisplayMode === 'notApplicable' && audit.score === null))) {
        throw new Error(`Missing or invalid selected audit: ${id}`);
      }
    }
    const findings = auditIds.filter(id => report.audits[id].score === 0).map(id => ({ auditId: id, ...report.audits[id] }));
    result.requestedUrl = report.requestedUrl;
    result.finalUrl = finalUrl.href;
    result.reportFetchTime = report.fetchTime;
    result.runWarnings = report.runWarnings ?? [];
    result.status = findings.length ? 'valid-findings' : 'valid-no-findings';
    await writeFile(join(outputDir, 'findings.json'), JSON.stringify(findings, null, 2));
  } catch (error) {
    result.status = 'no-data';
    result.error = error.message;
  }
  result.finishedAt = new Date().toISOString();
  await save();
  return result;
}

async function runLighthouseCli({ url, jsonPath, htmlPath }) {
  const args = [url, '--preset=desktop', '--throttling-method=simulate',
    '--only-categories=accessibility,best-practices,seo,performance',
    '--output=json', '--output=html', `--output-path=${jsonPath.replace(/\.json$/, '')}`,
    '--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage', '--max-wait-for-load=45000'];
  const logPath = join(process.env.AUDIT_OUTPUT_DIR ?? '.audit-results', 'lighthouse.log');
  await new Promise((resolve, reject) => {
    const child = spawn('lighthouse', args, { timeout: 240_000, windowsHide: true });
    const logs = [];
    child.stdout.on('data', chunk => logs.push(chunk));
    child.stderr.on('data', chunk => logs.push(chunk));
    child.once('error', reject);
    child.once('close', async code => {
      try {
        await writeFile(logPath, Buffer.concat(logs));
        if (code !== 0) throw new Error(`Lighthouse exited ${code}`);
        // Multiple output formats receive report extensions from Lighthouse CLI.
        await copyFile(jsonPath.replace(/\.json$/, '.report.json'), jsonPath);
        await copyFile(jsonPath.replace(/\.json$/, '.report.html'), htmlPath);
        resolve();
      } catch (error) { reject(error); }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const result = await collectAudit({
    mode: env.GITHUB_EVENT_NAME === 'schedule' ? 'live' : (env.AUDIT_MODE ?? 'live'),
    outputDir: env.AUDIT_OUTPUT_DIR ?? '.audit-results', appUrl: env.APP_URL,
    runUrl: env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null,
    sha: env.GITHUB_SHA ?? null, runLighthouse: runLighthouseCli,
  });
  const summary = `## Scheduled Lighthouse audit\n\nMode: ${result.mode}${result.educational ? ' (EDUCATIONAL, not application evidence)' : ''}\n\nResult: ${result.status}\n\nSee audit artifact: metadata.json, findings.json and available raw reports/logs.\n`;
  console.log(summary);
  if (env.GITHUB_STEP_SUMMARY) await writeFile(env.GITHUB_STEP_SUMMARY, summary, { flag: 'a' });
  if (result.status === 'no-data') process.exitCode = 1;
}
