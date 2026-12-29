import type { Payload, PayloadRequest } from "payload";
import { atLeast } from "@/access";
import { entityType, visibilityLabels } from "@/lib/entities";
import { rich } from "@/app/(frontend)/(cabinet)/workspace/materials/model";
import {
  blockDiff,
  parseRichDoc,
  richBlocks,
  richJson,
  richPlain,
  type BlockRow,
} from "@/lib/richDoc";

/**
 * REV-01 · v0.6.6 — изменения канона и сравнение версий.
 *
 * Предложение к канону — отдельная запись-документ (`proposalFor` указывает на
 * каноническую запись). Пока предложение не утверждено, читатель видит прежнюю
 * версию записи: сама запись не меняется до решения Куратора. В предложении
 * хранится версия основания (`proposalBase` — штамп записи на момент создания,
 * `proposalBaseValues` — снимок её полей). Если канон успел измениться, основание
 * не совпадает с текущей версией: предложение устарело и требует сверки.
 *
 * Чистые функции годятся и на сервере, и в браузере.
 */

export type ProposalSnapshot = {
  name: string;
  type: string;
  visibility: string;
  summary: string;
  /** Основной текст в простом виде: абзацы через переводу строки. */
  text: string | null;
  /** Основной текст документом Lexical (канонический JSON, "" — текста нет). `null` — у старого снимка разметка неизвестна. */
  body: string | null;
  /** Мастерская: канонический JSON Lexical, "" — заметки нет. */
  gmNotes: string;
  gameDate: string;
  tags: string[];
  code: string;
  related: { entity: number; label: string }[];
  image: number | null;
};

const refNum = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** Канонический документ основного текста строкой; документ без видимого текста — пустая строка. */
function bodyString(input: unknown): string {
  const json = richJson(input);
  return richPlain(json).trim() ? json : "";
}

/** Снимок полей записи: основа предложения и само предложение сравниваются в одной форме. */
export function proposalSnapshot(doc: any): ProposalSnapshot {
  return {
    name: String(doc?.name ?? ""),
    type: String(doc?.type ?? ""),
    visibility: String(doc?.visibility ?? ""),
    summary: String(doc?.summary ?? ""),
    text: richPlain(doc?.body ?? null),
    body: bodyString(doc?.body ?? null),
    gmNotes: bodyString(doc?.gmNotes ?? null),
    gameDate: doc?.gameDate ? String(doc.gameDate).slice(0, 10) : "",
    tags: (Array.isArray(doc?.tags) ? doc.tags : [])
      .map((row: any) => String(row?.tag ?? ""))
      .filter(Boolean),
    code: String(doc?.code ?? ""),
    related: (Array.isArray(doc?.related) ? doc.related : [])
      .map((row: any) => ({
        entity: refNum(row?.entity) ?? 0,
        label: String(row?.label ?? ""),
      }))
      .filter((row: { entity: number }) => row.entity > 0),
    image: refNum(doc?.image),
  };
}

/** Снимок из json-поля `proposalBaseValues`: чистим форму, чтобы старые данные не ломали сравнение. */
export function storedSnapshot(value: unknown): ProposalSnapshot {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, any>;
  return {
    name: String(v.name ?? ""),
    type: String(v.type ?? ""),
    visibility: String(v.visibility ?? ""),
    summary: String(v.summary ?? ""),
    text: typeof v.text === "string" ? v.text : null,
    body:
      typeof v.body === "string"
        ? bodyString(v.body)
        : typeof v.text === "string"
          ? bodyString(rich(v.text))
          : null,
    gmNotes: typeof v.gmNotes === "string" ? bodyString(v.gmNotes) : "",
    gameDate: String(v.gameDate ?? ""),
    tags: (Array.isArray(v.tags) ? v.tags : []).map(String).filter(Boolean),
    code: String(v.code ?? ""),
    related: (Array.isArray(v.related) ? v.related : [])
      .map((row: any) => ({
        entity: refNum(row?.entity) ?? 0,
        label: String(row?.label ?? ""),
      }))
      .filter((row: { entity: number }) => row.entity > 0),
    image: refNum(v.image),
  };
}

const sameRelated = (
  a: { entity: number; label: string }[],
  b: { entity: number; label: string }[],
) =>
  a.length === b.length &&
  a.every((row, i) => row.entity === b[i].entity && row.label === b[i].label);

