-- Phase 7: club settings. The weekly fixed cost gets a name ("GOR" until changed),
-- and an account knows whether it is an organizer's own or the club's cash box.
ALTER TABLE "Club" ADD COLUMN "fixedCostName" TEXT NOT NULL DEFAULT 'GOR';

CREATE TYPE "HolderKind" AS ENUM ('ORGANIZER', 'CASH');
ALTER TABLE "Holder" ADD COLUMN "kind" "HolderKind" NOT NULL DEFAULT 'ORGANIZER';
UPDATE "Holder" SET "kind" = 'CASH' WHERE lower(trim("name")) = 'cash';
