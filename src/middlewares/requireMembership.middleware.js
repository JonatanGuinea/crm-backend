import prisma from '../config/db.js'
import { fail } from '../utils/response.js'
import { getOrgAccount } from '../services/account-status.service.js'

// Con el plan vencido la empresa queda en solo lectura. Lo único que se puede seguir modificando
// son los avisos propios (marcar como leído), que no son datos del negocio, y activar el plan.
const READ_METHODS = ['GET', 'HEAD', 'OPTIONS']
const READONLY_ALLOWED = /^\/api\/notifications(\/|$)|^\/api\/quotes\/[^/]+\/renewal-read$|^\/api\/organizations\/current\/subscription(\/sync)?$/

// Sin acceso (falta cargar la tarjeta, o terminó la solo lectura): solo se puede ver el plan y pagarlo
const BLOCKED_ALLOWED = /^\/api\/organizations\/current\/(access|plan|subscription(\/sync)?)$/

export const requireMembership = async (req, res, next) => {
  try {
    if (req.user.isSystemAdmin) {
      return next()
    }

    const { id, organizationId } = req.user

    if (!organizationId) {
      return fail(res, 403, 'No hay organización activa')
    }

    const membership = await prisma.organizationMembership.findFirst({
      where: {
        userId: id,
        organizationId,
        status: 'active'
      }
    })

    if (!membership) {
      return fail(res, 403, 'No perteneces a esta organización')
    }

    // Empresa suspendida desde el panel Sistema: sus miembros no pueden operar
    const account = await getOrgAccount(organizationId)
    if (account?.status === 'suspended') {
      return fail(res, 403, 'Esta organización está suspendida. Contactá al soporte de DanteUP.')
    }

    const state = account?.access.state
    if ((state === 'pending' || state === 'blocked') && !BLOCKED_ALLOWED.test(req.originalUrl.split('?')[0])) {
      return res.status(403).json({
        error: state === 'pending' ? 'Falta cargar la tarjeta para empezar la prueba gratis.' : 'El acceso está bloqueado por falta de pago. Tus datos están guardados.',
        code: 'PLAN_BLOCKED',
        data: null,
      })
    }

    if (state === 'readonly' && !READ_METHODS.includes(req.method)
      && !READONLY_ALLOWED.test(req.originalUrl.split('?')[0])) {
      return res.status(403).json({
        error: account.access.kind !== 'trial'
          ? 'El plan de la empresa venció: por ahora podés ver tus datos, pero no modificarlos.'
          : 'La prueba gratis terminó: por ahora podés ver tus datos, pero no modificarlos.',
        code: 'PLAN_READONLY',
        data: null,
      })
    }

    req.membership = membership

    next()

  } catch (error) {
    return fail(res, 500, error.message)
  }
}

// Para rutas con el id de la empresa en la URL (/organizations/:id/...). requireMembership valida la
// empresa activa del token, no la de la URL: sin este control, el dueño de una empresa podía operar
// sobre otra. Va siempre después de requireMembership.
export const requireSameOrganization = (req, res, next) => {
  if (req.user.isSystemAdmin || req.params.id === req.user.organizationId) return next()
  return fail(res, 403, 'No perteneces a esta organización')
}
