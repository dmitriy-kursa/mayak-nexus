import type { CollectionConfig } from 'payload'
import { isStaff, isOwner, readPublishedOrLoggedIn, staffField, ownerField } from '../access'

export const Entities: CollectionConfig = {
  slug: 'entities',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'type', 'world', 'visibility', '_status'],
    description: 'Персонажи, локации, события, артефакты, фракции',
  },
  versions: {
    drafts: true,
  },
  access: {
    read: readPublishedOrLoggedIn,
    create: isStaff,
    update: isStaff,
    delete: isOwner,
  },
  fields: [
    { name: 'name', type: 'text', label: 'Название', required: true },
    {
      name: 'slug',
      type: 'text',
      label: 'Адрес (латиницей)',
      unique: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'type',
      type: 'select',
      label: 'Тип',
      required: true,
      options: [
        { label: 'Персонаж', value: 'character' },
        { label: 'Локация', value: 'location' },
        { label: 'Событие', value: 'event' },
        { label: 'Артефакт', value: 'artifact' },
        { label: 'Фракция', value: 'faction' },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'world',
      type: 'relationship',
      relationTo: 'worlds',
      label: 'Мир',
      required: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'visibility',
      type: 'select',
      label: 'Видимость',
      required: true,
      defaultValue: 'public',
      options: [
        { label: 'Публичный', value: 'public' },
        { label: 'Только для мастеров', value: 'gm' },
      ],
      admin: { position: 'sidebar' },
    },

    // ---------------- Открытый слой ----------------
    { name: 'summary', type: 'textarea', label: 'Краткое описание' },
    { name: 'body', type: 'richText', label: 'Основной текст' },
    { name: 'image', type: 'upload', relationTo: 'media', label: 'Изображение' },
    {
      name: 'tags',
      type: 'array',
      label: 'Метки',
      fields: [{ name: 'tag', type: 'text', required: true }],
    },
    {
      name: 'related',
      type: 'relationship',
      relationTo: 'entities',
      hasMany: true,
      label: 'Связанные сущности',
    },

    // ---------------- Слой мастера ----------------
    {
      name: 'secretGm',
      type: 'richText',
      label: 'Скрытое для мастеров',
      access: { read: staffField, update: staffField },
    },

    // ---------------- Слой владельца ----------------
    {
      name: 'secretOwner',
      type: 'richText',
      label: 'Скрытое для владельца',
      access: { read: ownerField, update: ownerField },
    },
  ],
}
