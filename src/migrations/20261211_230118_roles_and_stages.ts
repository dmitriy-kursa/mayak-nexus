import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_worlds_world_status" AS ENUM('active', 'development');
  CREATE TYPE "public"."enum__worlds_v_version_world_status" AS ENUM('active', 'development');
  CREATE TYPE "public"."enum_entities_stage" AS ENUM('draft', 'approved', 'canon');
  CREATE TYPE "public"."enum__entities_v_version_stage" AS ENUM('draft', 'approved', 'canon');
  ALTER TYPE "public"."enum_entities_visibility" ADD VALUE 'closed' BEFORE 'gm';
  ALTER TYPE "public"."enum_entities_visibility" ADD VALUE 'secret';
  ALTER TYPE "public"."enum_entities_visibility" ADD VALUE 'owner';
  ALTER TYPE "public"."enum__entities_v_version_visibility" ADD VALUE 'closed' BEFORE 'gm';
  ALTER TYPE "public"."enum__entities_v_version_visibility" ADD VALUE 'secret';
  ALTER TYPE "public"."enum__entities_v_version_visibility" ADD VALUE 'owner';
  CREATE TABLE "worlds_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "_worlds_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "entities_related" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"entity_id" integer,
  	"label" varchar
  );
  
  CREATE TABLE "_entities_v_version_related" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"entity_id" integer,
  	"label" varchar,
  	"_uuid" varchar
  );
  
  ALTER TABLE "entities_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_entities_v_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "submissions" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "entities_rels" CASCADE;
  DROP TABLE "_entities_v_rels" CASCADE;
  DROP TABLE "submissions" CASCADE;
    
  ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;
  ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'initiate'::text;
  DROP TYPE "public"."enum_users_role";
  CREATE TYPE "public"."enum_users_role" AS ENUM('initiate', 'gm', 'curator', 'admin', 'lorekeeper');
  ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'initiate'::"public"."enum_users_role";
  ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."enum_users_role" USING "role"::"public"."enum_users_role";
  DROP INDEX "payload_locked_documents_rels_submissions_id_idx";
  ALTER TABLE "users" ADD COLUMN "bio" varchar;
  ALTER TABLE "worlds" ADD COLUMN "genre" varchar;
  ALTER TABLE "worlds" ADD COLUMN "system" varchar DEFAULT 'Любая';
  ALTER TABLE "worlds" ADD COLUMN "world_status" "enum_worlds_world_status" DEFAULT 'development';
  ALTER TABLE "worlds" ADD COLUMN "featured" boolean DEFAULT false;
  ALTER TABLE "worlds" ADD COLUMN "gm_notes" jsonb;
  ALTER TABLE "worlds" ADD COLUMN "curator_notes" jsonb;
  ALTER TABLE "worlds" ADD COLUMN "owner_notes" jsonb;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_genre" varchar;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_system" varchar DEFAULT 'Любая';
  ALTER TABLE "_worlds_v" ADD COLUMN "version_world_status" "enum__worlds_v_version_world_status" DEFAULT 'development';
  ALTER TABLE "_worlds_v" ADD COLUMN "version_featured" boolean DEFAULT false;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_gm_notes" jsonb;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_curator_notes" jsonb;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_owner_notes" jsonb;
  ALTER TABLE "entities" ADD COLUMN "stage" "enum_entities_stage" DEFAULT 'draft';
  ALTER TABLE "entities" ADD COLUMN "author_id" integer;
  ALTER TABLE "entities" ADD COLUMN "code" varchar;
  ALTER TABLE "entities" ADD COLUMN "gm_notes" jsonb;
  ALTER TABLE "entities" ADD COLUMN "curator_notes" jsonb;
  ALTER TABLE "entities" ADD COLUMN "owner_notes" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_stage" "enum__entities_v_version_stage" DEFAULT 'draft';
  ALTER TABLE "_entities_v" ADD COLUMN "version_author_id" integer;
  ALTER TABLE "_entities_v" ADD COLUMN "version_code" varchar;
  ALTER TABLE "_entities_v" ADD COLUMN "version_gm_notes" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_curator_notes" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_owner_notes" jsonb;
  ALTER TABLE "worlds_rels" ADD CONSTRAINT "worlds_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "worlds_rels" ADD CONSTRAINT "worlds_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_worlds_v_rels" ADD CONSTRAINT "_worlds_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_worlds_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_worlds_v_rels" ADD CONSTRAINT "_worlds_v_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entities_related" ADD CONSTRAINT "entities_related_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entities_related" ADD CONSTRAINT "entities_related_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_version_related" ADD CONSTRAINT "_entities_v_version_related_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entities_v_version_related" ADD CONSTRAINT "_entities_v_version_related_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entities_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "worlds_rels_order_idx" ON "worlds_rels" USING btree ("order");
  CREATE INDEX "worlds_rels_parent_idx" ON "worlds_rels" USING btree ("parent_id");
  CREATE INDEX "worlds_rels_path_idx" ON "worlds_rels" USING btree ("path");
  CREATE INDEX "worlds_rels_users_id_idx" ON "worlds_rels" USING btree ("users_id");
  CREATE INDEX "_worlds_v_rels_order_idx" ON "_worlds_v_rels" USING btree ("order");
  CREATE INDEX "_worlds_v_rels_parent_idx" ON "_worlds_v_rels" USING btree ("parent_id");
  CREATE INDEX "_worlds_v_rels_path_idx" ON "_worlds_v_rels" USING btree ("path");
  CREATE INDEX "_worlds_v_rels_users_id_idx" ON "_worlds_v_rels" USING btree ("users_id");
  CREATE INDEX "entities_related_order_idx" ON "entities_related" USING btree ("_order");
  CREATE INDEX "entities_related_parent_id_idx" ON "entities_related" USING btree ("_parent_id");
  CREATE INDEX "entities_related_entity_idx" ON "entities_related" USING btree ("entity_id");
  CREATE INDEX "_entities_v_version_related_order_idx" ON "_entities_v_version_related" USING btree ("_order");
  CREATE INDEX "_entities_v_version_related_parent_id_idx" ON "_entities_v_version_related" USING btree ("_parent_id");
  CREATE INDEX "_entities_v_version_related_entity_idx" ON "_entities_v_version_related" USING btree ("entity_id");
  ALTER TABLE "entities" ADD CONSTRAINT "entities_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entities_v" ADD CONSTRAINT "_entities_v_version_author_id_users_id_fk" FOREIGN KEY ("version_author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "users_role_idx" ON "users" USING btree ("role");
  CREATE INDEX "entities_stage_idx" ON "entities" USING btree ("stage");
  CREATE INDEX "entities_visibility_idx" ON "entities" USING btree ("visibility");
  CREATE INDEX "entities_author_idx" ON "entities" USING btree ("author_id");
  CREATE INDEX "_entities_v_version_version_stage_idx" ON "_entities_v" USING btree ("version_stage");
  CREATE INDEX "_entities_v_version_version_visibility_idx" ON "_entities_v" USING btree ("version_visibility");
  CREATE INDEX "_entities_v_version_version_author_idx" ON "_entities_v" USING btree ("version_author_id");
  ALTER TABLE "worlds" DROP COLUMN "visibility";
  ALTER TABLE "worlds" DROP COLUMN "secret_gm";
  ALTER TABLE "worlds" DROP COLUMN "secret_owner";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_visibility";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_secret_gm";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_secret_owner";
  ALTER TABLE "entities" DROP COLUMN "secret_gm";
  ALTER TABLE "entities" DROP COLUMN "secret_owner";
  ALTER TABLE "_entities_v" DROP COLUMN "version_secret_gm";
  ALTER TABLE "_entities_v" DROP COLUMN "version_secret_owner";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "submissions_id";
  DROP TYPE "public"."enum_worlds_visibility";
  DROP TYPE "public"."enum__worlds_v_version_visibility";
  DROP TYPE "public"."enum_submissions_status";`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_worlds_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum__worlds_v_version_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum_submissions_status" AS ENUM('pending', 'approved', 'rejected');
  CREATE TABLE "entities_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"entities_id" integer
  );
  
  CREATE TABLE "_entities_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"entities_id" integer
  );
  
  CREATE TABLE "submissions" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar NOT NULL,
  	"author_id" integer,
  	"world_id" integer,
  	"status" "enum_submissions_status" DEFAULT 'pending' NOT NULL,
  	"body" jsonb,
  	"review_notes" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "worlds_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_worlds_v_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "entities_related" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_entities_v_version_related" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "worlds_rels" CASCADE;
  DROP TABLE "_worlds_v_rels" CASCADE;
  DROP TABLE "entities_related" CASCADE;
  DROP TABLE "_entities_v_version_related" CASCADE;
  ALTER TABLE "entities" DROP CONSTRAINT "entities_author_id_users_id_fk";
  
  ALTER TABLE "_entities_v" DROP CONSTRAINT "_entities_v_version_author_id_users_id_fk";
  
  ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;
  ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'player'::text;
  DROP TYPE "public"."enum_users_role";
  CREATE TYPE "public"."enum_users_role" AS ENUM('player', 'gm', 'lorekeeper', 'admin');
  ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'player'::"public"."enum_users_role";
  ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."enum_users_role" USING "role"::"public"."enum_users_role";
  ALTER TABLE "entities" ALTER COLUMN "visibility" SET DATA TYPE text;
  ALTER TABLE "entities" ALTER COLUMN "visibility" SET DEFAULT 'public'::text;
  DROP TYPE "public"."enum_entities_visibility";
  CREATE TYPE "public"."enum_entities_visibility" AS ENUM('public', 'gm');
  ALTER TABLE "entities" ALTER COLUMN "visibility" SET DEFAULT 'public'::"public"."enum_entities_visibility";
  ALTER TABLE "entities" ALTER COLUMN "visibility" SET DATA TYPE "public"."enum_entities_visibility" USING "visibility"::"public"."enum_entities_visibility";
  ALTER TABLE "_entities_v" ALTER COLUMN "version_visibility" SET DATA TYPE text;
  ALTER TABLE "_entities_v" ALTER COLUMN "version_visibility" SET DEFAULT 'public'::text;
  DROP TYPE "public"."enum__entities_v_version_visibility";
  CREATE TYPE "public"."enum__entities_v_version_visibility" AS ENUM('public', 'gm');
  ALTER TABLE "_entities_v" ALTER COLUMN "version_visibility" SET DEFAULT 'public'::"public"."enum__entities_v_version_visibility";
  ALTER TABLE "_entities_v" ALTER COLUMN "version_visibility" SET DATA TYPE "public"."enum__entities_v_version_visibility" USING "version_visibility"::"public"."enum__entities_v_version_visibility";
  DROP INDEX "users_role_idx";
  DROP INDEX "entities_stage_idx";
  DROP INDEX "entities_visibility_idx";
  DROP INDEX "entities_author_idx";
  DROP INDEX "_entities_v_version_version_stage_idx";
  DROP INDEX "_entities_v_version_version_visibility_idx";
  DROP INDEX "_entities_v_version_version_author_idx";
  ALTER TABLE "worlds" ADD COLUMN "visibility" "enum_worlds_visibility" DEFAULT 'public';
  ALTER TABLE "worlds" ADD COLUMN "secret_gm" jsonb;
  ALTER TABLE "worlds" ADD COLUMN "secret_owner" jsonb;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_visibility" "enum__worlds_v_version_visibility" DEFAULT 'public';
  ALTER TABLE "_worlds_v" ADD COLUMN "version_secret_gm" jsonb;
  ALTER TABLE "_worlds_v" ADD COLUMN "version_secret_owner" jsonb;
  ALTER TABLE "entities" ADD COLUMN "secret_gm" jsonb;
  ALTER TABLE "entities" ADD COLUMN "secret_owner" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_secret_gm" jsonb;
  ALTER TABLE "_entities_v" ADD COLUMN "version_secret_owner" jsonb;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "submissions_id" integer;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_entities_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "submissions" ADD CONSTRAINT "submissions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "submissions" ADD CONSTRAINT "submissions_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "entities_rels_order_idx" ON "entities_rels" USING btree ("order");
  CREATE INDEX "entities_rels_parent_idx" ON "entities_rels" USING btree ("parent_id");
  CREATE INDEX "entities_rels_path_idx" ON "entities_rels" USING btree ("path");
  CREATE INDEX "entities_rels_entities_id_idx" ON "entities_rels" USING btree ("entities_id");
  CREATE INDEX "_entities_v_rels_order_idx" ON "_entities_v_rels" USING btree ("order");
  CREATE INDEX "_entities_v_rels_parent_idx" ON "_entities_v_rels" USING btree ("parent_id");
  CREATE INDEX "_entities_v_rels_path_idx" ON "_entities_v_rels" USING btree ("path");
  CREATE INDEX "_entities_v_rels_entities_id_idx" ON "_entities_v_rels" USING btree ("entities_id");
  CREATE INDEX "submissions_author_idx" ON "submissions" USING btree ("author_id");
  CREATE INDEX "submissions_world_idx" ON "submissions" USING btree ("world_id");
  CREATE INDEX "submissions_updated_at_idx" ON "submissions" USING btree ("updated_at");
  CREATE INDEX "submissions_created_at_idx" ON "submissions" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_submissions_fk" FOREIGN KEY ("submissions_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_submissions_id_idx" ON "payload_locked_documents_rels" USING btree ("submissions_id");
  ALTER TABLE "users" DROP COLUMN "bio";
  ALTER TABLE "worlds" DROP COLUMN "genre";
  ALTER TABLE "worlds" DROP COLUMN "system";
  ALTER TABLE "worlds" DROP COLUMN "world_status";
  ALTER TABLE "worlds" DROP COLUMN "featured";
  ALTER TABLE "worlds" DROP COLUMN "gm_notes";
  ALTER TABLE "worlds" DROP COLUMN "curator_notes";
  ALTER TABLE "worlds" DROP COLUMN "owner_notes";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_genre";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_system";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_world_status";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_featured";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_gm_notes";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_curator_notes";
  ALTER TABLE "_worlds_v" DROP COLUMN "version_owner_notes";
  ALTER TABLE "entities" DROP COLUMN "stage";
  ALTER TABLE "entities" DROP COLUMN "author_id";
  ALTER TABLE "entities" DROP COLUMN "code";
  ALTER TABLE "entities" DROP COLUMN "gm_notes";
  ALTER TABLE "entities" DROP COLUMN "curator_notes";
  ALTER TABLE "entities" DROP COLUMN "owner_notes";
  ALTER TABLE "_entities_v" DROP COLUMN "version_stage";
  ALTER TABLE "_entities_v" DROP COLUMN "version_author_id";
  ALTER TABLE "_entities_v" DROP COLUMN "version_code";
  ALTER TABLE "_entities_v" DROP COLUMN "version_gm_notes";
  ALTER TABLE "_entities_v" DROP COLUMN "version_curator_notes";
  ALTER TABLE "_entities_v" DROP COLUMN "version_owner_notes";
  DROP TYPE "public"."enum_worlds_world_status";
  DROP TYPE "public"."enum__worlds_v_version_world_status";
  DROP TYPE "public"."enum_entities_stage";
  DROP TYPE "public"."enum__entities_v_version_stage";`)
}
