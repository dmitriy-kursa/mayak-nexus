"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import type { Entity } from "@/payload-types";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { session } from "../../session";
import { path, plain, rich, worldsFor } from "./model";

export type Values = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  text: string;
};
export type Save = {
  id: number;
  world: number;
  stamp: string;
  send: boolean;
  values: Values;
};
export type Result = { error?: string; id?: number; stamp?: string };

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

  const keep = Boolean(old && plain(old.body) === null);
  if (input.send && !keep && !text.trim())
    return { error: "Перед отправкой добавьте основной текст." };

  const data = {
    name,
    type,
    visibility,
    summary,
    world: world.id,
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