/** Строка изменения одного поля: «Было», «Предлагается» и, если канон успел уйти, «Сейчас». */
export type ProposalRow = {
  key: string;
  label: string;
  was: string;
  now: string;
  /** null — текущая версия канона в этом поле не отличается от основы. */
  current: string | null;
};

/** Основной текст предложения: документы Lexical и построчное сравнение по абзацам. */
export type ProposalTextDiff = {
  /** «Было» — версия основания (канонический JSON). */
  was: string;
  /** «Предлагается» — версия предложения (канонический JSON). */
  now: string;
  /** «Сейчас» — текущая версия канона, если она ушла от основания. */
  current: string | null;
  /** Отличия по абзацам с разметкой: только изменения и контекст вокруг них. */
  blocks: BlockRow[];
};

export type ProposalDiff = {
  rows: ProposalRow[];
  text: ProposalTextDiff | null;
};

const rowText = (
  related: { entity: number; label: string }[],
  names: Map<number, string>,
) => {
  if (!related.length) return "—";
  return related
    .map((row) => {
      const name = names.get(row.entity);
      const title = name ? `«${name}»` : `Запись №${row.entity}`;
      return row.label ? `${title} (${row.label})` : title;
    })
    .join(", ");
};

const pictureText = (id: number | null) => (id ? `изображение №${id}` : "нет");

/**
 * Что предложение меняет относительно версии основания.
 * `current` — что стоит в каноне сейчас: если поле ушло от основания, покажем «Сейчас».
 */
export function proposalChanges(
  base: ProposalSnapshot,
  current: ProposalSnapshot,
  proposed: ProposalSnapshot,
  names: Map<number, string> = new Map(),
): ProposalDiff {
  const fields: {
    key: string;
    label: string;
    same: (a: ProposalSnapshot, b: ProposalSnapshot) => boolean;
    text: (s: ProposalSnapshot) => string;
  }[] = [
    { key: "name", label: "Название", same: (a, b) => a.name === b.name, text: (s) => s.name || "—" },
    {
      key: "type",
      label: "Тип записи",
      same: (a, b) => a.type === b.type,
      text: (s) => entityType(s.type)?.singular ?? (s.type || "—"),
    },
    {
      key: "visibility",
      label: "Доступ",
      same: (a, b) => a.visibility === b.visibility,
      text: (s) =>
        (visibilityLabels as Record<string, string>)[s.visibility] ?? (s.visibility || "—"),
    },
    { key: "summary", label: "Краткое описание", same: (a, b) => a.summary === b.summary, text: (s) => s.summary || "—" },
    { key: "gameDate", label: "Дата игры", same: (a, b) => a.gameDate === b.gameDate, text: (s) => s.gameDate || "не указана" },
    { key: "tags", label: "Метки", same: (a, b) => a.tags.join("\n") === b.tags.join("\n"), text: (s) => s.tags.join(", ") || "—" },
    { key: "code", label: "Код записи", same: (a, b) => a.code === b.code, text: (s) => s.code || "—" },
    { key: "related", label: "Связанные записи", same: (a, b) => sameRelated(a.related, b.related), text: (s) => rowText(s.related, names) },
    { key: "gmNotes", label: "Мастерская", same: (a, b) => a.gmNotes === b.gmNotes, text: (s) => (s.gmNotes ? richPlain(s.gmNotes) : "").trim() || "—" },
    { key: "image", label: "Изображение", same: (a, b) => (a.image ?? null) === (b.image ?? null), text: (s) => pictureText(s.image) },
  ];

  const rows: ProposalRow[] = [];
  for (const field of fields) {
    if (field.same(base, proposed)) continue;
    rows.push({
      key: field.key,
      label: field.label,
      was: field.text(base),
      now: field.text(proposed),
      current: field.same(base, current) ? null : field.text(current),
    });
  }

  let text: ProposalDiff["text"] = null;
  if (
    base.body !== null &&
    proposed.body !== null &&
    base.body !== proposed.body
  ) {
    text = {
      was: base.body,
      now: proposed.body,
      current:
        current.body !== null && current.body !== base.body ? current.body : null,
      blocks: blockDiff(richBlocks(base.body), richBlocks(proposed.body)),
    };
  }
  return { rows, text };
}

export const proposalFieldLabels: Record<string, string> = {
  gmNotes: "мастерская",
  name: "название",
  type: "тип",
  visibility: "доступ",
  summary: "краткое описание",
  gameDate: "дата игры",
  tags: "метки",
  code: "код",
  related: "связанные записи",
  image: "изображение",
  body: "основной текст",
};

