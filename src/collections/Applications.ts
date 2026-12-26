import { APIError, type CollectionConfig, type PayloadRequest } from "payload";
import {
  atLeast,
  assignments,
  createApplications,
  deleteApplications,
  hasID,
  readApplications,
  updateApplications,
  worldIdOf,
} from "../access";
import { editableEntity } from "../lib/applications";

const refId = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const idsOf = (value: unknown): number[] => [
  ...new Set(
    (Array.isArray(value) ? value : [])
      .map(refId)
      .filter((id): id is number => id !== null),
  ),
];

/**
 * Состав пакета: только черновики и записи на доработке того же мира и того
 * же автора. Запись не может входить в два пакета — иначе её решения
 * разъедутся между пакетами.
 */
async function checkChanges(
  req: PayloadRequest,
  raw: unknown,
  authorId: number,
  world: number,
  except: number,
): Promise<number[]> {
  const ids = idsOf(raw);
  if (!ids.length) return [];
  const found = await req.payload.find({
    collection: "entities",
    overrideAccess: true,
    draft: true,
    depth: 0,
    limit: 0,
    pagination: false,
    where: { id: { in: ids } },
    select: { world: true, author: true, _status: true, needsChanges: true },
    req,
  });
  if (found.docs.length !== ids.length)
    throw new APIError("Часть заявок не найдена.", 400);
  for (const entity of found.docs as any[]) {
    if (String(worldIdOf(entity)) !== String(world))
      throw new APIError(
        "Заявки пакета должны быть из того же мира, что и пакет.",
        400,
      );
    if (refId(entity.author) !== authorId)
      throw new APIError("В пакет входят только записи автора пакета.", 400);
    if (!editableEntity(entity))
      throw new APIError(
        "В пакет входят только черновики и записи на доработке.",
        400,
      );
  }
  const busy = await req.payload.find({
    collection: "applications",
    overrideAccess: true,
    draft: false,
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [
        { changes: { in: ids } },
        ...(except ? [{ id: { not_equals: except } }] : []),
      ],
    },
    select: { title: true },
    req,
  });
  if (busy.docs.length)
    throw new APIError(
      "Запись уже входит в другой пакет. Одна запись — один пакет.",
      400,
    );
  return ids;
}

/**
 * Пакет заявок — только группировка нескольких заявок (v0.6.18). Своего статуса,
 * названия и журнала у пакета нет: он показывает «Пакет · N заявок» и перечень,
 * а состояние берётся у заявок — у всех в пакете оно одинаковое. Заявка выходит
 * из пакета при решении по ней; если в пакете осталась одна заявка, пакет
 * расформировывается (запись удаляется). Поле `title` осталось техническим
 * (заполняется автоматически), `stage`/`submittedAt` — для прав доступа и
 * отправки черновиков.
 */
const DAY_LABEL = (date = new Date()) =>
  date.toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Техническое название записи группировки: в интерфейсе пакет показывается как «Пакет · N заявок». */
const defaultTitle = () => `Пакет от ${DAY_LABEL()}`;

