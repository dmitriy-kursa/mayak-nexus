"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import type { Entity } from "@/payload-types";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { session } from "../../../session";
import { richPlain } from "@/lib/richDoc";
import { path, worldsFor } from "./model";
import { dropPicture } from "./cleanup";

export type {
  Values,
  Save,
  Result,
  Picture,
  UpResult,
  Conflict,
  ConflictValues,
} from "./save";
import type { Save, Result, UpResult } from "./save";
import { saveEntity } from "./save";
import { savePicture } from "./picture";
import { publishProposalDirect } from "@/lib/proposals";

/**
 * v0.6.30 — загрузка картинки перенесена в `picture.ts` и вызывается из браузера
 * через маршрут `/workspace/picture` (`pictureClient.ts`). Серверное действие оставлено
 * для совместимости: у действий тело ограничено 1 МБ, поэтому большой файл доходил
 * только как 413.
 */
export async function uploadPicture(form: FormData): Promise<UpResult> {
  return savePicture(form);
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

  // Запись из пакета заявок уходит Куратору только вместе с пакетом.
  const bundle = await payload
    .find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 1,
      pagination: false,
      where: {
        and: [
          { changes: { in: [doc.id] } },
          { needsChanges: { not_equals: true } },
        ],
      },
      select: { title: true },
    })
    .catch(() => null);
  if (bundle?.docs?.length)
    return {
      error: `Запись входит в заявку «${String(bundle.docs[0].title ?? "")}» — отправьте заявку целиком в разделе «Заявки».`,
    };

  if (!richPlain(doc.body).trim())
    return { error: "Добавьте основной текст перед отправкой." };

  // v0.6.22 — Администратор и Хранитель публикуют правку канона сразу, без очереди.
  if (doc.proposalFor && atLeast(user, "admin")) {
    const outcome = await publishProposalDirect(payload, user, doc.id);
    if (outcome !== "ok")
      return {
        error:
          "Не удалось применить правку к записи канона — обновите страницу и повторите.",
      };
    revalidatePath(path);
    revalidatePath("/workspace");
    revalidatePath("/review");
    return {};
  }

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

/** Серверное действие редактора: проверка входа, сохранение и обновление страниц. */
export async function write(input: Save): Promise<Result> {
  const { user, payload } = await session();
  const result = await saveEntity(payload, user, input);
  if (!result.error) {
    revalidatePath(path);
    revalidatePath(`/workspace`);
  }
  return result;
}
