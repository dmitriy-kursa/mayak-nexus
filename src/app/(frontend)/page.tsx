import { existsSync } from "node:fs";
import type { Where } from "payload";
import { atLeast } from "@/access";
import { entityDefaultCover, entityType } from "@/lib/entities";
import { mediaUrl } from "@/lib/media";
import { canProposeIn, proposableWorldIds } from "@/lib/proposals";
import { session } from "./session";
import { Archive, type HomeChange, type HomeRecord } from "./Archive";

export const dynamic = "force-dynamic";

/** Записи канона: стадия «канон», опубликованы, не предложение к канону. */
const CANON: Where = {
  and: [
    { stage: { equals: "canon" } },
    { _status: { equals: "published" } },
    { proposalFor: { equals: null } },
  ],
};

/** Действия журнала записи, которые означают изменение канона (v0.6.16). */
const CANON_ACTIONS = new Set([
  "Канонизировано",
  "Одобрено и канонизировано",
  "Изменение канона",
  "Предложение применено к канону",
]);

/** Сколько карточек показывают разделы главной (карусель листает остальные). */
const HOME_LIMIT = 8;

const stampOf = (value: unknown) => {
  const time = new Date(String(value ?? "")).getTime();
  return Number.isNaN(time) ? 0 : time;
};

const dateLabel = (value: unknown) => {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const dateTimeLabel = (value: unknown) => {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "";
  return (
    date.toLocaleString("ru-RU", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " UTC"
  );
};

const refId = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

export default async function HomePage() {
  const { user, payload } = await session();
  const { docs } = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    where: { _status: { equals: "published" } },
    depth: 1,
    pagination: false,
    sort: "name",
    select: {
      name: true,
      slug: true,
      summary: true,
      cover: true,
      genre: true,
      system: true,
      worldStatus: true,
      featured: true,
    },
  });
  const worlds = docs
    .map((w) => ({
      id: String(w.id),
      slug: w.slug,
      name: w.name || "Без названия",
      summary: w.summary || "",
      cover: typeof w.cover === "object" ? w.cover?.url || "" : "",
      genre: w.genre || "",
      system: w.system || "",
      active: w.worldStatus === "active",
      featured: Boolean(w.featured),
    }))
    .sort((a, b) => Number(b.featured) - Number(a.featured));

  const worldName = new Map<number, string>(
    docs.map((w) => [Number(w.id), w.name || "Без названия"]),
  );
  const worldSlug = new Map<number, string>(
    docs.map((w) => [Number(w.id), String(w.slug ?? "")]),
  );
  const admin = atLeast(user, "admin");
  const proposable = await proposableWorldIds(payload, user);

  // «Новые записи» — последние канонизированные записи всех миров, доступные смотрящему.
  const fresh = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 1,
    where: CANON,
    sort: ["-updatedAt", "-id"],
    limit: HOME_LIMIT,
    select: {
      name: true,
      slug: true,
      type: true,
      summary: true,
      image: true,
      world: true,
      updatedAt: true,
    },
  });
  const records: HomeRecord[] = fresh.docs.map((entity: any) => {
    const home =
      typeof entity.world === "object" && entity.world ? entity.world : null;
    const worldId = home?.id ?? refId(entity.world);
    const slug = home?.slug ?? worldSlug.get(worldId) ?? "";
    const canPropose = canProposeIn(proposable, worldId);
    return {
      id: Number(entity.id),
      name: String(entity.name ?? ""),
      href:
        slug && entity.slug
          ? `/worlds/${encodeURIComponent(slug)}/${encodeURIComponent(entity.slug)}`
          : `/worlds/${encodeURIComponent(slug)}`,
      worldName: home?.name ?? worldName.get(worldId) ?? "Архив",
      typeLabel: entityType(entity.type)?.singular ?? "",
      summary: String(entity.summary ?? ""),
      image: mediaUrl(entity.image) ?? entityDefaultCover(entity.type) ?? "",
      updatedAt: String(entity.updatedAt ?? ""),
      date: dateLabel(entity.updatedAt),
      editHref: canPropose ? `/workspace/create?edit=${entity.id}` : "",
      editLabel: admin ? "Редактировать" : "Предложить изменение",
    };
  });

  // «Последние изменения» — записи журнала о канонизации и правках канона. Сам журнал
  // закрыт полем от гостей, поэтому читаем его отдельно и показываем только «когда · мир ·
  // запись · кто» — без служебных заметок. Записи уже отобраны по правам смотрящего.
  const recent = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    where: CANON,
    sort: ["-updatedAt", "-id"],
    limit: 60,
    select: { name: true, slug: true, world: true, updatedAt: true },
  });
  const recentIds = recent.docs.map((row) => Number(row.id));
  const logs = recentIds.length
    ? (
        await payload.find({
          collection: "entities",
          overrideAccess: true,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { id: { in: recentIds } },
          select: { reviewLog: true },
        })
      ).docs
    : [];
  const logById = new Map<number, any[]>(
    logs.map((row: any) => [
      Number(row.id),
      Array.isArray(row.reviewLog) ? row.reviewLog : [],
    ]),
  );
  const changes: HomeChange[] = [];
  for (const entity of recent.docs) {
    const worldId = refId(entity.world);
    const slug = worldSlug.get(worldId) ?? "";
    const recordHref =
      slug && entity.slug
        ? `/worlds/${encodeURIComponent(slug)}/${encodeURIComponent(entity.slug)}`
        : "";
    for (const entry of logById.get(Number(entity.id)) ?? []) {
      if (!entry || typeof entry !== "object") continue;
      if (!CANON_ACTIONS.has(String(entry.action ?? ""))) continue;
      const at = String(entry.at ?? "");
      changes.push({
        key: `${entity.id}:${at}:${String(entry.by ?? "")}`,
        at,
        date: dateTimeLabel(at),
        worldName: worldName.get(worldId) ?? "Архив",
        recordName: String(entity.name ?? ""),
        recordHref,
        by: String(entry.by ?? ""),
      });
    }
  }
  changes.sort((a, b) => stampOf(b.at) - stampOf(a.at));

  const hero = existsSync("public/images/backgrounds/hero.webp")
    ? "/images/backgrounds/hero.webp"
    : "/mayak-ui/sky.webp";
  return (
    <Archive
      hero={hero}
      worlds={worlds}
      viewer={user ? { name: user.displayName, role: user.role } : null}
      records={records}
      changes={changes.slice(0, HOME_LIMIT)}
    />
  );
}
