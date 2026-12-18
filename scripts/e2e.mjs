// Браузерный E2E (тикет #30, ADR-0008): собрать фронт, поднять реальный стек —
// эфемерный Postgres, backend (spring-boot:run) и vite preview — дождаться
// готовности, прогнать Playwright (один headless Chromium, один happy-path
// сценарий в e2e/), погасить стек — в том числе при сбое и Ctrl+C.
//
// По образцу scripts/api-contract.mjs: порты у Postgres, backend и preview —
// случайные свободные, прогон не конфликтует с dev-окружением (docker compose
// postgres на 5432, backend на 8080, preview на 4173); каждый прогон стартует
// с чистой базой — контейнер --rm гасится вместе со стеком.
//
// Адреса для Playwright передаются окружением: E2E_BASE_URL — собранный
// vite preview (его прокси /api → backend настраивается через
// CALENDAR_BACKEND_ORIGIN, см. frontend/vite.config.ts) и E2E_API_URL —
// backend напрямую (подготовка Типа встречи прямыми API-запросами, ADR-0008).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Синхронно с образом postgres в docker-compose.yml. */
const POSTGRES_IMAGE = 'postgres:16-alpine';

const PG_WAIT_TIMEOUT_MS = 60_000;
const BACKEND_WAIT_TIMEOUT_MS = 300_000;
const FRONT_WAIT_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 1_000;
/** Последние строки журналов процессов для отчёта о сбое. */
const LOG_TAIL_LINES = 100;

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pgName = 'calendar-e2e-postgres';
const isWindows = process.platform === 'win32';
// Прямые вызовы через node: кросс-платформенно без shell и .cmd-шимов
const viteJs = path.join(root, 'frontend', 'node_modules', 'vite', 'bin', 'vite.js');
const playwrightCli = path.join(root, 'e2e', 'node_modules', '@playwright', 'test', 'cli.js');

/** Backend и preview, поднятые сейчас, — чтобы обработчик сигнала мог их погасить. */
let activeBackend = null;
let activePreview = null;

function log(message) {
  console.error(`e2e: ${message}`);
}

/** Разовый процесс; при ошибке запуска — понятное сообщение и выход. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'pipe', ...options });
  if (result.error?.code === 'ENOENT') {
    log(`не найден «${command}» — запусти mise install`);
    process.exit(1);
  }
  return result;
}

/** Docker — обязательное условие прогона (Postgres поднимается контейнером). */
function requireDocker() {
  const result = run('docker', ['info', '--format', 'ok']);
  if (result.status !== 0) {
    log('Docker недоступен — запусти Docker Desktop (или dockerd) и повтори.');
    process.exit(1);
  }
}

/** Зависимости workspace на месте (pnpm install после mise install). */
function requireWorkspaceDeps() {
  for (const file of [viteJs, playwrightCli]) {
    if (!existsSync(file)) {
      log(`не найден ${path.relative(root, file)} — запусти pnpm install`);
      process.exit(1);
    }
  }
}

/** Браузер для Playwright: идемпотентно ставит headless Chromium. */
function installChromium() {
  log('playwright: проверяем headless Chromium (playwright install chromium)');
  const result = run(process.execPath, [playwrightCli, 'install', 'chromium'], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    log('не удалось установить Chromium — см. вывод playwright выше');
    process.exit(1);
  }
}

