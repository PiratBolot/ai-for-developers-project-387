#!/usr/bin/env node
// Дрейф сгенерированных артефактов: перегенерировать и сравнить с коммитом.
// `git diff` не видит новые (untracked) файлы, поэтому проверяем `git status
// --porcelain`: он показывает и модификации, и `??` — генерация, создавшая
// новый файл, тоже обязана попасть в коммит (AGENTS.md: сгенерированное коммитится).
import { execSync } from "node:child_process";

const GENERATED = ["api/generated", "packages/api-client"];

execSync("pnpm api:generate", { stdio: "inherit" });

const out = execSync(`git status --porcelain -- ${GENERATED.join(" ")}`, { encoding: "utf8" });
if (out.trim()) {
  console.error("api:drift: сгенерированные файлы расходятся с коммитом (включая новые):");
  console.error(out.trimEnd());
  process.exit(1);
}
console.log("api:drift: генерация совпадает с коммитом");
