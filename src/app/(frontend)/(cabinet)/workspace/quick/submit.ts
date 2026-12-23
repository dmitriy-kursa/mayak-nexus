import { randomUUID } from "node:crypto";
import { atLeast } from "@/access";
import type { Entity, User } from "@/payload-types";
import type { Payload } from "payload";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { editableEntity, refId, withTransaction } from "@/lib/applications";
import { rich, worldsFor } from "../materials/model";

/** Максимум последствий в одном пакете «Итогов игры» (GAME-01, v0.6.6). */
export const QUICK_ITEMS_LIMIT = 20;

/**
 * Последствие в «Итогах игры»: новая запись или своя существующая запись
 * (черновик либо запись на доработке), которая уходит Куратору в том же пакете.
 */
export type QuickItem =
  | {
      kind: "new";
      /** Уже сохранённый черновик последствия: id и метка времени. */
      id?: number;
      stamp?: string;
      type: string;
      name: string;
      summary?: string;
      text?: string;
    }
  | { kind: "existing"; id: number };

/** Сохранённое новое последствие: id и метка для следующего сохранения. */
export type QuickItemStamp = { kind: "new"; id: number; stamp: string };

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
  /** Последствия одной отправки (GAME-01, v0.6.6). */
  items?: QuickItem[];
  send: boolean;
};

