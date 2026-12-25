"use server";

import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import { changeIds, submitBundle } from "@/lib/applications";
import { mediaUrl } from "@/lib/media";
import { richJson } from "@/lib/richDoc";
import { canProposeChange } from "@/lib/proposals";
import { session } from "../../../session";
import { saveEntity } from "../materials/save";
import type { Conflict, Picture, Result, Values } from "../materials/save";

/**
 * Единая форма заявки: изменения заявки — это записи-черновики (новая запись или
 * предложение правки к записи канона). Одна заявка (`applications`) объединяет
 * любое их количество; решения по-прежнему принимаются по заявке целиком.
 */

export type ChangeDraft = {
  /** Уже сохранённая запись изменения; 0 — ещё не сохранялась. */
  entityId?: number;
  stamp?: string;
  /** Ключ создания: повтор запроса не заводит второй черновик. */
  token?: string;
  kind: "new" | "edit";
  /** Запись канона, которую меняет предложение (для kind === "edit"). */
  targetId?: number;
  values: Values;
};

export type DraftInput = {
  appId?: number;
  world: number;
  title?: string;
  note?: string;
  change: ChangeDraft;
};

export type DraftOutcome = {
  error?: string;
  reason?: string;
  conflict?: Conflict;
  appId?: number;
  entityId?: number;
  stamp?: string;
};

const DAY_LABEL = (date = new Date()) =>
  date.toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const defaultTitle = () => `Заявка от ${DAY_LABEL()}`;

/** Сохранение одного изменения заявки (автосохранение и «Сохранить черновик»). */
export async function saveDraft(input: DraftInput): Promise<DraftOutcome> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm"))
    return {
      error: "Нужна учётная запись ведущего. Войдите заново.",
      reason: "denied",
    };
  const world = Number(input?.world);
  if (!Number.isSafeInteger(world) || world < 1)
    return { error: "Выберите мир заявки.", reason: "invalid" };

  const change = input.change;
  if (!change || (change.kind !== "new" && change.kind !== "edit"))
    return { error: "Неизвестный вид изменения.", reason: "invalid" };

  const entityIdIn = Number(change.entityId) || 0;
  if (change.kind === "edit" && !Number(change.targetId) && !entityIdIn)
    return { error: "Выберите запись канона, которую меняете.", reason: "invalid" };

  const result: Result = await saveEntity(payload, user, {
    id: entityIdIn,
    world,
    stamp: change.stamp ?? "",
    send: false,
    token: change.token,
    // Изменение в заявке — личный черновик автора: его ведёт один экран с
    // автосохранением, поэтому расхождение штампа не повод для конфликта.
    // Канон и чужие записи по-прежнему защищены штампом (ownDraft там не срабатывает).
    ownDraft: true,
    proposalFor:
      change.kind === "edit" ? Number(change.targetId) : undefined,
    values: change.values,
  });
  if (result.error || !result.id)
    return {
      error: result.error ?? "Не удалось сохранить изменение.",
      reason: result.reason,
      conflict: result.conflict,
    };
  const entityId = Number(result.id);

  const titleText = String(input.title ?? "")
    .trim()
    .slice(0, 200);
  const noteText = String(input.note ?? "")
    .trim()
    .slice(0, 2000);
  let appId = Number(input.appId) || 0;

  try {
    if (appId) {
      const app: any = await payload
        .findByID({
          collection: "applications",
          id: appId,
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          disableErrors: true,
        })
        .catch(() => null);
      if (!app)
        return {
          error:
            "Заявка не найдена или недоступна — обновите страницу и попробуйте ещё раз.",
          reason: "denied",
          entityId,
          stamp: result.stamp,
        };
      const ids = changeIds(app.changes);
      if (!ids.includes(entityId)) ids.push(entityId);
      await payload.update({
        collection: "applications",
        id: appId,
        user,
        overrideAccess: false,
        depth: 0,
        data: {
          title: titleText || app.title,
          note: noteText || app.note || null,
          changes: ids,
        },
      });
      return {
        appId,
        entityId,
        stamp: result.stamp,
      };
    }

    const created: any = await payload.create({
      collection: "applications",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      data: {
        title: titleText || defaultTitle(),
        note: noteText || null,
        world,
        changes: [entityId],
        stage: "draft",
      },
    });
    appId = Number(created.id);
    return { appId, entityId, stamp: result.stamp };
  } catch (error) {
    return {
      error:
        String((error as Error | undefined)?.message ?? "") ||
        "Не удалось сохранить заявку. Изменение сохранено — повторите ещё раз.",
      reason: "denied",
      entityId,
      stamp: result.stamp,
    };
  }
}

/** Название и пояснение заявки: сохраняются без правки изменений. */
export async function saveApplicationMeta(input: {
  appId: number;
  title: string;
  note: string;
}): Promise<{ error?: string }> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm")) return { error: "Нужна учётная запись ведущего." };
  const appId = Number(input?.appId);
  if (!Number.isSafeInteger(appId) || appId < 1) return { error: "Заявка ещё не создана." };
  const title = String(input.title ?? "")
    .trim()
    .slice(0, 200);
  if (!title) return { error: "Укажите название заявки." };
  const note = String(input.note ?? "")
    .trim()
    .slice(0, 2000);
  try {
    await payload.update({
      collection: "applications",
      id: appId,
      user,
      overrideAccess: false,
      depth: 0,
      data: { title, note: note || null },
    });
    return {};
  } catch (error) {
    return {
      error:
        String((error as Error | undefined)?.message ?? "") ||
        "Не удалось сохранить название заявки.",
    };
  }
}

