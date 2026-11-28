-- Player links close 12 hours after they're made or reopened.
ALTER TABLE "Party" ADD COLUMN "playerLinkExpiresAt" TIMESTAMPTZ(3);

-- Links already handed out stay open for one more session.
UPDATE "Party" SET "playerLinkExpiresAt" = now() + interval '12 hours' WHERE "playerToken" IS NOT NULL;
