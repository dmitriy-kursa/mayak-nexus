import {
  type MigrateUpArgs,
  type MigrateDownArgs,
  sql,
} from "@payloadcms/db-postgres";
export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
  ALTER TABLE "entities" ADD COLUMN "needs_changes" boolean DEFAULT false;
  ALTER TABLE "entities" ADD COLUMN "review_log" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_needs_changes" boolean DEFAULT false;
  ALTER TABLE "_entities_v" ADD COLUMN "version_review_log" jsonb;
`);
}
export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`
  ALTER TABLE "entities" DROP COLUMN "needs_changes";
  ALTER TABLE "entities" DROP COLUMN "review_log";
  ALTER TABLE "_entities_v" DROP COLUMN "version_needs_changes";
  ALTER TABLE "_entities_v" DROP COLUMN "version_review_log";
`);
}
