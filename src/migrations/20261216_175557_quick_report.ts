import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "entities" ADD COLUMN "game_date" timestamp(3) with time zone;
  ALTER TABLE "entities" ADD COLUMN "affects_worlds" boolean DEFAULT false;
  ALTER TABLE "_entities_v" ADD COLUMN "version_game_date" timestamp(3) with time zone;
  ALTER TABLE "_entities_v" ADD COLUMN "version_affects_worlds" boolean DEFAULT false;
  CREATE INDEX "entities_game_date_idx" ON "entities" USING btree ("game_date");
  CREATE INDEX "_entities_v_version_version_game_date_idx" ON "_entities_v" USING btree ("version_game_date");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "entities_game_date_idx";
  DROP INDEX "_entities_v_version_version_game_date_idx";
  ALTER TABLE "entities" DROP COLUMN "game_date";
  ALTER TABLE "entities" DROP COLUMN "affects_worlds";
  ALTER TABLE "_entities_v" DROP COLUMN "version_game_date";
  ALTER TABLE "_entities_v" DROP COLUMN "version_affects_worlds";`)
}
