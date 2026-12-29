import { randomUUID } from "node:crypto";
import { atLeast } from "@/access";
import type { Entity, User } from "@/payload-types";
import type { Payload } from "payload";
import { entityType, visibilityLabels } from "@/lib/entities";
import { slugify } from "@/lib/slug";
import { mediaUrl } from "@/lib/media";
import { worldsFor } from "./model";
import { proposalSnapshot } from "@/lib/proposals";
import {
  isRichState,
  parseRichDoc,
  prepareClosedBody,
  richJson,
  richPlain,
  richTextLength,
  TEXT_LIMIT,
} from "./richSave";

export type Values = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  /** Основной текст: состояние редактора Lexical (JSON). Пустая строка — текста нет. */
  body: string;
  gameDate: string;
  /** Масштаб записи (v0.6.0): world | crossworld | multiverse. */
  scope: string;
  /** Затронутые миры для межмирового масштаба. */
  affectedWorlds: number[];
  tags: string;
  /** Связанные записи: сущность этого мира и подпись связи. */
  related: { entity: number; label: string }[];
  code?: string;
  image?: number | null;
  alt: string;
  /** Заметки записи: состояние редактора Lexical (JSON), пустая строка — заметки нет.
   * Поле присутствует, только если заметка доступна пользователю по роли. */
  gmNotes?: string;
  curatorNotes?: string;
  ownerNotes?: string;
};
export type Save = {
  id: number;
  world: number;
  stamp: string;
  send: boolean;
  values: Values;
  /** Ключ создания (EDIT-01): повтор первого запроса не заводит второй документ. */
  token?: string;
  /** REV-01: предложение к канону — id канонической записи, которую меняем. */
  proposalFor?: number;
  /**
   * Единая форма заявки: изменение — личный черновик автора, его ведёт одно окно с
   * автосохранением. Расхождение штампа здесь — это наша же предыдущая запись
   * (например, пока форма перерисовывалась), а не чужая версия: сохраняем поверх.
   * Канон и чужие записи по-прежнему защищены штампом.
   */
  ownDraft?: boolean;
  /**
   * v0.6.18 — правка заявки куратором мира и выше, пока она ждёт решения:
   * запись остаётся опубликованной заявкой, стадия и автор прежние.
   */
  curatorEdit?: boolean;
};
/** Снимок серверной версии при конфликте: показываем отличия, текст пользователя не теряем. */
export type ConflictValues = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  /** Текущий основной текст записи: состояние редактора Lexical (JSON). */
  body: string;
  gameDate: string;
  scope: string;
  affectedWorlds: number[];
  tags: string;
  code: string;
  related: { entity: number; label: string }[];
  picture: Picture | null;
  /** Заметки в снимке конфликта — только доступные пользователю. */
  gmNotes?: string;
  curatorNotes?: string;
  ownerNotes?: string;
};
export type Conflict = { stamp: string; values: ConflictValues };
export type Result = {
  error?: string;
  id?: number;
  stamp?: string;
  /** conflict — версия на сервере новее; denied — нет прав или мир; invalid — проверьте поля. */
  reason?: "conflict" | "denied" | "invalid";
  conflict?: Conflict;
};
export type Picture = { id: number; url: string; alt: string };
export type UpResult = { error?: string; picture?: Picture };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Метки из строки «через запятую»: без повторов, не больше 12 штук. */
export function parseTags(raw: unknown): string[] {
  const seen = new Set<string>();
  for (const part of String(raw ?? "").split(/[,\n;]/)) {
    const tag = part.trim().replace(/\s+/g, " ").slice(0, 40);
    if (tag) seen.add(tag);
  }
  return [...seen].slice(0, 12);
}

/**
 * Связанные записи: только канон этого же мира, доступный автору.
 * Без повторов и без ссылки на саму запись, не больше 12 штук.
 */
