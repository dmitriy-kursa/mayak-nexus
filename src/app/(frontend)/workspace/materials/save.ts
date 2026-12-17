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
  otherWorlds: boolean;
  tags: string;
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
  const otherWorlds = Boolean(input.values?.otherWorlds);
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
  if (visibility === "owner" && user.role !== "lorekeeper")
    return { error: "Тайну ведёт только Хранитель." };
  if (visibility === "secret" && world.job === "Мастер")
    return { error: "Секретную информацию ведёт Куратор мира." };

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
    affectsWorlds: otherWorlds,
    tags: tags.map((tag) => ({ tag })),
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
