import prisma from '../config/db.js'
import { success, fail } from '../utils/response.js'
import { PLANS, DEFAULT_PLAN_ID, SUPPORT } from '../config/plans.js'

// GET /api/organizations/current/plan — solo dueño y administradores (los colaboradores no lo ven).
// Solo el dueño puede pedir cambios (canRequestChange); el pedido se hace por soporte.
export async function getMyPlan(req, res) {
  try {
    const orgId = req.user.organizationId
    const [org, members] = await Promise.all([
      prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, createdAt: true, trialEndsAt: true } }),
      prisma.organizationMembership.groupBy({ by: ['status'], where: { organizationId: orgId, status: { in: ['active', 'invited'] } }, _count: true }),
    ])
    if (!org) return fail(res, 404, 'Empresa no encontrada')

    const plan = PLANS[DEFAULT_PLAN_ID]
    const active  = members.find(m => m.status === 'active')?._count ?? 0
    const invited = members.find(m => m.status === 'invited')?._count ?? 0
    const extraUsers = Math.max(0, active - plan.includedUsers)
    // Los administradores del sistema saltean requireMembership: su rol real se busca en la empresa
    const role = req.membership?.role ?? (await prisma.organizationMembership.findFirst({
      where: { userId: req.user.id, organizationId: orgId, status: 'active' }, select: { role: true },
    }))?.role

    // Prueba gratis: vigente hasta trialEndsAt inclusive (días contados en hora de Argentina)
    let trial = null
    if (org.trialEndsAt) {
      const arg = new Date(Date.now() - 3 * 60 * 60 * 1000)
      const today = Date.UTC(arg.getUTCFullYear(), arg.getUTCMonth(), arg.getUTCDate())
      const daysLeft = Math.round((org.trialEndsAt.getTime() - today) / 86400000)
      trial = { endsAt: org.trialEndsAt, daysLeft: Math.max(0, daysLeft), active: daysLeft >= 0 }
    }

    success(res, 200, {
      organization: { name: org.name, since: org.createdAt },
      plan,
      trial,
      usage: {
        activeUsers: active,
        invitedUsers: invited,
        includedUsers: plan.includedUsers,
        extraUsers,
        extraCost: Math.round(extraUsers * plan.extraUserPrice * 100) / 100,
        monthlyTotal: Math.round((plan.monthlyPrice + extraUsers * plan.extraUserPrice) * 100) / 100,
      },
      support: SUPPORT,
      canRequestChange: role === 'owner',
    })
  } catch (err) {
    fail(res, 500, err.message)
  }
}