async function cleanRelated(
  payload: Payload,
  user: User,
  world: number,
  self: number,
  raw: unknown,
): Promise<{ entity: number; label: string | null }[]> {
  if (!Array.isArray(raw) || !raw.length) return [];
  const rows = raw
    .map((row: any) => ({
      entity: Number(row?.entity),
      label: String(row?.label ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 60),
    }))
    .filter(
      (row) => Number.isInteger(row.entity) && row.entity > 0 && row.entity !== self,
    );
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((row) => row.entity))].slice(0, 40);
  const { docs } = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: 0,
    pagination: false,
    where: {
      and: [
        { id: { in: ids } },
        { world: { equals: world } },
        { stage: { equals: "canon" } },
        { _status: { equals: "published" } },
        { proposalFor: { equals: null } },
      ],
    },
  });
  const allowed = new Set(docs.map((doc) => doc.id));
  const seen = new Set<number>();
  const out: { entity: number; label: string | null }[] = [];
  for (const row of rows) {
    if (out.length >= 12) break;
    if (!allowed.has(row.entity) || seen.has(row.entity)) continue;
    seen.add(row.entity);
    out.push({ entity: row.entity, label: row.label || null });
  }
  return out;
}

/**
 * Снимок записи для сравнения при конфликте версий (EDIT-01).
 * Только то, что автор и так видит в своей форме; чужие закрытые поля сюда не попадают.
 */
async function conflictOf(
  payload: Payload,
  user: User,
  old: Entity,
): Promise<Conflict> {
  const body = richJson(old.body);
  const imageRef = old.image as any;
  const imageId =
    typeof imageRef === "object" && imageRef ? imageRef.id : imageRef;
  let picture: Picture | null = null;
  if (imageId) {
    const doc = await payload
      .findByID({
        collection: "media",
        id: Number(imageId),
        depth: 0,
        user,
        overrideAccess: false,
        disableErrors: true,
      })
      .catch(() => null);
    if (doc)
      picture = {
        id: doc.id,
        url: mediaUrl(doc as any) ?? "",
        alt: doc.alt ?? "",
      };
  }
  const affected = Array.isArray(old.affectedWorlds)
    ? old.affectedWorlds
        .map((w: any) => (typeof w === "object" && w ? w.id : Number(w)))
        .filter((id: number) => Number.isSafeInteger(id) && id > 0)
    : [];
  const related = Array.isArray(old.related)
    ? old.related
        .map((row: any) => ({
          entity:
            typeof row?.entity === "object" && row.entity
              ? row.entity.id
              : Number(row?.entity),
          label: String(row?.label ?? ""),
        }))
        .filter((row) => Number.isSafeInteger(row.entity) && row.entity > 0)
    : [];
  return {
    stamp: old.updatedAt,
    values: {
      name: old.name ?? "",
      type: old.type ?? "event",
      visibility: old.visibility ?? "gm",
      summary: old.summary ?? "",
      body,
      gameDate: old.gameDate ? String(old.gameDate).slice(0, 10) : "",
      scope:
        old.scope ?? (old.affectsWorlds ? "crossworld" : "world"),
      affectedWorlds: affected,
      tags: (old.tags ?? []).map((row) => row.tag ?? "").join(", "),
      code: atLeast(user, "curator") ? (old.code ?? "") : "",
      related,
      picture,
      ...(old.gmNotes !== undefined ? { gmNotes: richJson(old.gmNotes) } : {}),
      ...(old.curatorNotes !== undefined
        ? { curatorNotes: richJson(old.curatorNotes) }
        : {}),
      ...(old.ownerNotes !== undefined
        ? { ownerNotes: richJson(old.ownerNotes) }
        : {}),
    },
  };
}

