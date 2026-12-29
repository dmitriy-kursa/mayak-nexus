import {ru} from '@payloadcms/translations/languages/ru'
import path from 'path'
import { fileURLToPath } from 'url'

import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor, EXPERIMENTAL_TableFeature } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import { buildConfig } from 'payload'

import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Worlds } from './collections/Worlds'
import { Entities } from './collections/Entities'
import { Openings } from './collections/Openings'
import { Grants } from './collections/Grants'
import { Applications } from './collections/Applications'
import { Approvals } from './collections/Approvals'
import { Favorites } from './collections/Favorites'

import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const serverURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3001'

// S3 включается только если заданы все четыре переменные.
// Иначе локально файлы идут на диск.
const s3Ready = Boolean(
  process.env.S3_BUCKET &&
    process.env.S3_REGION &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY,
)

export default buildConfig({
  i18n: {
    supportedLanguages: { ru },
    fallbackLanguage: 'ru',
    translations: {
      ru: {
        general: {
          createNewLabel: 'Создать — {{label}}',
          creatingNewLabel: 'Создание записи — {{label}}',
        },
      },
    },
  },
  serverURL,

  admin: {
    user: Users.slug,
    components: {
      afterNavLinks: ['/components/AdminExitLink'],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: ' — Маяк Междумирья',
    },
  },

  collections: [Users, Media, Worlds, Entities, Openings, Grants, Applications, Approvals, Favorites],

  // Таблицы в редакторе (админка и кабинет хранят один и тот же формат Lexical TableNode).
  editor: lexicalEditor({
    features: ({ defaultFeatures }) => [
      ...defaultFeatures,
      EXPERIMENTAL_TableFeature(),
    ],
  }),

  secret: process.env.PAYLOAD_SECRET || '',

  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },

  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URI || '',
    },
    prodMigrations: migrations,
    push: false,
  }),

  plugins: [
    ...(s3Ready
      ? [
          s3Storage({
            collections: { media: true },
            // Бакет остаётся приватным: файлы отдаёт только наш маршрут /m/…
            acl: 'private',
            bucket: process.env.S3_BUCKET as string,
            config: {
              endpoint: process.env.S3_ENDPOINT,
              region: process.env.S3_REGION as string,
              // Для R2, MinIO и Supabase — true. Для чистого AWS S3 — убрать строку.
              forcePathStyle: Boolean(process.env.S3_ENDPOINT),
              credentials: {
                accessKeyId: process.env.S3_ACCESS_KEY_ID as string,
                secretAccessKey: process.env.S3_SECRET_ACCESS_KEY as string,
              },
            },
          }),
        ]
      : []),
  ],

  cors: [serverURL],
  csrf: [serverURL],
})
