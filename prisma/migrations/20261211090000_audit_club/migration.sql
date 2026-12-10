-- Phase 1: every audit row knows its club, so Undo can check it belongs to the organizer's club.
ALTER TABLE "AuditLog" ADD COLUMN "clubId" TEXT;

UPDATE "AuditLog" a SET "clubId" = s."clubId" FROM "Session" s WHERE a."sessionId" = s."id";
UPDATE "AuditLog" a SET "clubId" = o."clubId" FROM "ClubOrganizer" o WHERE a."clubId" IS NULL AND o."userId" = a."actorId";

CREATE INDEX "AuditLog_clubId_at_idx" ON "AuditLog"("clubId", "at");

-- One club balance: an expense no longer says which organizer paid it.
ALTER TABLE "Expense" ALTER COLUMN "holderId" DROP NOT NULL;
