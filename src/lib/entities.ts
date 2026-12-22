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

/**
 * Поля записи, которые нужны карточке заявки (очередь, согласования, пакеты).
 * Один набор на все экраны — чтобы карточка везде показывала одно и то же.
 */
export const cardSelect = {
  name: true,
  slug: true,
  type: true,
  stage: true,
  needsChanges: true,
  visibility: true,
  code: true,
  summary: true,
  image: true,
  body: true,
  gameDate: true,
  affectsWorlds: true,
  scope: true,
  affectedWorlds: true,
  reviewLog: true,
  tags: true,
  related: true,
  world: true,
  author: true,
  updatedAt: true,
  createdAt: true,
  // REV-01 (v0.6.6): предложение к канону — цель и версия основания.
  proposalFor: true,
  proposalBase: true,
  proposalBaseValues: true,
} as const;
