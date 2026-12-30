import prisma from '../config/db.js'
import { TRIAL_DAYS, effectivePlan, monthlyTotal, planAccess, todayArg } from '../config/plans.js'
import { invalidateOrg } from './account-status.service.js'
import { logAudit } from './audit.service.js'
import * as mp from './mercadopago.service.js'
import { runPlanNotices } from './plan-access.service.js'

/* Suscripción de cada empresa a DanteUP, cobrada por Mercado Pago.
   La fuente de verdad es siempre la API de MP: los avisos (webhook), la vuelta del pago y el cron solo
   disparan una sincronización, nunca se confía en lo que traen.
     authorized        → mpSubscriptionAt: sin vencimiento, avisos ni bloqueo, salvo que falle el cobro
                         del mes: aviso, gracia, solo lectura y bloqueo hasta que entre el pago
     paused, cancelled → rige paidUntil (un mes desde el último cobro) y después avisos, gracia y solo lectura */

const DAY = 86400000
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173'
// Adónde vuelve Mercado Pago después de cargar la tarjeta: en producción, la página de gracias de la landing
const BACK_URL = process.env.MP_BACK_URL
  || (process.env.NODE_ENV === 'production' ? 'https://danteup.com/contratacion/gracias/' : `${FRONTEND_URL}/profile?suscripcion=ok`)

export class SubscriptionError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

const SELECT = {
  id: true, name: true, ownerId: true, planRequired: true, trialEndsAt: true, paidUntil: true, planGraceUntil: true, planPrice: true, planIncludedUsers: true,
  mpSubscriptionAt: true, mpPlanId: true, mpPreapprovalId: true, mpAmount: true, mpNextPaymentAt: true,
  _count: { select: { memberships: { where: { status: 'active' } } } },
}
const load = id => prisma.organization.findUnique({ where: { id }, select: SELECT })
const totalOf = org => monthlyTotal(effectivePlan(org), org._count.memberships)

// Último día cubierto por un cobro: un mes menos un día, en fecha de Argentina
function coveredUntil(chargedAt) {
  if (!chargedAt) return null
  const d = new Date(new Date(chargedAt).getTime() - 3 * 3600000)
  const lastOfNext = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).getUTCDate()
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(d.getUTCDate(), lastOfNext)) - DAY)
}

// La prueba gratis es una sola por dueño: con otra empresa, el primer cobro es en el momento
export async function trialDaysFor(ownerId) {
  const [user, orgs] = await Promise.all([
    prisma.user.findUnique({ where: { id: ownerId }, select: { trialUsedAt: true } }),
    prisma.organization.count({ where: { ownerId, trialEndsAt: { not: null } } }),
  ])
  return user?.trialUsedAt || orgs ? 0 : TRIAL_DAYS
}

// Empresa nueva que acaba de cargar la tarjeta: último día de la prueba que le dio MP (null si no tiene)
async function newTrialEnd(org, pre) {
  if (!org.planRequired || org.trialEndsAt || org.paidUntil) return null
  const planId = pre.preapproval_plan_id ?? org.mpPlanId
  const trial = pre.auto_recurring?.free_trial ?? (planId ? (await mp.getPlan(planId)).auto_recurring?.free_trial : null)
  if (!trial?.frequency) return null
  const since = new Date(new Date(pre.date_created ?? Date.now()).getTime() - 3 * 3600000).setUTCHours(0, 0, 0, 0)
  return new Date(since + (trial.frequency - 1) * DAY)
}

// Guarda en la empresa lo que dice MP de su suscripción
async function apply(org, pre, { chargedAt, req } = {}) {
  const active = pre.status === 'authorized'
  if (!active && !org.mpPreapprovalId) return org
  const covered = [org.paidUntil, coveredUntil(chargedAt), coveredUntil(pre.summarized?.last_charged_date)].filter(Boolean)
  let paidUntil = covered.length ? new Date(Math.max(...covered)) : null
  // Sin prueba ni cobros quedaría «sin control»: al cortarse, vence hoy
  if (!active && !paidUntil && !org.trialEndsAt) paidUntil = new Date(todayArg())
  const was = !!org.mpSubscriptionAt
  const trialEnd = active && !was ? await newTrialEnd(org, pre) : null
  const { count } = await prisma.organization.updateMany({
    where: { id: org.id, mpPreapprovalId: org.mpPreapprovalId, mpSubscriptionAt: org.mpSubscriptionAt },
    data: {
      paidUntil,
      ...(trialEnd && { trialEndsAt: trialEnd }),
      mpPreapprovalId: pre.status === 'cancelled' ? null : String(pre.id),
      mpSubscriptionAt: active ? org.mpSubscriptionAt ?? new Date() : null,
      mpAmount: active ? pre.auto_recurring?.transaction_amount ?? org.mpAmount : null,
      mpNextPaymentAt: active && pre.next_payment_date ? new Date(pre.next_payment_date) : null,
      // Al cortarse se conserva la gracia en curso: si MP pausa tras un cobro fallido, no arranca otra
      ...(active && !was && { planGraceUntil: null, planNotice: null }),
    },
  })
  invalidateOrg(org.id)
  if (count && trialEnd) await prisma.user.updateMany({ where: { id: org.ownerId, trialUsedAt: null }, data: { trialUsedAt: new Date() } })
  if (count && active !== was) {
    await logAudit({ req, organizationId: org.id, action: active ? 'plan.subscription_on' : 'plan.subscription_off', entity: 'organization', entityId: org.id, meta: { preapprovalId: String(pre.id), status: pre.status, amount: pre.auto_recurring?.transaction_amount ?? null } })
  }
  return load(org.id)
}

