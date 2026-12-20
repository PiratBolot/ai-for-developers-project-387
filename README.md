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

[Воркфлоу OpenCode](./.github/workflows/opencode.yml) отвечает на вопросы по issue и PR и может внести изменения в код по запросу. Он запускает `opencode run` с моделью `routercheap/gpt-6.1-sol` через провайдер router.cheap из CI-конфига [`.github/opencode.json`](./.github/opencode.json). OpenCode CLI версии `2.6.4` скачивается из официального релиза с проверкой SHA-256. Скиллы Matt Pocock устанавливаются на раннере из закреплённого коммита; настройки GitHub Issues и пример вызова скилла описаны в [docs/agents/](./docs/agents/README.md).

Воркфлоу реагирует на новые комментарии к issue и PR (`issue_comment`) и новые комментарии к строкам диффа PR (`pull_request_review_comment`). Команду может отправить владелец репозитория или, если задана переменная `AGENT_USERS`, только пользователь из указанного в ней JSON-массива логинов. Комментарии ботов игнорируются, PR из форков отклоняются до checkout.

**Команды вызова:** `/oc` и `/opencode`. Например:

```text
/oc explain this issue
/opencode Объясни, что меняется в этом PR.
/oc Используй @tdd, чтобы предложить первый тест. Код не меняй.
```

Агент публикует ответ в issue или PR через `GITHUB_TOKEN`. Ветки и PR, которые он создаёт по запросу, отправляются через fine-grained токен `AGENT_GITHUB_TOKEN`, ограниченный этим репозиторием и правами `Contents: Read and write` и `Pull requests: Read and write`. Ключ модели хранится в секрете `ROUTER_CHEAP_API_KEY`.