export type QuickResult = {
  error?: string;
  id?: number;
  stamp?: string;
  /** Сохранённые новые последствия — по порядку в списке. */
  items?: QuickItemStamp[];
  /** Заявка-пакет, созданная общей отправкой. */
  application?: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Последствие после проверки полей: что именно сохраняем. */
type PreparedItem =
  | {
      kind: "new";
      id: number | null;
      stamp: string;
      type: string;
      name: string;
      summary: string;
      text: string;
    }
  | { kind: "existing"; id: number };

const refNumber = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

const itemSlug = (value: string) =>
  (slugify(value).slice(0, 70) || "record") + "-" + randomUUID().slice(0, 8);

/**
 * Быстрая заявка по результатам игры. Создаёт запись-событие того же вида,
 * что и полный редактор: черновик остаётся у автора, отправленная заявка
 * попадает в очередь Куратору. Дата игры и признак «затрагивает другие миры»
 * сохраняются в отдельных полях, чтобы Куратор видел их в очереди.
 *
 * GAME-01 (v0.6.6): кроме события можно добавить последствия — новые записи
 * или свои черновики и записи на доработке. При отправке всё уходит одним
 * пакетом заявок; публикация идёт одной транзакцией, поэтому частичной
 * публикации не бывает.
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

  // GAME-01: последствия одной отправки проверяем до любых изменений.
  const rawItems: unknown[] = Array.isArray(input?.items) ? input.items : [];
  if (rawItems.length > QUICK_ITEMS_LIMIT)
    return {
      error: `В одной отправке не больше ${QUICK_ITEMS_LIMIT} последствий. Разделите итоги игры на несколько отправок.`,
    };
  const prepared: PreparedItem[] = [];
  const seen = new Set<number>();
  for (const unknownItem of rawItems) {
    const raw = (unknownItem ?? {}) as Record<string, unknown>;
    if (raw.kind === "existing") {
      const itemId = Number(raw.id);
      if (!Number.isSafeInteger(itemId) || itemId < 1)
        return {
          error:
            "Запись для изменения не найдена. Обновите страницу и выберите её заново.",
        };
      if (seen.has(itemId))
        return { error: "Одна и та же запись указана в последствиях дважды." };
      seen.add(itemId);
      prepared.push({ kind: "existing", id: itemId });
      continue;
    }
    if (raw.kind !== "new")
      return { error: "Неизвестный вид последствия. Обновите страницу." };
    const itemName = String(raw.name ?? "")
      .trim()
      .slice(0, 160);
    if (!itemName) return { error: "Укажите название нового последствия." };
    const kind = entityType(String(raw.type ?? ""));
    if (!kind)
      return { error: `Выберите тип записи для последствия «${itemName}».` };
    const summary = String(raw.summary ?? "")
      .trim()
      .slice(0, 1200);
    const text = String(raw.text ?? "").slice(0, 40000);
    if (!summary && !text.trim())
      return {
        error: `Опишите последствие «${itemName}»: без текста Куратор не сможет его рассмотреть.`,
      };
    const rawId = raw.id;
    const itemId =
      rawId === undefined || rawId === null || rawId === ""
        ? null
        : Number(rawId);
    if (itemId !== null) {
      if (!Number.isSafeInteger(itemId) || itemId < 1)
        return {
          error: `Последствие «${itemName}» сохранено неверно. Обновите страницу.`,
        };
      if (seen.has(itemId))
        return { error: "Одна и та же запись указана в последствиях дважды." };
      seen.add(itemId);
    }
    prepared.push({
      kind: "new",
      id: itemId,
      stamp: typeof raw.stamp === "string" ? raw.stamp : "",
      type: kind.value,
      name: itemName,
      summary,
      text,
    });
  }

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

  // GAME-01: записи-последствия (новые с id и изменяемые) проверяем до изменений.
  const knownIds = [
    ...new Set(
      prepared.flatMap((item) =>
        item.kind === "existing" ? [item.id] : item.id ? [item.id] : [],
      ),
    ),
  ];
  const rows = new Map<number, any>();
  if (knownIds.length) {
    const foundRows = await payload.find({
      collection: "entities",
      overrideAccess: true,
      draft: true,
      depth: 0,
      limit: 0,
      pagination: false,
      where: { id: { in: knownIds } },
      select: {
        name: true,
        world: true,
        author: true,
        _status: true,
        needsChanges: true,
        updatedAt: true,
      },
    });
    for (const row of foundRows.docs as any[]) rows.set(Number(row.id), row);
    for (const item of prepared) {
      const row = rows.get(item.id ?? 0);
      const mine =
        Boolean(row) &&
        editableEntity(row) &&
        refId(row.author) === Number(user.id) &&
        String(refNumber(row.world)) === String(world.id);
      if (item.kind === "existing") {
        if (!mine)
          return {
            error:
              "Изменить можно только свою запись-черновик или запись на доработке в выбранном мире. Обновите страницу.",
          };
      } else if (item.id) {
        if (!mine)
          return {
            error: `Последствие «${item.name}» больше недоступно для правки. Обновите страницу.`,
          };
        if (item.stamp && row?.updatedAt !== item.stamp)
          return {
            error: `Последствие «${item.name}» изменено в другой вкладке. Скопируйте текст и обновите страницу.`,
          };
      }
    }
    const busyIds = [
      ...knownIds,
      ...(input.send && old ? [Number(old.id)] : []),
    ];
    const busy = await payload.find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 1,
      pagination: false,
      where: { changes: { in: busyIds } },
      select: { title: true },
    });
    if (busy.docs.length)
      return {
        error: `Запись уже входит в пакет «${String(busy.docs[0].title ?? "")}» — отправьте его целиком в разделе «Пакеты заявок».`,
      };
  }
  const packageItems = prepared.length > 0;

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

  if (!packageItems) {
    // Одно событие без последствий — прежний путь, без пакета.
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
    } catch (error) {
      console.error("[quick] не удалось сохранить заявку:", error);
      return {
        error:
          "Не удалось сохранить заявку. Проверьте права и попробуйте ещё раз — текст остался в форме.",
      };
    }

  }

  const send = Boolean(input.send);
  try {
    return await withTransaction(payload, async (tx) => {
      // v0.6.8: у каждой операции — свой объект запроса. Payload дописывает в
      // переданный req.context служебные метки (writerStamp, keepRevision) и
      // переиспользует объект: общий req протаскивал writerStamp прошлой
      // операции в следующую. Из-за этого новое последствие в уже сохранённом
      // черновике падало на проверке writerStamp («не опубликовано ничего»).
      const txReq = () => ({ transactionID: tx.transactionID });
      // 1. Главное событие сохраняем черновиком: в пакет входят только
      //    черновики и записи на доработке.
      let main: Entity;
      if (!old) {
        main = await payload.create({
          ...opts,
          req: txReq(),
          draft: true,
          data: {
            ...data,
            stage: "draft",
            slug: itemSlug(name),
            _status: "draft",
          },
        });
      } else {
        main = await payload.update({
          ...opts,
          id: old.id,
          req: txReq(),
          draft: true,
          overrideLock: false,
          context: { writerStamp: old.updatedAt, keepRevision: true },
          data: { ...data, _status: "draft" },
        });
      }
      const mainId = Number(main.id);
      const stamps = new Map<number, string>([[mainId, String(main.updatedAt)]]);
      const itemIds: number[] = [];

      // 2. Последствия: новые записи — черновиками, изменяемые уже готовы.
      for (const item of prepared) {
        if (item.kind === "existing") {
          const fresh = await payload
            .findByID({
              collection: "entities",
              id: item.id,
              user,
              overrideAccess: false,
              draft: true,
              depth: 0,
              req: txReq(),
            })
            .catch(() => null);
          if (!fresh || !editableEntity(fresh))
            throw new Error("Последствие недоступно для правки.");
          stamps.set(item.id, String(fresh.updatedAt));
          continue;
        }
        const itemData = {
          name: item.name,
          type: item.type as Entity["type"],
          summary: item.summary || null,
          body: rich(item.text),
          world: world.id,
        };
        if (item.id) {
          const fresh = await payload
            .findByID({
              collection: "entities",
              id: item.id,
              user,
              overrideAccess: false,
              draft: true,
              depth: 0,
              req: txReq(),
            })
            .catch(() => null);
          if (!fresh || !editableEntity(fresh))
            throw new Error("Последствие недоступно для правки.");
          const saved = await payload.update({
            ...opts,
            id: item.id,
            req: txReq(),
            draft: true,
            overrideLock: false,
            context: { writerStamp: fresh.updatedAt, keepRevision: true },
            data: { ...itemData, _status: "draft" },
          });
          itemIds.push(Number(saved.id));
          stamps.set(Number(saved.id), String(saved.updatedAt));
        } else {
          const saved = await payload.create({
            ...opts,
            req: txReq(),
            draft: true,
            data: {
              ...itemData,
              visibility,
              stage: "draft",
              slug: itemSlug(item.name),
              _status: "draft",
            },
          });
          itemIds.push(Number(saved.id));
          stamps.set(Number(saved.id), String(saved.updatedAt));
        }
      }

      const after = new Map<number, string>();
      const collect = (): QuickItemStamp[] =>
        itemIds.map((itemId) => ({
          kind: "new",
          id: itemId,
          stamp: after.get(itemId) ?? stamps.get(itemId) ?? "",
        }));

      if (!send) {
        // Черновики без отправки: пакет не создаётся, записи ждут в «Моих материалах».
        return {
          id: mainId,
          stamp: String(main.updatedAt),
          items: collect(),
        };
      }

      // 3. Один пакет заявок на событие и все последствия.
      const changeIds = [...stamps.keys()];
      const app = await payload.create({
        collection: "applications",
        user,
        overrideAccess: false,
        depth: 0,
        req: txReq(),
        data: {
          title: `Итоги игры: ${name}`.slice(0, 200),
          note: happened || null,
          world: world.id,
          changes: changeIds,
        } as any,
      });

      // 4. Публикация всех записей и отметка «отправлено» — в той же транзакции.
      for (const [entityId, stampValue] of stamps) {
        const published = await payload.update({
          collection: "entities",
          id: entityId,
          user,
          overrideAccess: false,
          draft: false,
          overrideLock: false,
          depth: 0,
          req: txReq(),
          context: { writerStamp: stampValue, keepRevision: false },
          data: { _status: "published" },
        });
        after.set(entityId, String(published.updatedAt));
      }
      await payload.update({
        collection: "applications",
        id: app.id,
        user,
        overrideAccess: false,
        depth: 0,
        req: txReq(),
        context: { submitted: true },
        data: { stage: "draft" },
      });

      return {
        id: mainId,
        stamp: after.get(mainId) ?? String(main.updatedAt),
        items: collect(),
        application: Number(app.id),
      };
    });
  } catch (error) {
    console.error(
      send
        ? "[quick] не удалось отправить итоги игры:"
        : "[quick] не удалось сохранить черновик итогов:",
      error,
    );
    return {
      error: send
        ? "Не удалось отправить итоги игры — не опубликовано ничего. Текст остался в форме: обновите страницу и повторите отправку."
        : "Не удалось сохранить черновики. Текст остался в форме — проверьте права и попробуйте ещё раз.",
    };
  }
}
