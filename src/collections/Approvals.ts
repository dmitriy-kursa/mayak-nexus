import type { CollectionConfig } from "payload";
import {
  decideApprovals,
  isAdmin,
  readApprovals,
} from "../access";

/**
 * Согласование (v0.6.0): голос одного затронутого мира по межмировой записи.
 *
 * Создаётся автоматически, когда Куратор домашнего мира одобряет межмировое
 * событие (`scope = "crossworld"`). Куратор затронутого мира отвечает —
 * «Согласовать» или «Вернуть на доработку» с комментарием. Когда согласны все
 * затронутые миры, запись утверждает Администратор или Хранитель.
 *
 * Записи создаёт и меняет кабинет (`src/lib/approvals.ts`); в ручную правку
 * через админ-панель документ доступен только Администратору и Хранителю.
 */
export const Approvals: CollectionConfig = {
  slug: "approvals",
  labels: { singular: "Согласование", plural: "Согласования" },
  admin: {
    group: "Рассмотрение",
    defaultColumns: ["entity", "world", "decision", "decidedAt"],
    description:
      "Согласования межмировых событий: Куратор затронутого мира отвечает, принимать ли изменения к себе в канон.",
  },
  access: {
    read: readApprovals,
    create: isAdmin,
    update: decideApprovals,
    delete: isAdmin,
  },
  hooks: {
    beforeChange: [
      ({ req, data, operation }) => {
        // Кто и когда решил — подставляем сами: Куратор не должен вводить это руками.
        if (operation === "update" && data.decision && data.decision !== "pending") {
          if (!data.decidedBy) data.decidedBy = req.user?.id;
          if (!data.decidedAt) data.decidedAt = new Date().toISOString();
        }
        return data;
      },
    ],
  },
  fields: [
    {
      name: "entity",
      type: "relationship",
      relationTo: "entities",
      label: "Запись",
      required: true,
      index: true,
    },
    {
      name: "world",
      type: "relationship",
      relationTo: "worlds",
      label: "Затронутый мир",
      required: true,
      index: true,
      admin: {
        description: "Мир, чьи Кураторы должны согласовать изменения.",
      },
    },
    {
      name: "homeWorld",
      type: "relationship",
      relationTo: "worlds",
      label: "Домашний мир записи",
      index: true,
      admin: {
        description: "Мир, где запись создана: его Куратор видит ход согласований.",
      },
    },
    {
      name: "author",
      type: "relationship",
      relationTo: "users",
      label: "Автор записи",
      index: true,
    },
    {
      name: "decision",
      type: "select",
      label: "Решение",
      required: true,
      defaultValue: "pending",
      index: true,
      options: [
        { label: "Ждёт согласования", value: "pending" },
        { label: "Согласовано", value: "agreed" },
        { label: "Возвращено на доработку", value: "returned" },
      ],
    },
    {
      name: "note",
      type: "textarea",
      label: "Комментарий",
      maxLength: 2000,
      admin: {
        description:
          "Для возврата на доработку обязателен: автор увидит этот текст в истории рассмотрения.",
      },
    },
    {
      name: "decidedBy",
      type: "relationship",
      relationTo: "users",
      label: "Кто решил",
      admin: { readOnly: true },
    },
    {
      name: "decidedAt",
      type: "date",
      label: "Когда решено",
      admin: { readOnly: true, date: { pickerAppearance: "dayAndTime" } },
    },
  ],
};
