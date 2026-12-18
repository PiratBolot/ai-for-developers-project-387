// Конформанс контракта (тикет #26, решение #1): поднять Postgres и backend,
// дождаться готовности, прогнать schemathesis по сгенерированному OpenAPI
// (api/generated/openapi.yaml — зеркало TypeSpec, за дрейфом следит api:drift),
// погасить стек — в том числе при сбое и Ctrl+C.
//
// Что проверяет schemathesis (спека #23, ADR-0008; выжимка возможностей —
// в research-ветке research/schemathesis-capabilities, тикет #13, в main не входит):
// негативные входы отклоняются 4xx, коды/Content-Type/схемы тел как заявлено в TypeSpec,
// отсутствие 5xx, stateful-цепочки «создал → прочитал» (связи между операциями —
// см. prepareSchema: TypeSpec пока не декларирует OpenAPI links).
//
// Решения по состоянию (спека #23, Testing Decisions):
// - без API-сброса: Postgres — эфемерный контейнер на случайном порту, каждый прогон
//   стартует с чистой базой и гасится вместе со стеком;
// - коллизий stateful-эксплорера с ограничениями нет: у генерируемых сущностей
//   (Типы встреч) нет уникальных ограничений, а --generation-unique-inputs
//   убирает дубликаты входов внутри фазы;
// - порты: у Postgres и backend случайные свободные порты — прогон не конфликтует
//   с dev-окружением (docker compose postgres на 5432, backend на 8080).

import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

/** Синхронно с pin из research-ветки research/schemathesis-capabilities (тикет #13). */
const SCHEMATHESIS_VERSION = '4.35.0';
/** Синхронно с образом postgres в docker-compose.yml. */
const POSTGRES_IMAGE = 'postgres:16-alpine';

/** Число примеров на операцию (по умолчанию у schemathesis 100 — для CI берём ниже). */
const MAX_EXAMPLES = 50;
const PG_WAIT_TIMEOUT_MS = 60_000;
const BACKEND_WAIT_TIMEOUT_MS = 300_000;
const POLL_INTERVAL_MS = 1_000;
/** Последние строки журнала backend для отчёта о сбое. */
const LOG_TAIL_LINES = 100;

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pgName = 'calendar-contract-postgres';
const isWindows = process.platform === 'win32';

/**
 * TypeSpec (1.3) не декларирует OpenAPI links, а без связей между операциями
 * schemathesis не строит stateful-цепочки («создал → прочитал»). Поэтому прогон
 * идёт не по самому сгенерированному openapi.yaml, а по его копии, где к каждому
 * «POST → 201» добавлена ссылка на GET того же пути — «создал → прочитал список».
 * Правило общее для всех путей: список операций нигде не зашит, новые операции
 * подхватываются сами; связи через path-параметры schemathesis выводит и так
 * (алгоритм dependency-analysis).
 */
function prepareSchema() {
  const source = path.join(root, 'api', 'generated', 'openapi.yaml');
  const schema = parse(readFileSync(source, 'utf8'));
  for (const item of Object.values(schema.paths ?? {})) {
    const read = item.get;
    const created = item.post?.responses?.['201'];
    if (read?.operationId && created) {
      created.links ??= {};
      created.links[read.operationId] = {
        operationId: read.operationId,
        description: 'Прочитать список после создания (stateful-цепочка «создал → прочитал»)',
      };
    }
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), 'api-contract-'));
  const target = path.join(dir, 'openapi-with-links.json');
  writeFileSync(target, JSON.stringify(schema, null, 2));
  return target;
}

/** Backend, поднятый сейчас, — чтобы обработчик сигнала мог его погасить. */
let activeBackend = null;

function log(message) {
  console.error(`api:contract: ${message}`);
}

/** Разовый процесс; при ошибке запуска — понятное сообщение и выход. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'pipe', ...options });
  if (result.error?.code === 'ENOENT') {
    log(`не найден «${command}» — запусти mise install (для schemathesis нужен uv из mise.toml)`);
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

/** Backend на случайном порту с указкой на эфемерный Postgres; журнал копится для отчёта. */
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
  return { child, logs, port, stopped: false };
}

/** Убить дерево процессов backend (Windows — taskkill /T; POSIX — SIGTERM группе). */
function stopBackend(backend) {
  if (!backend || backend.stopped || backend.child.exitCode !== null) return;
  backend.stopped = true;
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(backend.child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-backend.child.pid, 'SIGTERM');
    } catch {
      // процесс уже завершён
    }
  }
}

function printBackendTail(backend) {
  if (!backend) return;
  console.error('— Последние строки журнала backend —');
  console.error(backend.logs.join('\n'));
}

async function waitBackend(backend) {
  const health = `http://127.0.0.1:${backend.port}/api/calendar/actuator/health`;
  const deadline = Date.now() + BACKEND_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (backend.child.exitCode !== null) {
      printBackendTail(backend);
      throw new Error(`backend завершился с кодом ${backend.child.exitCode} до готовности`);
    }
    try {
      const response = await fetch(health);
      if (response.ok) {
        log(`backend готов: ${health}`);
        return;
      }
    } catch {
      // ещё не поднялся — ждём дальше
    }
    await sleep(POLL_INTERVAL_MS);
  }
  printBackendTail(backend);
  throw new Error('backend не готов за отведённое время');
}

/** schemathesis через uvx; вывод — как есть (CI видит живой прогресс). */
async function runSchemathesis(port, schema) {
  const args = [
    `schemathesis@${SCHEMATHESIS_VERSION}`,
    'run',
    schema,
    '--url', `http://127.0.0.1:${port}/api/calendar`,
    '--max-examples', String(MAX_EXAMPLES),
    // Уникальные входы внутри фазы — вместо API-сброса состояния (см. шапку).
    '--generation-unique-inputs',
  ];
  log(`schemathesis ${SCHEMATHESIS_VERSION} против http://127.0.0.1:${port}/api/calendar`);
  const child = spawn('uvx', args, { cwd: root, stdio: 'inherit' });
  const [code] = await new Promise((resolve) => {
    child.on('exit', (statusCode, signal) => resolve([statusCode ?? (signal ? 130 : 1)]));
    // uvx не запустился — exit может не прийти; ошибка уже напечатана Node'ом
    child.on('error', () => resolve([1]));
  });
  return code;
}

/** Погасить стек целиком; безопасно вызывать повторно. */
function teardownStack() {
  stopBackend(activeBackend);
  activeBackend = null;
  run('docker', ['rm', '-f', pgName]);
}

async function main() {
  requireDocker();
  const schema = prepareSchema();
  const pg = startPostgres();
  log(`Postgres: ${POSTGRES_IMAGE} на порту ${pg.port}`);
  await waitPostgres(pg);

  let backend = null;
  try {
    const port = await freePort();
    backend = startBackend(pg.port, port);
    activeBackend = backend;
    log('backend: запускаем spring-boot:run (компиляция + старт — до пары минут)');
    await waitBackend(backend);

    const code = await runSchemathesis(port, schema);
    if (code === 0) {
      log('schemathesis: все проверки пройдены');
      process.exitCode = 0;
    } else if (code === 2) {
      // «нечего тестировать» (пустая схема, фильтры) — тоже сбой, а не успех
      log('schemathesis не смог протестировать операции (код 2) — проверь контракт');
      process.exitCode = 1;
    } else {
      printBackendTail(backend);
      log(`schemathesis нашёл несоответствия контракту (код ${code})`);
      process.exitCode = 1;
    }
  } finally {
    teardownStack();
    rmSync(path.dirname(schema), { recursive: true, force: true });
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
