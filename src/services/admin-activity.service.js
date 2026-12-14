import { Prisma } from '@prisma/client'
import prisma from '../config/db.js'

/* Actividad de la plataforma reconstruida desde las tablas de historial que ya existen
   (presupuestos, proyectos, clientes, tareas), los movimientos de caja y la auditoría.
   Una sola consulta UNION, filtrable por empresa o por usuario, más una consulta por tipo
   para el detalle de los registros (sin N+1). */

function activityUnion() {
  return Prisma.sql`
    SELECT h.id AS "eventId", 'quote' AS kind, h."quoteId" AS "refId", h.action, h.detail, h."userId", h."organizationId", h."createdAt" FROM "QuoteHistory" h
    UNION ALL
    SELECT h.id, 'project', h."projectId", h.action, h.detail, h."userId", h."organizationId", h."createdAt" FROM "ProjectHistory" h
    UNION ALL
    SELECT h.id, 'client', h."clientId", h.action, h.detail, h."userId", h."organizationId", h."createdAt" FROM "ClientHistory" h
    UNION ALL
    SELECT h.id, 'task', h."taskId", 'status_change', COALESCE(h."fromStatus"::text, '—') || ' → ' || h."toStatus"::text, h."userId", h."organizationId", h."createdAt" FROM "TaskHistory" h
    UNION ALL
    SELECT m.id, 'cash', m.id, m.type::text, m.concept, m."createdById", m."orgId", m."createdAt" FROM "CashMovement" m
    UNION ALL
    SELECT a.id, 'audit', a."entityId", a.action, a.entity, a."actorId", a."organizationId", a."createdAt" FROM "AuditLog" a
  `
}

/* ── Detalle legible de cada evento ─────────────────────────────────────────
   Se buscan en lote (una consulta por tipo) los registros a los que apunta cada evento,
   para mostrar QUÉ presupuesto, cliente, movimiento, etc. y no solo el código de la acción. */

const pad3 = n => String(n).padStart(3, '0')
const money = (n, currency) => ({ amount: Number(n), currency })

// Entidad de la ruta auditada (primer segmento de /api/...) → tipo de evento de historial
const AUDIT_ENTITY_KIND = { quotes: 'quote', projects: 'project', clients: 'client', tasks: 'task', 'cash-movements': 'cash' }

async function loadRefs(rows) {
  const ids = { quote: new Set(), project: new Set(), client: new Set(), task: new Set(), cash: new Set(), audit: new Set() }
  for (const r of rows) {
    if (r.kind === 'audit') {
      ids.audit.add(r.eventId)
      const k = AUDIT_ENTITY_KIND[r.detail]
      if (k && r.refId) ids[k].add(r.refId)
    } else if (r.refId) ids[r.kind].add(r.refId)
  }
  const list = k => [...ids[k]]
  const [quotes, projects, clients, tasks, cash, audits] = await Promise.all([
    ids.quote.size ? prisma.quote.findMany({ where: { id: { in: list('quote') } }, select: { id: true, number: true, title: true, status: true, total: true, currency: true, client: { select: { name: true } } } }) : [],
    ids.project.size ? prisma.project.findMany({ where: { id: { in: list('project') } }, select: { id: true, title: true, status: true, client: { select: { name: true } } } }) : [],
    ids.client.size ? prisma.client.findMany({ where: { id: { in: list('client') } }, select: { id: true, name: true, company: true, email: true } }) : [],
    ids.task.size ? prisma.task.findMany({ where: { id: { in: list('task') } }, select: { id: true, title: true, status: true, project: { select: { title: true } } } }) : [],
    ids.cash.size ? prisma.cashMovement.findMany({
      where: { id: { in: list('cash') } },
      select: {
        id: true, type: true, concept: true, description: true, amount: true, status: true, date: true, paymentMethod: true, period: true, annulledById: true,
        account: { select: { name: true, currency: true } },
        client: { select: { name: true } },
        supplier: { select: { name: true } },
        quote: { select: { number: true, title: true } },
      },
    }) : [],
    ids.audit.size ? prisma.auditLog.findMany({ where: { id: { in: list('audit') } }, select: { id: true, success: true, statusCode: true, ip: true, meta: true, actorEmail: true } }) : [],
  ])
  const byId = arr => Object.fromEntries(arr.map(x => [x.id, x]))
  return { quote: byId(quotes), project: byId(projects), client: byId(clients), task: byId(tasks), cash: byId(cash), audit: byId(audits) }
}

