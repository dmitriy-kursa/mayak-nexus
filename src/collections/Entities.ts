import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'
import {
  atLeast,
  isStaff,
  isOwner,
  readStaged,
  canEditStaged,
  curatedWorldIds,
  worldIdOf,
  gmField,
  curatorField,
  ownerField,
} from '../access'
import { slugify } from '../lib/slug'

export const Entities: CollectionConfig = {
  slug: 'entities',
  labels: { singular: 'Сущность', plural: 'Сущности' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'type', 'world', 'stage', 'visibility'],
    description: 'Персонажи, локации, события, артефакты, фракции',
  },
  versions: { drafts: true },
  access: {
    read: readStaged,
    create: isStaff,
    update: canEditStaged,
    delete: isOwner,
  },
  hooks: {
    beforeChange: [
      async ({ req, data, originalDoc, operation }) => {
        const user = req.user as any

        if (operation === 'create') {
          data.author = user?.id
          // Админ и Хранитель пишут сразу в канон, остальные — заявку.
          data.stage = atLeast(user, 'admin') ? 'canon' : 'draft'
          if (!data.slug && data.name) data.slug = slugify(data.name)
          return data
        }

        const from = (originalDoc as any)?.stage as string | undefined
        const to = (data.stage ?? from) as string | undefined
        if (!to || to === from) return data

        const worldId = worldIdOf({ world: data.world ?? (originalDoc as any)?.world })

        if (to === 'approved') {
          if (atLeast(user, 'admin')) return data
          if (!atLeast(user, 'curator')) {
            throw new APIError('Одобрить заявку может только куратор мира.', 403)
          }
          const mine = await curatedWorldIds(req, user.id)
          if (!mine.some((x) => String(x) === String(worldId))) {
            throw new APIError('Этот мир вам не поручён.', 403)
          }
          return data
        }

        if (to === 'canon') {
          if (!atLeast(user, 'admin')) {
            throw new APIError('В канон переводит администратор или Хранитель.', 403)
          }
          return data
        }

        if (to === 'draft') {
          if (atLeast(user, 'admin')) return data
          if (atLeast(user, 'curator')) {
            const mine = await curatedWorldIds(req, user.id)
            if (mine.some((x) => String(x) === String(worldId))) return data
          }
          const author = (originalDoc as any)?.author
          const authorId = typeof author === 'object' ? author?.id : author
          if (String(authorId) === String(user?.id)) return data
          throw new APIError('Недостаточно прав, чтобы вернуть запись в черновик.', 403)
        }

        throw new APIError('Неизвестная стадия.', 400)
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', label: 'Название', required: true },
    {
      name: 'slug',
      type: 'text',
      label: 'Адрес (латиницей)',
      unique: true,
      index: true,
      admin: { position: 'sidebar', description: 'Пусто — сгенерируется из названия.' },
    },
    {
      name: 'world',
      type: 'relationship',
      relationTo: 'worlds',
      label: 'Мир',
      required: true,
      index: true,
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
      name: 'stage',
      type: 'select',
      label: 'Стадия',
      required: true,
      defaultValue: 'draft',
      index: true,
      options: [
        { label: 'Заявка', value: 'draft' },
        { label: 'Одобрено', value: 'approved' },
        { label: 'Канон', value: 'canon' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Заявка → Одобрено (куратор мира) → Канон (админ).',
      },
    },
    {
      name: 'visibility',
      type: 'select',
      label: 'Доступ',
      required: true,
      defaultValue: 'public',
      index: true,
      options: [
        { label: 'Открытая', value: 'public' },
        { label: 'Закрытая', value: 'closed' },
        { label: 'Мастерская', value: 'gm' },
        { label: 'Секретная', value: 'secret' },
        { label: 'Тайна', value: 'owner' },
      ],
      admin: {
        position: 'sidebar',
        description: 'Закрытая — по допуску мира; секретная — куратору этого мира.',
      },
    },
    {
      name: 'author',
      type: 'relationship',
      relationTo: 'users',
      label: 'Автор',
      admin: { position: 'sidebar', readOnly: true },
    },
    {
      name: 'code',
      type: 'text',
      label: 'Код записи',
      admin: { position: 'sidebar', description: 'Например SP-014.' },
    },

    { name: 'summary', type: 'textarea', label: 'Краткое описание' },
    { name: 'body', type: 'richText', label: 'Основной текст' },
    { name: 'image', type: 'upload', relationTo: 'media', label: 'Изображение' },
    {
      name: 'tags',
      type: 'array',
      label: 'Метки',
      labels: { singular: 'метку', plural: 'метки' },
      fields: [{ name: 'tag', label:'Метка', type: 'text', required: true }],
    },
    {
      name: 'related',
      type: 'array',
      label: 'Связанные записи',
      labels: { singular: 'связанную запись', plural: 'связанные записи' },
      fields: [
        {
          name: 'entity', label:'Сущность',
          type: 'relationship',
          relationTo: 'entities',
          required: true,
        },
        {
          name: 'label',
          type: 'text',
          label: 'Подпись связи',
          admin: { description: 'Место службы, брат, соперник…' },
        },
      ],
    },

    {
      name: 'gmNotes',
      type: 'richText',
      label: 'Мастерская',
      access: { read: gmField, update: gmField },
    },
    {
      name: 'curatorNotes',
      type: 'richText',
      label: 'Секретная',
      access: { read: curatorField, update: curatorField },
    },
    {
      name: 'ownerNotes',
      type: 'richText',
      label: 'Тайна',
      access: { read: ownerField, update: ownerField },
    },
  ],
}