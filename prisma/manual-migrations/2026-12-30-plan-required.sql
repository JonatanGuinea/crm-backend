-- Alta con tarjeta: las empresas nuevas arrancan sin acceso hasta suscribirse en Mercado Pago.
-- Aditivo: las empresas que ya existen quedan en false. APLICAR EN PROD ANTES DEL DEPLOY.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "trialUsedAt" TIMESTAMP(3);
