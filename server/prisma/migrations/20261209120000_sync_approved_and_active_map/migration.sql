-- Rattrapage : la colonne "approved" existait en base mais pas dans l'historique.
ALTER TABLE "Entity" ADD COLUMN IF NOT EXISTS "approved" BOOLEAN NOT NULL DEFAULT true;

-- Carte active persistée par campagne.
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "activeMapLocationId" TEXT;

ALTER TABLE "Campaign" DROP CONSTRAINT IF EXISTS "Campaign_activeMapLocationId_fkey";
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_activeMapLocationId_fkey"
  FOREIGN KEY ("activeMapLocationId") REFERENCES "Entity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
