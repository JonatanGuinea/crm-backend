-- Fin de la prueba gratis: suscripción de Mercado Pago, días de gracia y avisos. Aditivo: columnas nullable.
-- APLICAR EN PROD ANTES DEL DEPLOY.
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "paidUntil" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planGraceUntil" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "planNotice" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "mpSubscriptionAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "mpPlanId" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "mpPreapprovalId" TEXT;
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "mpAmount" DECIMAL(15,2);
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "mpNextPaymentAt" TIMESTAMP(3);