/** Убрать изменение из заявки: черновик записи удаляется, заявка без изменений — тоже. */
export async function removeChange(input: {
  appId?: number;
  entityId?: number;
}): Promise<{ error?: string; appId?: number; appDeleted?: boolean }> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm")) return { error: "Нужна учётная запись ведущего." };
  const entityId = Number(input?.entityId) || 0;
  const appId = Number(input?.appId) || 0;

  if (entityId) {
    await payload
      .delete({ collection: "entities", id: entityId, user, overrideAccess: false })
      .catch(() => null);
  }
  if (!appId) return { appId: 0, appDeleted: true };

  const app: any = await payload
    .findByID({
      collection: "applications",
      id: appId,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      disableErrors: true,
    })
    .catch(() => null);
  if (!app) return { appId: 0, appDeleted: true };

  const ids = changeIds(app.changes).filter((id) => id !== entityId);
  if (!ids.length) {
    await payload
      .delete({ collection: "applications", id: appId, user, overrideAccess: false })
      .catch(() => null);
    revalidatePath("/workspace/materials");
    revalidatePath("/workspace");
    return { appId: 0, appDeleted: true };
  }
  try {
    await payload.update({
      collection: "applications",
      id: appId,
      user,
      overrideAccess: false,
      depth: 0,
      data: { changes: ids },
    });
  } catch (error) {
    return {
      error:
        String((error as Error | undefined)?.message ?? "") ||
        "Не удалось убрать изменение из заявки.",
    };
  }
  revalidatePath("/workspace/materials");
  revalidatePath("/workspace");
  return { appId };
}

/** Отправить заявку Куратору: все её изменения публикуются и встают в очередь. */
export async function submitApplication(input: {
  appId: number;
}): Promise<{ ok?: boolean; error?: string }> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm")) return { error: "Нужна учётная запись ведущего." };
  const appId = Number(input?.appId) || 0;
  if (!appId) return { error: "Добавьте хотя бы одно изменение — пустую заявку отправить нельзя." };
  const outcome = await submitBundle(payload, user, appId).catch(() => "denied" as const);
  if (outcome === "invalid")
    return {
      error:
        "Проверьте заявку: в ней должно быть хотя бы одно изменение, и оно ещё не отправлено.",
    };
  if (outcome === "denied") return { error: "Заявка недоступна — обновите страницу." };
  revalidatePath("/workspace/materials");
  revalidatePath("/workspace");
  revalidatePath("/workspace/create");
  revalidatePath("/review");
  revalidatePath("/workspace/curator");
  revalidatePath("/workspace/decisions");
  return { ok: true };
}

export type TargetLoaded = {
  error?: string;
  name?: string;
  type?: string;
  values?: Values;
  picture?: Picture | null;
};

/**
 * Запись канона для правки: заполняем форму её полями.
 * Доступна только запись канона того же мира, где Мастер ведёт заявку.
 */
export async function loadTarget(input: {
  targetId: number;
  world: number;
}): Promise<TargetLoaded> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm")) return { error: "Нужна учётная запись ведущего." };
  const targetId = Number(input?.targetId);
  const world = Number(input?.world);
  if (!Number.isSafeInteger(targetId) || targetId < 1 || !Number.isSafeInteger(world) || world < 1)
    return { error: "Запись не выбрана." };

  const allowed = await canProposeChange(payload, user, world).catch(() => false);
  if (!allowed) return { error: "В этом мире вы не можете предлагать правки." };

  const target: any = await payload
    .findByID({
      collection: "entities",
      id: targetId,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      disableErrors: true,
    })
    .catch(() => null);
  if (
    !target ||
    target._status !== "published" ||
    target.stage !== "canon" ||
    target.proposalFor
  )
    return { error: "Это не запись канона — обновите страницу." };

  const targetWorld =
    typeof target.world === "object" && target.world ? target.world.id : target.world;
  if (Number(targetWorld) !== world)
    return { error: "Запись принадлежит другому миру." };

  let picture: Picture | null = null;
  const imageRef = target.image;
  const imageId =
    typeof imageRef === "object" && imageRef ? imageRef.id : imageRef;
  if (imageId) {
    const doc = await payload
      .findByID({
        collection: "media",
        id: Number(imageId),
        depth: 0,
        user,
        overrideAccess: false,
        disableErrors: true,
      })
      .catch(() => null);
    if (doc)
      picture = {
        id: doc.id,
        url: mediaUrl(doc as any) ?? "",
        alt: doc.alt ?? "",
      };
  }

  return {
    name: target.name ?? "",
    type: target.type ?? "event",
    values: {
      name: target.name ?? "",
      type: target.type ?? "event",
      visibility: target.visibility ?? "gm",
      summary: target.summary ?? "",
      body: richJson(target.body),
      gameDate: target.gameDate ? String(target.gameDate).slice(0, 10) : "",
      scope: target.scope ?? (target.affectsWorlds ? "crossworld" : "world"),
      affectedWorlds: Array.isArray(target.affectedWorlds)
        ? target.affectedWorlds
            .map((w: any) => (typeof w === "object" && w ? w.id : Number(w)))
            .filter((id: number) => Number.isSafeInteger(id) && id > 0)
        : [],
      tags: (target.tags ?? []).map((row: any) => row.tag ?? "").join(", "),
      code: target.code ?? "",
      related: Array.isArray(target.related)
        ? target.related
            .map((row: any) => ({
              entity:
                typeof row?.entity === "object" && row.entity
                  ? Number(row.entity.id)
                  : Number(row?.entity),
              label: String(row?.label ?? ""),
            }))
            .filter(
              (row: { entity: number }) =>
                Number.isSafeInteger(row.entity) && row.entity > 0,
            )
        : [],
      image: picture ? picture.id : null,
      alt: picture?.alt ?? "",
    },
    picture,
  };
}
