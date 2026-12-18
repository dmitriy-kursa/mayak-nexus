import type { CollectionConfig } from "payload";
import { APIError } from "payload";
import {
  atLeast,
  isStaff,
  isOwner,
  readStaged,
  canEditStaged,
  canDeleteStaged,
  assignments,
  hasID,
  worldIdOf,
  gmField,
  curatorField,
  ownerField,
  onTeam,
} from "../access";
import { slugify } from "../lib/slug";
import { parseClosedFragments } from "../lib/closedFragments";
import { storeEntityClosed } from "../lib/storeClosedEntity";

export const Entities: CollectionConfig = {
  slug: "entities",
  labels: { singular: "Сущность", plural: "Сущности" },
  admin: {
    useAsTitle: "name",
    defaultColumns: ["name", "type", "world", "stage", "visibility"],
    description: "Персонажи, локации, события, артефакты, фракции",
  },
  versions: { drafts: true },
  access: {
    read: readStaged,
    readVersions: isOwner,
    create: isStaff,
    update: canEditStaged,
    delete: canDeleteStaged,
  },
  hooks: {
    beforeValidate: [storeEntityClosed],
    afterChange: [
      async ({ doc, req }) => {
        const ref = doc?.image;
        const id = typeof ref === "object" && ref ? ref.id : ref;
        if (!id) return doc;
        // Файл следует за записью: тот же мир, та же видимость, тот же этап.
        try {
          await req.payload.update({
            collection: "media",
            id: Number(id),
            // Важно: та же транзакция, иначе связь с ещё не зафиксированной записью
            // не пройдёт проверку внешнего ключа.
            req,
            depth: 0,
            overrideAccess: true,
            data: {
              entity: doc.id,
              world: Number(worldIdOf(doc)) || null,
              visibility: doc.visibility,
              unpublished:
                doc._status !== "published" ||
                doc.stage !== "canon" ||
                doc.needsChanges === true,
            },
          });
        } catch {
          // Файл мог быть удалён — запись от этого не должна падать.
        }
        return doc;
      },
    ],
    beforeChange: [
      async ({ req, data, originalDoc, operation }) => {
        const u = req.user;
        const deny = (): never => {
          throw new APIError(
            "Проверьте назначение, видимость и стадию записи.",
            403,
          );
        };
        if (!u || !atLeast(u, "gm")) return deny();
        const admin = atLeast(u, "admin"),
          owner = atLeast(u, "lorekeeper");
        const world = worldIdOf({ world: data.world ?? originalDoc?.world });
        const { lead, team } = admin
          ? { lead: [], team: [] }
          : await assignments(req);
        const editor = admin || hasID(lead, world);
        if (!admin && !hasID(team, world)) return deny();
        const visibility = data.visibility ?? originalDoc?.visibility;
        if (
          !owner &&
          (visibility === "owner" || originalDoc?.visibility === "owner")
        )
          return deny();
        if (!editor && visibility === "secret") return deny();
        const fresh = operation === "create";
        const old = originalDoc;
        if (!fresh && !owner && String(world) !== String(worldIdOf(old)))
          return deny();
        data.author = fresh ? u.id : old?.author;
        const mine = data.author === u.id;
        const privateCopy =
          old?._status === "draft" || old?.needsChanges === true;
        const personal = data._status === "draft";
        const stamp =
          req.context.queueStamp ||
          req.context.writerStamp ||
          req.context.chronicleStamp;
        if (stamp && old?.updatedAt !== stamp) return deny();
        if (req.context.writerStamp && (!privateCopy || !mine)) return deny();
        if (!owner && (privateCopy || personal) && !mine) return deny();
        if (!fresh && !editor && !privateCopy) return deny();
        if (!data.slug && !old?.slug && data.name)
          data.slug = slugify(data.name);
        const history = Array.isArray(old?.reviewLog) ? [...old.reviewLog] : [];
        const log = (action: string, note = "") =>
          history.push({
            action,
            note,
            by: u.displayName,
            at: new Date().toISOString(),
          });
        data.needsChanges = !!old?.needsChanges;
        if (req.context.queueStamp) {
          if (
            !editor ||
            old?._status !== "published" ||
            privateCopy ||
            !["approved", "draft"].includes(old?.stage)
          )
            return deny();
          if (req.context.revision === true) {
            const text = String(req.context.reason ?? "").trim();
            if (!text || text.length > 2000) return deny();
            data.needsChanges = true;
            data.stage = "draft";
            log("Возврат на доработку", text);
          } else {
            data.stage = "canon";
            log("Канонизировано");
          }
        } else if (
          personal ||
          (old?.needsChanges && req.context.keepRevision === true)
        ) {
          data.stage = "draft";
        } else if (fresh || privateCopy) {
          data.needsChanges = false;
          data.stage = editor ? "canon" : "draft";
          log(editor ? "Канонизировано" : "Отправлено на рассмотрение");
        } else if (!editor) return deny();
        else if (data.stage === "canon" && old.stage !== "canon")
          log("Канонизировано");
        data.reviewLog = history;
        return data;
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
            u.id === (doc?.author?.id ?? doc?.author) ||
            hasID((await assignments(req)).lead, worldIdOf(doc))
          );
        },
      },
    },
    { name: "name", type: "text", label: "Название", required: true },
    {
      name: "slug",
      type: "text",
      label: "Адрес (латиницей)",
      unique: true,
      index: true,
      admin: {
        position: "sidebar",
        description: "Пусто — сгенерируется из названия.",
      },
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
      name: "type",
      type: "select",
      label: "Тип",
      required: true,
      options: [
        { label: "Персонаж", value: "character" },
        { label: "Локация", value: "location" },
        { label: "Событие", value: "event" },
        { label: "Артефакт", value: "artifact" },
        { label: "Фракция", value: "faction" },
      ],
      admin: { position: "sidebar" },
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
          "Заявку внутри мира канонизирует Куратор, Администратор или Хранитель.",
      },
    },
    {
      name: "visibility",
      type: "select",
      label: "Доступ",
      required: true,
      defaultValue: "public",
      index: true,
      options: [
        { label: "Открытая", value: "public" },
        { label: "Закрытая", value: "closed" },
        { label: "Мастерская", value: "gm" },
        { label: "Секретная", value: "secret" },
        { label: "Тайна", value: "owner" },
      ],
      admin: {
        position: "sidebar",
        description:
          "Закрытая — по допуску мира; секретная — куратору этого мира.",
      },
    },
    {
      name: "author",
      type: "relationship",
      relationTo: "users",
      label: "Автор",
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "code",
      type: "text",
      label: "Код записи",
      admin: { position: "sidebar", description: "Например SP-014." },
    },
    {
      name: "gameDate",
      type: "date",
      label: "Дата игры",
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Когда партия состоялась за столом. Не путать с датой событий внутри мира.",
        date: { pickerAppearance: "dayOnly", displayFormat: "dd.MM.yyyy" },
      },
    },
    // v0.5.0 — летопись мира. Событие попадает в хронологию не само по себе:
    // его отмечает Куратор, а порядок задаёт календарь самого мира.
    {
      name: "inChronicle",
      type: "checkbox",
      label: "Событие летописи",
      defaultValue: false,
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Отметьте, если последствия игры входят в летопись мира. В летопись попадают значимые события, а не каждая сессия.",
      },
    },
    {
      name: "era",
      type: "text",
      label: "Эпоха",
      admin: {
        position: "sidebar",
        description: "Необязательно. Например: «Эпоха Зодчих».",
      },
    },
    {
      name: "inWorldDate",
      type: "text",
      label: "Внутримировая дата",
      admin: {
        position: "sidebar",
        description:
          "Как событие датируется по календарю мира: например, «61 год после прибытия «Зенита»». Показывается в летописи вместо даты игры.",
      },
    },
    {
      name: "inWorldOrder",
      type: "number",
      label: "Порядок в летописи",
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Число для сортировки летописи — обычно год по календарю мира (можно дробное: 61.5). При равенстве порядок решает дата игры; события без числа идут в конце.",
      },
    },
    {
      name: "affectsWorlds",
      type: "checkbox",
      label: "Затрагивает другие миры",
      defaultValue: false,
      admin: {
        position: "sidebar",
        description:
          "Отметьте, если последствия выходят за пределы этого мира и требуют согласования с другими Кураторами.",
      },
    },

    { name: "summary", type: "textarea", label: "Краткое описание" },
    {
      name: "body",
      type: "richText",
      label: "Основной текст",
      admin: {
        description:
          "Сюжетные спойлеры можно скрыть: введите [closed]скрытый текст[/closed] одним стилем в одном абзаце без ссылок. После сохранения здесь останется метка, а текст — в поле «Закрытые фрагменты»; доступ к фрагменту выдаётся Открытием.",
      },
    },
    {
      name: "closedFragments",
      type: "textarea",
      label: "Закрытые фрагменты",
      admin: {
        description:
          "Запишите каждый фрагмент как [closed:archive]Текст фрагмента[/closed]. Используйте уникальные ключи из строчных латинских букв, цифр, дефиса и подчёркивания.",
      },
      validate: (value: unknown) =>
        parseClosedFragments(typeof value === "string" ? value : null) !== null ||
        "У каждого закрытого фрагмента должен быть уникальный ключ, текст и закрывающий тег [/closed].",
      access: {
        read: ({ req, doc }) => onTeam(req, worldIdOf(doc)),
      },
    },
    {
      name: "image",
      type: "upload",
      relationTo: "media",
      label: "Изображение",
    },
    {
      name: "tags",
      type: "array",
      label: "Метки",
      labels: { singular: "метку", plural: "метки" },
      fields: [{ name: "tag", label: "Метка", type: "text", required: true }],
    },
    {
      name: "related",
      type: "array",
      label: "Связанные записи",
      labels: { singular: "связанную запись", plural: "связанные записи" },
      fields: [
        {
          name: "entity",
          label: "Сущность",
          type: "relationship",
          relationTo: "entities",
          required: true,
        },
        {
          name: "label",
          type: "text",
          label: "Подпись связи",
          admin: { description: "Место службы, брат, соперник…" },
        },
      ],
    },

    {
      name: "gmNotes",
      type: "richText",
      label: "Мастерская",
      access: { read: gmField, update: gmField },
    },
    {
      name: "curatorNotes",
      type: "richText",
      label: "Секретная",
      access: {
        read: curatorField,
        update: curatorField,
        create: ({ req }) => atLeast(req.user, "admin"),
      },
    },
    {
      name: "ownerNotes",
      type: "richText",
      label: "Тайна",
      access: { read: ownerField, update: ownerField, create: ownerField },
    },
  ],
};
