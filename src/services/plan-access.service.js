import prisma from '../config/db.js'
import { ACCESS_FIELDS, GRACE_DAYS, READONLY_DAYS, SUPPORT, effectivePlan, monthlyTotal, planAccess, subscriptionCovered, subscriptionOverdue, todayArg } from '../config/plans.js'
import { invalidateOrg } from './account-status.service.js'
import { mpEnabled } from './mercadopago.service.js'
import { sendPlanNoticeEmail, sendPlanEndedAdminEmail } from './plan-email.service.js'

/* Avisos de vencimiento de la prueba gratis y del plan pago (cron cada hora, de 9 a 20 h de Argentina).
     7d       → faltan 7 días o menos (solo prueba gratis: a quien paga todos los meses sería demasiado)
     1d       → falta 1 día
     end      → último día o ya vencido: arranca la gracia y se avisa también a los sysadmins
     readonly → terminó la gracia: avisa hasta cuándo puede entrar antes del bloqueo
   El dueño recibe correo y campanita; los administradores, campanita. Cada etapa sale una sola vez:
   Con suscripción activa en Mercado Pago (mpSubscriptionAt) no se envía ninguno, salvo que falle el
   cobro del mes: ahí sale «end» (no pudimos cobrar, arranca la gracia) y después «readonly».
   Organization.planNotice guarda «vencimiento:etapa» y se reserva de forma atómica antes de enviar. */

const DAY = 86400000
const STAGES = ['7d', '1d', 'end', 'readonly']
const day = d => new Date(d).toISOString().slice(0, 10)
const fmtDay = d => new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

function stageFor(a) {
  if (a.state === 'blocked') return null
  if (a.state === 'readonly') return 'readonly'
  if (a.state === 'grace' || a.daysLeft === 0) return 'end'
  if (a.daysLeft === 1) return '1d'
  if (a.daysLeft <= 7 && a.kind === 'trial') return '7d'
  return null
}

function bellText(stage, a, graceUntil) {
  if (a.kind === 'subscription' && stage === 'end') return ['No se pudo cobrar tu plan', `Mercado Pago no pudo hacer el cobro del mes. Tenés acceso completo hasta el ${fmtDay(graceUntil)}: revisá la tarjeta o pagá con otra desde «Mi plan».`]
  const what = a.kind === 'paid' ? 'El plan' : 'La prueba gratis'
  const verb = a.kind === 'paid' ? 'Renová' : 'Activá'
  if (stage === '7d') return [`${what} termina en ${a.daysLeft} días`, `Vence el ${fmtDay(a.endsAt)}. ${verb} el plan para seguir usando DanteUP sin cortes.`]
  if (stage === '1d') return [`${what} termina mañana`, `Vence el ${fmtDay(a.endsAt)}. ${verb} el plan para seguir usando DanteUP sin cortes.`]
  if (stage === 'end') return [a.state === 'active' ? `${what} termina hoy` : `${what} terminó`, `Tenés acceso completo hasta el ${fmtDay(graceUntil)}. Después vas a poder ver tus datos, pero no modificarlos.`]
  return ['Tu empresa está en modo solo lectura', `Podés ver todos tus datos, pero no crear ni modificar, hasta el ${fmtDay(a.readonlyUntil)}. Después se bloquea el acceso hasta que se haga el pago. No se borra nada.`]
}

// chargeFailed: Mercado Pago acaba de rechazar el cobro del mes (sin el aviso de MP, se detecta a los 2 días).
// skipIds: empresas cuya suscripción no se pudo consultar recién; se reintentan en la próxima corrida
export async function runPlanNotices({ orgIds, skipIds = [], chargeFailed = false } = {}) {
  const orgs = await prisma.organization.findMany({
    where: {
      status: 'active',
      OR: [{ trialEndsAt: { not: null } }, { paidUntil: { not: null } }, { mpSubscriptionAt: { not: null } }],
      id: { notIn: skipIds, ...(orgIds && { in: orgIds }) },
    },
    select: {
      id: true, name: true, planNotice: true, planIncludedUsers: true, ...ACCESS_FIELDS,
      owner: { select: { id: true, name: true, email: true, disabledAt: true } },
      memberships: { where: { status: 'active' }, select: { userId: true, role: true } },
    },
  })
  for (const org of orgs) {
    try {
      await noticeFor(org, chargeFailed)
    } catch (err) {
      console.error(`[plan] Error avisando a la empresa ${org.id}:`, err.message)
    }
  }
}

