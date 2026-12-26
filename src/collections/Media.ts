import type { CollectionConfig } from "payload";
import {
  isStaff,
  isOwner,
  readMedia,
  canEditMedia,
  mediaField,
  adminField,
} from "../access";

// Supabase Storage не принимает не-ASCII символы в ключах.
// Переводим имя файла в латиницу до того, как оно уйдёт в бакет.
const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

function sanitizeFilename(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";

  let out = "";
  for (const ch of base.toLowerCase()) {
    if (TRANSLIT[ch] !== undefined) out += TRANSLIT[ch];
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else out += "-";
  }

  out = out.replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (!out) out = `file-${Date.now()}`;

  const cleanExt = ext.replace(/[^a-z0-9]/g, "");
  return cleanExt ? `${out}.${cleanExt}` : out;
}

export const Media: CollectionConfig = {
  slug: "media",
  labels: { singular: "Медиафайл", plural: "Медиатека" },
  upload: {
    staticDir: "media",
    // SVG исключён намеренно: он исполняет скрипты в контексте нашего домена.
    mimeTypes: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/avif",
      "image/gif",
      "application/pdf",
    ],
  },
  admin: {
    group: "Архив",
    useAsTitle: "filename",
    defaultColumns: [
      "filename",
      "visibility",
      "world",
      "filesize",
      "updatedAt",
    ],
  },
  access: {
    // Файл больше не публичен по умолчанию: сначала проверяются права.
    read: readMedia,
    create: isStaff,
    update: canEditMedia,
    delete: isOwner,
  },
  hooks: {
    beforeChange: [
      ({ req, data, operation }) => {
        if (operation === "create" && req.user) data.uploadedBy = req.user.id;
        return data;
      },
    ],
    beforeOperation: [
      ({ req }) => {
        if (req.file?.name) {
          req.file.name = sanitizeFilename(req.file.name);
        }
      },
    ],
  },
  fields: [
    { name: "alt", type: "text", label: "Подпись" },
    {
      name: "world",
      type: "relationship",
      relationTo: "worlds",
      label: "Мир",
      admin: { position: "sidebar", description: "Пусто — общий файл архива." },
      access: { update: mediaField },
    },
    {
      name: "visibility",
      type: "select",
      label: "Кому виден файл",
      required: true,
      defaultValue: "gm",
      index: true,
      options: [
        { label: "Открытый — всем посетителям", value: "public" },
        { label: "Закрытый — команде и допущенным игрокам", value: "closed" },
        { label: "Мастерская — только ведущим мира", value: "gm" },
        { label: "Секретный — Куратору мира", value: "secret" },
        { label: "Тайна — только Хранителю", value: "owner" },
      ],
      admin: {
        position: "sidebar",
        description:
          "Пока файл привязан к миру, его видно по этой шкале. Общий файл без мира видят лишь ведущие.",
      },
      access: { update: mediaField },
    },
    {
      // Связь с записью, из которой файл загружен. Нужна, чтобы картинка
      // наследовала судьбу материала, а не жила своей жизнью.
      name: "entity",
      type: "relationship",
      relationTo: "entities",
      label: "Запись",
      index: true,
      admin: { position: "sidebar", readOnly: true },
    },
    {
      name: "unpublished",
      type: "checkbox",
      label: "Материал ещё не в каноне",
      defaultValue: false,
      index: true,
      admin: {
        position: "sidebar",
        readOnly: true,
        description:
          "Пока включено, файл видят только автор, Куратор мира и Хранитель.",
      },
    },
    {
      name: "uploadedBy",
      type: "relationship",
      relationTo: "users",
      label: "Загрузил",
      admin: { position: "sidebar", readOnly: true },
      access: { read: adminField },
    },
  ],
};
