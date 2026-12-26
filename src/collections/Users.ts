import { APIError } from "payload";
import type { CollectionConfig, Where } from "payload";
import { atLeast, isOwner, isAdminPanel } from "../access";

export const Users: CollectionConfig = {
  slug: "users",
  labels: { singular: "Пользователь", plural: "Пользователи" },
  auth: true,
  admin: {
    group: "Люди и доступ",
    useAsTitle: "displayName",
    defaultColumns: ["displayName", "email", "role"],
  },
  access: {
    // Регистрация открыта: роль при этом всегда initiate.
    create: () => true,
    read: ({ req: { user } }) => {
      if (!user) return false;
      if (atLeast(user, "admin")) return true;
      return { id: { equals: user.id } };
    },
    update: ({ req: { user } }): boolean | Where => {
      if (!user) return false;
      if (atLeast(user, "lorekeeper")) return true;
      if (atLeast(user, "admin"))
        return {
          or: [
            { id: { equals: user.id } },
            { role: { in: ["initiate", "gm", "curator"] } },
          ],
        };
      return { id: { equals: user.id } };
    },
    delete: isOwner,
    admin: isAdminPanel,
  },
  hooks: {
    beforeValidate: [
      ({ operation, data, req, originalDoc, context }) => {
        if (
          operation === "update" &&
          req.user &&
          req.user.id === originalDoc?.id
        ) {
          if (data?.password && !context?.verifiedNexusChange)
            throw new APIError(
              "Измените свой пароль в разделе «Безопасность» личного кабинета.",
              403,
            );
        }
        // Сложность и длину пароля не проверяем: это решение владельца архива.
        if (
          data?.password !== undefined &&
          (data.password === null ||
            typeof data.password !== "string" ||
            !data.password)
        )
          throw new APIError("Пароль не может быть пустым.", 400);
        return data;
      },
      ({ data, req, operation }) => {
        // Роль при самостоятельной регистрации не задаётся.
        if (operation === "create" && !atLeast(req.user, "admin")) {
          if (data) data.role = "initiate";
        }
        return data;
      },
    ],
  },
  fields: [
    {
      name: "displayName",
      type: "text",
      label: "Имя в архиве",
      required: true,
    },
    {
      name: "email",
      label: "Электронная почта",
      type: "email",
      access: {
        read: ({ req: { user }, doc }) => {
          if (!user) return false;
          if (atLeast(user, "admin")) return true;
          const ownerId = typeof doc === "object" ? (doc as any)?.id : doc;
          return String(user.id) === String(ownerId);
        },
      },
    },
    {
      name: "role",
      type: "select",
      label: "Роль",
      required: true,
      defaultValue: "initiate",
      index: true,
      options: [
        { label: "Посвящённый", value: "initiate" },
        { label: "Мастер", value: "gm" },
        { label: "Куратор", value: "curator" },
        { label: "Администратор", value: "admin" },
        { label: "Хранитель", value: "lorekeeper" },
      ],
      access: {
        // Хранитель — любую. Админ — максимум до Куратора.
        create: ({ req: { user }, data }) => {
          if (atLeast(user, "lorekeeper")) return true;
          if (atLeast(user, "admin")) {
            return ["initiate", "gm", "curator"].includes((data as any)?.role);
          }
          return false;
        },
        update: ({ req: { user }, data, doc }) => {
          if (atLeast(user, "lorekeeper")) return true;
          if (!atLeast(user, "admin")) return false;

          const next = (data as any)?.role;
          const prev = (doc as any)?.role;
          if (next === undefined || next === prev) return true;

          return ["initiate", "gm", "curator"].includes(next);
        },
      },
      admin: { position: "sidebar" },
    },
    {
      name: "curatedWorlds",
      type: "join",
      collection: "worlds",
      on: "curators",
      label: "Курирует миры",
      admin: { position: "sidebar" },
      access: { read: ({ req: { user } }) => atLeast(user, "gm") },
    },
    {
      name: "bio",
      type: "textarea",
      label: "О себе",
    },
    {
      name: "vkId",
      type: "text",
      label: "Идентификатор ВКонтакте",
      index: true,
      access: { read: ({ req: { user } }) => atLeast(user, "gm") },
      admin: { position: "sidebar" },
    },
    {
      name: "telegramId",
      type: "text",
      label: "Идентификатор Telegram",
      index: true,
      access: { read: ({ req: { user } }) => atLeast(user, "gm") },
      admin: { position: "sidebar" },
    },
  ],
};
