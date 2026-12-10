-- AlterTable
ALTER TABLE "DepositTopup" ADD COLUMN     "sessionId" TEXT;

-- CreateIndex
CREATE INDEX "DepositTopup_playerId_idx" ON "DepositTopup"("playerId");

-- AddForeignKey
ALTER TABLE "DepositTopup" ADD CONSTRAINT "DepositTopup_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE SET NULL ON UPDATE CASCADE;
