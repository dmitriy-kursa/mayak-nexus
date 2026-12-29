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
import { storeEntitySearchText } from "../lib/entitySearchIndex";
import { approvesDirectly } from "../lib/approvals";
import { applyProposal, proposalSnapshot } from "../lib/proposals";

export const Entities: CollectionConfig = {
  slug: "entities",
  labels: { singular: "Сущность", plural: "Сущности" },
  admin: {
    group: "Архив",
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
    // FIND-01 (v0.6.5): закрытые фрагменты вырезаются первыми, затем по чистому тексту
    // собирается поисковый столбец.
    beforeValidate: [storeEntityClosed, storeEntitySearchText],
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
        // v0.6.0 — решения по согласованиям приходят из «Согласований» Куратора
        // затронутого мира: запись возвращается автору либо в историю пишется,
        // что все затронутые миры согласовали изменения. Больше ничего не
        // меняем: стадию и текст записи ведёт её домашний мир.
        if (
          req.context.approvalReturn === true ||
          typeof req.context.approvalLog === "string"
        ) {
          if (!atLeast(u, "curator")) return deny();
          const logRows = Array.isArray(originalDoc?.reviewLog)
            ? [...originalDoc.reviewLog]
            : [];
          if (req.context.approvalReturn === true) {
            const text = String(req.context.reason ?? "").trim();
            if (!text || text.length > 2000) return deny();
            data.needsChanges = true;
            data.stage = "draft";
            logRows.push({
              action: "Возврат на доработку",
              note: text,
              by: u.displayName,
              at: new Date().toISOString(),
            });
          } else {
            logRows.push({
              action: "Согласовано",
              note: String(req.context.approvalLog),
              by: u.displayName,
              at: new Date().toISOString(),
            });
          }
          data.reviewLog = logRows;
          return data;
        }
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
        // REV-01 (v0.6.6) — предложение к канону. Это отдельная запись со ссылкой
        // `proposalFor` на каноническую запись: до утверждения она канон не меняет,
        // поэтому читатель видит прежнюю версию. Цель и основание после создания
        // не меняются, а предложение не может быть межмировым или мультивселенским.
        const isProposal = Boolean(
          fresh ? data.proposalFor : old?.proposalFor,
        );
        if (isProposal && fresh) {
          const targetId = Number(
            typeof data.proposalFor === "object" && data.proposalFor
              ? (data.proposalFor as { id?: unknown }).id
              : data.proposalFor,
          );
          const target: any = Number.isSafeInteger(targetId) && targetId > 0
            ? await req.payload
                .findByID({
                  collection: "entities",
                  id: targetId,
                  overrideAccess: true,
                  draft: false,
                  depth: 0,
                  disableErrors: true,
                })
                .catch(() => null)
            : null;
          if (!target || target._status !== "published" || target.stage !== "canon")
            throw new APIError(
              "Предложение к канону можно создать только к опубликованной записи канона.",
              400,
            );
          if (String(worldIdOf(target)) !== String(world))
            throw new APIError("Предложение относится к записи другого мира.", 400);
          if (target.proposalFor)
            throw new APIError("Предложение к предложению не создаётся.", 400);
          // Основание фиксируем на сервере из цели, а не из клиента.
          data.proposalFor = target.id;
          data.proposalBase = String(target.updatedAt ?? "");
          data.proposalBaseValues = proposalSnapshot(target);
        }
        if (!fresh && old?.proposalFor) {
          data.proposalFor = old.proposalFor;
          data.proposalBase = old.proposalBase;
          data.proposalBaseValues = old.proposalBaseValues;
        }
        // v0.6.0 — масштаб события. Старое поле «затрагивает другие миры»
        // остаётся производным, чтобы прежние выборки и подписи не разъехались.
        const scope = isProposal
          ? "world"
          : String(
              data.scope ?? old?.scope ?? (old?.affectsWorlds ? "crossworld" : "world"),
            );
        if (isProposal) {
          data.scope = "world";
          data.affectedWorlds = [];
        }
        // Мультивселенский масштаб задаёт только Администратор и Хранитель. Уже заведённую
        // мультивселенскую запись Куратор домашнего мира одобряет в общей очереди: в канон её
        // переводит Хранитель.
        const scopeChanged = fresh || scope !== String(old?.scope ?? "world");
        if (scope === "multiverse" && !admin && scopeChanged) return deny();
        data.affectsWorlds = scope !== "world";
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
        // REV-01: правка пришла из утверждённого предложения к канону.
        if (req.context.proposalApply) {
          log(
            "Изменение канона",
            String(
              req.context.proposalNote ??
                `Предложение №${req.context.proposalApply}.`,
            ),
          );
        }
        data.needsChanges = !!old?.needsChanges;
        // v0.6.18 — куратор мира и выше правит заявку, пришедшую ему на одобрение:
        // содержимое меняется, стадия и автор прежние, в канон заявка не уходит.
        if (req.context.curatorEdit === true) {
          if (
            !editor ||
            old?._status !== "published" ||
            privateCopy ||
            old?.stage === "canon"
          )
            return deny();
          data.stage = old.stage;
          data.needsChanges = false;
          data._status = "published";
          data.author = old.author;
          log("Отредактировано куратором");
          data.reviewLog = history;
          return data;
        }
        if (req.context.queueStamp) {
          if (
            !editor ||
            old?._status !== "published" ||
            privateCopy ||
            !["approved", "draft"].includes(old?.stage)
          )
            return deny();
          // REV-01: утверждение предложения не создаёт отдельную запись — оно
          // применяется к своей цели. Если канон изменился после основания,
          // без явной сверки (штамп текущей версии) предложение не применяется.
          if (old?.proposalFor && req.context.revision !== true) {
            const outcome = await applyProposal(
              req,
              old,
              String(req.context.proposalReconcile ?? ""),
            );
            if (outcome !== "ok") {
              throw new APIError(
                outcome === "stale"
                  ? "Устаревшее предложение требует сверки с текущей версией записи."
                  : "Запись, к которой относится предложение, больше не в каноне.",
                outcome === "stale" ? 409 : 400,
              );
            }
            data.stage = "canon";
            log("Предложение применено к канону");
          } else if (req.context.revision === true) {
            const text = String(req.context.reason ?? "").trim();
            if (!text || text.length > 2000) return deny();
            data.needsChanges = true;
            data.stage = "draft";
            log("Возврат на доработку", text);
          } else if (
            scope !== "world" &&
            old?.stage === "draft" &&
            approvesDirectly(scope, u)
          ) {
            // v0.6.2 — Администратор и Хранитель канонизируют запись любого масштаба
            // сразу: ни назначение Куратором мира, ни согласование затронутых миров
            // для этого не нужны. Мультивселенскую запись — только Хранитель.
            data.stage = "canon";
            log(
              "Одобрено и канонизировано",
              "Решение Администратора или Хранителя.",
            );
          } else if (scope !== "world" && old?.stage === "draft") {
            // Первое одобрение — Куратор домашнего мира. В канон запись ещё
            // не идёт: межмировую согласуют Кураторы затронутых миров, а
            // утверждает Администратор или Хранитель; мультивселенскую —
            // только Хранитель.
            data.stage = "approved";
            log(
              scope === "multiverse"
                ? "Одобрено; передано Хранителю"
                : "Одобрено; передано на согласование Кураторам затронутых миров",
            );
          } else if (scope !== "world") {
            // Финальное утверждение уже одобренной записи.
            const need = scope === "multiverse" ? "lorekeeper" : "admin";
            if (!atLeast(u, need)) return deny();
            // v0.6.2 — Администратор и Хранитель не ждут согласования затронутых
            // миров: запись входит в канон их решением.
            let agreedByAll = true;
            if (scope === "crossworld") {
              const rows = await req.payload.find({
                collection: "approvals",
                overrideAccess: true,
                depth: 0,
                limit: 0,
                pagination: false,
                where: { entity: { equals: old.id } },
                select: { decision: true },
              });
              agreedByAll =
                rows.docs.length > 0 &&
                rows.docs.every((row) => row.decision === "agreed");
            }
            data.stage = "canon";
            log(
              "Канонизировано",
              scope === "crossworld" && !agreedByAll
                ? "Согласование затронутых миров не завершено: решение Администратора или Хранителя."
                : "",
            );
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
          // Межмировую запись утверждает Администратор или Хранитель после согласия затронутых
          // миров, мультивселенскую — только Хранитель (решения 11–12). Поэтому сразу в канон
          // такая запись не уходит даже у Администратора: она встаёт в очередь.
          const needsQueue = scope !== "world";
          // REV-01: предложение к канону само каноном не становится — его применяет Куратор.
          data.stage = !isProposal && editor && !needsQueue ? "canon" : "draft";
          log(
            !isProposal && editor && !needsQueue
              ? "Канонизировано"
              : "Отправлено на рассмотрение",
          );
        } else if (!editor) return deny();
        else if (data.stage === "canon" && old.stage !== "canon")
          log("Канонизировано");
        data.reviewLog = history;
        return data;
      },
    ],
    beforeDelete: [
      async ({ req, id }) => {
        // v0.6.3 — согласования ссылаются на запись обязательной связью, а внешний
        // ключ создан как ON DELETE set null: попытка обнулить entity_id роняет
        // транзакцию (NOT NULL), и удаление записи из админ-панели падает с 500
        // («current transaction is aborted»). Убираем согласования заранее, в той же
        // транзакции: без записи они смысла не имеют.
        await req.payload.delete({
          collection: "approvals",
          where: { entity: { equals: id } },
          overrideAccess: true,
          req,
          depth: 0,
        });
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
            hasID((await assignments(req)).team, worldIdOf(doc))
          );
        },
      },
    },
    // REV-01 (v0.6.6) — предложение к канону: цель и версия основания.
    // Заполняет сервер при создании; в разметке формы не участвуют.
    {
      name: "proposalFor",
      type: "relationship",
      relationTo: "entities",
      label: "Предложение к записи",
      index: true,
      admin: {
        position: "sidebar",
        readOnly: true,
        description: "Каноническая запись, которую меняет это предложение.",
      },
    },
    {
      name: "proposalBase",
      type: "text",
      label: "Версия основания",
      admin: { readOnly: true, hidden: true },
    },
    {
      name: "proposalBaseValues",
      type: "json",
      label: "Снимок основания",
      admin: { readOnly: true, hidden: true },
      access: {
        read: ({ req, doc }) => {
          const u = req.user;
          if (!u) return false;
          return (
            atLeast(u, "curator") ||
            u.id === (doc?.author?.id ?? doc?.author)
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
    // FIND-01 (v0.6.5) — другие имена записи. По ним тоже ищет общий поиск.
    {
      name: "aliases",
      type: "text",
      label: "Псевдонимы",
      admin: {
        position: "sidebar",
        description: "Другие имена через запятую. По ним тоже ищет поиск.",
      },
    },
    // FIND-01 (v0.6.5) — служебный столбец для поиска: собирается в beforeValidate
    // только из разрешённых полей записи; в админке не показывается.
    {
      name: "searchText",
      type: "text",
      label: "Поисковый текст",
      admin: { hidden: true, readOnly: true },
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
      name: "scope",
      type: "select",
      label: "Масштаб",
      defaultValue: "world",
      index: true,
      options: [
        { label: "Внутримировое", value: "world" },
        { label: "Межмировое", value: "crossworld" },
        { label: "Мультивселенское", value: "multiverse" },
      ],
      admin: {
        position: "sidebar",
        description:
          "Внутримировое канонизирует Куратор мира. Межмировое: Куратор мира одобряет, затронутые миры согласуют, утверждает Администратор или Хранитель. Мультивселенское утверждает только Хранитель.",
      },
    },
    {
      name: "affectedWorlds",
      type: "relationship",
      relationTo: "worlds",
      hasMany: true,
      label: "Затронутые миры",
      index: true,
      admin: {
        position: "sidebar",
        description:
          "Для межмирового масштаба: миры, чьи Кураторы должны согласовать изменения. Домашний мир записи выбирать не нужно.",
      },
    },
    {
      name: "affectsWorlds",
      type: "checkbox",
      label: "Затрагивает другие миры",
      defaultValue: false,
      admin: {
        position: "sidebar",
        readOnly: true,
        description:
          "Служебное поле: заполняется по масштабу (межмировое или мультивселенское).",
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
      access: {
        read: gmField,
        // Мастерская: Мастер правит её в своём предложении, Куратор — сразу (он же применяет предложение).
        update: async (args) =>
          Boolean(await gmField(args)) || Boolean(await curatorField(args)),
      },
    },
    {
      name: "curatorNotes",
      type: "richText",
      label: "Секретная",
      access: {
        read: curatorField,
        update: curatorField,
        create: ({ req }) => atLeast(req.user, "curator"),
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
