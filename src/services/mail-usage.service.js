import prisma from '../config/db.js'

// Registro de correos enviados (panel Sistema → Correos).
//
// Se cuenta cada envío en la tabla MailUsage, una fila por día ('D:2026-12-08') y otra por mes
// ('M:2026-12'), con desglose por tipo. Con Resend (RESEND_API_KEY) además se guarda lo que informa
// su API (cabeceras x-resend-daily-quota / x-resend-monthly-quota) con recordProviderUsage(): la
// tarjeta usa ese número si existe y, si no, el conteo propio (Migadu no informa consumo).
//
// Límites: MAIL_DAILY_LIMIT y MAIL_MONTHLY_LIMIT (vacío o 0 = sin límite). Al pasar el 70 % y el
// 90 % de alguno se avisa una sola vez por período a los administradores del sistema.

const TZ = 'America/Argentina/Buenos_Aires'
const ALERT_LEVELS = [90, 70]

export const MAIL_KINDS = {
  password_reset:      'Recuperación de contraseña',
  password_change:     'Cambio de contraseña',
  verification:        'Verificación de cuenta',
  invitation:          'Invitaciones',
  monthly_report:      'Informe mensual',
  quote:               'Presupuestos',
  plan_notice:         'Vencimiento de prueba o plan',
  quote_reminder:      'Recordatorio de presupuesto',
  quote_expired:       'Presupuesto vencido',
  payment_reminder:    'Recordatorio de cuota',
  membership_reminder: 'Recordatorio de membresía',
  system_alert:        'Alertas del sistema',
}

function limits() {
  const n = v => Math.max(0, Number.parseInt(v || '0', 10) || 0)
  return { day: n(process.env.MAIL_DAILY_LIMIT), month: n(process.env.MAIL_MONTHLY_LIMIT) }
}

export function mailProvider() {
  if (process.env.RESEND_API_KEY) return 'resend'
  const host = (process.env.SMTP_HOST || '').toLowerCase()
  if (host.includes('resend')) return 'resend'
  if (host.includes('migadu')) return 'migadu'
  return host ? 'smtp' : 'sin configurar'
}

// Fecha local de Argentina: { day: '2026-12-08', month: '2026-12' }
export function periodKeys(date = new Date()) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  return { day, month: day.slice(0, 7) }
}

async function bump(key, period, kind, ok) {
  const rows = await prisma.$queryRaw`
    INSERT INTO "MailUsage" ("key", "period", "sent", "failed", "byKind", "updatedAt")
    VALUES (${key}, ${period}, ${ok ? 1 : 0}, ${ok ? 0 : 1},
            CASE WHEN ${ok} THEN jsonb_build_object(${kind}::text, 1) ELSE '{}'::jsonb END, NOW())
    ON CONFLICT ("key") DO UPDATE SET
      "sent"   = "MailUsage"."sent"   + ${ok ? 1 : 0},
      "failed" = "MailUsage"."failed" + ${ok ? 0 : 1},
      "byKind" = CASE WHEN ${ok}
        THEN "MailUsage"."byKind" || jsonb_build_object(${kind}::text, COALESCE(("MailUsage"."byKind" ->> ${kind}::text)::int, 0) + 1)
        ELSE "MailUsage"."byKind" END,
      "updatedAt" = NOW()
    RETURNING "sent", "providerCount"`
  return rows[0]
}

// Marca el nivel de alerta de forma atómica: devuelve true solo la primera vez que se alcanza.
async function claimAlert(key, level) {
  const n = await prisma.$executeRaw`
    UPDATE "MailUsage" SET "alertLevel" = ${level} WHERE "key" = ${key} AND "alertLevel" < ${level}`
  return n > 0
}

let alertSender = null
// email.service registra acá cómo mandar la alerta (evita la dependencia circular).
export function setAlertSender(fn) { alertSender = fn }

async function checkAlerts(scope, key, used, limit) {
  if (!limit || !alertSender) return
  const pct = (used / limit) * 100
  const level = ALERT_LEVELS.find(l => pct >= l)
  if (!level || !(await claimAlert(key, level))) return
  const admins = await prisma.user.findMany({
    where: { isSystemAdmin: true, disabledAt: null },
    select: { email: true },
  })
  const to = admins.map(a => a.email).filter(Boolean)
  if (!to.length) return
  await alertSender({ to, scope, level, used, limit, provider: mailProvider() })
}

