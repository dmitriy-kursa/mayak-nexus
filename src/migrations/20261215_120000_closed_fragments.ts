import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
    ALTER TABLE "worlds" ADD COLUMN "closed_fragments" varchar;
    ALTER TABLE "_worlds_v" ADD COLUMN "version_closed_fragments" varchar;
  `)
}

export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`
    ALTER TABLE "_worlds_v" DROP COLUMN "version_closed_fragments";
    ALTER TABLE "worlds" DROP COLUMN "closed_fragments";
  `)
}
