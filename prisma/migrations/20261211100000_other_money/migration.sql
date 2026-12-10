-- Phase 2: simple deposits. A deposit is "other money" counted once, in the session where it
-- is paid. Sessions it later pays for list the player under "Paid by deposit" with no amount.
-- There is no deposit balance any more.
--
-- Money check: each session's (fees + top-ups − expenses + other money) and the club balance
-- stay exactly the same. scripts/check-other-money.ts proves it on a copy before deploying.

CREATE TYPE "OtherMoneyKind" AS ENUM ('DEPOSIT', 'CHIP_IN', 'OTHER');

ALTER TABLE "Adjustment"
  ADD COLUMN "kind" "OtherMoneyKind" NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "playerId" TEXT,
  ADD COLUMN "weeks" INTEGER;

CREATE INDEX "Adjustment_playerId_idx" ON "Adjustment"("playerId");
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_playerId_fkey"
  FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every top-up becomes Other money in its session, dated by that session.
INSERT INTO "Adjustment" ("id", "kind", "holderId", "amount", "note", "at", "sessionId", "playerId", "source")
SELECT 'dep_' || t."id", 'DEPOSIT', t."holderId", t."amount", 'Deposit',
       COALESCE(s."date"::timestamp, t."paidAt"), t."sessionId", t."playerId", 'topup'
FROM "DepositTopup" t
LEFT JOIN "Session" s ON s."id" = t."sessionId";

-- Paid by deposit adds nothing to the session: no amount.
UPDATE "Attendance" SET "amount" = 0 WHERE "paidByDeposit" = true;

DROP TABLE "DepositTopup";
