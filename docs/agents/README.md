# Гайды для агентов

## Issue tracker

Issues: GitHub Issues (`PiratBolot/ai-for-developers-project-387`) через `gh` CLI. См. [issue-tracker.md](./issue-tracker.md). Репозиторий скопирован из первого проекта `PiratBolot/ai-for-developers-project-386`: его issues и ADR — исторический источник решений, ссылки на `386#N` намеренные.

## Triage labels

По умолчанию: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. См. [triage-labels.md](./triage-labels.md).

## Domain docs

Один контекст: корневой `GLOSSARY.md` + `docs/adr/`. См. [domain.md](./domain.md).

## Скиллы Matt Pocock в GitHub Actions

Workflow [OpenCode](../../.github/workflows/opencode.yml) устанавливает скиллы из [`mattpocock/skills`](https://github.com/mattpocock/skills) на каждый запуск агента. Укажите ID скилла через `@` в комментарии к issue или PR:

```text
/oc Используй @tdd, чтобы предложить первый тест для этого issue. Код не меняй.
```

Для скиллов, которые требуют диалога, просите агента публиковать вопросы в комментарии: раннер не может ждать интерактивного ответа.
