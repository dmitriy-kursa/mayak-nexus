import { APIError, type CollectionConfig } from "payload";
import {
  adminField,
  assignments,
  atLeast,
  canCreateOpening,
  hasID,
  manageOpenings,
  onTeam,
  readOpenings,
  worldIdOf,
} from "../access";
import { parseClosedFragments } from "../lib/closedFragments";

const refId = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * Открытие — группа материалов мира (записи канона и закрытые фрагменты),
 * доступ к которой выдаётся пользователю одним действием. Открытия бессрочны:
 * доступ действует, пока выдачу не отзовут.
 */
export const Openings: CollectionConfig = {
  slug: "openings",
  labels: { singular: "Открытие", plural: "Открытия" },
  admin: {
    group: "Люди и доступ",
    useAsTitle: "name",
    defaultColumns: ["name", "world", "updatedAt"],
    description:
      "Группа материалов мира, доступ к которой выдаётся получателю одним действием. Выдавать может команда мира, Администратор и Хранитель.",
  },
  access: {
    read: readOpenings,
    create: canCreateOpening,
    update: manageOpenings,
    delete: manageOpenings,
  },
  hooks: {
    beforeChange: [
      async ({ req, data, operation, originalDoc }) => {
        const u = req.user;
        if (!u) throw new APIError("Нужны права на открытия.", 403);
        const doc = data as Record<string, any>;
        const old = originalDoc as Record<string, any> | undefined;
        const worldRef = doc.world ?? old?.world;
        const worldId = refId(worldRef);
        if (!worldId) throw new APIError("Укажите мир открытия.", 400);
        if (!atLeast(u, "admin")) {
          const { team } = await assignments(req);
          if (!hasID(team, worldId))
            throw new APIError("Открытия этого мира вам недоступны.", 403);
        }
        if (operation === "create") doc.createdBy = u.id;

        const entities = [
          ...new Set(
            (Array.isArray(doc.entities) ? doc.entities : [])
              .map(refId)
              .filter((id): id is number => id !== null),
          ),
        ];
        const rawFragments: any[] = Array.isArray(doc.fragments)
          ? doc.fragments
          : [];
        const fragments = rawFragments.map((row) => ({
          entity: refId(row?.entity),
          key: String(row?.key ?? "").trim(),
        }));
        if (fragments.some((row) => !row.key))
          throw new APIError("У каждого фрагмента должен быть ключ.", 400);
        const fragmentOwners = [
          ...new Set(
            fragments
              .map((row) => row.entity)
              .filter((id): id is number => id !== null),
          ),
        ];
        if (!entities.length && !fragments.length)
          throw new APIError(
            "Добавьте в открытие хотя бы одну запись канона или закрытый фрагмент.",
            400,
          );

        const need = [...new Set([...entities, ...fragmentOwners])];
        let readable: any[] = [];
        if (need.length) {
          // Материалы открытия — только то, что выдающий сам видит:
          // канон этого мира, опубликованное и не «Тайна».
          readable = (
            await req.payload.find({
              collection: "entities",
              user: u,
              overrideAccess: false,
              draft: false,
              depth: 0,
              limit: 0,
              pagination: false,
              where: {
                and: [
                  { id: { in: need } },
                  { world: { equals: worldId } },
                  { stage: { equals: "canon" } },
                  { proposalFor: { equals: null } },
                  { _status: { equals: "published" } },
                  { visibility: { not_equals: "owner" } },
                ],
              },
              select: { name: true, world: true, closedFragments: true },
            })
          ).docs as any[];
        }
        const readableIds = new Set(readable.map((row) => Number(row.id)));
        if (need.some((id) => !readableIds.has(id)))
          throw new APIError(
            "В открытие можно включить только доступные вам записи канона этого мира. «Тайна» в открытия не входит.",
            400,
          );

        if (fragments.length) {
          const world = await req.payload
            .findByID({
              collection: "worlds",
              id: worldId,
              overrideAccess: true,
              depth: 0,
              select: { closedFragments: true },
            })
            .catch(() => null);
          const worldKeys = parseClosedFragments(world?.closedFragments);
          const entityKeys = new Map<number, Set<string>>(
            readable.map((row) => [
              Number(row.id),
              new Set(parseClosedFragments(row.closedFragments)?.keys() ?? []),
            ]),
          );
          const unique = new Map<
            string,
            { entity: number | null; key: string }
          >();
          for (const row of fragments) {
            const available =
              row.entity === null
                ? worldKeys?.has(row.key)
                : entityKeys.get(row.entity)?.has(row.key);
            if (!available)
              throw new APIError(
                `Закрытый фрагмент «${row.key}» не найден у выбранного материала.`,
                400,
              );
            unique.set(`${row.entity ?? "w"}:${row.key}`, row);
          }
          doc.fragments = [...unique.values()].map((row) => ({
            entity: row.entity,
            key: row.key,
          }));
        }
        doc.entities = entities;
        return doc;
      },
    ],
    beforeDelete: [
      async ({ req, id }) => {
        // Выдачи без открытия не имеют смысла: история уходит вместе с открытием.
        await req.payload.delete({
          collection: "grants",
          where: { opening: { equals: id } },
          overrideAccess: true,
          req,
          depth: 0,
        });
      },
    ],
  },
  fields: [
    {
      name: "name",
      type: "text",
      label: "Название",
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
    },
    {
      name: "note",
      type: "textarea",
      label: "Заметка для команды мира",
      maxLength: 2000,
      access: { read: ({ req, doc }) => onTeam(req, worldIdOf(doc)) },
    },
    {
      name: "entities",
      type: "relationship",
      relationTo: "entities",
      hasMany: true,
      label: "Записи канона",
      admin: {
        description:
          "Записи, которые откроются получателю. Только канон этого мира; «Тайна» недоступна.",
      },
    },
    {
      name: "fragments",
      type: "array",
      label: "Закрытые фрагменты",
      labels: { singular: "фрагмент", plural: "фрагменты" },
      admin: {
        description:
          "Ключи закрытых фрагментов из описания мира или его записей. Пустая запись — фрагмент описания мира.",
      },
      fields: [
        {
          name: "entity",
          type: "relationship",
          relationTo: "entities",
          label: "Запись",
          admin: { description: "Пусто — фрагмент описания мира." },
        },
        { name: "key", type: "text", label: "Ключ фрагмента", required: true },
      ],
    },
    {
      name: "createdBy",
      type: "relationship",
      relationTo: "users",
      label: "Создал",
      admin: { position: "sidebar", readOnly: true },
      access: { read: adminField },
    },
  ],
};