// Se llama después de cada intento de envío. Nunca tira: el registro no debe romper un envío.
export async function recordMail(kind, ok) {
  try {
    const { day, month } = periodKeys()
    const d = await bump(`D:${day}`, 'day', kind, ok)
    const m = await bump(`M:${month}`, 'month', kind, ok)
    if (!ok || kind === 'system_alert') return
    const lim = limits()
    await checkAlerts('day', `D:${day}`, d.providerCount ?? d.sent, lim.day)
    await checkAlerts('month', `M:${month}`, m.providerCount ?? m.sent, lim.month)
  } catch (err) {
    console.error('[mail-usage] No se pudo registrar el envío:', err.message)
  }
}

// Para Resend: guardar el consumo que informa el proveedor (incluye envíos que no pasan por acá).
export async function recordProviderUsage({ day, month }) {
  const k = periodKeys()
  const set = (key, period, value) => Number.isFinite(value) && prisma.$executeRaw`
    INSERT INTO "MailUsage" ("key", "period", "providerCount", "updatedAt") VALUES (${key}, ${period}, ${value}, NOW())
    ON CONFLICT ("key") DO UPDATE SET "providerCount" = ${value}, "updatedAt" = NOW()`
  await Promise.all([set(`D:${k.day}`, 'day', day), set(`M:${k.month}`, 'month', month)].filter(Boolean))
}

const toKinds = obj => Object.entries(obj || {})
  .map(([kind, count]) => ({ kind, label: MAIL_KINDS[kind] || kind, count: Number(count) || 0 }))
  .sort((a, b) => b.count - a.count)

function summary(row, limit) {
  const counted = row?.sent ?? 0
  const used = row?.providerCount ?? counted
  return {
    used,
    counted,
    failed: row?.failed ?? 0,
    source: row?.providerCount != null ? 'proveedor' : 'conteo propio',
    limit: limit || null,
    remaining: limit ? Math.max(0, limit - used) : null,
    percent: limit ? Math.min(100, Math.round((used / limit) * 1000) / 10) : null,
    byKind: toKinds(row?.byKind),
  }
}

// Datos de la tarjeta: hoy, el mes, los últimos 30 días y los últimos 6 meses.
export async function getMailUsage() {
  const { day, month } = periodKeys()
  const lim = limits()
  const since = new Date(Date.now() - 29 * 86400000)
  const firstDay = periodKeys(since).day
  const [today, thisMonth, days, months, first] = await Promise.all([
    prisma.mailUsage.findUnique({ where: { key: `D:${day}` } }),
    prisma.mailUsage.findUnique({ where: { key: `M:${month}` } }),
    prisma.mailUsage.findMany({ where: { period: 'day', key: { gte: `D:${firstDay}` } }, orderBy: { key: 'asc' } }),
    prisma.mailUsage.findMany({ where: { period: 'month' }, orderBy: { key: 'desc' }, take: 6 }),
    prisma.mailUsage.findFirst({ orderBy: { key: 'asc' }, where: { period: 'day' }, select: { key: true } }),
  ])
  const byDay = new Map(days.map(r => [r.key.slice(2), r]))
  const series = Array.from({ length: 30 }, (_, i) => {
    const d = periodKeys(new Date(since.getTime() + i * 86400000)).day
    const r = byDay.get(d)
    return { day: d, sent: r?.providerCount ?? r?.sent ?? 0, failed: r?.failed ?? 0 }
  })
  return {
    provider: mailProvider(),
    countingSince: first ? first.key.slice(2) : null,
    today: { period: day, ...summary(today, lim.day) },
    month: { period: month, ...summary(thisMonth, lim.month) },
    series,
    months: months.reverse().map(r => ({ month: r.key.slice(2), sent: r.providerCount ?? r.sent, failed: r.failed })),
    alertLevels: ALERT_LEVELS.slice().reverse(),
  }
}