// { label, facts: [{ label, value }] } del registro al que apunta el evento (null si ya no existe)
function describeRef(kind, rec) {
  if (!rec) return null
  switch (kind) {
    case 'quote': return {
      label: `#${pad3(rec.number)} ${rec.title}`,
      facts: [
        rec.client && { label: 'Cliente', value: rec.client.name },
        { label: 'Estado actual', value: rec.status, enum: 'quoteStatus' },
        { label: 'Total', money: money(rec.total, rec.currency) },
      ].filter(Boolean),
    }
    case 'project': return {
      label: rec.title,
      facts: [
        rec.client && { label: 'Cliente', value: rec.client.name },
        { label: 'Estado actual', value: rec.status, enum: 'projectStatus' },
      ].filter(Boolean),
    }
    case 'client': return {
      label: rec.name,
      facts: [rec.company && { label: 'Empresa', value: rec.company }, rec.email && { label: 'Email', value: rec.email }].filter(Boolean),
    }
    case 'task': return {
      label: rec.title,
      facts: [rec.project && { label: 'Proyecto', value: rec.project.title }, { label: 'Estado actual', value: rec.status, enum: 'taskStatus' }].filter(Boolean),
    }
    case 'cash': return {
      label: rec.concept,
      amount: money(rec.amount, rec.account?.currency || 'ARS'),
      facts: [
        { label: 'Monto', money: money(rec.amount, rec.account?.currency || 'ARS') },
        rec.account && { label: 'Cuenta', value: rec.account.name },
        { label: 'Fecha del movimiento', date: rec.date },
        { label: 'Medio de pago', value: rec.paymentMethod, enum: 'paymentMethod' },
        { label: 'Estado', value: rec.annulledById ? 'annulled' : rec.status, enum: 'cashStatus' },
        rec.client && { label: 'Cliente', value: rec.client.name },
        rec.supplier && { label: 'Proveedor', value: rec.supplier.name },
        rec.quote && { label: 'Presupuesto', value: `#${pad3(rec.quote.number)} ${rec.quote.title}` },
        rec.description && { label: 'Descripción', value: rec.description },
        rec.period && { label: 'Período de membresía', value: rec.period },
      ].filter(Boolean),
    }
    default: return null
  }
}

function enrich(rows, refs) {
  return rows.map(r => {
    const out = { ...r }
    if (r.kind === 'audit') {
      const a = refs.audit[r.eventId]
      const refKind = AUDIT_ENTITY_KIND[r.detail]
      out.audit = a ? { success: a.success, statusCode: a.statusCode, ip: a.ip, method: a.meta?.method || null, path: a.meta?.path || null, email: a.actorEmail } : null
      out.refKind = refKind || null
      out.ref = refKind && r.refId ? describeRef(refKind, refs[refKind][r.refId]) : null
    } else {
      out.ref = describeRef(r.kind, refs[r.kind][r.refId])
      out.deleted = !!r.refId && !out.ref
    }
    return out
  })
}

/* Cada cambio en presupuestos, proyectos, clientes, tareas y caja queda dos veces: en su historial
   y en la auditoría de la API (POST/PUT/...). Se oculta la fila de auditoría exitosa cuando hay un
   evento de historial del mismo tipo, del mismo usuario, a menos de 10 segundos. Los errores se muestran siempre. */
