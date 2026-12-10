-- Phase 4: money out belongs to the club and is taken from the one club balance.
ALTER TABLE "Outflow" ADD COLUMN "clubId" TEXT;
UPDATE "Outflow" o SET "clubId" = h."clubId" FROM "Holder" h WHERE h."id" = o."holderId";
ALTER TABLE "Outflow" ALTER COLUMN "clubId" SET NOT NULL;
ALTER TABLE "Outflow" ALTER COLUMN "holderId" DROP NOT NULL;

CREATE INDEX "Outflow_clubId_at_idx" ON "Outflow"("clubId", "at");
ALTER TABLE "Outflow" ADD CONSTRAINT "Outflow_clubId_fkey"
  FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
