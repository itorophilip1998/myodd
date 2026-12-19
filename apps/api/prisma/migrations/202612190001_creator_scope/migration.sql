ALTER TABLE "slip_groups" ADD COLUMN "creator_scope" TEXT;

UPDATE "slip_groups" SET "creator_scope" = "owner_id" WHERE "owner_id" IS NOT NULL AND "creator_scope" IS NULL;

CREATE INDEX "slip_groups_creator_scope_created_at_idx" ON "slip_groups"("creator_scope", "created_at");