/* preapprovalId: suscripción de un aviso, ya verificada como de esta empresa. chargedAt: fecha de su cobro aprobado. */
export async function syncSubscription(orgId, { preapprovalId, chargedAt, req } = {}) {
  let org = await load(orgId)
  if (!org || !mp.mpEnabled() || (!org.mpPlanId && !org.mpPreapprovalId && !preapprovalId)) return org

  const current = org.mpPreapprovalId ? await mp.getPreapproval(org.mpPreapprovalId) : null
  const other = preapprovalId && preapprovalId !== org.mpPreapprovalId ? await mp.getPreapproval(preapprovalId) : null
  if (current) org = await apply(org, current, { chargedAt: other ? null : chargedAt, req })
  if (current?.status === 'authorized') {
    if (other?.status === 'authorized') {
      // Alguien se suscribió dos veces: queda la primera
      await mp.cancelPreapproval(other.id)
      await logAudit({ req, organizationId: org.id, action: 'plan.subscription_duplicate', entity: 'organization', entityId: org.id, meta: { preapprovalId: String(other.id), charged: !!chargedAt } })
    }
    return org
  }
  const found = other ?? (org.mpPlanId ? (await mp.searchPlanSubscriptions(org.mpPlanId)).find(p => p.status === 'authorized') : null)
  return found?.status === 'authorized' ? apply(org, found, { chargedAt, req }) : org
}

// Devuelve el enlace de Mercado Pago para suscribirse
export async function startSubscription(orgId, req) {
  let org = await syncSubscription(orgId, { req })
  if (org.mpSubscriptionAt && planAccess(org).state === 'active') throw new SubscriptionError(409, 'El plan ya está activo.')
  const amount = totalOf(org)
  if (amount <= 0) throw new SubscriptionError(400, 'Tu plan es sin cargo: no hace falta activarlo.')
  // Falló el cobro del mes: se corta y se paga con una suscripción nueva (otra tarjeta)
  if (org.mpSubscriptionAt) org = await cancelSubscription(orgId, req)
  // Pausada por falta de cobro: se reemplaza por una nueva
  if (org.mpPreapprovalId) await mp.cancelPreapproval(org.mpPreapprovalId)

  const covered = Math.max(org.trialEndsAt?.getTime() ?? 0, org.paidUntil?.getTime() ?? 0)
  const freeDays = planAccess(org).state === 'pending'
    ? await trialDaysFor(org.ownerId)
    : Math.max(0, Math.round((covered - todayArg()) / DAY) + 1)

  const old = org.mpPlanId ? await mp.getPlan(org.mpPlanId).catch(() => null) : null
  const r = old?.auto_recurring
  if (old?.status === 'active' && Number(r.transaction_amount) === amount && (r.free_trial?.frequency ?? 0) === freeDays) return { url: old.init_point }

  const plan = await mp.createPlan({
    reason: `DanteUP · ${org.name}`, amount, freeDays, reference: org.id,
    backUrl: BACK_URL,
  })
  const { count } = await prisma.organization.updateMany({
    where: { id: org.id, mpPlanId: org.mpPlanId, mpSubscriptionAt: null },
    data: { mpPlanId: plan.id, mpPreapprovalId: null },
  })
  const discard = count ? (old?.status === 'active' ? old.id : null) : plan.id
  if (discard) await mp.cancelPlan(discard).catch(e => console.error('[mp] No se pudo cancelar el plan', discard, e.message))
  if (!count) throw new SubscriptionError(409, 'Ya se estaba activando el plan. Probá de nuevo.')
  return { url: plan.init_point }
}

