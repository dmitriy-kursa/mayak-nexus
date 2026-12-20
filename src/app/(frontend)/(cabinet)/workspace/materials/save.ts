import { randomUUID } from "node:crypto";
import { atLeast } from "@/access";
import type { Entity, User } from "@/payload-types";
import type { Payload } from "payload";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { plain, rich, worldsFor } from "./model";

export type Values = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  text: string;
  gameDate: string;
  /** Масштаб записи (v0.6.0): world | crossworld | multiverse. */
  scope: string;
  /** Затронутые миры для межмирового масштаба. */
  affectedWorlds: number[];
  tags: string;
  /** Связанные записи: сущность этого мира и подпись связи. */
  related: { entity: number; label: string }[];
  code?: string;
  image?: number | null;
  alt: string;
};
export type Save = {
  id: number;
  world: number;
  stamp: string;
  send: boolean;
  values: Values;
};
export type Result = { error?: string; id?: number; stamp?: string };
export type Picture = { id: number; url: string; alt: string };
export type UpResult = { error?: string; picture?: Picture };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Метки из строки «через запятую»: без повторов, не больше 12 штук. */
export function parseTags(raw: unknown): string[] {
  const seen = new Set<string>();
  for (const part of String(raw ?? "").split(/[,\n;]/)) {
    const tag = part.trim().replace(/\s+/g, " ").slice(0, 40);
    if (tag) seen.add(tag);
  }
  return [...seen].slice(0, 12);
}

/**
 * Связанные записи: только канон этого же мира, доступный автору.
 * Без повторов и без ссылки на саму запись, не больше 12 штук.
 */
async function cleanRelated(
  payload: Payload,
  user: User,
  world: number,
  self: number,
  raw: unknown,
): Promise<{ entity: number; label: string | null }[]> {
  if (!Array.isArray(raw) || !raw.length) return [];
  const rows = raw
    .map((row: any) => ({
      entity: Number(row?.entity),
      label: String(row?.label ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 60),
    }))
    .filter(
      (row) => Number.isInteger(row.entity) && row.entity > 0 && row.entity !== self,
    );
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((row) => row.entity))].slice(0, 40);
  const { docs } = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: 0,
    pagination: false,
    where: {
      and: [
        { id: { in: ids } },
        { world: { equals: world } },
        { stage: { equals: "canon" } },
        { _status: { equals: "published" } },
      ],
    },
  });
  const allowed = new Set(docs.map((doc) => doc.id));
  const seen = new Set<number>();
  const out: { entity: number; label: string | null }[] = [];
  for (const row of rows) {
    if (out.length >= 12) break;
    if (!allowed.has(row.entity) || seen.has(row.entity)) continue;
    seen.add(row.entity);
    out.push({ entity: row.entity, label: row.label || null });
  }
  return out;
}