function dropDuplicatedAudit(rows) {
  const recent = rows.filter(r => r.kind !== 'audit')
  return rows.filter(r => {
    if (r.kind !== 'audit' || !r.audit?.success) return true
    const k = AUDIT_ENTITY_KIND[r.detail]
    if (!k) return true
    const t = new Date(r.createdAt).getTime()
    return !recent.some(h => h.kind === k && h.userId === r.userId && Math.abs(new Date(h.createdAt).getTime() - t) <= 10_000)
  })
}

export async function getActivityFeed({ organizationId, userId, limit = 20, since, before } = {}) {
  const take = Math.min(200, limit)
  const where = [Prisma.sql`TRUE`]
  if (organizationId) where.push(Prisma.sql`x."organizationId" = ${organizationId}`)
  if (userId) where.push(Prisma.sql`x."userId" = ${userId}`)
  if (since) where.push(Prisma.sql`x."createdAt" >= ${since}`)
  // Cursor compuesto (fecha + id): muchos eventos pueden compartir el mismo instante (cargas en lote)
  if (before) {
    const [iso, id] = String(before).split('|')
    const at = new Date(iso)
    if (!Number.isNaN(at.getTime())) where.push(id
      ? Prisma.sql`(x."createdAt", x."eventId") < (${at}, ${id})`
      : Prisma.sql`x."createdAt" < ${at}`)
  }
  // Se trae de más para compensar las filas de auditoría duplicadas que se ocultan
  const rows = await prisma.$queryRaw`
    SELECT x.*, u.name AS "userName", o.name AS "organizationName"
    FROM (${activityUnion()}) x
    LEFT JOIN "User" u ON u.id = x."userId"
    LEFT JOIN "Organization" o ON o.id = x."organizationId"
    WHERE ${Prisma.join(where, ' AND ')}
    ORDER BY x."createdAt" DESC, x."eventId" DESC
    LIMIT ${take * 2 + 1}`
  const enriched = dropDuplicatedAudit(enrich(rows, await loadRefs(rows)))
  // Si quedan menos de `take` pero la consulta vino llena, hay más páginas: el cursor es la última fila leída
  const items = enriched.slice(0, take)
  const more = enriched.length > take || rows.length === take * 2 + 1
  const last = more ? (enriched.length > take ? items[items.length - 1] : rows[take * 2 - 1]) : null
  return { items, nextBefore: last ? `${new Date(last.createdAt).toISOString()}|${last.eventId}` : null }
}

// Última actividad por empresa / usuario para una página de resultados
export async function lastActivityBy(column, ids) {
  if (!ids.length) return {}
  const col = column === 'user' ? Prisma.sql`x."userId"` : Prisma.sql`x."organizationId"`
  const rows = await prisma.$queryRaw`
    SELECT ${col} AS id, MAX(x."createdAt") AS last
    FROM (${activityUnion()}) x
    WHERE ${col} IN (${Prisma.join(ids)})
    GROUP BY ${col}`
  return Object.fromEntries(rows.map(r => [r.id, r.last]))
}

// Usuarios distintos con actividad desde una fecha (login o cualquier evento)
export async function activeUserCount(since) {
  const [row] = await prisma.$queryRaw`
    SELECT COUNT(DISTINCT id)::int AS n FROM (
      SELECT x."userId" AS id FROM (${activityUnion()}) x WHERE x."createdAt" >= ${since} AND x."userId" IS NOT NULL
      UNION
      SELECT id FROM "User" WHERE "lastLoginAt" >= ${since}
    ) t`
  return row.n
}

// Eventos por período (para el gráfico de actividad)
export async function activitySeries(since, unit) {
  return prisma.$queryRaw`
    SELECT date_trunc(${unit}, x."createdAt" AT TIME ZONE 'America/Argentina/Buenos_Aires') AS bucket, COUNT(*)::int AS n
    FROM (${activityUnion()}) x
    WHERE x."createdAt" >= ${since}
    GROUP BY 1 ORDER BY 1`
}
