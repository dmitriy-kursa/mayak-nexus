"use server";

import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import { mediaUrl } from "@/lib/media";
import { parseRichDoc, richTextLength, TEXT_LIMIT } from "@/lib/richDoc";
import { slugify } from "@/lib/slug";
import { session } from "../../../../session";

/**
 * Создание мира из кабинета. Мир создают только Администратор и Хранитель (как и в админ-панели:
 * `Worlds.access.create` — admin и выше). Поля — те же, что в админке; «Закрытые фрагменты»
 * отдельным полем не выводятся: их собирает хук `storeClosed` из меток [closed]…[/closed].
 */

const canCreateWorld = (user: any) =>
  atLeast(user, "admin") || user?.role === "lorekeeper";

const PICTURE_TYPES = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/avif", ".avif"],
  ["image/gif", ".gif"],
]);
const PICTURE_LIMIT = 8_000_000;

export type WorldCover = { id: number; url: string; alt: string };

/** Обложка нового мира: файл ещё не привязан к миру, поэтому world не передаём (общий файл архива). */
export async function uploadCover(
  form: FormData,
): Promise<{ error?: string; picture?: WorldCover }> {
  const { payload, user } = await session();
  if (!user || !canCreateWorld(user))
    return { error: "Создавать миры могут только Администратор и Хранитель." };

  const file = form.get("file");
  if (!(file instanceof File) || !file.size)
    return { error: "Файл не выбран." };
  if (file.size > PICTURE_LIMIT)
    return {
      error: "Файл больше 8 МБ. Уменьшите изображение и повторите.",
    };
  if (!PICTURE_TYPES.has(file.type))
    return { error: "Подойдут JPEG, PNG, WebP, AVIF или GIF." };

  const alt = String(form.get("alt") ?? "")
    .trim()
    .slice(0, 300);
  const buffer = Buffer.from(await file.arrayBuffer());

  try {
    const doc = await payload.create({
      collection: "media",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      data: { alt, visibility: "public" },
      file: {
        data: buffer,
        mimetype: file.type,
        name: file.name || `cover${PICTURE_TYPES.get(file.type) ?? ""}`,
        size: buffer.length,
      },
    });
    return {
      picture: {
        id: Number(doc.id),
        url: mediaUrl(doc as any) ?? `/m/${doc.id}`,
        alt: String(doc.alt ?? ""),
      },
    };
  } catch {
    return {
      error:
        "Не удалось загрузить обложку. Проверьте формат и размер файла.",
    };
  }
}

export type WorldInput = {
  name: string;
  slug: string;
  genre: string;
  system: string;
  worldStatus: string;
  summary: string;
  description: string;
  featured: boolean;
  cover: number | null;
  masters: number[];
  curators: number[];
  closedAccess: number[];
  gmNotes: string;
  curatorNotes: string;
  ownerNotes: string;
};

const idList = (raw: unknown): number[] => {
  const out: number[] = [];
  for (const value of Array.isArray(raw) ? raw : []) {
    const id = Number(value);
    if (Number.isSafeInteger(id) && id > 0 && !out.includes(id)) out.push(id);
  }
  return out.slice(0, 100);
};

export async function createWorld(
  input: WorldInput,
): Promise<{ error?: string; id?: number }> {
  const { payload, user } = await session();
  if (!user) return { error: "Войдите заново." };
  if (!canCreateWorld(user))
    return {
      error: "Создавать миры могут только Администратор и Хранитель.",
    };

  const name = String(input?.name ?? "")
    .trim()
    .slice(0, 160);
  if (!name) return { error: "Укажите название мира." };

  const asked = String(input?.slug ?? "").trim();
  let slug = slugify(asked || name)
    .slice(0, 80)
    .replace(/-+$/g, "");
  if (!slug) slug = `world-${Date.now().toString(36)}`;
  const clash = await payload
    .find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 1,
      pagination: false,
      where: { slug: { equals: slug } },
    })
    .catch(() => null);
  if (clash?.docs?.length) {
    if (asked) return { error: "Такой адрес уже занят — укажите другой." };
    slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  }

  // Разметка из редактора: пусто — поля нет; слишком длинный текст — ошибка формы.
  const rich = (
    raw: unknown,
  ): { error?: string; value?: unknown } => {
    const text = String(raw ?? "");
    if (!text.trim()) return { value: null };
    if (richTextLength(text) > TEXT_LIMIT)
      return { error: "Текст длиннее 40 000 знаков — сократите его." };
    const doc = parseRichDoc(text);
    if (!doc.root.children.length) return { value: null };
    return { value: doc };
  };
  const description = rich(input.description);
  if (description.error) return { error: description.error };
  const gmNotes = rich(input.gmNotes);
  if (gmNotes.error) return { error: gmNotes.error };
  const curatorNotes = rich(input.curatorNotes);
  if (curatorNotes.error) return { error: curatorNotes.error };
  const ownerNotes = rich(input.ownerNotes);
  if (ownerNotes.error) return { error: ownerNotes.error };

  // Мастера мира — только пользователи с ролью Мастер или Куратор (та же проверка, что в хуке).
  const mastersWanted = idList(input.masters);
  const curatorsWanted = idList(input.curators);
  const accessWanted = idList(input.closedAccess);
  let masterIds: number[] = [];
  if (mastersWanted.length) {
    const found = await payload
      .find({
        collection: "users",
        overrideAccess: true,
        depth: 0,
        limit: 0,
        pagination: false,
        where: {
          and: [
            { id: { in: mastersWanted } },
            { role: { in: ["gm", "curator"] } },
          ],
        },
      })
      .catch(() => null);
    masterIds = (found?.docs ?? []).map((row: any) => Number(row.id));
  }
  let curatorIds: number[] = [];
  if (curatorsWanted.length) {
    const found = await payload
      .find({
        collection: "users",
        overrideAccess: true,
        depth: 0,
        limit: 0,
        pagination: false,
        where: {
          and: [
            { id: { in: curatorsWanted } },
            { role: { equals: "curator" } },
          ],
        },
      })
      .catch(() => null);
    curatorIds = (found?.docs ?? []).map((row: any) => Number(row.id));
  }
  const coverId = Number(input?.cover) > 0 ? Number(input.cover) : 0;

  try {
    const doc = await payload.create({
      collection: "worlds",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      data: {
        name,
        slug,
        genre: String(input?.genre ?? "")
          .trim()
          .slice(0, 80),
        system:
          String(input?.system ?? "")
            .trim()
            .slice(0, 80) || "Любая",
        worldStatus: input?.worldStatus === "active" ? "active" : "development",
        summary: String(input?.summary ?? "")
          .trim()
          .slice(0, 1200),
        featured: Boolean(input?.featured),
        description: description.value as any,
        ...(coverId ? { cover: coverId } : {}),
        masters: masterIds,
        curators: curatorIds,
        closedAccess: accessWanted,
        ...(gmNotes.value ? { gmNotes: gmNotes.value as any } : {}),
        ...(curatorNotes.value
          ? { curatorNotes: curatorNotes.value as any }
          : {}),
        ...(ownerNotes.value ? { ownerNotes: ownerNotes.value as any } : {}),
        _status: "published",
      },
    });
    revalidatePath("/workspace/worlds");
    revalidatePath("/workspace");
    return { id: Number(doc.id) };
  } catch (error: any) {
    const message = String(error?.message ?? "");
    return {
      error: /slug/i.test(message)
        ? "Такой адрес уже занят — укажите другой."
        : "Не удалось создать мир — проверьте поля и попробуйте ещё раз.",
    };
  }
}
