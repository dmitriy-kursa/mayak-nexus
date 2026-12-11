import type { CollectionConfig } from 'payload'
import { atLeast, isOwner, isAdminPanel } from '../access'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  admin: {
    useAsTitle: 'displayName',
    defaultColumns: ['displayName', 'email', 'role'],
  },
  access: {
    // Регистрация открыта: роль при этом всегда initiate.
    create: () => true,
    // Имена авторов и кураторов видны на сайте, поэтому чтение открыто.
    // Опасные поля закрыты на уровне полей.
    read: () => true,
    update: ({ req: { user }, id }) => {
      if (!user) return false
      if (atLeast(user, 'admin')) return true
      return String(user.id) === String(id)
    },
    delete: isOwner,
    admin: isAdminPanel,
  },
  hooks: {
    beforeValidate: [
      ({ data, req, operation }) => {
        // Роль при самостоятельной регистрации не задаётся.
        if (operation === 'create' && !atLeast(req.user, 'gm')) {
          if (data) data.role = 'initiate'
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'displayName',
      type: 'text',
      label: 'Имя в архиве',
      required: true,
    },
    {
      name: 'email',
      type: 'email',
      access: {
        read: ({ req: { user }, doc }) => {
          if (!user) return false
          if (atLeast(user, 'admin')) return true
          const ownerId = typeof doc === 'object' ? (doc as any)?.id : doc
          return String(user.id) === String(ownerId)
        },
      },
    },
    {
      name: 'role',
      type: 'select',
      label: 'Роль',
      required: true,
      defaultValue: 'initiate',
      index: true,
      options: [
        { label: 'Посвящённый', value: 'initiate' },
        { label: 'Мастер', value: 'gm' },
        { label: 'Куратор', value: 'curator' },
        { label: 'Администратор', value: 'admin' },
        { label: 'Хранитель', value: 'lorekeeper' },
      ],
      access: {
        // Хранитель — любую. Админ — максимум до Куратора.
        create: ({ req: { user }, data }) => {
          if (atLeast(user, 'lorekeeper')) return true
          if (atLeast(user, 'admin')) {
            return ['initiate', 'gm', 'curator'].includes((data as any)?.role)
          }
          return false
        },
        update: ({ req: { user }, data, doc }) => {
          if (atLeast(user, 'lorekeeper')) return true
          if (!atLeast(user, 'admin')) return false

          const next = (data as any)?.role
          const prev = (doc as any)?.role
          if (next === undefined || next === prev) return true

          return ['initiate', 'gm', 'curator'].includes(next)
        },
      },
      admin: { position: 'sidebar' },
    },
    {
      name: 'curatedWorlds',
      type: 'join',
      collection: 'worlds',
      on: 'curators',
      label: 'Курирует миры',
      admin: { position: 'sidebar' },
      access: { read: ({ req: { user } }) => atLeast(user, 'gm') },
    },
    {
      name: 'bio',
      type: 'textarea',
      label: 'О ведущем',
    },
    {
      name: 'vkId',
      type: 'text',
      label: 'VK ID',
      index: true,
      access: { read: ({ req: { user } }) => atLeast(user, 'gm') },
      admin: { position: 'sidebar' },
    },
    {
      name: 'telegramId',
      type: 'text',
      label: 'Telegram ID',
      index: true,
      access: { read: ({ req: { user } }) => atLeast(user, 'gm') },
      admin: { position: 'sidebar' },
    },
  ],
}