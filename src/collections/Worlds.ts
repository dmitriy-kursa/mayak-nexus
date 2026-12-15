import type { CollectionConfig } from 'payload'
import {
  isCurator,
  isOwner,
  canEditWorld,
  gmField,
  curatorSelfField,
  ownerField,
} from '../access'

export const Worlds: CollectionConfig = {
  slug: 'worlds',
  labels: {singular:'Мир',plural:'Миры'},
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'slug', 'worldStatus', '_status'],
  },
  versions: { drafts: true },
  access: {
    // Опубликованный мир читают все, черновик — только куратор и выше.
    read: ({ req: { user } }) => {
      if (user && ['curator', 'admin', 'lorekeeper'].includes((user as any).role)) return true
      return { _status: { equals: 'published' } }
    },
    create: isCurator,
    update: canEditWorld,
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
      index: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'genre',
      type: 'text',
      label: 'Жанр',
      admin: { position: 'sidebar', description: 'Тёмное фэнтези, киберпанк…' },
    },
    {
      name: 'system',
      type: 'text',
      label: 'Система',
      defaultValue: 'Любая',
      admin: { position: 'sidebar' },
    },
    {
      name: 'worldStatus',
      type: 'select',
      label: 'Статус мира',
      defaultValue: 'development',
      required: true,
      options: [
        { label: 'Активен', value: 'active' },
        { label: 'В разработке', value: 'development' },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'curators',
      type: 'relationship',
      relationTo: 'users',
      hasMany: true,
      label: 'Кураторы',
      index: true,
      admin: { position: 'sidebar', description: 'Кто ведёт этот мир.' },
    },
    {
      name: 'closedAccess',
      type: 'relationship',
      relationTo: 'users',
      hasMany: true,
      label: 'Допуск к закрытому слою',
      index: true,
      admin: {
        position: 'sidebar',
        description:
          'Посвящённые, которым виден закрытый слой именно этого мира. Другие миры это не открывает.',
      },
    },
    {
      name: 'featured',
      type: 'checkbox',
      label: 'На главной',
      defaultValue: false,
      admin: { position: 'sidebar' },
    },

    { name: 'summary', type: 'textarea', label: 'Краткое описание (для списков)' },
    { name: 'description', type: 'richText', label: 'Описание мира' },
    { name: 'cover', type: 'upload', relationTo: 'media', label: 'Обложка' },

    {
      name: 'gmNotes',
      type: 'richText',
      label: 'Мастерская',
      access: { read: gmField, update: gmField },
      admin: { description: 'Видно всем мастерам и выше, независимо от мира.' },
    },
    {
      name: 'curatorNotes',
      type: 'richText',
      label: 'Секретная',
      access: { read: curatorSelfField, update: curatorSelfField },
      admin: { description: 'Видно куратору этого мира, админам и Хранителю.' },
    },
    {
      name: 'ownerNotes',
      type: 'richText',
      label: 'Тайна',
      access: { read: ownerField, update: ownerField },
      admin: { description: 'Видно только Хранителю.' },
    },
  ],
}