async function noticeFor(org, chargeFailed) {
  let access = planAccess(org)
  if (access.state === 'free' || access.state === 'pending') return
  if (access.kind === 'subscription' && access.state === 'active') {
    const ends = subscriptionCovered(org)
    if (Number(org.planPrice ?? 1) === 0 || ends >= todayArg() || !(chargeFailed || subscriptionOverdue(org))) return
    access = { ...access, state: 'grace', endsAt: new Date(ends) }
  }
  const stage = stageFor(access)
  if (!stage) return

  const [sentEnd, sentStage] = (org.planNotice || '').split(':')
  if (sentEnd === day(access.endsAt) && STAGES.indexOf(sentStage) >= STAGES.indexOf(stage)) return

  // La gracia corre desde que se avisa, no desde el vencimiento
  const graceUntil = stage === 'end'
    ? access.graceUntil ?? new Date(Math.max(access.endsAt.getTime(), todayArg()) + GRACE_DAYS * DAY)
    : access.graceUntil
  const planNotice = `${day(access.endsAt)}:${stage}`

  // Reserva atómica: si otro proceso ya avisó, o en el medio se activó la suscripción o entró el cobro, no se envía
  const { count } = await prisma.organization.updateMany({
    where: { id: org.id, planNotice: org.planNotice, trialEndsAt: org.trialEndsAt, paidUntil: org.paidUntil, mpSubscriptionAt: org.mpSubscriptionAt },
    data: { planNotice, ...(stage === 'end' && { planGraceUntil: graceUntil }) },
  })
  if (count === 0) return
  invalidateOrg(org.id)

  const plan = effectivePlan(org)
  const total = monthlyTotal(plan, org.memberships.length)

  if (org.owner?.email && !org.owner.disabledAt) {
    try {
      await sendPlanNoticeEmail({
        to: org.owner.email, name: org.owner.name, orgName: org.name, stage, kind: access.kind,
        daysLeft: access.daysLeft, endedAlready: access.state === 'grace',
        endsAt: access.endsAt, graceUntil, readonlyUntil: graceUntil && new Date(graceUntil.getTime() + READONLY_DAYS * DAY), monthlyTotal: total, support: SUPPORT, online: mpEnabled(),
      })
    } catch (err) {
      // No salió: se libera la reserva (y la gracia) para reintentar en la próxima corrida
      await prisma.organization.updateMany({
        where: { id: org.id, planNotice },
        data: { planNotice: org.planNotice, planGraceUntil: org.planGraceUntil },
      })
      invalidateOrg(org.id)
      throw err
    }
  }

  const [title, message] = bellText(stage, access, graceUntil)
  const managers = org.memberships.filter(m => m.role === 'owner' || m.role === 'admin')
  await prisma.notification.createMany({
    data: managers.map(m => ({ type: 'announcement', title, message, userId: m.userId, organizationId: org.id, refId: `plan_${planNotice}` })),
    skipDuplicates: true,
  })

  if (stage === 'end') {
    const admins = await prisma.user.findMany({ where: { isSystemAdmin: true, disabledAt: null }, select: { email: true } })
    if (admins.length) {
      await sendPlanEndedAdminEmail({
        to: admins.map(a => a.email).join(', '), orgId: org.id, orgName: org.name,
        ownerName: org.owner?.name, ownerEmail: org.owner?.email,
        kind: access.kind, endsAt: access.endsAt, graceUntil, monthlyTotal: total,
      })
    }
  }
}
