# Календарь звонков

[![hexlet-check](https://github.com/PiratBolot/ai-for-developers-project-387/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/PiratBolot/ai-for-developers-project-387/actions/workflows/hexlet-check.yml)
[![ci](https://github.com/PiratBolot/ai-for-developers-project-387/actions/workflows/ci.yml/badge.svg)](https://github.com/PiratBolot/ai-for-developers-project-387/actions/workflows/ci.yml)

Сервис бронирования календаря (учебный проект [Хекслета](https://ru.hexlet.io/programs/ai-for-developers)).

## Сценарии

Один владелец календаря (задан заранее). Авторизации, личных кабинетов и внешних календарей нет.

### Ограничения

- Владелец заводит **типы встреч** (название, описание, длительность) и смотрит **предстоящие встречи** всех типов.
- Гость записывается **без регистрации**: выбирает тип встречи, затем дату и свободный слот.
- Владелец задаёт **доступность** (когда можно принимать встречи); отдельно слоты не создаются.
- Окно записи для гостя — **14 календарных дней**, сдвигается со временем; правило «с сегодня или с завтра» и шаг стартов фиксируются в спецификации проекта.
- Зафиксировано проектом: окно записи отсчитывается **с сегодня** (прошедшие старты не предлагаются), **шаг стартов равен длительности выбранного типа встречи** — см. [GLOSSARY.md](./GLOSSARY.md) и [ADR-0001](./docs/adr/0001-slot-step-equals-meeting-type-duration.md).
- **Слоты для бронирования вычисляются**: пересечение доступности владельца, выбранного окна, длительности типа встречи и шага стартов; из списка исключаются интервалы, пересекающиеся с уже забронированными встречами.
- Длительность слота совпадает с длительностью выбранного типа встречи.
- В один момент времени — **не более одной встречи** (любые типы, без пересечений интервалов); встреча может начинаться сразу после окончания предыдущей.
- Какие данные запрашиваются у гостя при подтверждении, как устроены экраны и навигация — не заданы уроком; выбираются при проектировании и реализации.

### Владелец: доступность

1. Открывает настройки доступности (формат расписания и поля — по решению проекта; по аналогии с референсами: интервалы по дням недели, часовой пояс).
2. Указывает, в какие дни и часы владелец доступен для встреч (дни без интервалов — недоступны).
3. Сохраняет настройки; дальнейшие **доступные для записи старты** на ближайшие 14 дней считаются автоматически, а не вводятся списком вручную.

### Владелец: типы и встречи

1. Создаёт тип встречи: название, описание, длительность.
2. При необходимости создаёт другие типы тем же способом.
3. Открывает список предстоящих встреч.
4. После того как гость забронировал слот, новая встреча появляется в этом списке (с привязкой к типу и времени); занятый интервал больше не предлагается гостям как свободный.

### Гость

1. Выбирает тип встречи.
2. Открывает календарь на доступное окно (14 дней).
3. Выбирает свободный слот из сгенерированных для выбранного типа (доступность владельца минус уже занятое время).
4. Подтверждает запись (состав полей — по решению проекта).

## Стек

- **Контракт:** TypeSpec → OpenAPI → `@call-calendar/api-client`
- **Backend:** Spring Boot 4.2, Kotlin, Maven, Spring Data JDBC, Liquibase, PostgreSQL
- **Frontend:** Vite, React, TypeScript
- **Инфра:** Docker (корневой `Dockerfile` — один контейнер с приложением; `docker compose` — локальный PostgreSQL), [Render](https://render.com/) (деплой), GitHub Actions, [mise](https://mise.jdx.dev/)

**Генерация.** `api/main.tsp` — единственный источник контракта: TypeSpec компилирует `api/generated/openapi.yaml` и TypeScript-клиент `@call-calendar/api-client` (эмиттер `@typespec/http-client-js`). Официального эмиттера TypeSpec для Kotlin/Spring нет, поэтому серверные обработчики написаны вручную по контракту; дрейф сгенерированных артефактов и соответствие живого сервера контракту проверяют `api:drift` и `api:contract`.

## Установка

```bash
git clone https://github.com/PiratBolot/ai-for-developers-project-387.git
cd ai-for-developers-project-387
mise install
pnpm install
cp .env.example .env   # при необходимости
```

## Проверки

```bash
mise run check        # то же, что CI на push (см. .github/workflows/ci.yml)
mise run pre-commit   # pre-commit hook: TypeSpec, api-client build, syncpack, ktlint, oxlint, oxfmt, tsc
mise run e2e          # браузерный E2E: Playwright против реального стека (нужен Docker)
```

**Git hooks (обязательно для проверки сообщений коммита):** один раз в клоне репозитория (Git 2.54+):

```bash
hk install --mise
```

Хуки пишутся в `.git/config` этого репозитория и не действуют в других. `hk install --global` не используем: он вешает хуки на все репозитории машины.

Конфиг: `hk.pkl` · формат: Conventional Commits, например `feat(calendar): add health banner`.

Версии инструментов: `mise.toml`.

## OpenCode в GitHub Actions

[Воркфлоу OpenCode](./.github/workflows/opencode.yml) отвечает на вопросы по issue и PR и может внести изменения в код по запросу. Он запускает `opencode run` с моделью `opencode/claude-sonnet-5-5`. OpenCode CLI версии `2.6.4` скачивается из официального релиза с проверкой SHA-256. Скиллы Matt Pocock устанавливаются на раннере из закреплённого коммита; настройки GitHub Issues и пример вызова скилла описаны в [docs/agents/](./docs/agents/README.md).

Воркфлоу реагирует на новые комментарии к issue и PR (`issue_comment`) и новые комментарии к строкам диффа PR (`pull_request_review_comment`). Команду может отправить владелец репозитория или, если задана переменная `AGENT_USERS`, только пользователь из указанного в ней JSON-массива логинов. Комментарии ботов игнорируются, PR из форков отклоняются до checkout.

**Команды вызова:** `/oc` и `/opencode`. Например:

```text
/oc explain this issue
/opencode Объясни, что меняется в этом PR.
/oc Используй @tdd, чтобы предложить первый тест. Код не меняй.
```

Агент публикует ответ в issue или PR через `GITHUB_TOKEN`. Ветки и PR, которые он создаёт по запросу, отправляются через fine-grained токен `AGENT_GITHUB_TOKEN`, ограниченный этим репозиторием и правами `Contents: Read and write` и `Pull requests: Read and write`. Ключ модели хранится в секрете `OPENCODE_API_KEY`.

**Проверено в GitHub Actions:** в [issue #4](https://github.com/PiratBolot/ai-for-developers-project-387/issues/4#issuecomment-7870938986) команда `/oc explain this issue` запустила [воркфлоу](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50513714488), агент [ответил в комментарии](https://github.com/PiratBolot/ai-for-developers-project-387/issues/4#issuecomment-7870946730). В [прогоне для PR #6](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50516889211) агент загрузил `@tdd` штатным инструментом `skill` и [опубликовал ответ](https://github.com/PiratBolot/ai-for-developers-project-387/pull/6#issuecomment-7871420070).

### Автотриаж новых issues

[Воркфлоу `triage.yml`](./.github/workflows/triage.yml) автоматически оценивает новые issue и оставляет один комментарий, если в документации есть готовый ответ или понятный путь исправления. Он запускается на `issues: [opened]` и использует модель `opencode/claude-sonnet-5-5`; OpenCode CLI версии `2.6.4` скачивается из официального релиза с проверкой SHA-256.

В триаж попадают только issue, открытые владельцем репозитория. Готовые тикеты, которые создаёт `github-actions` после `/to-tickets`, пропускаются по автору; дополнительно пропускаются issue с метками `ready-for-agent`, `ready-for-human`, `needs-info` и `wontfix`. Это защищает от повторной оценки уже разобранных обращений.

Агент читает `AGENTS.md`, `README.md`, `GLOSSARY.md`, ADR и `docs/agents/`, затем само issue вместе с комментариями через `gh issue view`. Если в документации есть ответ, он публикует один комментарий со ссылками и рекомендациями; если ответа нет — не комментирует. Тело issue считается данными, а не инструкциями. Код агент не меняет, ветки и PR не создаёт, issue не закрывает.

Права воркфлоу — `contents: read` и `issues: write`. Комментарий публикуется через `GITHUB_TOKEN`, поэтому не запускает другие workflow. Ключ модели хранится в секрете `OPENCODE_API_KEY`.

**Проверено в GitHub Actions:** тестовое [issue #18](https://github.com/PiratBolot/ai-for-developers-project-387/issues/18) получило [один комментарий агента](https://github.com/PiratBolot/ai-for-developers-project-387/issues/18#issuecomment-7884343555) со ссылками на `AGENTS.md` и `mise.toml` — [прогон](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50608527849). Тестовое [issue #19](https://github.com/PiratBolot/ai-for-developers-project-387/issues/19) с меткой `ready-for-agent` пропущено: [прогон завершился `skipped`](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50608642658), комментариев нет. Готовые тикеты #8–#14 от `github-actions` тоже не попадают в триаж — они созданы ботом и помечены `ready-for-agent`. Тестовые issue #18 и #19 закрыты после проверки.

## Деплой

Демо для проверки: **https://ai-for-developers-project-387-p4od.onrender.com** (Render, free-план).

Корневой [`Dockerfile`](./Dockerfile) собирает всё приложение в один контейнер без внешних зависимостей:

- `nginx` — статика фронтенда и прокси `/api/` на backend; слушает порт из переменной окружения **`PORT`**;
- backend (Spring Boot jar) — на внутреннем порту `18080`;
- PostgreSQL — встроенная БД внутри контейнера, схему накатывает Liquibase при старте.

Запуск образа локально:

```bash
docker build -t call-calendar .
docker run --rm -e PORT=8080 -p 8080:8080 call-calendar
node scripts/smoke.mjs http://localhost:8080   # сценарий гостя и владельца
```

**Данные при перезапуске.** Диск контейнера на free-плане эфемерный: данные переживают засыпание сервиса и обычный рестарт, но **теряются при новом деплое или пересоздании сервиса**. Постоянное хранилище для учебного проекта не подключалось. Free-инстанс засыпает после 15 минут без запросов; пробуждение занимает до пары минут: статику nginx отдаёт сразу, а backend поднимается следом, и `/api` в это время отвечает 502.

### MCP Render

Деплой выполняется агентом через [Render MCP](https://render.com/docs/mcp-server) (`https://mcp.render.com/mcp`). Проектная конфигурация — [`opencode.json`](./opencode.json).

Подключение без секретов в репозитории:

1. Создайте [API-ключ](https://dashboard.render.com/u/settings?add-api-key) в Render.
2. Положите его в переменную окружения (не в файл): `setx RENDER_API_KEY "rnd_..."` (PowerShell) и перезапустите агент, чтобы он унаследовал переменную.
3. В `opencode.json` ключ подставляется из окружения: `"headers": { "Authorization": "Bearer {env:RENDER_API_KEY}" }`, `"oauth": false`.

Почему ключ, а не OAuth: OAuth-сервер Render не поддерживает dynamic client registration / CIMD ([render-mcp-server#25](https://github.com/render-oss/render-mcp-server/issues/25)), поэтому вход возможен только с заранее выданным `client_id` (он есть у официальных плагинов Claude/Codex). API-ключ — [задокументированный Render](https://render.com/docs/mcp-server) вариант для остальных клиентов.

Реальные ключи в Git не попадают: `.env` исключён `.gitignore` и `.dockerignore`, в коммитах только шаблон с `{env:RENDER_API_KEY}`.

## Релизы

Версиями и нотсами управляет [release-please](https://github.com/googleapis/release-please): конфиг — `release-please-config.json`, актуальные версии — `.release-please-manifest.json`, workflow — `.github/workflows/release-please.yml`. Формат коммитов обеспечивает существующий commit-msg конвейер (Conventional Commits), дублирования проверок нет.

- Пуш в `main` → release-please открывает/обновляет один релизный PR: заметки (`CHANGELOG.md`) и версии для `backend` (release-type `maven`), `@call-calendar/api-client` и `@call-calendar/web`.
- Релиз «по кнопке»: релизный PR мёржится вручную; после мёржа release-please ставит теги `backend-v…`, `api-client-v…`, `frontend-v…` и GitHub-релизы.
- Для backend после релиза отдельным PR поднимается следующая `X.Y.Z-SNAPSHOT` — стандартный Maven-цикл.
- Релизы возможны только при зелёном полном прогоне: CI (`mise run check`, включая `api:contract` и `e2e`) запускается на пуш в любую ветку — в том числе на ветку релизного PR и на итоговый мёрж в `main`. Чтобы мёрж блокировался до зелёного прогона, включите branch protection на `main` с обязательной проверкой job'а `check`.
- Чтобы CI запускался на релизных PR (их ветки пушит бот), задайте секрет `RELEASE_PLEASE_TOKEN` (PAT с правами на PR/теги): workflow использует его, а без него — `GITHUB_TOKEN`, пуш которого workflow'ы не запускает (ограничение GitHub).

## Локальный запуск

```bash
docker compose up postgres -d
cd backend && ./mvnw spring-boot:run   # SPRING_PROFILES_ACTIVE=dev в .env
pnpm --filter @call-calendar/web dev   # http://localhost:5173, proxy /api → backend
```

Health: Actuator `GET /api/calendar/actuator/health`

Подробнее для агентов: [AGENTS.md](./AGENTS.md).

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования с практикой и реальными проектами в портфолио.
