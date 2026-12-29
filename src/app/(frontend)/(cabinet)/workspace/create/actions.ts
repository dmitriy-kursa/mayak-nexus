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
  change: ChangeDraft;
  /** v0.6.18 — правка заявки куратором мира и выше, пока она ждёт решения. */
  curator?: boolean;
};

export type DraftOutcome = {
  error?: string;
  reason?: string;
  conflict?: Conflict;
  appId?: number;
  entityId?: number;
  stamp?: string;
};

/** Сохранение одного изменения заявки (автосохранение и «Сохранить черновик»). */
export async function saveDraft(input: DraftInput): Promise<DraftOutcome> {
  const { payload, user } = await session();
  const curator = input?.curator === true;
  if (!user || (curator ? !atLeast(user, "curator") : !atLeast(user, "gm")))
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
  // Куратор правит уже существующую заявку из очереди — состав заявки не меняется.
  if (curator && !entityIdIn)
    return { error: "Заявка не найдена — обновите страницу.", reason: "invalid" };

  const result: Result = await saveEntity(payload, user, {
    id: entityIdIn,
    world,
    stamp: change.stamp ?? "",
    send: false,
    token: change.token,
    // Изменение в заявке — личный черновик автора: его ведёт один экран с
    // автосохранением, поэтому расхождение штампа не повод для конфликта.
    // Канон и чужие записи по-прежнему защищены штампом (ownDraft там не срабатывает).
    ownDraft: !curator,
    curatorEdit: curator,
    proposalFor:
      change.kind === "edit" && !curator
        ? Number(change.targetId)
        : undefined,
    values: change.values,
  });
  if (result.error || !result.id)
    return {
      error: result.error ?? "Не удалось сохранить изменение.",
      reason: result.reason,
      conflict: result.conflict,
    };
  const entityId = Number(result.id);
  if (curator)
    return { entityId, stamp: result.stamp, appId: Number(input.appId) || 0 };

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
        data: { changes: ids },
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
        // Техническое название: в интерфейсе заявка/пакет показываются без него.
        title: "Пакет заявок",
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
  return { ok: true };
}

/**
 * v0.6.18 — объединение черновиков в пакет.
 * Пакет — только группировка: своего статуса у него нет, поэтому объединять
 * можно лишь черновики автора из одного мира (у всех одинаковый статус —
 * «черновик»). Объединяет только автор и только свои заявки.
 */

type AppRow = {
  id: number;
  world: number;
  author: number;
  submittedAt?: string | null;
  changes?: unknown;
};

async function ownDraftApp(
  payload: any,
  user: any,
  id: number,
): Promise<{ app?: AppRow; error?: string }> {
  const app: any = await payload
    .findByID({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      disableErrors: true,
    })
    .catch(() => null);
  if (!app) return { error: "Заявка не найдена или недоступна — обновите страницу." };
  if (Number(app.author) !== Number(user.id))
    return { error: "Объединять в пакет можно только свои заявки." };
  if (app.submittedAt || app.needsChanges === true)
    return {
      error:
        "Заявка уже отправлена на рассмотрение — объединять в пакет можно только черновики.",
    };
  return { app: app as AppRow };
}

function refreshDesk() {
  revalidatePath("/workspace/materials");
  revalidatePath("/workspace");
  revalidatePath("/workspace/create");
}

/** Добавить текущую заявку-черновик в существующий пакет черновиков. */
export async function addToBundle(input: {
  appId: number;
  bundleId: number;
}): Promise<{ ok?: boolean; appId?: number; error?: string }> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };
  const appId = Number(input?.appId) || 0;
  const bundleId = Number(input?.bundleId) || 0;
  if (!appId || !bundleId || appId === bundleId)
    return { error: "Выберите пакет." };

  const own = await ownDraftApp(payload, user, appId);
  if (!own.app) return { error: own.error };
  const bundle = await ownDraftApp(payload, user, bundleId);
  if (!bundle.app) return { error: bundle.error };
  if (Number(own.app.world) !== Number(bundle.app.world))
    return { error: "Заявки пакета должны быть из одного мира." };

  const ownIds = changeIds(own.app.changes);
  const bundleIds = changeIds(bundle.app.changes);
  if (bundleIds.length < 2)
    return { error: "Выбранная заявка ещё не пакет — создайте пакет из неё." };
  if (ownIds.some((id) => bundleIds.includes(id)))
    return { error: "Эта заявка уже входит в выбранный пакет." };

  try {
    await payload.update({
      collection: "applications",
      id: bundleId,
      user,
      overrideAccess: false,
      depth: 0,
      context: { regroup: true },
      data: { changes: [...bundleIds, ...ownIds] },
    });
    await payload.delete({
      collection: "applications",
      id: appId,
      user,
      overrideAccess: false,
    });
  } catch {
    return { error: "Не удалось добавить заявку в пакет — попробуйте ещё раз." };
  }
  refreshDesk();
  return { ok: true, appId: bundleId };
}

/** Собрать новый пакет из текущей заявки и выбранных черновиков вне пакетов. */
export async function createBundle(input: {
  appId: number;
  appIds: number[];
}): Promise<{ ok?: boolean; appId?: number; error?: string }> {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };
  const appId = Number(input?.appId) || 0;
  if (!appId) return { error: "Сначала сохраните заявку." };
  const chosen = [
    ...new Set(
      (Array.isArray(input?.appIds) ? input.appIds : [])
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0 && id !== appId),
    ),
  ];
  if (!chosen.length)
    return { error: "Выберите хотя бы одну заявку для пакета." };

  const own = await ownDraftApp(payload, user, appId);
  if (!own.app) return { error: own.error };
  const ownIds = changeIds(own.app.changes);
  if (!ownIds.length) return { error: "В заявке нет записей." };

  const extraIds: number[] = [];
  for (const id of chosen) {
    const other = await ownDraftApp(payload, user, id);
    if (!other.app) return { error: other.error };
    if (Number(other.app.world) !== Number(own.app.world))
      return { error: "Заявки пакета должны быть из одного мира." };
    const ids = changeIds(other.app.changes);
    if (ids.length !== 1)
      return {
        error: "В пакет можно добавить только одиночные черновики — не другой пакет.",
      };
    extraIds.push(ids[0]);
  }
  const all = [...new Set([...ownIds, ...extraIds])];
  if (all.length < 2) return { error: "В пакете должно быть не меньше двух заявок." };

  try {
    await payload.update({
      collection: "applications",
      id: appId,
      user,
      overrideAccess: false,
      depth: 0,
      context: { regroup: true },
      data: { changes: all },
    });
    for (const id of chosen)
      await payload.delete({
        collection: "applications",
        id,
        user,
        overrideAccess: false,
      });
  } catch {
    return { error: "Не удалось собрать пакет — попробуйте ещё раз." };
  }
  refreshDesk();
  return { ok: true, appId };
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
      gmNotes: richJson(target.gmNotes),
      curatorNotes: richJson(target.curatorNotes),
      ownerNotes: richJson(target.ownerNotes),
    },
    picture,
  };
}
