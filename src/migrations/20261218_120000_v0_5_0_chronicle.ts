import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "entities" ADD COLUMN "in_chronicle" boolean DEFAULT false;
  ALTER TABLE "entities" ADD COLUMN "era" varchar;
  ALTER TABLE "entities" ADD COLUMN "in_world_date" varchar;
  ALTER TABLE "entities" ADD COLUMN "in_world_order" numeric;
  ALTER TABLE "_entities_v" ADD COLUMN "version_in_chronicle" boolean DEFAULT false;
  ALTER TABLE "_entities_v" ADD COLUMN "version_era" varchar;
  ALTER TABLE "_entities_v" ADD COLUMN "version_in_world_date" varchar;
  ALTER TABLE "_entities_v" ADD COLUMN "version_in_world_order" numeric;
  CREATE INDEX "entities_in_chronicle_idx" ON "entities" USING btree ("in_chronicle");
  CREATE INDEX "entities_in_world_order_idx" ON "entities" USING btree ("in_world_order");
  CREATE INDEX "_entities_v_version_version_in_chronicle_idx" ON "_entities_v" USING btree ("version_in_chronicle");
  CREATE INDEX "_entities_v_version_version_in_world_order_idx" ON "_entities_v" USING btree ("version_in_world_order");`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "entities_in_chronicle_idx";
  DROP INDEX "entities_in_world_order_idx";
  DROP INDEX "_entities_v_version_version_in_chronicle_idx";
  DROP INDEX "_entities_v_version_version_in_world_order_idx";
  ALTER TABLE "entities" DROP COLUMN "in_chronicle";
  ALTER TABLE "entities" DROP COLUMN "era";
  ALTER TABLE "entities" DROP COLUMN "in_world_date";
  ALTER TABLE "entities" DROP COLUMN "in_world_order";
  ALTER TABLE "_entities_v" DROP COLUMN "version_in_chronicle";
  ALTER TABLE "_entities_v" DROP COLUMN "version_era";
  ALTER TABLE "_entities_v" DROP COLUMN "version_in_world_date";
  ALTER TABLE "_entities_v" DROP COLUMN "version_in_world_order";`)
}
