-- Registro de correos enviados (panel Sistema → Correos). Aditivo: solo crea una tabla.
CREATE TABLE IF NOT EXISTS "MailUsage" (
    "key" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "byKind" JSONB NOT NULL DEFAULT '{}',
    "providerCount" INTEGER,
    "alertLevel" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailUsage_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "MailUsage_period_key_idx" ON "MailUsage"("period", "key");
