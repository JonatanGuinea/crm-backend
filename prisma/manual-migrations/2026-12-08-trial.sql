-- Prueba gratis por empresa («Mi plan»). Aditivo: una columna nueva, nullable.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3);

-- Friwood: 90 días desde el alta (21/09/2026) → hasta el 20/12/2026 inclusive. Solo si existe y no tiene fecha.
UPDATE "Organization" SET "trialEndsAt" = '2026-12-20 00:00:00' WHERE "id" = 'cmubadpz3000vqb18zbdx4wf7' AND "trialEndsAt" IS NULL;
