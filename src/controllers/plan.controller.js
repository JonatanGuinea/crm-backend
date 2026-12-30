import prisma from '../config/db.js'
import { success, fail } from '../utils/response.js'
import { SUPPORT, ACCESS_FIELDS, effectivePlan, monthlyTotal, planAccess, subscriptionInfo, trialInfo } from '../config/plans.js'
import { mpEnabled, validSignature } from '../services/mercadopago.service.js'
import { SubscriptionError, startSubscription, trialDaysFor, syncSubscription, cancelSubscription, handleNotification } from '../services/plan-subscription.service.js'

// GET /api/organizations/current/access — cualquier miembro. Lo usa el cartel de vencimiento.
// El precio y el contacto van solo al dueño y a los administradores.
export async function getMyAccess(req, res) {
  try {
    const orgId = req.user.organizationId
    if (!orgId) return success(res, 200, null)
    const [org, membership] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, ownerId: true, planIncludedUsers: true, ...ACCESS_FIELDS, _count: { select: { memberships: { where: { status: 'active' } } } } } }),
      req.membership ?? prisma.organizationMembership.findFirst({ where: { userId: req.user.id, organizationId: orgId, status: 'active' }, select: { role: true } }),
    ])
    if (!org) return fail(res, 404, 'Empresa no encontrada')
    const manages = ['owner', 'admin'].includes(membership?.role)
    const access = planAccess(org)
    // Pantalla de alta o de bloqueo: precio y, si es una empresa nueva, los días de prueba que le tocan
    const offer = manages && ['pending', 'blocked'].includes(access.state) && {
      monthlyTotal: monthlyTotal(effectivePlan(org), org._count.memberships),
      trialDays: access.state === 'pending' ? await trialDaysFor(org.ownerId) : 0,
    }
    success(res, 200, { ...access, ...(offer && { offer }), organization: org.name, manages, ...(manages && { support: SUPPORT, online: mpEnabled(), canActivate: mpEnabled() && membership.role === 'owner' }) })
  } catch (err) {
    fail(res, 500, err.message)
  }
}

// GET /api/organizations/current/plan — solo dueño y administradores (los colaboradores no lo ven).
// Solo el dueño puede pedir cambios (canRequestChange); el pedido se hace por soporte.
export async function getMyPlan(req, res) {
  try {
    const orgId = req.user.organizationId
    const [org, members] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, createdAt: true, ...ACCESS_FIELDS, planIncludedUsers: true, mpAmount: true, mpNextPaymentAt: true } }),
      prisma.organizationMembership.groupBy({ by: ['status'], where: { organizationId: orgId, status: { in: ['active', 'invited'] } }, _count: true }),
    ])
    if (!org) return fail(res, 404, 'Empresa no encontrada')

    const { catalogPrice, catalogUsers, customUsers, ...plan } = effectivePlan(org) // la nota interna nunca se envía
    const active  = members.find(m => m.status === 'active')?._count ?? 0
    const invited = members.find(m => m.status === 'invited')?._count ?? 0
    const extraUsers = Math.max(0, active - plan.includedUsers)
    // Los administradores del sistema saltean requireMembership: su rol real se busca en la empresa
    const role = req.membership?.role ?? (await prisma.organizationMembership.findFirst({
      where: { userId: req.user.id, organizationId: orgId, status: 'active' }, select: { role: true },
    }))?.role

    const trial = trialInfo(org.trialEndsAt)
    const total = monthlyTotal(plan, active)
    const { amountDue, ...subscription } = subscriptionInfo(org, total) // la diferencia de monto es interna

    success(res, 200, {
      organization: { name: org.name, since: org.createdAt },
      plan,
      trial,
      access: planAccess(org),
      subscription,
      online: mpEnabled(),
      canActivate: mpEnabled() && role === 'owner' && total > 0,
      usage: {
        activeUsers: active,
        invitedUsers: invited,
        includedUsers: plan.includedUsers,
        extraUsers,
        extraCost: Math.round(extraUsers * plan.extraUserPrice * 100) / 100,
        monthlyTotal: total,
      },
      support: SUPPORT,
      canRequestChange: role === 'owner',
    })
  } catch (err) {
    fail(res, 500, err.message)
  }
}


// ── Suscripción de Mercado Pago (solo el dueño) ──────────────────────────────
const subscription = fn => async (req, res) => {
  if (!mpEnabled()) return fail(res, 503, 'El pago en línea todavía no está disponible. Escribinos a soporte.')
  try {
    success(res, 200, await fn(req))
  } catch (err) {
    if (err instanceof SubscriptionError) return fail(res, err.status, err.message)
    console.error('[mp]', err.message)
    fail(res, 502, 'No pudimos comunicarnos con Mercado Pago. Probá de nuevo en unos minutos.')
  }
}
const isActive = org => ({ active: !!org?.mpSubscriptionAt })

// POST /api/organizations/current/subscription → { url } de Mercado Pago
export const activatePlan = subscription(req => startSubscription(req.user.organizationId, req))
// POST /api/organizations/current/subscription/sync — al volver de Mercado Pago
export const syncPlan = subscription(async req => isActive(await syncSubscription(req.user.organizationId, { req })))
// DELETE /api/organizations/current/subscription
export const cancelPlan = subscription(async req => isActive(await cancelSubscription(req.user.organizationId, req)))

// POST /api/public/mercadopago — avisos de Mercado Pago. Si falla responde 500 y MP reintenta.
export async function mercadoPagoWebhook(req, res) {
  const dataId = req.query['data.id']
  if (!mpEnabled() || typeof dataId !== 'string'
    || !validSignature({ signature: req.get('x-signature'), requestId: req.get('x-request-id'), dataId })) return res.sendStatus(401)
  try {
    await handleNotification(req.query.type || req.body?.type, dataId)
    res.sendStatus(200)
  } catch (err) {
    console.error('[mp] Error procesando un aviso:', err.message)
    res.sendStatus(err.mpStatus === 404 ? 200 : 500) // 404: no existe en esta cuenta (ej. simulador de MP)
  }
}
