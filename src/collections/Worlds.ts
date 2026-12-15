import { storeClosed } from '../lib/storeClosed'
import type { CollectionConfig } from 'payload'
import { parseClosedFragments } from '../lib/closedFragments'
import {
  atLeast,
  grantedWorldIds,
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
  hooks: { beforeValidate: [storeClosed] },
  access: {
    // Опубликованный мир читают все, черновик — только куратор и выше.
    read: ({ req: { user } }) => {
      if (user && ['curator', 'admin', 'lorekeeper'].includes((user as any).role)) return true
      return { _status: { equals: 'published' } }
    },
    readVersions: ({ req }) => atLeast(req.user, 'admin'),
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
    {
      name: 'description', type: 'richText', label: 'Описание мира',
      admin: { description: 'Вводите [closed]скрытый текст[/closed] одним стилем в одном абзаце без ссылок. После сохранения здесь останется метка, а текст можно изменить ниже.' },
    },
    {
      name: 'closedFragments',
      type: 'textarea',
      label: 'Закрытые фрагменты',
      admin: { description: 'Запишите каждый фрагмент как [closed:archive]Текст фрагмента[/closed]. Используйте уникальные ключи из строчных латинских букв, цифр, дефиса и подчёркивания.' },
      validate: (value) => parseClosedFragments(value) !== null || 'У каждого закрытого фрагмента должен быть уникальный ключ, текст и закрывающий тег [/closed].',
      access: {
        read: async ({ req, doc }) => {
          if (atLeast(req.user, 'gm')) return true
          if (!req.user || doc?.id == null) return false
          const granted = await grantedWorldIds(req, req.user.id)
          return granted.some(id => String(id) === String(doc.id))
        },
      },
    },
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