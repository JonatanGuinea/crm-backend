-- Condiciones especiales del plan por empresa (panel Sistema → Empresa → Plan DanteUP). Aditivo: columnas nullable.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planPrice" DECIMAL(15,2);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planIncludedUsers" INTEGER;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planNote" TEXT;