/** Случайный свободный TCP-порт на localhost. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Эфемерный Postgres: --rm + случайный порт хоста (-P), чистая база на каждый прогон. */
function startPostgres() {
  run('docker', ['rm', '-f', pgName]); // хвост предыдущего падения, если был
  const started = run('docker', [
    'run', '-d', '--rm', '--name', pgName,
    '-e', 'POSTGRES_DB=calendar',
    '-e', 'POSTGRES_USER=calendar',
    '-e', 'POSTGRES_PASSWORD=calendar',
    '-P', // случайный свободный порт хоста
    POSTGRES_IMAGE,
  ]);
  if (started.status !== 0) {
    log('не удалось запустить контейнер Postgres');
    process.stdout.write(started.stdout);
    process.stderr.write(started.stderr);
    process.exit(1);
  }
  const mapping = run('docker', ['port', pgName, '5432/tcp']).stdout.toString().trim();
  const port = Number(mapping.split('\n')[0].split(':').pop());
  if (!Number.isInteger(port) || port <= 0) {
    log(`не удалось определить порт Postgres («${mapping}»)`);
    process.exit(1);
  }
  return { name: pgName, port };
}

async function waitPostgres(pg) {
  const deadline = Date.now() + PG_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const ready = run('docker', ['exec', pg.name, 'pg_isready', '-U', 'calendar', '-d', 'calendar']);
    if (ready.status === 0) return;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error('Postgres не готов за отведённое время');
}

/** Журнал долгоживущего процесса копится; хвост — для отчёта о сбое. */
function collectLogs(child, logs) {
  for (const stream of [child.stdout, child.stderr]) {
    let buffer = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        logs.push(line);
        if (logs.length > LOG_TAIL_LINES) logs.shift();
      }
    });
  }
}

/** Убить дерево процессов (Windows — taskkill /T; POSIX — SIGTERM группе). */
function stopTree(proc) {
  if (!proc || proc.stopped || proc.child.exitCode !== null) return;
  proc.stopped = true;
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(proc.child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-proc.child.pid, 'SIGTERM');
    } catch {
      // процесс уже завершён
    }
  }
}

function printTail(label, proc) {
  if (!proc) return;
  console.error(`— Последние строки журнала ${label} —`);
  console.error(proc.logs.join('\n'));
}

