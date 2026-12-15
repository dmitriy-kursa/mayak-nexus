export const entityTypes = [
  { value: "character", label: "Персонажи", singular: "Персонаж", glyph: "◈" },
  { value: "location", label: "Локации", singular: "Локация", glyph: "❖" },
  { value: "event", label: "События", singular: "Событие", glyph: "✧" },
  { value: "artifact", label: "Артефакты", singular: "Артефакт", glyph: "◆" },
  { value: "faction", label: "Фракции", singular: "Фракция", glyph: "⬡" },
] as const;

export type EntityType = (typeof entityTypes)[number]["value"];

const typeIndex = new Map<string, (typeof entityTypes)[number]>(
  entityTypes.map((type) => [type.value, type]),
);

export const entityType = (value: string | null | undefined) =>
  typeIndex.get(value ?? "");

export const stageLabels = {
  draft: "Заявка",
  approved: "Одобрено",
  canon: "Канон",
} as const;

export const visibilityLabels = {
  public: "Открытая",
  closed: "Закрытая",
  gm: "Мастерская",
  secret: "Секретная",
  owner: "Тайна",
} as const;