export async function saveEntity(
  payload: Payload,
  user: User | null,
  input: Save,
): Promise<Result> {
  if (!user || !atLeast(user, "gm"))
    return {
    error: "Нужна учётная запись ведущего. Войдите заново.",
    reason: "denied",
  };

  const name = String(input.values?.name ?? "")
    .trim()
    .slice(0, 160);
  const summary = String(input.values?.summary ?? "")
    .trim()
    .slice(0, 1200);
  const rawBody = String(input.values?.body ?? "");
  const type = entityType(input.values?.type)?.value;
  const visibility = input.values?.visibility as Entity["visibility"];
  const gameDate = String(input.values?.gameDate ?? "").trim();
  const scopeRaw = String(input.values?.scope ?? "world");
  const scope: Entity["scope"] = ["crossworld", "multiverse"].includes(scopeRaw)
    ? (scopeRaw as Entity["scope"])
    : "world";
  const tags = parseTags(input.values?.tags);
  // Код записи — архивный номер, его ведёт Куратор и выше. Мастер поле не присылает и не затирает.
  let code = atLeast(user, "curator")
    ? String(input.values?.code ?? "").trim().slice(0, 40)
    : undefined;

  if (!name)
    return { error: "Укажите название записи.", reason: "invalid" };
  if (rawBody.trim() && !isRichState(rawBody))
    return {
      error: "Основной текст не удалось прочитать. Обновите страницу и повторите правку.",
      reason: "invalid",
    };
  if (richTextLength(rawBody) > TEXT_LIMIT)
    return {
      error: "Основной текст длиннее 40 000 знаков — сократите запись.",
      reason: "invalid",
    };
  const doc = parseRichDoc(rawBody);
  const text = richPlain(doc);
  if (!type) return { error: "Выберите тип записи.", reason: "invalid" };
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости.", reason: "invalid" };
  if (gameDate && !DAY.test(gameDate))
    return { error: "Дата игры — в формате ГГГГ-ММ-ДД.", reason: "invalid" };

  const world = (await worldsFor(payload, user)).find(
    (item) => item.id === Number(input.world),
  );
  if (!world)
    return {
      error: "Мир больше не входит в ваши назначения. Обновите страницу.",
      reason: "denied",
    };
  // Предложение к канону. Мастер меняет любые поля записи, кроме недоступных ему
  // (Тайна, Секрет, мультивселенский масштаб, код): их прежние значения переносим
  // из самой записи, чтобы правка остальных полей не упиралась в запрет.
  const proposalTarget: any =
    !Number(input.id) && input.proposalFor
      ? await payload
          .findByID({
            collection: "entities",
            id: Number(input.proposalFor),
            overrideAccess: true,
            draft: false,
            depth: 0,
            disableErrors: true,
          })
          .catch(() => null)
      : null;
  if (!code && proposalTarget && proposalTarget.code)
    code = String(proposalTarget.code).trim().slice(0, 40);
  const related = await cleanRelated(
    payload,
    user,
    world.id,
    Number(input.id) || 0,
    input.values?.related,
  );
  if (
    visibility === "owner" &&
    user.role !== "lorekeeper" &&
    proposalTarget?.visibility !== "owner"
  )
    return { error: "Тайну ведёт только Хранитель.", reason: "denied" };
  if (
    visibility === "secret" &&
    world.job === "Мастер" &&
    proposalTarget?.visibility !== "secret"
  )
    return { error: "Секретную информацию ведёт Куратор мира.", reason: "denied" };
  // v0.6.0 — масштаб события. Мультивселенское заводит только Администратор и
  // Хранитель; межмировому нужен хотя бы один затронутый мир, чьи Кураторы
  // будут согласовывать изменения.
  if (
    scope === "multiverse" &&
    !atLeast(user, "admin") &&
    String(proposalTarget?.scope ?? "world") !== "multiverse"
  )
    return {
      error: "Мультивселенские события заводит Администратор или Хранитель.",
      reason: "denied",
    };
  let affected: number[] = [];
  if (scope === "crossworld") {
    const wanted = [
      ...new Set(
        (Array.isArray(input.values?.affectedWorlds)
          ? input.values.affectedWorlds
          : []
        )
          .map((id) => Number(id))
          .filter(
            (id) => Number.isSafeInteger(id) && id > 0 && id !== world.id,
          ),
      ),
    ];
    if (!wanted.length)
      return {
        error:
          "Отметьте затронутые миры: межмировое событие согласуют Кураторы этих миров.",
        reason: "invalid",
      };
    const found = await payload.find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [
          { id: { in: wanted } },
          { _status: { equals: "published" } },
        ],
      },
      select: { name: true },
    });
    affected = found.docs.map((w) => Number(w.id));
    if (affected.length !== wanted.length)
      return {
        error:
          "Часть затронутых миров не найдена. Обновите страницу и выберите миры заново.",
        reason: "invalid",
      };
  }

  const opts = {
    collection: "entities" as const,
    user,
    overrideAccess: false,
    depth: 0,
  };
  let old = input.id
    ? await payload.findByID({ ...opts, id: Number(input.id), draft: true })
    : null;

  // EDIT-01 · DATA: повтор первого запроса создания не заводит второй документ.
  // Клиент присылает ключ token; суффикс ключа хранится в уникальном slug. Если прошлый
  // запрос успел создать черновик, а ответ потерялся, продолжаем с этого черновика.
  const token = String(input.token ?? "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase()
    .slice(0, 12);
  let retried = false;
  if (!old && !Number(input.id) && token) {
    const found = await payload
      .find({
        collection: "entities",
        user,
        overrideAccess: false,
        draft: true,
        depth: 0,
        limit: 1,
        pagination: false,
        where: {
          and: [
            { author: { equals: user.id } },
            { slug: { contains: `-${token}` } },
          ],
        },
      })
      .catch(() => null);
    const matchId = found?.docs?.[0]?.id;
    if (matchId) {
      const match = await payload
        .findByID({ ...opts, id: matchId, draft: true })
        .catch(() => null);
      if (match && match.author === user.id && match.world === world.id) {
        old = match;
        retried = true;
      }
    }
  }

  const curatorEdit =
    input.curatorEdit === true &&
    atLeast(user, "curator") &&
    !!old &&
    old.world === world.id &&
    old._status === "published" &&
    old.needsChanges !== true &&
    old.stage !== "canon";
  if (curatorEdit) {
    // Куратор правит чужую заявку из очереди: автор и мир прежние, содержимое — его.
  } else if (old && (old.author !== user.id || old.world !== world.id))
    return {
      error: "Этот материал принадлежит другому автору или миру.",
      reason: "denied",
    };
  if (!curatorEdit && old && !old.needsChanges && old._status !== "draft") {
    // Повтор отправки, которая уже дошла до сервера: это тот же результат, а не отказ.
    if (retried && input.send) return { id: old.id, stamp: old.updatedAt };
    return {
      error:
        "Материал уже передан на рассмотрение. Правки возможны после возврата на доработку.",
      reason: "denied",
    };
  }
  // Единая форма заявки (UI-08): личный черновик автора (новая запись или предложение
  // правки) правит только он сам. «Новая версия» у такого черновика — это наша же
  // предыдущая запись (автосохранение успело раньше, форма перерисовалась), поэтому
  // текст автора сохраняем поверх, а не останавливаем его сообщением о конфликте.
  const ownDraft =
    !!old &&
    input.ownDraft === true &&
    old.author === user.id &&
    (old._status === "draft" || old.needsChanges === true);
  if (old && !retried && !ownDraft && old.updatedAt !== input.stamp)
    return {
      error:
        "Есть новая версия записи. Ваш текст остался в форме — сравните версии и повторите, если нужно.",
      reason: "conflict",
      conflict: await conflictOf(payload, user, old),
    };

  // Картинку принимаем только свою и только из этого мира.
  // undefined — картинку не трогали (оставляем прежнюю), null — автор её убрал.
  let image: number | null | undefined;
  if (input.values?.image === null) image = null;
  else if (input.values?.image) {
    const id = Number(input.values.image);
    const picture = Number.isSafeInteger(id)
      ? await payload
          .findByID({
            collection: "media",
            id,
            depth: 0,
            user,
            overrideAccess: false,
            disableErrors: true,
          })
          .catch(() => null)
      : null;
    if (!picture)
      return {
        error: "Изображение недоступно. Загрузите его заново.",
        reason: "invalid",
      };
    const owner =
      typeof picture.world === "object" && picture.world
        ? picture.world.id
        : picture.world;
    if (owner && Number(owner) !== world.id)
      return {
        error: "Изображение принадлежит другому миру.",
        reason: "invalid",
      };
    image = picture.id;
  }

  if (input.send && !text.trim())
    return {
      error: "Перед отправкой добавьте основной текст.",
      reason: "invalid",
    };

  // EDT-02: [closed]…[/closed] из редактора превращаем в метки [closed:ключ]
  // до крючка коллекции; фрагменты без меток в тексте удаляются.
  // Поле closedFragments недоступно для чтения — не трогаем его вовсе.
  // Предложение к канону — новая запись: метки [closed:ключ], пришедшие из текста
  // цели, должны остаться рабочими, поэтому известные фрагменты берём у неё.
  let knownClosed: string | null =
    (old?.closedFragments as string | null | undefined) ?? null;
  if (proposalTarget && typeof proposalTarget.closedFragments === "string")
    knownClosed = proposalTarget.closedFragments;
  const closed =
    old && old.closedFragments === undefined
      ? { body: doc, closedFragments: undefined }
      : prepareClosedBody(doc, knownClosed);

  const data = {
    name,
    type,
    visibility,
    summary,
    world: world.id,
    gameDate: gameDate || null,
    scope,
    affectedWorlds: affected,
    affectsWorlds: scope !== "world",
    tags: tags.map((tag) => ({ tag })),
    related: related.map((row) => ({ entity: row.entity, label: row.label })),
    ...(code === undefined ? {} : { code: code || null }),
    ...(image === undefined ? {} : { image }),
    body: closed.body as Entity["body"],
    ...(closed.closedFragments === undefined
      ? {}
      : { closedFragments: closed.closedFragments }),
  };
  // REV-01: предложение создаётся только новой записью; основание сервер берёт из цели в хуке.
  // Заметки. Кто что может писать, решает field access коллекции: чужие поля молча отбрасываются.
  // Мастерская уходит в предложение, как основной текст; Секретная и Тайна пишутся сразу.
  for (const key of ["gmNotes", "curatorNotes", "ownerNotes"] as const) {
    const raw = input.values?.[key];
    if (raw === undefined) continue;
    if (raw.trim() && !isRichState(raw))
      return {
        error: "Заметка не удалось прочитать. Обновите страницу и повторите.",
        reason: "invalid",
      };
    if (richTextLength(raw) > TEXT_LIMIT)
      return {
        error: "Заметка длиннее 40 000 знаков — сократите её.",
        reason: "invalid",
      };
    Object.assign(data, { [key]: raw.trim() ? parseRichDoc(raw) : null });
  }
  if (!old && input.proposalFor) Object.assign(data, { proposalFor: input.proposalFor });

  // Заметки, которые не проходят через предложение: Секретную Куратор мира и выше,
  // Тайну Хранитель пишут в запись канона сразу. В черновик-предложение эти поля
  // не попадают: предложение их не применяет. Право писать ещё раз проверяет field access коллекции.
  const noteTargetId =
    Number(proposalTarget?.id) ||
    Number(
      typeof old?.proposalFor === "object" && old?.proposalFor
        ? (old.proposalFor as { id?: unknown }).id
        : old?.proposalFor,
    ) ||
    0;
  if (noteTargetId) {
    const record = data as Record<string, unknown>;
    const direct: Record<string, unknown> = {};
    const maySecret = atLeast(user, "admin") || world.job === "Куратор";
    const mayOwner = user.role === "lorekeeper";
    if (maySecret && record.curatorNotes !== undefined) {
      direct.curatorNotes = record.curatorNotes;
      delete record.curatorNotes;
    }
    if (mayOwner && record.ownerNotes !== undefined) {
      direct.ownerNotes = record.ownerNotes;
      delete record.ownerNotes;
    }
    if (Object.keys(direct).length) {
      try {
        await payload.update({
          collection: "entities",
          id: noteTargetId,
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          overrideLock: false,
          data: direct,
        });
      } catch {
        return {
          error:
            "Не удалось сохранить заметку в записи канона. Проверьте права и повторите.",
          reason: "denied",
        };
      }
    }
  }

  const context = { writerStamp: old?.updatedAt, keepRevision: !input.send };

  try {
    let row: Entity;
    if (!old) {
      const slug =
        (slugify(name).slice(0, 70) || "record") +
        "-" +
        (token || randomUUID().slice(0, 8));
      row = input.send
        ? await payload.create({
            ...opts,
            draft: false,
            data: { ...data, stage: "draft", slug, _status: "published" },
          })
        : await payload.create({
            ...opts,
            draft: true,
            data: { ...data, stage: "draft", slug, _status: "draft" },
          });
    } else if (curatorEdit) {
      row = await payload.update({
        ...opts,
        id: old.id,
        draft: false,
        overrideLock: false,
        context: { curatorEdit: true },
        data: {
          ...data,
          stage: old.stage,
          needsChanges: false,
          _status: "published",
        },
      });
    } else if (!input.send && !old.needsChanges) {
      row = await payload.update({
        ...opts,
        id: old.id,
        draft: true,
        overrideLock: false,
        context,
        data: { ...data, _status: "draft" },
      });
    } else {
      row = await payload.update({
        ...opts,
        id: old.id,
        draft: false,
        overrideLock: false,
        context,
        data: { ...data, _status: "published" },
      });
    }
    if (image) {
      const alt = String(input.values?.alt ?? "")
        .trim()
        .slice(0, 300);
      await payload
        .update({
          collection: "media",
          id: image,
          user,
          overrideAccess: false,
          depth: 0,
          data: { alt },
        })
        .catch(() => null);
    }
    return { id: row.id, stamp: row.updatedAt };
  } catch {
    return {
      error:
        "Не удалось сохранить. Проверьте права и актуальность записи — текст остался в форме.",
    };
  }
}
