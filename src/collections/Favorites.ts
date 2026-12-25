import type { CollectionConfig } from "payload";
import { atLeast } from "../access";

/**
 * v0.6.16 — избранные записи: личная закладка пользователя на запись мира.
 *
 * Одна запись — одна строка «пользователь + запись». Каждый пользователь видит и меняет
 * только свои закладки; Администратор и Хранитель видят все (разбор в админ-панели).
 * Заводит и удаляет закладки действие `toggleFavorite` (`app/(frontend)/worlds/actions.ts`):
 * оно проверяет вход и доступность самой записи, а не только факт закладки.
 */
export const Favorites: CollectionConfig = {
  slug: "favorites",
  labels: { singular: "Избранное", plural: "Избранное" },
  admin: {
    defaultColumns: ["user", "entity", "createdAt"],
    description:
      "Личные закладки пользователей: запись мира, добавленная в «Избранное». Заводятся кнопкой-звёздочкой на странице мира.",
  },
  access: {
    read: ({ req: { user } }) =>
      atLeast(user, "admin")
        ? true
        : user
          ? { user: { equals: user.id } }
          : false,
    create: ({ req: { user } }) => Boolean(user),
    delete: ({ req: { user } }) =>
      atLeast(user, "admin")
        ? true
        : user
          ? { user: { equals: user.id } }
          : false,
  },
  fields: [
    {
      name: "user",
      type: "relationship",
      relationTo: "users",
      label: "Пользователь",
      required: true,
      index: true,
    },
    {
      name: "entity",
      type: "relationship",
      relationTo: "entities",
      label: "Запись",
      required: true,
      index: true,
    },
  ],
};
