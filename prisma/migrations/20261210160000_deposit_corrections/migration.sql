-- CreateTable
CREATE TABLE "DepositCorrection" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "note" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT NOT NULL,

    CONSTRAINT "DepositCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DepositCorrection_playerId_idx" ON "DepositCorrection"("playerId");

-- AddForeignKey
ALTER TABLE "DepositCorrection" ADD CONSTRAINT "DepositCorrection_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositCorrection" ADD CONSTRAINT "DepositCorrection_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

