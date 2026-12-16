import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "media" ADD COLUMN "entity_id" integer;
  ALTER TABLE "media" ADD COLUMN "unpublished" boolean DEFAULT false;
  ALTER TABLE "media" ADD CONSTRAINT "media_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "media_entity_idx" ON "media" USING btree ("entity_id");
  CREATE INDEX "media_unpublished_idx" ON "media" USING btree ("unpublished");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "media" DROP CONSTRAINT "media_entity_id_entities_id_fk";
  
  DROP INDEX "media_entity_idx";
  DROP INDEX "media_unpublished_idx";
  ALTER TABLE "media" DROP COLUMN "entity_id";
  ALTER TABLE "media" DROP COLUMN "unpublished";`)
}
