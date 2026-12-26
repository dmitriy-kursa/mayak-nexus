import { APIError } from "payload";
import { storeClosed } from "../lib/storeClosed";
import type { CollectionConfig } from "payload";
import { parseClosedFragments } from "../lib/closedFragments";
import {
  atLeast,
  grantedWorldIds,
  isAdmin,
  readWorld,
  adminField,
  onTeam,
  isOwner,
  canEditWorld,
  gmSelfField,
  curatorSelfField,
  ownerField,
} from "../access";

export const Worlds: CollectionConfig = {
  slug: "worlds",
  labels: { singular: "Мир", plural: "Миры" },
  admin: {
    group: "Архив",
    useAsTitle: "name",
    defaultColumns: ["name", "slug", "worldStatus", "_status"],
  },
  versions: { drafts: true },
  hooks: {
    beforeValidate: [storeClosed],
    beforeChange: [
      async ({ req, data, operation, originalDoc }) => {
        if (Array.isArray(data.masters) && data.masters.length) {
          const valid = await req.payload.find({
            collection: "users",
            req,
            overrideAccess: true,
            depth: 0,
            limit: 0,
            pagination: false,
            select: { role: true },
            where: {
              and: [
                { id: { in: data.masters } },
                { role: { in: ["gm", "curator"] } },
              ],
            },
          });
          if (valid.docs.length !== data.masters.length)
            throw new APIError("Проверьте роли Мастеров.", 400);
        }
        if (
          req.context.teamStamp &&
          (originalDoc?._status !== "published" ||
            originalDoc.updatedAt !== req.context.teamStamp)
        )
          throw new APIError("Мир изменён.", 409);
        data.creators =
          operation === "create"
            ? req.user
              ? [req.user.id]
              : []
            : (originalDoc?.creators ?? []);
        if (
          operation === "update" &&
          !atLeast(req.user, "lorekeeper") &&
          (originalDoc?._status === "draft" || data._status === "draft") &&
          !data.creators.includes(req.user?.id)
        )
          throw new APIError("Личный черновик другого автора.", 403);
        return data;
      },
    ],
  },
  access: {
    read: readWorld,
    readVersions: isOwner,
    create: isAdmin,
    update: canEditWorld,
    delete: isOwner,
  },
  fields: [
    { name: "name", type: "text", label: "Название мира", required: true },
    {
      name: "slug",
      type: "text",
      label: "Адрес (латиницей)",
      required: true,
      unique: true,
      index: true,
      admin: { position: "sidebar" },
    },
    {
      name: "genre",
      type: "text",
      label: "Жанр",
      admin: { position: "sidebar", description: "Тёмное фэнтези, киберпанк…" },
    },
    {
      name: "system",
      type: "text",
      label: "Система",
      defaultValue: "Любая",
      admin: { position: "sidebar" },
    },
    {
      name: "worldStatus",
      type: "select",
      label: "Статус мира",
      defaultValue: "development",
      required: true,
      options: [
        { label: "Активен", value: "active" },
        { label: "В разработке", value: "development" },
      ],
      admin: { position: "sidebar" },
    },
    {
      name: "creators",
      type: "relationship",
      relationTo: "users",
      hasMany: true,
      admin: { hidden: true },
      access: { read: adminField, update: () => false },
    },
    {
      name: "masters",
      label: "Мастера мира",
      type: "relationship",
      relationTo: "users",
      hasMany: true,
      admin: {
        position: "sidebar",
        description: "Назначение действует после публикации мира.",
      },
      access: { update: curatorSelfField, read: curatorSelfField },
    },
    {
      name: "curators",
      access: { update: adminField },
      type: "relationship",
      relationTo: "users",
      hasMany: true,
      label: "Кураторы",
      index: true,
      admin: { position: "sidebar", description: "Кто ведёт этот мир." },
    },
    {
      name: "closedAccess",
      access: { update: adminField, read: adminField },
      type: "relationship",
      relationTo: "users",
      hasMany: true,
      label: "Допуск к закрытому слою",
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Посвящённые, которым виден закрытый слой именно этого мира. Другие миры это не открывает.",
      },
    },
    {
      name: "featured",
      type: "checkbox",
      label: "На главной",
      defaultValue: false,
      admin: { position: "sidebar" },
    },

    {
      name: "summary",
      type: "textarea",
      label: "Краткое описание (для списков)",
    },
    {
      name: "description",
      type: "richText",
      label: "Описание мира",
      admin: {
        description:
          "Вводите [closed]скрытый текст[/closed] одним стилем в одном абзаце без ссылок. После сохранения здесь останется метка, а текст можно изменить ниже.",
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
      validate: (value) =>
        parseClosedFragments(value) !== null ||
        "У каждого закрытого фрагмента должен быть уникальный ключ, текст и закрывающий тег [/closed].",
      access: {
        read: async ({ req, doc }) => {
          if (await onTeam(req, doc?.id)) return true;
          if (!req.user || doc?.id == null) return false;
          const granted = await grantedWorldIds(req, req.user.id);
          return granted.some((id) => String(id) === String(doc.id));
        },
      },
    },
    { name: "cover", type: "upload", relationTo: "media", label: "Обложка" },

    {
      name: "gmNotes",
      type: "richText",
      label: "Мастерская",
      access: { read: gmSelfField, update: gmSelfField },
      admin: {
        description: "Видно команде этого мира, Администратору и Хранителю.",
      },
    },
    {
      name: "curatorNotes",
      type: "richText",
      label: "Секретная",
      access: { read: curatorSelfField, update: curatorSelfField },
      admin: { description: "Видно куратору этого мира, админам и Хранителю." },
    },
    {
      name: "ownerNotes",
      type: "richText",
      label: "Тайна",
      access: { read: ownerField, update: ownerField, create: ownerField },
      admin: { description: "Видно только Хранителю." },
    },
  ],
};
