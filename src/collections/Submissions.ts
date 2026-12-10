import type { CollectionConfig } from 'payload'
import { isStaff, isOwner, isLoggedIn } from '../access'

/**
 * Заявки мастеров на добавление собственного лора.
 * Мастер создаёт заявку -> хранитель лора одобряет -> материал
 * переносится в Entities и становится каноном.
 */
export const Submissions: CollectionConfig = {
  slug: 'submissions',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'author', 'status', 'createdAt'],
  },
  access: {
    create: isLoggedIn,
    // Автор видит свои заявки, персонал — все.
    read: ({ req: { user } }) => {
      if (!user) return false
      if (user.role === 'gm' || user.role === 'lorekeeper' || user.role === 'admin') return true
      return { author: { equals: user.id } }
    },
    update: isStaff,
    delete: isOwner,
  },
  fields: [
    { name: 'title', type: 'text', label: 'Заголовок заявки', required: true },
    {
      name: 'author',
      type: 'relationship',
      relationTo: 'users',
      label: 'Автор',
      admin: { position: 'sidebar', readOnly: true },
      hooks: {
        beforeChange: [
          ({ req, value }) => (req.user ? req.user.id : value),
        ],
      },
    },
    {
      name: 'world',
      type: 'relationship',
      relationTo: 'worlds',
      label: 'Мир',
      admin: { position: 'sidebar' },
    },
    {
      name: 'status',
      type: 'select',
      label: 'Статус',
      defaultValue: 'pending',
      required: true,
      options: [
        { label: 'На рассмотрении', value: 'pending' },
        { label: 'Одобрено', value: 'approved' },
        { label: 'Отклонено', value: 'rejected' },
      ],
      admin: { position: 'sidebar' },
    },
    { name: 'body', type: 'richText', label: 'Предлагаемый материал' },
    { name: 'reviewNotes', type: 'textarea', label: 'Комментарий хранителя' },
  ],
}