export async function cancelSubscription(orgId, req) {
  const org = await syncSubscription(orgId, { req })
  if (!org.mpPreapprovalId) throw new SubscriptionError(409, 'No hay una suscripción activa.')
  const pre = await mp.cancelPreapproval(org.mpPreapprovalId)
  if (org.mpPlanId) await mp.cancelPlan(org.mpPlanId).catch(e => console.error('[mp] No se pudo cancelar el plan', org.mpPlanId, e.message))
  return apply(org, { summarized: null, ...pre, id: org.mpPreapprovalId, status: 'cancelled' }, { req })
}

// Antes de borrar una empresa: que no quede una suscripción cobrando
export async function stopBeforeDelete(orgId) {
  const org = await load(orgId)
  if (!org?.mpPlanId && !org?.mpPreapprovalId) return
  if (!mp.mpEnabled()) throw new SubscriptionError(503, 'La empresa tiene una suscripción y Mercado Pago no está configurado.')
  const synced = await syncSubscription(orgId)
  if (synced.mpPreapprovalId) await cancelSubscription(orgId)
  else await mp.cancelPlan(org.mpPlanId).catch(() => {})
}

// Panel Sistema: lleva el monto de MP al precio vigente (precio especial o usuarios adicionales)
export async function updateSubscriptionAmount(orgId) {
  const org = await syncSubscription(orgId)
  if (!org?.mpSubscriptionAt || !org.mpPlanId) throw new SubscriptionError(409, 'La empresa no tiene una suscripción activa.')
  const amount = totalOf(org)
  if (amount <= 0) throw new SubscriptionError(400, 'El plan quedó sin cargo: hay que cancelar la suscripción, no cambiar el monto.')
  const plan = await mp.updatePlanAmount(org.mpPlanId, amount)
  await prisma.organization.update({ where: { id: orgId }, data: { mpAmount: plan.auto_recurring.transaction_amount } })
  return { before: Number(org.mpAmount), after: amount }
}

/* Aviso de Mercado Pago. MP casi siempre manda solo «payment»: el cobro de una suscripción se reconoce
   por point_of_interaction.transaction_data.subscription_id. */
export async function handleNotification(topic, dataId) {
  let preapprovalId, chargedAt, rejected
  if (topic === 'payment') {
    const p = await mp.getPayment(dataId)
    preapprovalId = p.point_of_interaction?.transaction_data?.subscription_id
    if (p.status === 'approved') chargedAt = p.date_approved ?? p.date_created
    rejected = p.status === 'rejected'
  } else if (topic === 'subscription_preapproval') preapprovalId = dataId
  else if (topic === 'subscription_authorized_payment') {
    const ap = await mp.getAuthorizedPayment(dataId)
    preapprovalId = ap.preapproval_id
    rejected = ap.payment?.status === 'rejected'
  }
  if (!preapprovalId) return
  preapprovalId = String(preapprovalId)

  let org = await prisma.organization.findFirst({ where: { mpPreapprovalId: preapprovalId }, select: { id: true } })
  if (!org) {
    const { preapproval_plan_id: planId } = await mp.getPreapproval(preapprovalId)
    if (!planId) return
    org = await prisma.organization.findFirst({ where: { mpPlanId: planId }, select: { id: true } })
    // Se suscribió con un enlace anterior, ya reemplazado: el plan guarda la empresa
    const ref = org ? null : (await mp.getPlan(planId)).external_reference
    if (ref) org = await prisma.organization.findUnique({ where: { id: String(ref) }, select: { id: true } })
  }
  if (!org) return
  const synced = await syncSubscription(org.id, { preapprovalId, chargedAt })
  // Falló el cobro del mes: se avisa en el momento (mismo interruptor que los demás avisos)
  if (rejected && synced?.mpPreapprovalId === preapprovalId && process.env.PLAN_NOTICES === 'on') await runPlanNotices({ orgIds: [org.id], chargeFailed: true })
}

// Cron: por si se perdió un aviso. Devuelve las empresas que no se pudieron consultar.
export async function syncAllSubscriptions() {
  if (!mp.mpEnabled()) return []
  const orgs = await prisma.organization.findMany({ where: { OR: [{ mpPlanId: { not: null } }, { mpPreapprovalId: { not: null } }] }, select: { id: true } })
  const failed = []
  for (const { id } of orgs) {
    try { await syncSubscription(id) } catch (err) { failed.push(id); console.error('[mp] No se pudo consultar la suscripción de', id, err.message) }
  }
  return failed
}
