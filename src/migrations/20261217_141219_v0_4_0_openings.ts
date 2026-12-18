import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "openings_fragments" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"entity_id" integer,
  	"key" varchar NOT NULL
  );
  
  CREATE TABLE "openings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"world_id" integer NOT NULL,
  	"note" varchar,
  	"created_by_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "openings_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"entities_id" integer
  );
  
  CREATE TABLE "grants" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"opening_id" integer NOT NULL,
  	"world_id" integer,
  	"user_id" integer NOT NULL,
  	"granted_by_id" integer,
  	"revoked" boolean DEFAULT false,
  	"revoked_at" timestamp(3) with time zone,
  	"revoked_by_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "entities" ADD COLUMN "closed_fragments" varchar;
  ALTER TABLE "_entities_v" ADD COLUMN "version_closed_fragments" varchar;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "openings_id" integer;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "grants_id" integer;
  ALTER TABLE "openings_fragments" ADD CONSTRAINT "openings_fragments_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "openings_fragments" ADD CONSTRAINT "openings_fragments_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."openings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "openings" ADD CONSTRAINT "openings_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "openings" ADD CONSTRAINT "openings_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "openings_rels" ADD CONSTRAINT "openings_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."openings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "openings_rels" ADD CONSTRAINT "openings_rels_entities_fk" FOREIGN KEY ("entities_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "grants" ADD CONSTRAINT "grants_opening_id_openings_id_fk" FOREIGN KEY ("opening_id") REFERENCES "public"."openings"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "grants" ADD CONSTRAINT "grants_world_id_worlds_id_fk" FOREIGN KEY ("world_id") REFERENCES "public"."worlds"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "grants" ADD CONSTRAINT "grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "grants" ADD CONSTRAINT "grants_granted_by_id_users_id_fk" FOREIGN KEY ("granted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "grants" ADD CONSTRAINT "grants_revoked_by_id_users_id_fk" FOREIGN KEY ("revoked_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "openings_fragments_order_idx" ON "openings_fragments" USING btree ("_order");
  CREATE INDEX "openings_fragments_parent_id_idx" ON "openings_fragments" USING btree ("_parent_id");
  CREATE INDEX "openings_fragments_entity_idx" ON "openings_fragments" USING btree ("entity_id");
  CREATE INDEX "openings_world_idx" ON "openings" USING btree ("world_id");
  CREATE INDEX "openings_created_by_idx" ON "openings" USING btree ("created_by_id");
  CREATE INDEX "openings_updated_at_idx" ON "openings" USING btree ("updated_at");
  CREATE INDEX "openings_created_at_idx" ON "openings" USING btree ("created_at");
  CREATE INDEX "openings_rels_order_idx" ON "openings_rels" USING btree ("order");
  CREATE INDEX "openings_rels_parent_idx" ON "openings_rels" USING btree ("parent_id");
  CREATE INDEX "openings_rels_path_idx" ON "openings_rels" USING btree ("path");
  CREATE INDEX "openings_rels_entities_id_idx" ON "openings_rels" USING btree ("entities_id");
  CREATE INDEX "grants_opening_idx" ON "grants" USING btree ("opening_id");
  CREATE INDEX "grants_world_idx" ON "grants" USING btree ("world_id");
  CREATE INDEX "grants_user_idx" ON "grants" USING btree ("user_id");
  CREATE INDEX "grants_granted_by_idx" ON "grants" USING btree ("granted_by_id");
  CREATE INDEX "grants_revoked_idx" ON "grants" USING btree ("revoked");
  CREATE INDEX "grants_revoked_by_idx" ON "grants" USING btree ("revoked_by_id");
  CREATE INDEX "grants_updated_at_idx" ON "grants" USING btree ("updated_at");
  CREATE INDEX "grants_created_at_idx" ON "grants" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_openings_fk" FOREIGN KEY ("openings_id") REFERENCES "public"."openings"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_grants_fk" FOREIGN KEY ("grants_id") REFERENCES "public"."grants"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_openings_id_idx" ON "payload_locked_documents_rels" USING btree ("openings_id");
  CREATE INDEX "payload_locked_documents_rels_grants_id_idx" ON "payload_locked_documents_rels" USING btree ("grants_id");
`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "openings_fragments" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "openings" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "openings_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "grants" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "openings_fragments" CASCADE;
  DROP TABLE "openings" CASCADE;
  DROP TABLE "openings_rels" CASCADE;
  DROP TABLE "grants" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_openings_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_grants_fk";
  
  DROP INDEX "payload_locked_documents_rels_openings_id_idx";
  DROP INDEX "payload_locked_documents_rels_grants_id_idx";
  ALTER TABLE "entities" DROP COLUMN "closed_fragments";
  ALTER TABLE "_entities_v" DROP COLUMN "version_closed_fragments";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "openings_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "grants_id";`)
}
