import { randomUUID } from "node:crypto";
import { atLeast } from "@/access";
import type { Entity, User } from "@/payload-types";
import type { Payload } from "payload";
import { visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { rich, worldsFor } from "../materials/model";

export type QuickInput = {
  id?: number;
  stamp?: string;
  world: number;
  name: string;
  date: string;
  happened: string;
  changed: string;
  visibility: string;
  /** Масштаб события (v0.6.0): world | crossworld | multiverse. */
  scope: string;
  /** Затронутые миры для межмирового масштаба. */
  affectedWorlds?: number[];
  send: boolean;
};
export type QuickResult = { error?: string; id?: number; stamp?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Быстрая заявка по результатам игры. Создаёт запись-событие того же вида,
 * что и полный редактор: черновик остаётся у автора, отправленная заявка
 * попадает в очередь Куратору. Дата игры и признак «затрагивает другие миры»
 * сохраняются в отдельных полях, чтобы Куратор видел их в очереди.
 */
export async function submitReport(
  payload: Payload,
  user: User | null,
  input: QuickInput,
): Promise<QuickResult> {
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const name = String(input?.name ?? "")
    .trim()
    .slice(0, 160);
  const happened = String(input?.happened ?? "")
    .trim()
    .slice(0, 1200);
  const changed = String(input?.changed ?? "").slice(0, 40000);
  const date = String(input?.date ?? "").trim();
  const visibility = String(input?.visibility ?? "gm") as Entity["visibility"];

  if (!name) return { error: "Укажите название события." };
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости." };
  if (date && !DAY.test(date))
    return { error: "Укажите дату игры в формате ГГГГ-ММ-ДД." };
  if (input.send && !happened)
    return {
      error:
        "Опишите, что произошло: без этого Куратор не сможет рассмотреть заявку.",
    };

  const world = (await worldsFor(payload, user)).find(
    (item) => item.id === Number(input.world),
  );
  if (!world)
    return {
      error:
        "Мир больше не входит в ваши назначения. Обновите страницу и выберите мир заново.",
    };
  if (visibility === "owner" && user.role !== "lorekeeper")
    return { error: "Тайну ведёт только Хранитель." };
  // v0.6.0 — масштаб: мультивселенское заводит только Администратор и
  // Хранитель, межмировому нужен хотя бы один затронутый мир.
  const scopeRaw = String(input?.scope ?? "world");
  const scope: Entity["scope"] = ["crossworld", "multiverse"].includes(scopeRaw)
    ? (scopeRaw as Entity["scope"])
    : "world";
  if (scope === "multiverse" && !atLeast(user, "admin"))
    return { error: "Мультивселенские события заводит Администратор или Хранитель." };
  let affected: number[] = [];
  if (scope === "crossworld") {
    const wanted = [
      ...new Set(
        (Array.isArray(input?.affectedWorlds) ? input.affectedWorlds : [])
          .map((id) => Number(id))
          .filter(
            (id) => Number.isSafeInteger(id) && id > 0 && id !== world.id,
          ),
      ),
    ];
    if (!wanted.length)
      return {
        error:
          "Отметьте затронутые миры: межмировое событие согласуют Кураторы этих миров.",
      };
    const found = await payload.find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [{ id: { in: wanted } }, { _status: { equals: "published" } }],
      },
      select: { name: true },
    });
    affected = found.docs.map((row) => Number(row.id));
    if (affected.length !== wanted.length)
      return { error: "Часть затронутых миров не найдена. Обновите страницу." };
  }
  if (visibility === "secret" && world.job === "Мастер")
    return { error: "Секретную информацию ведёт Куратор мира." };

  const opts = {
    collection: "entities" as const,
    user,
    overrideAccess: false,
    depth: 0,
  };
  const old = input.id
    ? await payload
        .findByID({ ...opts, id: Number(input.id), draft: true })
        .catch(() => null)
    : null;

  if (input.id && !old) return { error: "Заявка не найдена." };
  if (old && (old.author !== user.id || old.world !== world.id))
    return { error: "Эта заявка принадлежит другому автору или миру." };
  if (old && !old.needsChanges && old._status !== "draft")
    return {
      error:
        "Заявка уже передана на рассмотрение. Правки возможны после возврата на доработку.",
    };
  if (old && old.updatedAt !== input.stamp)
    return {
      error:
        "Заявка изменена в другой вкладке. Скопируйте текст и обновите страницу.",
    };

  const data = {
    name,
    type: "event" as const,
    visibility,
    summary: happened,
    world: world.id,
    gameDate: date || null,
    scope,
    affectedWorlds: affected,
    affectsWorlds: scope !== "world",
    body: rich(changed),
  };
  const context = { writerStamp: old?.updatedAt, keepRevision: !input.send };

  try {
    let row: Entity;
    if (!old) {
      const slug =
        (slugify(name).slice(0, 70) || "record") +
        "-" +
        randomUUID().slice(0, 8);
      row = input.send
        ? await payload.create({
            ...opts,
            draft: false,
            data: { ...data, stage: "draft", slug, _status: "published" },
          })
        : await payload.create({
            ...opts,
            draft: true,
            data: { ...data, stage: "draft", slug, _status: "draft" },
          });
    } else if (!input.send && !old.needsChanges) {
      row = await payload.update({
        ...opts,
        id: old.id,
        draft: true,
        overrideLock: false,
        context,
        data: { ...data, _status: "draft" },
      });
    } else {
      row = await payload.update({
        ...opts,
        id: old.id,
        draft: false,
        overrideLock: false,
        context,
        data: { ...data, _status: "published" },
      });
    }
    return { id: row.id, stamp: row.updatedAt };
  } catch {
    return {
      error:
        "Не удалось сохранить заявку. Проверьте права и попробуйте ещё раз — текст остался в форме.",
    };
  }
}
