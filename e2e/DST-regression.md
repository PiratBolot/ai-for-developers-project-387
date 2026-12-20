# Регрессия ожиданий E2E около DST (#14)

Замечание: [PR #22, issuecomment-7886307958](https://github.com/PiratBolot/ai-for-developers-project-387/pull/22#issuecomment-7886307958).

Исходный SHA: `7459bd2d01f5ed3f116390693471616b3ef4651f`.
Проверки выполнены в GitHub Actions; команды и полный вывод также находятся
в логе запуска агента. SHA исправления — в итоговом комментарии PR (самоссылку
на SHA этого файла в коммит не включаем).

## Что выполняет проверка

`pnpm --filter @call-calendar/e2e test:dst` запускает **тот же тест** «видит слоты
в поясе браузера, выбирает другой пояс и записывается» из `tests/booking.spec.ts`,
а не копию его ожиданий. Собирается настоящий frontend, запускаются preview и
Chromium. Только часы и API-ответы фиксированы фикстурой `tests/fixtures/booking.ts`.
Ожидания проходят через реальный DOM: подсказка → список поясов → выбор Слота →
форма → подтверждение. Дополнительно проверяется буквальная метка New York.

Обычный `playwright test` по-прежнему использует настоящий API и текущие часы.
Это отдельный диагностический запуск, не замена сквозному тесту с backend/БД
и не новая проверка семантики backend на осеннем переходе.

`BookPage.labelMoment` и `TimeZonePicker.referenceMoment` — начало первого
показанного Слота выбранного дня. `ResultPanel.formatMeetingIn` — начало
выбранной Встречи. Текущий сценарий выбирает первый Слот, но ожидания результата
явно используют начало выбранной Встречи. `now` нужен только для выбора дня.
В основном сценарии метка подтверждения также привязана к моменту выбранного
Слота из API. Производственный код не менялся.

## Команды и результаты до/после

Зависимости установлены `npx --yes pnpm@10.24.0 install --frozen-lockfile`.
Системный Node — 24.24.0; для проверок ниже через `npx` использован Node 26.15.1
и pnpm 10.24.0, Java — 25.0.5.1, Docker — 29.4.2. Версии в репозитории не менялись.
Chromium установлен командой `pnpm --filter @call-calendar/e2e exec playwright install chromium`.

**До исправления:** к исходному SHA добавлены диагностическая конфигурация и
фикстуры, прямые `fetch` и чтение часов переданы через них; ожидания меток
в сценарии оставлены исходными, с `now`.

```bash
set -o pipefail
npx --yes --package=node@26 --package=pnpm@10.24.0 pnpm --filter @call-calendar/e2e test:dst --output=/tmp/opencode/dst-before-artifacts 2>&1 | tee /tmp/opencode/dst-before.log
```

Реальный результат: **exit 1, 2 failed, 2 passed (34.9s)**.
Весенний вариант упал на `locator.click`, ожидая кнопку
`America/New_York (UTC-5)` вместо показанной `UTC-4`; осенний — ожидая `UTC-4`
вместо `UTC-5`. В обоих случаях стек указывает на `booking.spec.ts`, строку
`page.getByRole("button", { name: chosenLabel }).click()`.
Playwright сохранил `error-context.md` и `trace.zip` в `dst-before-artifacts`.

**После исправления ожиданий:** та же команда с путями `dst-after-artifacts`
и `dst-after.log`: **exit 0, 4 passed (8.3s)**.

Все моменты в таблице — UTC, Слоты начинаются в 09:00 Europe/Moscow:

| Вариант | Фиксированное «сейчас» | Первый Слот | Смещение New York сейчас → Слот | До | После |
| --- | --- | --- | --- | --- | --- |
| winter-neighbour | 2027-03-06 12:00 | 2027-03-08 06:00 | UTC-5 → UTC-5 | pass | pass |
| spring-DST | 2027-03-13 12:00 | 2027-03-15 06:00 | UTC-5 → UTC-4 | fail | pass |
| summer-neighbour | 2027-03-20 12:00 | 2027-03-22 06:00 | UTC-4 → UTC-4 | pass | pass |
| autumn-DST | 2027-11-06 12:00 | 2027-11-08 06:00 | UTC-4 → UTC-5 | fail | pass |

Дополнительные команды (с тем же префиксом `npx --yes --package=node@26 --package=pnpm@10.24.0`):

- `pnpm --filter @call-calendar/e2e typecheck` — exit 0.
- `pnpm frontend:check` — exit 0: SDK build, oxlint, oxfmt, tsc; Vitest **8 файлов, 85 тестов passed**.
- `node scripts/e2e.mjs` — exit 0, **2 passed (2.4s)** на настоящем стеке
  Postgres + backend + собранный preview; стек погашен.
  Полный вывод — `/tmp/opencode/dst-real-stack.log`.

Полные временные логи в `/tmp/opencode` существуют только в окружении запуска;
это не опубликованные артефакты. Этот файл сохраняет команды и существенные
результаты в git.

## Граница подтверждения

Полный `mise run check`, ручной и мультибраузерный прогон не выполнялись.
Осенний DST backend, длительность/конец Встречи при пересечении перехода и
расширение браузерного охвата этим исправлением не закрываются.
Workflow, бюджет, подписка и статус Draft не меняются; решение о мерже — человеку.
