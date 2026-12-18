# AGENTS.md — календарь звонков

## Карта репозитория

- Репозиторий скопирован из первого проекта [`PiratBolot/ai-for-developers-project-386`](https://github.com/PiratBolot/ai-for-developers-project-386). ADR в `docs/adr/` — исторические решения оттуда; ссылки на issues `386#N` (внутри ADR — на `github.com/PiratBolot/ai-for-developers-project-386/issues/N`) намеренные, не переписывать на `387`. Новые issues и спецификации — только в `387` (подробнее в `docs/agents/issue-tracker.md`).
- `api/main.tsp` — источник контракта. TypeSpec генерирует `api/generated/openapi.yaml` и `packages/api-client` (`@call-calendar/api-client`); сгенерированное коммитится и руками не правится. Эмиттера для Kotlin/Spring у TypeSpec нет — backend пишется по контракту вручную.
- `backend/` — Spring Boot 4.2, Kotlin, Java 25, Maven; Spring Data JDBC, Liquibase, Testcontainers.
- `frontend/` — Vite + React + TypeScript (`@call-calendar/web`); dev-прокси `/api`.
- Корневой `Dockerfile` + `deploy/` — образ всего приложения для деплоя на Render: nginx (статика + прокси `/api`), backend, встроенный PostgreSQL; порт — из `PORT`. `backend/Dockerfile` — backend отдельно для dev-стека.
- pnpm workspace: `api`, `packages/*`, `frontend`; `backend/` в workspace не входит.
- Релизы: release-please (`release-please-config.json` + `.release-please-manifest.json` + `.github/workflows/release-please.yml`); релизный PR мёржится вручную.
- Схема БД: changeset в `backend/src/main/resources/db/changelog/changes/`, подключить в `db.changelog-master.yaml`.
- URL: `/api/calendar/public/v1/...`.
- Версии Java/Node/pnpm и линтеров CI — только `mise.toml` (в Actions то же через `mise-action`).

## Команды

Установка:

```bash
mise install
pnpm install
cp .env.example .env
docker compose up postgres -d
```

Запуск:

```bash
cd backend && ./mvnw spring-boot:run      # терминал 1
pnpm --filter @call-calendar/web dev      # терминал 2, http://localhost:5173
```

На Windows `./mvnw` заменяется на `mvnw.cmd`.

Проверки:

| Цель | Команда |
|------|---------|
| Как CI на push | `mise run check` (нужен Docker для backend-тестов) |
| Git pre-commit / быстро | `mise run pre-commit` |
| Только backend | `mise run backend:verify` или `backend:ktlint` |
| Только frontend | `pnpm frontend:check` или `mise run frontend:test` |

`mise run pre-commit`: TypeSpec, сборка `api-client`, syncpack, ktlint, oxlint, oxfmt, `tsc`.

```bash
mise run check
mise run pre-commit
pnpm api:generate           # после правок api/main.tsp
pnpm api:drift              # regenerate + git diff: генерация должна быть закоммичена
```

Один тест:

```bash
cd backend && ./mvnw -Dtest=ApiSmokeTest test
pnpm --filter @call-calendar/web exec vitest run src/App.test.tsx
```

## Подводные камни

- `frontend:typecheck` (`tsc`) резолвит SDK через `packages/api-client/dist`, Vite/Vitest — через `src`. `mise run frontend:typecheck` сначала гоняет `api:lint` и `api-client:build`; сырой `pnpm frontend:typecheck` — без сборки SDK.
- Сгенерированный `PublicV1Client` игнорирует первый аргумент конструктора как base URL; endpoint передаётся в options: `new PublicV1Client(base, { endpoint: base })` (см. `frontend/src/lib/api.ts`).
- `pnpm api:lint` не только проверяет, а компилирует TypeSpec и перегенерирует файлы.
- Backend-тесты поднимают PostgreSQL через Testcontainers; нужен запущенный Docker, `docker compose` для тестов не обязателен.
- На Windows hadolint запускается через Docker (`scripts/hadolint.mjs`), нативный бинарник падает.
- Перед созданием нового конфиг-файла (например, `.oxlintrc.json`) проверь `git ls-files <путь>`: glob по умолчанию не показывает dotfiles, и существующий tracked-конфиг легко затереть.

## Конвенции

- При исправлении багов устраняй **корневую причину**, а не следствие: сначала воспроизведение и цепочка «кто кого вызывает / что куда передаётся», потом правка в том слое, где ломается контракт (hook → hk → mise → команда). Не маскируй симптом обходным флагом, «заглушкой» на одной ОС или отключением проверки без понимания, почему она падает.
- Conventional Commits (`commitlint.config.mjs` → `@commitlint/config-conventional`); commit-msg: `hk` + commitlint (`hk.pkl`). Хуки ставятся только в этом репозитории (Git 2.54+): `hk install --mise` (пишет `hook.*` в `.git/config`); `--global` не используем — он включает хуки во всех репозиториях машины.
- Коммит реализации должен ссылаться на тикет, который он закрывает. Например, `feat: запись на свободный слот (#12)`
- Версии вне Spring BOM задавай в `<properties>` `backend/pom.xml`, в зависимостях — `${...}`.
- Не редактировать `.github/workflows/hexlet-check.yml` и не переименовывать репозиторий.

Пользовательское описание — `README.md`; CI — `.github/workflows/ci.yml` (`mise run check`).

## Скиллы

Настройка под Matt Pocock skills: [docs/agents/](./docs/agents/) — трекер ([issue-tracker.md](./docs/agents/issue-tracker.md)), метки ([triage-labels.md](./docs/agents/triage-labels.md)), домен `GLOSSARY.md` + `docs/adr/` ([domain.md](./docs/agents/domain.md)). Перед реализацией по спеке: этот файл, issue со спецификацией и связанные тикеты.