export async function saveEntity(
  payload: Payload,
  user: User | null,
  input: Save,
): Promise<Result> {
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const name = String(input.values?.name ?? "")
    .trim()
    .slice(0, 160);
  const summary = String(input.values?.summary ?? "")
    .trim()
    .slice(0, 1200);
  const text = String(input.values?.text ?? "").slice(0, 40000);
  const type = entityType(input.values?.type)?.value;
  const visibility = input.values?.visibility as Entity["visibility"];
  const gameDate = String(input.values?.gameDate ?? "").trim();
  const scopeRaw = String(input.values?.scope ?? "world");
  const scope: Entity["scope"] = ["crossworld", "multiverse"].includes(scopeRaw)
    ? (scopeRaw as Entity["scope"])
    : "world";
  const tags = parseTags(input.values?.tags);
  // Код записи — архивный номер, его ведёт Куратор и выше. Мастер поле не присылает и не затирает.
  const code = atLeast(user, "curator")
    ? String(input.values?.code ?? "").trim().slice(0, 40)
    : undefined;

  if (!name) return { error: "Укажите название записи." };
  if (!type) return { error: "Выберите тип записи." };
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости." };
  if (gameDate && !DAY.test(gameDate))
    return { error: "Дата игры — в формате ГГГГ-ММ-ДД." };

  const world = (await worldsFor(payload, user)).find(
    (item) => item.id === Number(input.world),
  );
  if (!world)
    return {
      error: "Мир больше не входит в ваши назначения. Обновите страницу.",
    };
  const related = await cleanRelated(
    payload,
    user,
    world.id,
    Number(input.id) || 0,
    input.values?.related,
  );
  if (visibility === "owner" && user.role !== "lorekeeper")
    return { error: "Тайну ведёт только Хранитель." };
  if (visibility === "secret" && world.job === "Мастер")
    return { error: "Секретную информацию ведёт Куратор мира." };
  // v0.6.0 — масштаб события. Мультивселенское заводит только Администратор и
  // Хранитель; межмировому нужен хотя бы один затронутый мир, чьи Кураторы
  // будут согласовывать изменения.
  if (scope === "multiverse" && !atLeast(user, "admin"))
    return {
      error: "Мультивселенские события заводит Администратор или Хранитель.",
    };
  let affected: number[] = [];
  if (scope === "crossworld") {
    const wanted = [
      ...new Set(
        (Array.isArray(input.values?.affectedWorlds)
          ? input.values.affectedWorlds
          : []
        )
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
        and: [
          { id: { in: wanted } },
          { _status: { equals: "published" } },
        ],
      },
      select: { name: true },
    });
    affected = found.docs.map((w) => Number(w.id));
    if (affected.length !== wanted.length)
      return {
        error:
          "Часть затронутых миров не найдена. Обновите страницу и выберите миры заново.",
      };
  }

  const opts = {
    collection: "entities" as const,
    user,
    overrideAccess: false,
    depth: 0,
  };
  const old = input.id
    ? await payload.findByID({ ...opts, id: Number(input.id), draft: true })
    : null;

  if (old && (old.author !== user.id || old.world !== world.id))
    return { error: "Этот материал принадлежит другому автору или миру." };
  if (old && !old.needsChanges && old._status !== "draft")
    return {
      error:
        "Материал уже передан на рассмотрение. Правки возможны после возврата на доработку.",
    };
  if (old && old.updatedAt !== input.stamp)
    return {
      error:
        "Материал изменён в другой вкладке. Скопируйте текст и обновите страницу.",
    };

  // Картинку принимаем только свою и только из этого мира.
  // undefined — картинку не трогали (оставляем прежнюю), null — автор её убрал.
  let image: number | null | undefined;
  if (input.values?.image === null) image = null;
  else if (input.values?.image) {
    const id = Number(input.values.image);
    const picture = Number.isSafeInteger(id)
      ? await payload
          .findByID({
            collection: "media",
            id,
            depth: 0,
            user,
            overrideAccess: false,
            disableErrors: true,
          })
          .catch(() => null)
      : null;
    if (!picture)
      return { error: "Изображение недоступно. Загрузите его заново." };
    const owner =
      typeof picture.world === "object" && picture.world
        ? picture.world.id
        : picture.world;
    if (owner && Number(owner) !== world.id)
      return { error: "Изображение принадлежит другому миру." };
    image = picture.id;
  }

  const keep = Boolean(old && plain(old.body) === null);
  if (input.send && !keep && !text.trim())
    return { error: "Перед отправкой добавьте основной текст." };

  const data = {
    name,
    type,
    visibility,
    summary,
    world: world.id,
    gameDate: gameDate || null,
    scope,
    affectedWorlds: affected,
    affectsWorlds: scope !== "world",
    tags: tags.map((tag) => ({ tag })),
    related: related.map((row) => ({ entity: row.entity, label: row.label })),
    ...(code === undefined ? {} : { code: code || null }),
    ...(image === undefined ? {} : { image }),
    ...(keep ? {} : { body: rich(text) }),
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
    if (image) {
      const alt = String(input.values?.alt ?? "")
        .trim()
        .slice(0, 300);
      await payload
        .update({
          collection: "media",
          id: image,
          user,
          overrideAccess: false,
          depth: 0,
          data: { alt },
        })
        .catch(() => null);
    }
    return { id: row.id, stamp: row.updatedAt };
  } catch {
    return {
      error:
        "Не удалось сохранить. Проверьте права и актуальность записи — текст остался в форме.",
    };
  }
}
