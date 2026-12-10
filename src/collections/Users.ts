import type { CollectionConfig } from 'payload'
import { isAdmin, isAdminPanel, ownerField } from '../access'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: true,
  admin: {
    useAsTitle: 'email',
    defaultColumns: ['email', 'displayName', 'role'],
  },
  access: {
    // Регистрация открыта: игрок заводит аккаунт сам.
    create: () => true,
    read: ({ req: { user } }) => {
      if (!user) return false
      if (user.role === 'admin' || user.role === 'lorekeeper') return true
      return { id: { equals: user.id } }
    },
    update: ({ req: { user }, id }) => {
      if (!user) return false
      if (user.role === 'admin' || user.role === 'lorekeeper') return true
      return user.id === id
    },
    delete: isAdmin,
    // Кто вообще может войти в админку — только владелец.
    admin: isAdminPanel,
  },
  fields: [
    {
      name: 'displayName',
      type: 'text',
      label: 'Отображаемое имя',
      required: true,
    },
    {
      name: 'role',
      type: 'select',
      label: 'Роль',
      required: true,
      defaultValue: 'player',
      options: [
        { label: 'Игрок', value: 'player' },
        { label: 'Мастер', value: 'gm' },
        { label: 'Хранитель лора (владелец)', value: 'lorekeeper' },
        { label: 'Администратор', value: 'admin' },
      ],
      access: {
        // Назначать роль может только владелец проекта.
        // ownerField — доступ на уровне поля, возвращает строго boolean.
        update: ownerField,
        create: ownerField,
      },
    },
    {
      name: 'vkId',
      type: 'text',
      label: 'VK ID',
      index: true,
      admin: { position: 'sidebar', readOnly: true },
    },
    {
      name: 'telegramId',
      type: 'text',
      label: 'Telegram ID',
      index: true,
      admin: { position: 'sidebar', readOnly: true },
    },
  ],
}