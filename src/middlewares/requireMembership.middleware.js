import prisma from '../config/db.js'
import { fail } from '../utils/response.js'
import { getOrgStatus } from '../services/account-status.service.js'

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
    if (await getOrgStatus(organizationId) === 'suspended') {
      return fail(res, 403, 'Esta organización está suspendida. Contactá al soporte de DanteUP.')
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
