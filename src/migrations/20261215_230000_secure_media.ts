import {
  type MigrateDownArgs,
  type MigrateUpArgs,
  sql,
} from "@payloadcms/db-postgres";

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  CREATE TYPE "public"."enum_media_visibility" AS ENUM('public', 'closed', 'gm', 'secret', 'owner');
  ALTER TABLE "media" ADD COLUMN "world_id" integer;
  ALTER TABLE "media" ADD COLUMN "visibility" "public"."enum_media_visibility" DEFAULT 'gm' NOT NULL;
  ALTER TABLE "media" ADD COLUMN "uploaded_by_id" integer;
  -- Ранее все файлы были открыты: сохраняем прежнее поведение для уже загруженных.
  UPDATE "media" SET "visibility" = 'public';
  CREATE INDEX IF NOT EXISTS "media_visibility_idx" ON "media" USING btree ("visibility");
  CREATE INDEX IF NOT EXISTS "media_world_idx" ON "media" USING btree ("world_id");
  CREATE INDEX IF NOT EXISTS "media_uploaded_by_idx" ON "media" USING btree ("uploaded_by_id");
  ALTER TABLE "media" ADD CONSTRAINT "media_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "media" ADD CONSTRAINT "media_uploaded_by_id_users_id_fk" FOREIGN KEY ("uploaded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
`);
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "media" DROP CONSTRAINT IF EXISTS "media_uploaded_by_id_users_id_fk";
  ALTER TABLE "media" DROP CONSTRAINT IF EXISTS "media_world_id_worlds_id_fk";
  DROP INDEX IF EXISTS "media_uploaded_by_idx";
  DROP INDEX IF EXISTS "media_world_idx";
  DROP INDEX IF EXISTS "media_visibility_idx";
  ALTER TABLE "media" DROP COLUMN "uploaded_by_id";
  ALTER TABLE "media" DROP COLUMN "visibility";
  ALTER TABLE "media" DROP COLUMN "world_id";
  DROP TYPE IF EXISTS "public"."enum_media_visibility";
`);
}
