import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Синхронно с aqua:hadolint/hadolint в mise.toml и образом в CI. */
const HADOLINT_VERSION = '2.13.1';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Корневой (деплой всего приложения) и backend-образ. */
const dockerfiles = [path.join(root, 'Dockerfile'), path.join(root, 'backend', 'Dockerfile')];
/** На Hub теги с префиксом `v`, aqua — без. */
const dockerImage = `hadolint/hadolint:v${HADOLINT_VERSION}`;

function exit(result) {
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  process.exit(result.status === 0 ? 0 : result.status ?? 1);
}

function runNative() {
  return spawnSync('hadolint', dockerfiles, { cwd: root, stdio: 'inherit' });
}

function runDocker() {
  let status = 0;
  for (const dockerfile of dockerfiles) {
    const result = spawnSync('docker', ['run', '--rm', '-i', dockerImage], {
      input: readFileSync(dockerfile),
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    if (result.error?.code === 'ENOENT') {
      console.error(
        'hadolint: на Windows нужен Docker (нативный бинарник падает). Запусти Docker Desktop.',
      );
      process.exit(1);
    }
    if ((result.status ?? 1) !== 0) {
      status = result.status ?? 1;
    }
  }
  return { status };
}

// Нативный hadolint/hadolint на Windows часто падает с access violation (exit 11).
exit(process.platform === 'win32' ? runDocker() : runNative());