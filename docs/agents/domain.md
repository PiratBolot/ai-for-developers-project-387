# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

Layout: **single-context**. One `GLOSSARY.md` at the repo root and system-wide ADRs in `docs/adr/`.

This repository (`PiratBolot/ai-for-developers-project-387`) was copied from the first project, [`PiratBolot/ai-for-developers-project-386`](https://github.com/PiratBolot/ai-for-developers-project-386). The ADRs in `docs/adr/` are historical decisions carried over from `386`: they are not rewritten for `387`, and their issue links (`#N`, `386#N`) point to the `386` tracker, where those discussions and the original specification live.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/adr/`**: read ADRs that touch the area you're about to work in.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── api/           ← TypeSpec contract, generated OpenAPI + api-client
├── backend/       ← Spring Boot / Kotlin
├── frontend/      ← Vite + React + TypeScript
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-....md
│   └── 0002-....md
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