/**
 * Применение предложения к записи: меняются только те поля, которые предложение
 * изменило относительно основы. Поля, которых оно не касалось, остаются как в
 * каноне сейчас — новая правка не затирается.
 */
export function proposalPatch(
  base: ProposalSnapshot,
  proposed: ProposalSnapshot,
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (proposed.name !== base.name) data.name = proposed.name;
  if (proposed.type !== base.type) data.type = proposed.type;
  if (proposed.visibility !== base.visibility) data.visibility = proposed.visibility;
  if (proposed.summary !== base.summary) data.summary = proposed.summary;
  if (proposed.gameDate !== base.gameDate)
    data.gameDate = proposed.gameDate || null;
  if (proposed.tags.join("\n") !== base.tags.join("\n"))
    data.tags = proposed.tags.map((tag) => ({ tag }));
  if (proposed.code !== base.code) data.code = proposed.code || null;
  if (!sameRelated(base.related, proposed.related))
    data.related = proposed.related.map((row) => ({
      entity: row.entity,
      label: row.label || null,
    }));
  if (proposed.gmNotes !== base.gmNotes)
    data.gmNotes = proposed.gmNotes ? parseRichDoc(proposed.gmNotes) : null;
  if ((proposed.image ?? null) !== (base.image ?? null))
    data.image = proposed.image ?? null;
  if (
    base.body !== null &&
    proposed.body !== null &&
    proposed.body !== base.body
  )
    data.body = parseRichDoc(proposed.body);
  return data;
}

export type ProposalApplyOutcome = "ok" | "stale" | "missing" | "denied";

/**
 * Применить предложение к канонической записи.
 * Устаревшее предложение (канон изменился после основы) применяется только со
 * сверкой: `reconcile` должен совпасть с текущим штампом записи.
 */
export async function applyProposal(
  req: PayloadRequest,
  proposal: any,
  reconcile: string,
): Promise<ProposalApplyOutcome> {
  const payload = req.payload;
  const targetId = refNum(proposal?.proposalFor);
  if (!targetId) return "missing";
  const target: any = await payload
    .findByID({
      collection: "entities",
      id: targetId,
      overrideAccess: true,
      draft: false,
      depth: 0,
      disableErrors: true,
    })
    .catch(() => null);
  if (!target || target._status !== "published" || target.stage !== "canon")
    return "missing";
  const stamp = String(target.updatedAt ?? "");
  if (String(proposal.proposalBase ?? "") !== stamp && String(reconcile ?? "") !== stamp)
    return "stale";

  const base = storedSnapshot(proposal.proposalBaseValues);
  const proposed = proposalSnapshot(proposal);
  const patch = proposalPatch(base, proposed);
  if (patch.body !== undefined)
    patch.closedFragments = proposal.closedFragments ?? null;
  const changed = Object.keys(patch).filter((key) => key !== "closedFragments");
  const note = changed.length
    ? `Предложение №${proposal.id}: изменено — ${changed
        .map((key) => proposalFieldLabels[key] ?? key)
        .join(", ")}.`
    : `Предложение №${proposal.id}: запись не изменилась.`;

  try {
    await payload.update({
      collection: "entities",
      id: targetId,
      req,
      overrideAccess: false,
      draft: false,
      depth: 0,
      overrideLock: false,
      // Контекст внешнего решения (штамп предложения, возврат) не должен
      // срабатывать для записи-цели: она меняется как обычная правка Куратора.
      context: {
        proposalApply: Number(proposal.id),
        proposalNote: note,
        queueStamp: null,
        writerStamp: null,
        chronicleStamp: null,
        revision: false,
        reason: null,
        keepRevision: false,
      },
      data: patch,
    });
  } catch {
    return "denied";
  }
  return "ok";
}

/** Вправе ли пользователь предложить изменение записи этого мира (Мастер мира и выше). */
export async function canProposeChange(
  payload: Payload,
  user: any,
  worldId: unknown,
): Promise<boolean> {
  if (!user || !atLeast(user, "gm")) return false;
  if (atLeast(user, "admin")) return true;
  const id = Number(worldId);
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const found = await payload
    .find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 1,
      where: {
        and: [
          { _status: { equals: "published" } },
          { id: { equals: id } },
          {
            or: [
              { masters: { in: [user.id] } },
              { curators: { in: [user.id] } },
            ],
          },
        ],
      },
    })
    .catch(() => null);
  return Boolean(found?.docs?.length);
}

