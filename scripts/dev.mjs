// v0.6.25 — запуск dev-сервера с автоматической уборкой устаревшего кэша.
//
// Почему это нужно. В dev-режиме Next.js (webpack) держит серверные чанки в `.next/server`.
// Если файлы проекта перезаписали при работающем `next dev` (распаковали пакет обновления,
// сделали git pull, пересобрали зависимости) или в `.next` осталась производственная
// сборка (`next build`), серверный vendor-чанк `@payloadcms` расходится с остальными
// модулями и страницы мира падают с
//   TypeError: __webpack_modules__[moduleId] is not a function
// (стек: @payloadcms/richtext-lexical → @payloadcms/ui/exports/client → vendor-chunks/@payloadcms.js).
// Это не ошибка кода проекта: лечится только чистым `.next`.
//
// Скрипт при каждом запуске сравнивает время изменения исходников с отметкой прошлого
// запуска dev и, если файлы новее (или в `.next` лежит сборка `next build`, или отметки
// вовсе нет), сам удаляет `.next` и `node_modules/.cache` и только потом стартует `next dev`.
// Обычный перезапуск без правок ничего не чистит.

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const root = process.cwd();
const nextDir = path.join(root, ".next");
const marker = path.join(nextDir, "dev-started");
const PORT = "3001";

// Что считаем исходниками. `node_modules` и `.next` обходим только как исключения.
const SOURCES = [
  "src",
  "public",
  "next.config.mjs",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
];
const SKIP = new Set(["node_modules", ".next", ".git", ".vercel"]);

const statOf = (target) => {
  try {
    return statSync(target);
  } catch {
    return null;
  }
};

/** Самое позднее время изменения внутри файла или папки. */
function newestMtime(target) {
  const stat = statOf(target);
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  let entries = [];
  try {
    entries = readdirSync(target, { withFileTypes: true });
  } catch {
    return newest;
  }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const child = path.join(target, entry.name);
    newest = Math.max(newest, newestMtime(child));
  }
  return newest;
}

const sourceTime = Math.max(
  0,
  ...SOURCES.map((name) => newestMtime(path.join(root, name))),
);
const markerStat = statOf(marker);
const markerTime = markerStat ? markerStat.mtimeMs : 0;
const fromBuild = Boolean(statOf(path.join(nextDir, "BUILD_ID")));
const force = process.argv.includes("--force");

let reason = "";
if (force) reason = "запрошена принудительная чистка (dev:clean)";
else if (fromBuild) reason = "в .next лежит производственная сборка (next build)";
else if (statOf(nextDir) && !markerTime)
  reason = "в .next нет отметки запуска dev (кэш от другого запуска)";
else if (sourceTime > markerTime)
  reason = "файлы проекта изменены после прошлого запуска";

if (reason) {
  console.log(`[dev] Устаревший кэш — чищу .next и node_modules/.cache: ${reason}.`);
  for (const dir of [".next", path.join("node_modules", ".cache")]) {
    try {
      rmSync(path.join(root, dir), {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    } catch (error) {
      console.error(
        `[dev] Не удалось удалить ${dir}: ${error?.code ?? error}. ` +
          "Закройте работающий next dev (Ctrl+C) и запустите npm run dev снова.",
      );
      process.exit(1);
    }
  }
} else {
  console.log("[dev] Кэш актуален, чистка не нужна.");
}

// Отметка ставится до старта: правки, сделанные уже при работающем сервере,
// окажутся новее неё и приведут к чистке следующего запуска.
mkdirSync(nextDir, { recursive: true });
writeFileSync(marker, new Date().toISOString());

// Проверка логики без собственно запуска сервера (для тестов обновления).
if (process.env.DEV_CHECK === "1") process.exit(0);

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "-p", PORT], {
  stdio: "inherit",
  cwd: root,
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    child.kill(signal);
  });
}
child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
