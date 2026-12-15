import type { CollectionConfig } from "payload";
import { APIError } from "payload";
import {
  atLeast,
  isStaff,
  isOwner,
  readStaged,
  canEditStaged,
  assignments,
  hasID,
  worldIdOf,
  gmField,
  curatorField,
  ownerField,
} from "../access";
import { slugify } from "../lib/slug";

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
    delete: isOwner,
  },
  hooks: {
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
        if (
          req.context.queueStamp &&
          (originalDoc?._status !== "published" ||
            originalDoc.updatedAt !== req.context.queueStamp ||
            !["approved", "draft"].includes(originalDoc.stage) ||
            !editor)
        )
          return deny();
        const fresh = operation === "create";
        if (
          !fresh &&
          !owner &&
          String(world) !== String(worldIdOf(originalDoc))
        )
          return deny();
        data.author = fresh ? u.id : originalDoc?.author;
        const personal = data._status === "draft";
        if (
          !owner &&
          (personal || originalDoc?._status === "draft") &&
          data.author !== u.id
        )
          return deny();
        if (!fresh && !editor && originalDoc?._status !== "draft")
          return deny();
        if (!data.slug && !originalDoc?.slug && data.name)
          data.slug = slugify(data.name);
        if (personal) data.stage = "draft";
        else if (fresh || originalDoc?._status === "draft")
          data.stage = editor ? "canon" : "draft";
        else if (!editor) return deny();
        return data;
      },
    ],
  },
  fields: [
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

    { name: "summary", type: "textarea", label: "Краткое описание" },
    { name: "body", type: "richText", label: "Основной текст" },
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
