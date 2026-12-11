import type { CollectionConfig } from 'payload'
import { isStaff, isOwner } from '../access'

export const Media: CollectionConfig = {
  slug: 'media',
upload: {
  staticDir: 'media',
  mimeTypes: ['image/*', 'application/pdf'],
},
  access: {
    read: () => true,
    create: isStaff,
    update: isStaff,
    delete: isOwner,
  },
  fields: [
    { name: 'alt', type: 'text', label: 'Подпись' },
  ],
}
