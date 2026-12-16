"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import type { Entity } from "@/payload-types";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { session } from "../../session";
import { path, plain, rich, worldsFor } from "./model";
import { dropPicture } from "./cleanup";

export type Values = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  text: string;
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

// Что можно загружать из редактора. SVG сознательно не входит: он исполняет скрипты.
const PICTURE_TYPES = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/avif", ".avif"],
  ["image/gif", ".gif"],
]);
const PICTURE_LIMIT = 8_000_000;

const pictureUrl = (id: number, filename: string | null | undefined) =>
  `/m/${id}${filename ? `/${encodeURIComponent(filename)}` : ""}`;

/** Загрузка картинки из карточки материала: мир и видимость берутся у записи. */
export async function uploadPicture(form: FormData): Promise<UpResult> {
  const { user, payload } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const file = form.get("file");
  if (!(file instanceof File) || !file.size)
    return { error: "Файл не выбран." };
  if (file.size > PICTURE_LIMIT)
    return { error: "Файл больше 8 МБ. Уменьшите изображение и повторите." };
  if (!PICTURE_TYPES.has(file.type))
    return { error: "Подойдут JPEG, PNG, WebP, AVIF или GIF." };

  const world = (await worldsFor(payload, user)).find(
    (item) => item.id === Number(form.get("world")),
  );
  if (!world) return { error: "Мир больше не входит в ваши назначения." };

  const visibility = String(
    form.get("visibility") ?? "gm",
  ) as Entity["visibility"];
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости." };
  if (visibility === "owner" && user.role !== "lorekeeper")
    return { error: "Тайну ведёт только Хранитель." };
  if (visibility === "secret" && world.job === "Мастер")
    return { error: "Секретную информацию ведёт Куратор мира." };

  const alt = String(form.get("alt") ?? "")
    .trim()
    .slice(0, 300);
  const buffer = Buffer.from(await file.arrayBuffer());

  try {
    const doc = await payload.create({
      collection: "media",
      user,
      overrideAccess: false,
      depth: 0,
      data: {
        alt,
        world: world.id,
        visibility,
        // До первой публикации материала файл закрыт даже при открытой видимости.
        unpublished: true,
      },
      file: {
        data: buffer,
        mimetype: file.type,
        name: file.name || `picture${PICTURE_TYPES.get(file.type) ?? ""}`,
        size: buffer.length,
      },
    });
    return {
      picture: {
        id: doc.id,
        url: pictureUrl(doc.id, doc.filename),
        alt: doc.alt ?? "",
      },
    };
  } catch {
    return { error: "Не удалось загрузить файл. Проверьте формат и размер." };
  }
}

/** Отправка сохранённого черновика из списка: содержимое не трогаем. */
export async function send(id: number): Promise<{ error?: string }> {
  const { user, payload } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const opts = {
    collection: "entities" as const,
    user,
    overrideAccess: false,
    depth: 0,
  };
  const doc = await payload
    .findByID({ ...opts, id: Number(id), draft: true })
    .catch(() => null);

  if (!doc) return { error: "Материал не найден." };
  if (doc.author !== user.id)
    return { error: "Этот материал принадлежит другому автору." };
  if (!doc.needsChanges && doc._status !== "draft")
    return { error: "Материал уже на рассмотрении." };

  const text = plain(doc.body);
  if (text !== null && !text.trim())
    return { error: "Добавьте основной текст перед отправкой." };

  try {
    // Тот же путь, что и в форме: writerStamp подтверждает, что запись
    // не изменилась с момента открытия, keepRevision:false снимает «доработку».
    await payload.update({
      ...opts,
      id: doc.id,
      draft: false,
      overrideLock: false,
      context: { writerStamp: doc.updatedAt, keepRevision: false },
      data: { _status: "published" },
    });
  } catch {
    return { error: "Не удалось отправить. Возможно, материал уже изменился." };
  }

  revalidatePath(path);
  revalidatePath("/workspace");
  revalidatePath("/review");
  return {};
}

/** Удаление черновика или заявки на доработке — только автором. */
export async function remove(id: number): Promise<{ error?: string }> {
  const { user, payload } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const opts = {
    collection: "entities" as const,
    user,
    overrideAccess: false,
    depth: 0,
  };
  const doc = await payload
    .findByID({ ...opts, id: Number(id), draft: true })
    .catch(() => null);

  if (!doc) return { error: "Материал не найден." };
  if (doc.author !== user.id)
    return { error: "Этот материал принадлежит другому автору." };
  if (!doc.needsChanges && doc._status !== "draft")
    return {
      error: "Удалить можно только черновик или заявку на доработке.",
    };

  const pictureRef = doc.image;
  const pictureId =
    typeof pictureRef === "object" && pictureRef ? pictureRef.id : pictureRef;

  try {
    await payload.delete({ ...opts, id: doc.id });
  } catch {
    return { error: "Не удалось удалить. Возможно, материал уже изменился." };
  }

  // Картинка, загруженная для этой записи, осталась бы сиротой в хранилище.
  if (pictureId) await dropPicture(payload, Number(pictureId), doc.id);

  revalidatePath(path);
  revalidatePath("/workspace");
  revalidatePath("/review");
  return {};
}

export async function write(input: Save): Promise<Result> {
  const { user, payload } = await session();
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

  if (!name) return { error: "Укажите название записи." };
  if (!type) return { error: "Выберите тип записи." };
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости." };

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
    revalidatePath(path);
    revalidatePath(`/workspace`);
    return { id: row.id, stamp: row.updatedAt };
  } catch {
    return {
      error:
        "Не удалось сохранить. Проверьте права и актуальность записи — текст остался в форме.",
    };
  }
}
