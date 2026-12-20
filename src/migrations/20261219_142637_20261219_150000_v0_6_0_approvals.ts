import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_entities_scope" AS ENUM('world', 'crossworld', 'multiverse');
  CREATE TYPE "public"."enum__entities_v_version_scope" AS ENUM('world', 'crossworld', 'multiverse');
  CREATE TYPE "public"."enum_approvals_decision" AS ENUM('pending', 'agreed', 'returned');
  CREATE TABLE "entities_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"worlds_id" integer
  );
  
  CREATE TABLE "_entities_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"worlds_id" integer
  );
  
  CREATE TABLE "approvals" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"entity_id" integer NOT NULL,
  	"world_id" integer NOT NULL,
  	"home_world_id" integer,
  	"author_id" integer,
  	"decision" "enum_approvals_decision" DEFAULT 'pending' NOT NULL,
  	"note" varchar,
  	"decided_by_id" integer,
  	"decided_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "entities" ADD COLUMN "scope" "enum_entities_scope" DEFAULT 'world';
  ALTER TABLE "_entities_v" ADD COLUMN "version_scope" "enum__entities_v_version_scope" DEFAULT 'world';
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "approvals_id" integer;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_worlds_fk" FOREIGN KEY ("worlds_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_entities_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_worlds_fk" FOREIGN KEY ("worlds_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "approvals" ADD CONSTRAINT "approvals_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "approvals" ADD CONSTRAINT "approvals_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "approvals" ADD CONSTRAINT "approvals_home_world_id_worlds_id_fk" FOREIGN KEY ("home_world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "approvals" ADD CONSTRAINT "approvals_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "entities_rels_order_idx" ON "entities_rels" USING btree ("order");
  CREATE INDEX "entities_rels_parent_idx" ON "entities_rels" USING btree ("parent_id");
  CREATE INDEX "entities_rels_path_idx" ON "entities_rels" USING btree ("path");
  CREATE INDEX "entities_rels_worlds_id_idx" ON "entities_rels" USING btree ("worlds_id");
  CREATE INDEX "_entities_v_rels_order_idx" ON "_entities_v_rels" USING btree ("order");
  CREATE INDEX "_entities_v_rels_parent_idx" ON "_entities_v_rels" USING btree ("parent_id");
  CREATE INDEX "_entities_v_rels_path_idx" ON "_entities_v_rels" USING btree ("path");
  CREATE INDEX "_entities_v_rels_worlds_id_idx" ON "_entities_v_rels" USING btree ("worlds_id");
  CREATE INDEX "approvals_entity_idx" ON "approvals" USING btree ("entity_id");
  CREATE INDEX "approvals_world_idx" ON "approvals" USING btree ("world_id");
  CREATE INDEX "approvals_home_world_idx" ON "approvals" USING btree ("home_world_id");
  CREATE INDEX "approvals_author_idx" ON "approvals" USING btree ("author_id");
  CREATE INDEX "approvals_decision_idx" ON "approvals" USING btree ("decision");
  CREATE INDEX "approvals_decided_by_idx" ON "approvals" USING btree ("decided_by_id");
  CREATE INDEX "approvals_updated_at_idx" ON "approvals" USING btree ("updated_at");
  CREATE INDEX "approvals_created_at_idx" ON "approvals" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_approvals_fk" FOREIGN KEY ("approvals_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "entities_scope_idx" ON "entities" USING btree ("scope");
  CREATE INDEX "_entities_v_version_version_scope_idx" ON "_entities_v" USING btree ("version_scope");
  CREATE INDEX "payload_locked_documents_rels_approvals_id_idx" ON "payload_locked_documents_rels" USING btree ("approvals_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "entities_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_entities_v_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "approvals" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "entities_rels" CASCADE;
  DROP TABLE "_entities_v_rels" CASCADE;
  DROP TABLE "approvals" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_approvals_fk";
  
  DROP INDEX "entities_scope_idx";
  DROP INDEX "_entities_v_version_version_scope_idx";
  DROP INDEX "payload_locked_documents_rels_approvals_id_idx";
  ALTER TABLE "entities" DROP COLUMN "scope";
  ALTER TABLE "_entities_v" DROP COLUMN "version_scope";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "approvals_id";
  DROP TYPE "public"."enum_entities_scope";
  DROP TYPE "public"."enum__entities_v_version_scope";
  DROP TYPE "public"."enum_approvals_decision";`)
}
