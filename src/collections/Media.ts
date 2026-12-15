import type { CollectionConfig } from 'payload'
import { isStaff, isOwner } from '../access'

// Supabase Storage не принимает не-ASCII символы в ключах.
// Переводим имя файла в латиницу до того, как оно уйдёт в бакет.
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}

function sanitizeFilename(name: string): string {
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''

  let out = ''
  for (const ch of base.toLowerCase()) {
    if (TRANSLIT[ch] !== undefined) out += TRANSLIT[ch]
    else if (/[a-z0-9]/.test(ch)) out += ch
    else out += '-'
  }

  out = out.replace(/-+/g, '-').replace(/^-|-$/g, '')
  if (!out) out = `file-${Date.now()}`

  const cleanExt = ext.replace(/[^a-z0-9]/g, '')
  return cleanExt ? `${out}.${cleanExt}` : out
}

export const Media: CollectionConfig = {
  slug: 'media',
  labels: {singular:'Медиафайл',plural:'Медиатека'},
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
  hooks: {
    beforeOperation: [
      ({ req }) => {
        if (req.file?.name) {
          req.file.name = sanitizeFilename(req.file.name)
        }
      },
    ],
  },
  fields: [{ name: 'alt', type: 'text', label: 'Подпись' }],
}