-- An in-world calendar: the campaign's date, what happened on which day, and events.
-- Every new column is nullable: a campaign without a calendar works as before.

-- CreateEnum
CREATE TYPE "JournalKind" AS ENUM ('note', 'arrived', 'time');

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "calendar" TEXT,
ADD COLUMN     "restockEvery" INTEGER,
ADD COLUMN     "today" INTEGER;

-- AlterTable
ALTER TABLE "PartyKeeper" ADD COLUMN     "metDay" INTEGER;

-- AlterTable
ALTER TABLE "PartyRumour" ADD COLUMN     "heardDay" INTEGER;

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "day" INTEGER;

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "restockedDay" INTEGER;

-- AlterTable
ALTER TABLE "SpecialOrder" ADD COLUMN     "collectedDay" INTEGER,
ADD COLUMN     "placedDay" INTEGER,
ADD COLUMN     "readyDay" INTEGER;

-- AlterTable
ALTER TABLE "Town" ADD COLUMN     "restockHeld" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "townId" UUID,
    "title" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "repeat" TEXT NOT NULL DEFAULT 'none',
    "players" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "partyId" UUID,
    "townId" UUID,
    "day" INTEGER NOT NULL,
    "kind" "JournalKind" NOT NULL,
    "text" TEXT NOT NULL,
    "players" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CalendarEvent_campaignId_idx" ON "CalendarEvent"("campaignId");

-- CreateIndex
CREATE INDEX "JournalEntry_campaignId_day_idx" ON "JournalEntry"("campaignId", "day");

-- CreateIndex
CREATE INDEX "JournalEntry_partyId_idx" ON "JournalEntry"("partyId");

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_townId_fkey" FOREIGN KEY ("townId") REFERENCES "Town"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_townId_fkey" FOREIGN KEY ("townId") REFERENCES "Town"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Only the server (Prisma) reads these, as with every other table.
ALTER TABLE "CalendarEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "JournalEntry" ENABLE ROW LEVEL SECURITY;