export const Applications: CollectionConfig = {
  slug: "applications",
  labels: { singular: "Пакет заявок", plural: "Пакеты заявок" },
  admin: {
    group: "Рассмотрение",
    useAsTitle: "title",
    defaultColumns: ["world", "author", "stage", "needsChanges"],
    description:
      "Пакет заявок — группировка нескольких заявок. Своего статуса у пакета нет: у всех заявок пакета он одинаковый. Решение можно принять по пакету целиком или по отдельной заявке.",
  },
  access: {
    read: readApplications,
    create: createApplications,
    update: updateApplications,
    delete: deleteApplications,
  },
  hooks: {
    beforeChange: [
      async ({ req, data, operation, originalDoc }) => {
        const doc = data as Record<string, any>;
        const old = originalDoc as Record<string, any> | undefined;
        const u = req.user;
        if (!u) throw new APIError("Нужны права на пакеты заявок.", 403);

        const history: any[] = Array.isArray(old?.reviewLog)
          ? [...old.reviewLog]
          : [];
        const log = (action: string, note = "") =>
          history.push({
            action,
            note,
            by: u.displayName,
            at: new Date().toISOString(),
          });

        if (operation === "create") {
          const world = Number(worldIdOf({ world: doc.world }));
          if (!Number.isSafeInteger(world) || world < 1)
            throw new APIError("Выберите мир заявки.", 400);
          const changes = await checkChanges(req, doc.changes, u.id, world, 0);
          if (!changes.length)
            throw new APIError("Включите в заявку хотя бы одну запись.", 400);
          // Названия у пакета больше нет: поле title техническое, заполняется само.
          doc.title = defaultTitle();
          doc.note = null;
          doc.world = world;
          doc.changes = changes;
          doc.author = u.id;
          doc.stage = "draft";
          doc.needsChanges = false;
          doc.submittedAt = null;
          doc.reviewLog = [];
          return doc;
        }

        if (req.context.regroup === true) {
          // Пересборка группировки (объединить, добавить, вывести заявку):
          // меняется только состав, статусы и остальные поля не трогаем.
          doc.title = old?.title;
          doc.note = old?.note ?? null;
          doc.world = old?.world;
          doc.author = old?.author;
          doc.stage = old?.stage ?? "draft";
          doc.needsChanges = old?.needsChanges ?? false;
          doc.submittedAt = old?.submittedAt ?? null;
          doc.reviewLog = old?.reviewLog ?? [];
          doc.changes = idsOf(doc.changes);
          return doc;
        }

        const world = Number(worldIdOf({ world: old?.world }));

        if (req.context.decision === true) {
          // Решение Куратора: меняются только стадия и история рассмотрения.
          doc.title = old?.title;
          doc.note = old?.note;
          doc.world = old?.world;
          doc.author = old?.author;
          doc.changes = old?.changes;
          doc.submittedAt = old?.submittedAt;
          if (req.context.revision === true) {
            const text = String(req.context.reason ?? "").trim();
            if (!text || text.length > 2000)
              throw new APIError("Нужен комментарий для автора.", 400);
            doc.stage = "draft";
            doc.needsChanges = true;
            log("Возврат на доработку", text);
          } else {
            doc.stage = "canon";
            doc.needsChanges = false;
            log("Канонизировано");
          }
          doc.reviewLog = history;
          return doc;
        }

        if (req.context.submitted === true) {
          // Отправка Куратору: состав пакета зафиксирован, изменения уже
          // опубликованы тем же действием.
          if (old?.submittedAt && old?.needsChanges !== true)
            throw new APIError("Пакет уже на рассмотрении.", 400);
          doc.title = old?.title;
          doc.note = old?.note;
          doc.world = old?.world;
          doc.author = old?.author;
          doc.changes = old?.changes;
          doc.stage = "draft";
          doc.needsChanges = false;
          doc.submittedAt = new Date().toISOString();
          log("Отправлено на рассмотрение");
          doc.reviewLog = history;
          return doc;
        }

        // Правка автором: только пока пакет не отправлен или возвращён.
        if (old?.submittedAt && old?.needsChanges !== true)
          throw new APIError(
            "Отправленный пакет рассматривает Куратор — менять его нельзя.",
            400,
          );
        const title = String(old?.title ?? defaultTitle()).slice(0, 200);
        const authorId = refId(old?.author) ?? Number(u.id);
        const changes =
          doc.changes === undefined
            ? idsOf(old?.changes)
            : await checkChanges(req, doc.changes, authorId, world, refId(old?.id) ?? 0);
        if (!changes.length)
          throw new APIError("Включите в пакет хотя бы одну заявку.", 400);
        doc.title = title;
        doc.changes = changes;
        doc.author = old?.author;
        doc.world = old?.world;
        doc.submittedAt = old?.submittedAt ?? null;
        doc.stage = old?.stage ?? "draft";
        doc.needsChanges = old?.needsChanges ?? false;
        doc.reviewLog = history;
        return doc;
      },
    ],
  },
  fields: [
    {
      name: "needsChanges",
      type: "checkbox",
      label: "На доработке",
      defaultValue: false,
      admin: { readOnly: true, position: "sidebar" },
    },
    {
      name: "reviewLog",
      type: "json",
      label: "История рассмотрения",
      admin: { readOnly: true },
      access: {
        read: async ({ req, doc }) => {
          const u = req.user;
          if (!u) return false;
          return (
            atLeast(u, "admin") ||
            refId(doc?.author) === Number(u.id) ||
            hasID((await assignments(req)).lead, worldIdOf(doc))
          );
        },
      },
    },
    {
      name: "title",
      type: "text",
      label: "Название пакета",
      required: true,
      maxLength: 200,
    },
    {
      name: "world",
      type: "relationship",
      relationTo: "worlds",
      label: "Мир",
      required: true,
      index: true,
      admin: { position: "sidebar" },
    },
    {
      name: "author",
      type: "relationship",
      relationTo: "users",
      label: "Автор",
      index: true,
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "note",
      type: "textarea",
      label: "Что меняется в пакете",
      maxLength: 2000,
      admin: {
        description:
          "Общее пояснение для Куратора: зачем нужен пакет и что в нём главное.",
      },
    },
    {
      name: "changes",
      type: "relationship",
      relationTo: "entities",
      hasMany: true,
      label: "Заявки в пакете",
      admin: {
        description:
          "Черновики и записи на доработке этого же мира и этого же автора. Одна запись может входить только в один пакет.",
      },
    },
    {
      name: "stage",
      type: "select",
      label: "Стадия",
      required: true,
      defaultValue: "draft",
      index: true,
      options: [
        { label: "Заявка", value: "draft" },
        { label: "Одобрено", value: "approved" },
        { label: "Канон", value: "canon" },
      ],
      admin: {
        position: "sidebar",
        description:
          "Пакет целиком переводит в канон Куратор этого мира, Администратор или Хранитель.",
      },
    },
    {
      name: "submittedAt",
      type: "date",
      label: "Отправлена на рассмотрение",
      admin: {
        position: "sidebar",
        readOnly: true,
        date: { pickerAppearance: "dayAndTime" },
      },
    },
  ],
};
