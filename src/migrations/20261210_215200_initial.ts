import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_users_role" AS ENUM('player', 'gm', 'lorekeeper', 'admin');
  CREATE TYPE "public"."enum_worlds_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum_worlds_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__worlds_v_version_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum__worlds_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_entities_type" AS ENUM('character', 'location', 'event', 'artifact', 'faction');
  CREATE TYPE "public"."enum_entities_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum_entities_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__entities_v_version_type" AS ENUM('character', 'location', 'event', 'artifact', 'faction');
  CREATE TYPE "public"."enum__entities_v_version_visibility" AS ENUM('public', 'gm');
  CREATE TYPE "public"."enum__entities_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_submissions_status" AS ENUM('pending', 'approved', 'rejected');
  CREATE TABLE "users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "users" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"display_name" varchar NOT NULL,
  	"role" "enum_users_role" DEFAULT 'player' NOT NULL,
  	"vk_id" varchar,
  	"telegram_id" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "media" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"alt" varchar,
  	"_objectkey" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"focal_x" numeric,
  	"focal_y" numeric
  );
  
  CREATE TABLE "worlds" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"slug" varchar,
  	"visibility" "enum_worlds_visibility" DEFAULT 'public',
  	"summary" varchar,
  	"description" jsonb,
  	"cover_id" integer,
  	"secret_gm" jsonb,
  	"secret_owner" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_worlds_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_worlds_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_name" varchar,
  	"version_slug" varchar,
  	"version_visibility" "enum__worlds_v_version_visibility" DEFAULT 'public',
  	"version_summary" varchar,
  	"version_description" jsonb,
  	"version_cover_id" integer,
  	"version_secret_gm" jsonb,
  	"version_secret_owner" jsonb,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__worlds_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "entities_tags" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"tag" varchar
  );
  
  CREATE TABLE "entities" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"slug" varchar,
  	"type" "enum_entities_type",
  	"world_id" integer,
  	"visibility" "enum_entities_visibility" DEFAULT 'public',
  	"summary" varchar,
  	"body" jsonb,
  	"image_id" integer,
  	"secret_gm" jsonb,
  	"secret_owner" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_entities_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "entities_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"entities_id" integer
  );
  
  CREATE TABLE "_entities_v_version_tags" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"tag" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_entities_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_name" varchar,
  	"version_slug" varchar,
  	"version_type" "enum__entities_v_version_type",
  	"version_world_id" integer,
  	"version_visibility" "enum__entities_v_version_visibility" DEFAULT 'public',
  	"version_summary" varchar,
  	"version_body" jsonb,
  	"version_image_id" integer,
  	"version_secret_gm" jsonb,
  	"version_secret_owner" jsonb,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__entities_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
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
  
  CREATE TABLE "payload_kv" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer,
  	"media_id" integer,
  	"worlds_id" integer,
  	"entities_id" integer,
  	"submissions_id" integer
  );
  
  CREATE TABLE "payload_preferences" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_migrations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "worlds" ADD CONSTRAINT "worlds_cover_id_media_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_worlds_v" ADD CONSTRAINT "_worlds_v_parent_id_worlds_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_worlds_v" ADD CONSTRAINT "_worlds_v_version_cover_id_media_id_fk" FOREIGN KEY ("version_cover_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entities_tags" ADD CONSTRAINT "entities_tags_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entities" ADD CONSTRAINT "entities_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entities" ADD CONSTRAINT "entities_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entities_rels" ADD CONSTRAINT "entities_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_version_tags" ADD CONSTRAINT "_entities_v_version_tags_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entities_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v" ADD CONSTRAINT "_entities_v_parent_id_entities_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entities_v" ADD CONSTRAINT "_entities_v_version_world_id_worlds_id_fk" FOREIGN KEY ("version_world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entities_v" ADD CONSTRAINT "_entities_v_version_image_id_media_id_fk" FOREIGN KEY ("version_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_entities_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entities_v_rels" ADD CONSTRAINT "_entities_v_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "submissions" ADD CONSTRAINT "submissions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "submissions" ADD CONSTRAINT "submissions_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_worlds_fk" FOREIGN KEY ("worlds_id") REFERENCES "public"."worlds"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_submissions_fk" FOREIGN KEY ("submissions_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "users_sessions_order_idx" ON "users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "users_sessions" USING btree ("_parent_id");
  CREATE INDEX "users_vk_id_idx" ON "users" USING btree ("vk_id");
  CREATE INDEX "users_telegram_id_idx" ON "users" USING btree ("telegram_id");
  CREATE INDEX "users_updated_at_idx" ON "users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");
  CREATE INDEX "media_updated_at_idx" ON "media" USING btree ("updated_at");
  CREATE INDEX "media_created_at_idx" ON "media" USING btree ("created_at");
  CREATE UNIQUE INDEX "media_filename_idx" ON "media" USING btree ("filename");
  CREATE UNIQUE INDEX "worlds_slug_idx" ON "worlds" USING btree ("slug");
  CREATE INDEX "worlds_cover_idx" ON "worlds" USING btree ("cover_id");
  CREATE INDEX "worlds_updated_at_idx" ON "worlds" USING btree ("updated_at");
  CREATE INDEX "worlds_created_at_idx" ON "worlds" USING btree ("created_at");
  CREATE INDEX "worlds__status_idx" ON "worlds" USING btree ("_status");
  CREATE INDEX "_worlds_v_parent_idx" ON "_worlds_v" USING btree ("parent_id");
  CREATE INDEX "_worlds_v_version_version_slug_idx" ON "_worlds_v" USING btree ("version_slug");
  CREATE INDEX "_worlds_v_version_version_cover_idx" ON "_worlds_v" USING btree ("version_cover_id");
  CREATE INDEX "_worlds_v_version_version_updated_at_idx" ON "_worlds_v" USING btree ("version_updated_at");
  CREATE INDEX "_worlds_v_version_version_created_at_idx" ON "_worlds_v" USING btree ("version_created_at");
  CREATE INDEX "_worlds_v_version_version__status_idx" ON "_worlds_v" USING btree ("version__status");
  CREATE INDEX "_worlds_v_created_at_idx" ON "_worlds_v" USING btree ("created_at");
  CREATE INDEX "_worlds_v_updated_at_idx" ON "_worlds_v" USING btree ("updated_at");
  CREATE INDEX "_worlds_v_latest_idx" ON "_worlds_v" USING btree ("latest");
  CREATE INDEX "entities_tags_order_idx" ON "entities_tags" USING btree ("_order");
  CREATE INDEX "entities_tags_parent_id_idx" ON "entities_tags" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "entities_slug_idx" ON "entities" USING btree ("slug");
  CREATE INDEX "entities_world_idx" ON "entities" USING btree ("world_id");
  CREATE INDEX "entities_image_idx" ON "entities" USING btree ("image_id");
  CREATE INDEX "entities_updated_at_idx" ON "entities" USING btree ("updated_at");
  CREATE INDEX "entities_created_at_idx" ON "entities" USING btree ("created_at");
  CREATE INDEX "entities__status_idx" ON "entities" USING btree ("_status");
  CREATE INDEX "entities_rels_order_idx" ON "entities_rels" USING btree ("order");
  CREATE INDEX "entities_rels_parent_idx" ON "entities_rels" USING btree ("parent_id");
  CREATE INDEX "entities_rels_path_idx" ON "entities_rels" USING btree ("path");
  CREATE INDEX "entities_rels_entities_id_idx" ON "entities_rels" USING btree ("entities_id");
  CREATE INDEX "_entities_v_version_tags_order_idx" ON "_entities_v_version_tags" USING btree ("_order");
  CREATE INDEX "_entities_v_version_tags_parent_id_idx" ON "_entities_v_version_tags" USING btree ("_parent_id");
  CREATE INDEX "_entities_v_parent_idx" ON "_entities_v" USING btree ("parent_id");
  CREATE INDEX "_entities_v_version_version_slug_idx" ON "_entities_v" USING btree ("version_slug");
  CREATE INDEX "_entities_v_version_version_world_idx" ON "_entities_v" USING btree ("version_world_id");
  CREATE INDEX "_entities_v_version_version_image_idx" ON "_entities_v" USING btree ("version_image_id");
  CREATE INDEX "_entities_v_version_version_updated_at_idx" ON "_entities_v" USING btree ("version_updated_at");
  CREATE INDEX "_entities_v_version_version_created_at_idx" ON "_entities_v" USING btree ("version_created_at");
  CREATE INDEX "_entities_v_version_version__status_idx" ON "_entities_v" USING btree ("version__status");
  CREATE INDEX "_entities_v_created_at_idx" ON "_entities_v" USING btree ("created_at");
  CREATE INDEX "_entities_v_updated_at_idx" ON "_entities_v" USING btree ("updated_at");
  CREATE INDEX "_entities_v_latest_idx" ON "_entities_v" USING btree ("latest");
  CREATE INDEX "_entities_v_rels_order_idx" ON "_entities_v_rels" USING btree ("order");
  CREATE INDEX "_entities_v_rels_parent_idx" ON "_entities_v_rels" USING btree ("parent_id");
  CREATE INDEX "_entities_v_rels_path_idx" ON "_entities_v_rels" USING btree ("path");
  CREATE INDEX "_entities_v_rels_entities_id_idx" ON "_entities_v_rels" USING btree ("entities_id");
  CREATE INDEX "submissions_author_idx" ON "submissions" USING btree ("author_id");
  CREATE INDEX "submissions_world_idx" ON "submissions" USING btree ("world_id");
  CREATE INDEX "submissions_updated_at_idx" ON "submissions" USING btree ("updated_at");
  CREATE INDEX "submissions_created_at_idx" ON "submissions" USING btree ("created_at");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "payload_kv" USING btree ("key");
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_users_id_idx" ON "payload_locked_documents_rels" USING btree ("users_id");
  CREATE INDEX "payload_locked_documents_rels_media_id_idx" ON "payload_locked_documents_rels" USING btree ("media_id");
  CREATE INDEX "payload_locked_documents_rels_worlds_id_idx" ON "payload_locked_documents_rels" USING btree ("worlds_id");
  CREATE INDEX "payload_locked_documents_rels_entities_id_idx" ON "payload_locked_documents_rels" USING btree ("entities_id");
  CREATE INDEX "payload_locked_documents_rels_submissions_id_idx" ON "payload_locked_documents_rels" USING btree ("submissions_id");
  CREATE INDEX "payload_preferences_key_idx" ON "payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "payload_migrations" USING btree ("created_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "users_sessions" CASCADE;
  DROP TABLE "users" CASCADE;
  DROP TABLE "media" CASCADE;
  DROP TABLE "worlds" CASCADE;
  DROP TABLE "_worlds_v" CASCADE;
  DROP TABLE "entities_tags" CASCADE;
  DROP TABLE "entities" CASCADE;
  DROP TABLE "entities_rels" CASCADE;
  DROP TABLE "_entities_v_version_tags" CASCADE;
  DROP TABLE "_entities_v" CASCADE;
  DROP TABLE "_entities_v_rels" CASCADE;
  DROP TABLE "submissions" CASCADE;
  DROP TABLE "payload_kv" CASCADE;
  DROP TABLE "payload_locked_documents" CASCADE;
  DROP TABLE "payload_locked_documents_rels" CASCADE;
  DROP TABLE "payload_preferences" CASCADE;
  DROP TABLE "payload_preferences_rels" CASCADE;
  DROP TABLE "payload_migrations" CASCADE;
  DROP TYPE "public"."enum_users_role";
  DROP TYPE "public"."enum_worlds_visibility";
  DROP TYPE "public"."enum_worlds_status";
  DROP TYPE "public"."enum__worlds_v_version_visibility";
  DROP TYPE "public"."enum__worlds_v_version_status";
  DROP TYPE "public"."enum_entities_type";
  DROP TYPE "public"."enum_entities_visibility";
  DROP TYPE "public"."enum_entities_status";
  DROP TYPE "public"."enum__entities_v_version_type";
  DROP TYPE "public"."enum__entities_v_version_visibility";
  DROP TYPE "public"."enum__entities_v_version_status";
  DROP TYPE "public"."enum_submissions_status";`)
}
