-- Phase 5: "Aufa +1" is a guest brought by Aufa, not a player of their own.
ALTER TABLE "Player" ADD COLUMN "guestOfId" TEXT;
ALTER TABLE "Player" ADD CONSTRAINT "Player_guestOfId_fkey"
  FOREIGN KEY ("guestOfId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Player_guestOfId_idx" ON "Player"("guestOfId");

-- Attach existing "<name> +<n>" players to the player called <name> in the same club (if there is one).
UPDATE "Player" g SET "guestOfId" = (
  SELECT h."id" FROM "Player" h
  WHERE h."clubId" = g."clubId"
    AND h."id" <> g."id"
    AND lower(trim(h."name")) = lower(trim(regexp_replace(g."name", '\s*\+\s*\d+\s*$', '')))
  ORDER BY h."createdAt", h."id"
  LIMIT 1
)
WHERE g."name" ~ '\+\s*\d+\s*$';