/** Backend на случайном порту с указкой на эфемерный Postgres. */
function startBackend(pgPort, port) {
  const env = {
    ...process.env,
    SERVER_PORT: String(port),
    SPRING_DATASOURCE_URL: `jdbc:postgresql://127.0.0.1:${pgPort}/calendar`,
    SPRING_DATASOURCE_USERNAME: 'calendar',
    SPRING_DATASOURCE_PASSWORD: 'calendar',
  };
  const child = isWindows
    // Windows: .cmd запускается только через shell; команда одной строкой —
    // Node не экранирует args при shell: true (DEP0190).
    ? spawn('mvnw.cmd spring-boot:run', {
        cwd: path.join(root, 'backend'),
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: true,
      })
    // POSIX: detached — отдельная группа процессов, чтобы убить дерево
    // mvnw → maven → java разом.
    : spawn('./mvnw', ['spring-boot:run'], {
        cwd: path.join(root, 'backend'),
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
  const logs = [];
  collectLogs(child, logs);
  return { child, logs, stopped: false };
}

/** Собранный фронт: vite preview на случайном порту; прокси /api → backend
 *  настраивается через CALENDAR_BACKEND_ORIGIN (frontend/vite.config.ts). */
function startPreview(port, backendPort) {
  const child = spawn(
    process.execPath,
    [viteJs, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    {
      cwd: path.join(root, 'frontend'),
      env: { ...process.env, CALENDAR_BACKEND_ORIGIN: `http://127.0.0.1:${backendPort}` },
      stdio: ['ignore', 'pipe', 'pipe'],
      // POSIX: detached — группа процессов для kill-дерева (как у backend)
      detached: !isWindows,
    },
  );
  const logs = [];
  collectLogs(child, logs);
  return { child, logs, stopped: false };
}

/** Дождаться 200 от URL; ранний выход процесса — сбой с хвостом журнала. */
async function waitReady(name, url, proc, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      printTail(name, proc);
      throw new Error(`${name} завершился с кодом ${proc.child.exitCode} до готовности`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) {
        log(`${name} готов: ${url}`);
        return;
      }
    } catch {
      // ещё не поднялся — ждём дальше
    }
    await sleep(POLL_INTERVAL_MS);
  }
  printTail(name, proc);
  throw new Error(`${name} не готов за отведённое время`);
}

/** Playwright: один headless Chromium, один happy-path сценарий (e2e/). */
async function runPlaywright(frontPort, backendPort) {
  const child = spawn(
    process.execPath,
    [playwrightCli, 'test'],
    {
      cwd: path.join(root, 'e2e'),
      env: {
        ...process.env,
        E2E_BASE_URL: `http://127.0.0.1:${frontPort}`,
        E2E_API_URL: `http://127.0.0.1:${backendPort}/api/calendar`,
      },
      stdio: 'inherit',
    },
  );
  const [code] = await new Promise((resolve) => {
    child.on('exit', (statusCode, signal) => resolve([statusCode ?? (signal ? 130 : 1)]));
    // playwright не запустился — exit может не прийти; ошибка уже напечатана Node'ом
    child.on('error', () => resolve([1]));
  });
  return code;
}

/** Погасить стек целиком; безопасно вызывать повторно. */
function teardownStack() {
  stopTree(activeBackend);
  activeBackend = null;
  stopTree(activePreview);
  activePreview = null;
  run('docker', ['rm', '-f', pgName]);
}

async function main() {
  requireDocker();
  requireWorkspaceDeps();
  installChromium();

  // Собранный фронт для preview (ADR-0008: preview, не dev-сервер — ближе к
  // продакшену). Без tsc: типы фронта проверяет frontend:typecheck в check.
  log('frontend: vite build');
  const build = run(process.execPath, [viteJs, 'build'], {
    cwd: path.join(root, 'frontend'),
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    log('vite build завершился с ошибкой');
    process.exit(1);
  }

  const pg = startPostgres();
  log(`Postgres: ${POSTGRES_IMAGE} на порту ${pg.port}`);
  await waitPostgres(pg);

  let backend = null;
  let preview = null;
  try {
    const backendPort = await freePort();
    backend = startBackend(pg.port, backendPort);
    activeBackend = backend;
    log('backend: запускаем spring-boot:run (компиляция + старт — до пары минут)');
    await waitReady(
      'backend',
      `http://127.0.0.1:${backendPort}/api/calendar/actuator/health`,
      backend,
      BACKEND_WAIT_TIMEOUT_MS,
    );

    const frontPort = await freePort();
    preview = startPreview(frontPort, backendPort);
    activePreview = preview;
    log(`frontend: vite preview на порту ${frontPort} (прокси /api → backend:${backendPort})`);
    await waitReady('frontend', `http://127.0.0.1:${frontPort}/`, preview, FRONT_WAIT_TIMEOUT_MS);
    // Прокси /api → backend — часть стека: проверяем до запуска браузера
    await waitReady(
      'frontend proxy',
      `http://127.0.0.1:${frontPort}/api/calendar/actuator/health`,
      preview,
      FRONT_WAIT_TIMEOUT_MS,
    );

    const code = await runPlaywright(frontPort, backendPort);
    if (code === 0) {
      log('Playwright: сквозной сценарий пройден');
      process.exitCode = 0;
    } else {
      printTail('backend', backend);
      printTail('frontend', preview);
      log(`Playwright завершился с кодом ${code}`);
      process.exitCode = 1;
    }
  } finally {
    teardownStack();
    log('стек погашен');
  }
}

// Гасим стек и по Ctrl+C, а не только по выходу из main.
let tearingDown = false;
function teardownAndExit(signal) {
  if (tearingDown) return;
  tearingDown = true;
  log(`получен ${signal} — гасим стек`);
  teardownStack();
  process.exit(130);
}
process.on('SIGINT', () => teardownAndExit('SIGINT'));
process.on('SIGTERM', () => teardownAndExit('SIGTERM'));

main().catch((error) => {
  log(error?.stack ?? error);
  process.exitCode = 1;
});