/**
 * v0.6.16 — миры, в которых пользователь может предложить изменение записи, одним запросом.
 * `"all"` — Администратор и Хранитель (как в `canProposeChange`); пустое множество — прав нет.
 * Нужен спискам карточек (энциклопедия, каталог миров, главная), чтобы не спрашивать права
 * на каждую запись по отдельности.
 */
export async function proposableWorldIds(
  payload: Payload,
  user: any,
): Promise<Set<number> | "all"> {
  if (!user || !atLeast(user, "gm")) return new Set();
  if (atLeast(user, "admin")) return "all";
  const found = await payload
    .find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [
          { _status: { equals: "published" } },
          {
            or: [
              { masters: { in: [user.id] } },
              { curators: { in: [user.id] } },
            ],
          },
        ],
      },
    })
    .catch(() => null);
  return new Set((found?.docs ?? []).map((row) => Number(row.id)));
}

/** Право предложить изменение по результату `proposableWorldIds`. */
export function canProposeIn(
  allowed: Set<number> | "all",
  worldId: unknown,
): boolean {
  if (allowed === "all") return true;
  const id = Number(worldId);
  return Number.isSafeInteger(id) && allowed.has(id);
}


const relIds = (value: unknown): number[] => [
  ...new Set(
    (Array.isArray(value) ? value : [])
      .map(refNum)
      .filter((id): id is number => id !== null),
  ),
];

/**
 * v0.6.22 — убрать предложение, которое уже применено к канону: запись-предложение
 * удаляется, а из заявок, где она была, она вычёркивается. Иначе после утверждения
 * в админ-панели рядом с каноном оставалась вторая запись (дубль).
 */
export async function cleanupProposal(
  payload: Payload,
  proposalId: number,
  req?: Partial<PayloadRequest>,
): Promise<void> {
  const id = Number(proposalId);
  if (!Number.isSafeInteger(id) || id <= 0) return;
  const apps = await payload
    .find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: { changes: { in: [id] } },
      select: { changes: true },
      req,
    })
    .catch(() => null);
  for (const app of (apps?.docs ?? []) as any[]) {
    const rest = relIds(app.changes).filter((item) => item !== id);
    if (rest.length) {
      await payload
        .update({
          collection: "applications",
          id: app.id,
          overrideAccess: true,
          depth: 0,
          req,
          context: { regroup: true },
          data: { changes: rest },
        })
        .catch(() => null);
    } else {
      await payload
        .delete({
          collection: "applications",
          id: app.id,
          overrideAccess: true,
          req,
        })
        .catch(() => null);
    }
  }
  await payload
    .delete({ collection: "entities", id, overrideAccess: true, depth: 0, req })
    .catch(() => null);
}

/**
 * v0.6.22 — Администратор и Хранитель правят канон напрямую: предложение
 * применяется к записи канона и удаляется из черновиков. Очередь не пополняется,
 * дубль записи в админ-панели не остаётся.
 */
export async function publishProposalDirect(
  payload: Payload,
  user: any,
  proposalId: number,
  req?: Partial<PayloadRequest>,
  options?: { cleanup?: boolean },
): Promise<"ok" | "missing" | "denied"> {
  if (!user || !atLeast(user, "admin")) return "denied";
  const id = Number(proposalId);
  if (!Number.isSafeInteger(id) || id <= 0) return "missing";
  const proposal: any = await payload
    .findByID({
      collection: "entities",
      id,
      overrideAccess: true,
      draft: true,
      depth: 0,
      disableErrors: true,
      req,
    })
    .catch(() => null);
  if (!proposal) return "missing";
  const targetId = refNum(proposal.proposalFor);
  if (!targetId) return "missing";
  // Права проверяем от имени пользователя: applyProposal обновляет запись с overrideAccess: false.
  const call = {
    payload,
    user,
    transactionID: req?.transactionID,
  } as PayloadRequest;
  let outcome = await applyProposal(call, proposal, "");
  if (outcome === "stale") {
    const target: any = await payload
      .findByID({
        collection: "entities",
        id: targetId,
        overrideAccess: true,
        draft: false,
        depth: 0,
        disableErrors: true,
        req,
      })
      .catch(() => null);
    if (!target) return "missing";
    outcome = await applyProposal(call, proposal, String(target.updatedAt ?? ""));
  }
  if (outcome !== "ok") return outcome === "missing" ? "missing" : "denied";
  if (options?.cleanup !== false) await cleanupProposal(payload, id, req);
  return "ok";
}
