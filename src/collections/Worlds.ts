import type { CollectionConfig } from 'payload'
import { isStaff, isOwner, readPublishedOrLoggedIn, staffField, ownerField } from '../access'

export const Worlds: CollectionConfig = {
  slug: 'worlds',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'visibility', '_status'],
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
    { name: 'name', type: 'text', label: 'Название мира', required: true },
    {
      name: 'slug',
      type: 'text',
      label: 'Адрес (латиницей)',
      required: true,
      unique: true,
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
    { name: 'summary', type: 'textarea', label: 'Краткое описание (для списков)' },
    { name: 'description', type: 'richText', label: 'Описание мира' },
    { name: 'cover', type: 'upload', relationTo: 'media', label: 'Обложка' },

    {
      name: 'secretGm',
      type: 'richText',
      label: 'Скрытое для мастеров',
      access: { read: staffField, update: staffField },
      admin: { description: 'Видно только мастерам и выше.' },
    },
    {
      name: 'secretOwner',
      type: 'richText',
      label: 'Скрытое для владельца',
      access: { read: ownerField, update: ownerField },
      admin: { description: 'Видно только хранителю лора.' },
    },
  ],
}