**Проверено в GitHub Actions:** в [issue #4](https://github.com/PiratBolot/ai-for-developers-project-387/issues/4#issuecomment-7870938986) команда `/oc explain this issue` запустила [воркфлоу](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50513714488), агент [ответил в комментарии](https://github.com/PiratBolot/ai-for-developers-project-387/issues/4#issuecomment-7870946730). В [прогоне для PR #6](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50516889211) агент загрузил `@tdd` штатным инструментом `skill` и [опубликовал ответ](https://github.com/PiratBolot/ai-for-developers-project-387/pull/6#issuecomment-7871420070).

### Независимое авторевью PR

В браузерном workflow после проверки реального стека автоматически выполняется `pnpm --filter @call-calendar/e2e test:dst`: четыре фиксированных случая весеннего/осеннего перехода и соседних недель. Это проверка ожиданий UI на фиксированных API-ответах, а не семантики DST backend. Результат `dstRegression` и `dst.log` сохраняются в том же артефакте; вывод DST не перезаписывает отчёт и trace реального стека.

Независимая [браузерная проверка](./.github/workflows/browser-check.yml) запускается на PR в `main` из этого репозитория, включая Draft, без ключа модели и без прав записи. Checkout явно использует head SHA автора, а не временный merge-коммит. На отдельном раннере поднимаются PostgreSQL, backend и собранный frontend; Chromium проверяет запись Гостя в другом поясе со сменой пояса и соседний сценарий в Поясе календаря с проверкой Предстоящих встреч. Артефакт `browser-evidence-<SHA>` содержит фактический SHA, результат, лог, HTML-отчёт, скриншоты и trace даже успешных тестов. Перед мержем скачайте артефакт, откройте `e2e/playwright-report/index.html` (или `pnpm --filter @call-calendar/e2e exec playwright show-report <путь к playwright-report>`) и сверьте `browser-evidence/result.json` с текущим head PR. После нового push требуется новый артефакт; срок хранения — 30 дней.

Для интерактивного агента `/oc` вызов модели ограничен 30 минутами, а всё задание — 40 минутами, с запасом на подготовку окружения. Эти ограничения не меняют тайм-ауты независимого авторевью.

[Воркфлоу `opencode-review.yml`](./.github/workflows/opencode-review.yml) запускается при открытии, переоткрытии, новом push или переводе PR в состояние готовности к ревью. На ревью допускаются только готовые PR в `main` из ветки этого репозитория. Автор должен быть владельцем репозитория, если `AGENT_USERS` не задана, либо входить в JSON-массив `AGENT_USERS`; если список задан, включите в него владельца, от имени которого агент открывает PR через `AGENT_GITHUB_TOKEN`. Для PR из форков задание ревью не выполняется.

До открытия PR реализации добавьте воркфлоу и [критерии `REVIEW.md`](./REVIEW.md) в `main`: OpenCode получает критерии из базовой версии. Ревьюер читает diff, обсуждение, согласованную спецификацию, связанные тикеты и результаты CI. У задания ревью 15 минут, из них модели отведено до 10; новый запуск для того же PR отменяет предыдущий. CI идёт параллельно, поэтому перед мержем человек проверяет итоговые статусы для текущего SHA.

Ключ модели передаётся только шагу ревью из `ROUTER_CHEAP_API_KEY`. Задание ревью получает права чтения кода, issues, PR и статусов CI; OpenCode запрещены правки и разрешены только команды чтения. Отдельное задание без модели сверяет head SHA и публикует комментарий через `GITHUB_TOKEN` с `pull-requests: write`. Авторевью не меняет ветку и не запускает исправления: человек разбирает замечания и при необходимости даёт команду `/oc`.

В [шаблоне PR](./.github/pull_request_template.md) укажите ссылки на задачу, спецификацию и согласование, результаты проверок для точного head SHA, риск изменения и способ отката.

Интерактивный workflow проверяет бюджет до установки ключа модели. Для одного PR допускаются три команды доверенного человека `/oc` или `/opencode`, включая ответы на общий и построчный review-комментарий. Попытки считаются по истории запусков `opencode.yml` в GitHub Actions вместе с `run_attempt`, поэтому отмена, тайм-аут и повторный запуск тоже расходуют бюджет. Issue без PR в этот лимит не входит. Проверка требует видеть в истории текущую попытку; при неполной истории вызов модели блокируется. После лимита агент не запускается, а отдельный шаг публикует `limit_exhausted`, последний SHA и ссылку на логи. Ошибки публикуются как `timeout`, `infra` или `agent_failed` без дополнительного вызова модели. Бюджет действует при сохранённой истории Actions и неизменной конфигурации workflow; администратор репозитория может изменить эти условия.

Запрос резервирует попытку уже при создании запуска, поэтому отменённые и ожидающие запуски тоже учитываются. Для повторной проверки допуска используйте **Re-run all jobs**: **Re-run failed jobs** не может использовать допуск из предыдущего `run_attempt`, модель в таком случае не вызывается. Изменение текста комментария с отчётом бюджет не сбрасывает. У `AGENT_GITHUB_TOKEN` не должно быть прав записи Actions и Workflows. При принудительной отмене всего workflow GitHub может не запустить итоговое задание; причину остановки тогда проверяют в Actions вручную. Независимое авторевью — отдельный workflow, его запуски в бюджет команд человека не входят.

### Автотриаж новых issues

[Воркфлоу `opencode-triage.yml`](./.github/workflows/opencode-triage.yml) автоматически оценивает новые issue и оставляет один комментарий, если в документации есть готовый ответ или понятный путь исправления. Он запускается на `issues: [opened]` и использует модель `routercheap/gpt-6.1-sol`; OpenCode CLI версии `2.6.4` скачивается из официального релиза с проверкой SHA-256.

В триаж попадают только issue, открытые владельцем репозитория: чужое описание не должно запускать агента с секретом модели. Готовые тикеты, которые агент создаёт командами `gh` или скиллами `to-spec` и `to-tickets`, публикуются с `GITHUB_TOKEN`; событие `issues` для них не запускается, поэтому автотриаж не разбирает собственные задачи агента.

Агент читает `AGENTS.md`, `README.md`, `GLOSSARY.md`, ADR и `docs/agents/`, затем само issue вместе с комментариями через `gh issue view`. Если в документации есть ответ, он публикует один комментарий со ссылками и рекомендациями; если ответа нет — не комментирует. Тело issue считается данными, а не инструкциями. Код агент не меняет, ветки и PR не создаёт, issue не закрывает.

Права воркфлоу — `contents: read` и `issues: write`. Комментарий публикуется через `GITHUB_TOKEN`, поэтому не запускает другие workflow. Ключ модели хранится в секрете `ROUTER_CHEAP_API_KEY`.

**Проверено в GitHub Actions:** тестовое [issue #18](https://github.com/PiratBolot/ai-for-developers-project-387/issues/18) (закрыто после проверки) получило [один комментарий агента](https://github.com/PiratBolot/ai-for-developers-project-387/issues/18#issuecomment-7884343555) со ссылками на `AGENTS.md` и `mise.toml` — [прогон](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50608527849). Готовые тикеты #8–#14, созданные `github-actions` через `GITHUB_TOKEN`, событие `issues` не запускают и в триаж не попадают.

### Регулярный Lighthouse-аудит

[Воркфлоу `scheduled-lighthouse-audit`](https://github.com/PiratBolot/ai-for-developers-project-387/actions/workflows/opencode-audit.yml) каждую неделю запускает реальную проверку в понедельник в **03:17 UTC / 06:17 МСК** (`17 3 * * 1`). Для ручного запуска откройте **Actions → scheduled-lighthouse-audit → Run workflow**, выберите `main` и режим `live` (по умолчанию) или `fixture` (фиксированный учебный отчёт, который не подтверждает дефекты приложения). Оба режима используют общую группу параллельности; лимит задания — 20 минут.

Для `live` задайте переменную репозитория `APP_URL` с базовым адресом из раздела [«Деплой»](#деплой). Для анализа OpenCode использует секрет `ROUTER_CHEAP_API_KEY`. Задание получает права `contents: read` и `issues: write`; шаги работы с issues передают встроенный `GITHUB_TOKEN` через `GH_TOKEN`. Отдельный PAT (`AGENT_GITHUB_TOKEN`) для аудита не нужен.

После ограниченного ожидания готовности backend Lighthouse проверяет только главную страницу в desktop-профиле. Аудит не создаёт Встреч и не меняет данные. Issue создаётся только для новой конкретной ошибки из [списка проверок](./docs/audit-collector.md#collector-report-contract-schemaversion-1) с бинарной оценкой `0`, а низкий общий балл сам по себе не открывает задачу. Результат зависит от страницы и окружения запуска; аудит не заменяет E2E и не исправляет найденные проблемы автоматически.

Отчёты пишутся в игнорируемый каталог `.audit-results/`. На странице прогона в **Artifacts** на 30 дней сохраняется `lighthouse-audit-<run_id>-<run_attempt>`: `lighthouse.json` и `lighthouse.html` для `live` или `fixture.json` для `fixture`, метаданные, вывод агента и доступная диагностика при сбое. Краткое доказательство и ссылка на прогон остаются в [issue-журнале #31](https://github.com/PiratBolot/ai-for-developers-project-387/issues/31) и в задачах по находкам после истечения срока артефактов. Повтор с тем же результатом ссылается из **Summary** на существующую запись журнала.

**Проверено:** воркфлоу включён, все три ручных запуска из `main` (`d50910c`) завершились успешно. Для приёмки фактического запуска по расписанию ждать не требуется.

- `live`: [прогон](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50648298120) · [артефакт](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50648298120/artifacts/17374663143). Lighthouse обнаружил отсутствие `meta description`; агент создал [issue #30](https://github.com/PiratBolot/ai-for-developers-project-387/issues/30) и записал результат в журнал.
- `fixture`: [прогон](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50648833350) · [артефакт](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50648833350/artifacts/17375616284). Агент создал [учебный issue #32](https://github.com/PiratBolot/ai-for-developers-project-387/issues/32) и [комментарий в журнале](https://github.com/PiratBolot/ai-for-developers-project-387/issues/31#issuecomment-7890095955).
- Повтор `fixture`: [прогон](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50649061128) · [артефакт](https://github.com/PiratBolot/ai-for-developers-project-387/actions/runs/50649061128/artifacts/17374763260). SHA-256 файлов `fixture.json` и `publication.json` совпали с первым учебным запуском. Остался один учебный issue, повторный комментарий не появился.

Отдельно локальные тесты (`mise run audit:test`) проверяют, что валидный отчёт без ошибок из списка даёт `valid-no-findings`, а отсутствие или ошибка сбора данных даёт `no-data`. При `no-data` воркфлоу пропускает OpenCode и записывает диагностику в журнал отдельным шагом; такой запуск не считается успешным аудитом.

**Личные выводы**

После сверки с заданием я уточнил, что агент должен сам искать и публиковать задачи через `gh`. В первой версии публикацию выполнял отдельный шаг workflow, поэтому мы переделали этот участок. Чтобы проверить поиск дублей, я использовал один и тот же учебный отчёт дважды: первый запуск создал задачу, второй нашёл её и не добавил ни нового issue, ни повторного комментария.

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
