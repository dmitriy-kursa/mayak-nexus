import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * REV-01 · v0.6.6 — изменения канона и сравнение версий.
 *
 * Поля предложения к канону в `entities`: цель (`proposal_for_id`), штамп версии основания
 * (`proposal_base`) и снимок полей основания (`proposal_base_values`). Те же поля — в таблице
 * версий `_entities_v` с префиксом `version_`: черновик предложения тоже сохраняется как версия.
 * Индексы и внешний ключ повторяют то, что Payload строит для связи `image`, чтобы
 * `payload migrate:create` потом не находил расхождений.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    ALTER TABLE "entities" ADD COLUMN IF NOT EXISTS "proposal_for_id" integer;
    ALTER TABLE "entities" ADD COLUMN IF NOT EXISTS "proposal_base" varchar;
    ALTER TABLE "entities" ADD COLUMN IF NOT EXISTS "proposal_base_values" jsonb;
    ALTER TABLE "_entities_v" ADD COLUMN IF NOT EXISTS "version_proposal_for_id" integer;
    ALTER TABLE "_entities_v" ADD COLUMN IF NOT EXISTS "version_proposal_base" varchar;
    ALTER TABLE "_entities_v" ADD COLUMN IF NOT EXISTS "version_proposal_base_values" jsonb;
  `)

  await db.execute(sql`
    DO $$ BEGIN
      ALTER TABLE "entities" ADD CONSTRAINT "entities_proposal_for_id_entities_id_fk"
        FOREIGN KEY ("proposal_for_id") REFERENCES "public"."entities"("id")
        ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    DO $$ BEGIN
      ALTER TABLE "_entities_v" ADD CONSTRAINT "_entities_v_version_proposal_for_id_entities_id_fk"
        FOREIGN KEY ("version_proposal_for_id") REFERENCES "public"."entities"("id")
        ON DELETE set null ON UPDATE no action;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;

    CREATE INDEX IF NOT EXISTS "entities_proposal_for_idx" ON "entities" USING btree ("proposal_for_id");
    CREATE INDEX IF NOT EXISTS "_entities_v_version_version_proposal_for_idx" ON "_entities_v" USING btree ("version_proposal_for_id");
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
    DROP INDEX IF EXISTS "entities_proposal_for_idx";
    DROP INDEX IF EXISTS "_entities_v_version_version_proposal_for_idx";
    ALTER TABLE "entities" DROP CONSTRAINT IF EXISTS "entities_proposal_for_id_entities_id_fk";
    ALTER TABLE "_entities_v" DROP CONSTRAINT IF EXISTS "_entities_v_version_proposal_for_id_entities_id_fk";
    ALTER TABLE "entities" DROP COLUMN IF EXISTS "proposal_for_id";
    ALTER TABLE "entities" DROP COLUMN IF EXISTS "proposal_base";
    ALTER TABLE "entities" DROP COLUMN IF EXISTS "proposal_base_values";
    ALTER TABLE "_entities_v" DROP COLUMN IF EXISTS "version_proposal_for_id";
    ALTER TABLE "_entities_v" DROP COLUMN IF EXISTS "version_proposal_base";
    ALTER TABLE "_entities_v" DROP COLUMN IF EXISTS "version_proposal_base_values";
  `)
}
