import { APIError, type CollectionConfig } from "payload";
import {
  atLeast,
  canEditGrant,
  canGrant,
  readGrants,
  worldIdOf,
} from "../access";

const refId = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/**
 * Выдача Открытия пользователю. Открытия бессрочны, поэтому у выдачи нет срока
 * действия — доступ действует, пока выдачу не отзовут.
 */
export const Grants: CollectionConfig = {
  slug: "grants",
  labels: { singular: "Выдача открытия", plural: "Выдачи открытий" },
  admin: {
    group: "Люди и доступ",
    defaultColumns: ["opening", "user", "revoked", "createdAt"],
    description:
      "Кому и когда выдано Открытие. Отзыв не удаляет историю: выдача остаётся с отметкой «Отозвано».",
  },
  access: {
    read: readGrants,
    create: canGrant,
    update: canEditGrant,
    delete: ({ req: { user } }) => atLeast(user, "admin"),
  },
  hooks: {
    beforeChange: [
      async ({ req, data, operation, originalDoc }) => {
        const doc = data as Record<string, any>;
        const old = originalDoc as Record<string, any> | undefined;
        if (operation === "create") {
          const openingId = refId(doc.opening);
          const recipient = refId(doc.user);
          if (!openingId) throw new APIError("Выберите открытие.", 400);
          if (!recipient)
            throw new APIError("Укажите получателя открытия.", 400);
          const opening = await req.payload
            .findByID({
              collection: "openings",
              id: openingId,
              overrideAccess: true,
              depth: 0,
              select: { world: true },
            })
            .catch(() => null);
          if (!opening) throw new APIError("Открытие не найдено.", 400);
          const active = await req.payload.find({
            collection: "grants",
            overrideAccess: true,
            depth: 0,
            limit: 1,
            where: {
              and: [
                { opening: { equals: openingId } },
                { user: { equals: recipient } },
                { revoked: { not_equals: true } },
              ],
            },
          });
          if (active.totalDocs)
            throw new APIError("Открытие уже выдано этому получателю.", 400);
          doc.world = worldIdOf(opening);
          doc.grantedBy = req.user?.id ?? null;
          doc.revoked = false;
          doc.revokedAt = null;
          doc.revokedBy = null;
        } else {
          // Меняется только отметка отзыва; состав выдачи неизменен.
          if (old?.revoked === true && doc.revoked === false)
            throw new APIError(
              "Отозванную выдачу нельзя вернуть. Выдайте открытие заново.",
              400,
            );
          if (old?.revoked !== true && doc.revoked === true) {
            doc.revokedAt = new Date().toISOString();
            doc.revokedBy = req.user?.id ?? null;
          }
          doc.opening = old?.opening ?? doc.opening;
          doc.user = old?.user ?? doc.user;
          doc.world = old?.world ?? doc.world;
          doc.grantedBy = old?.grantedBy ?? doc.grantedBy;
        }
        return doc;
      },
    ],
  },
  fields: [
    {
      name: "opening",
      type: "relationship",
      relationTo: "openings",
      label: "Открытие",
      required: true,
      index: true,
    },
    {
      name: "world",
      type: "relationship",
      relationTo: "worlds",
      label: "Мир",
      index: true,
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "user",
      type: "relationship",
      relationTo: "users",
      label: "Получатель",
      required: true,
      index: true,
    },
    {
      name: "grantedBy",
      type: "relationship",
      relationTo: "users",
      label: "Выдал",
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "revoked",
      type: "checkbox",
      label: "Отозвано",
      defaultValue: false,
      index: true,
      admin: { position: "sidebar" },
    },
    {
      name: "revokedAt",
      type: "date",
      label: "Когда отозвано",
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "revokedBy",
      type: "relationship",
      relationTo: "users",
      label: "Кто отозвал",
      admin: { position: "sidebar", readOnly: true },
    },
  ],
};
