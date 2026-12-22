import { Router } from 'express'
import prisma from '../config/db.js'
import { success, fail } from '../utils/response.js'
import { buildPdf } from '../utils/buildPdf.js'
import { notify } from '../services/notifications.service.js'
import { syncQuoteMovements } from '../services/finances.service.js'
import { applyDefaultTasks } from '../services/default-tasks.service.js'
import { mercadoPagoWebhook } from '../controllers/plan.controller.js'

const router = Router()

router.post('/mercadopago', mercadoPagoWebhook)

// La validez incluye el día de validUntil; vence desde el día siguiente (hora Argentina).
// Cubre el intervalo hasta que el cron pase el presupuesto a "expired".
function isPastValidity(validUntil) {
  if (!validUntil) return false
  const arg      = new Date(Date.now() - 3 * 60 * 60 * 1000)
  const todayArg = new Date(Date.UTC(arg.getUTCFullYear(), arg.getUTCMonth(), arg.getUTCDate(), 0, 0, 0, 0))
  return new Date(validUntil) < todayArg
}

const quotePublicInclude = {
  items: true,
  images: { orderBy: { order: 'asc' } },
  quoteNotes: { orderBy: { order: 'asc' } },
  installments: { orderBy: { number: 'asc' } },
  client: { select: { id: true, name: true, email: true, phone: true, company: true, address: true, city: true, province: true, postalCode: true, cuit: true, website: true } },
  project: { select: { id: true, title: true } },
  organization: { select: { id: true, name: true, cuit: true, email: true, website: true, phone: true, address: true, city: true, province: true, postalCode: true, logo: true, signature: true, signatureOwnerName: true, brandPrimary: true, brandSecondary: true } }
}

router.get('/quotes/:id', async (req, res) => {
  try {
    const { id } = req.params
    const quote = await prisma.quote.findUnique({ where: { id }, include: quotePublicInclude })
    if (!quote) return fail(res, 404, 'Presupuesto no encontrado')
    return success(res, 200, quote)
  } catch (error) {
    return fail(res, 500, error.message)
  }
})

router.post('/quotes/:id/confirm', async (req, res) => {
  try {
    const { id } = req.params
    const quote = await prisma.quote.findUnique({
      where: { id },
      select: {
        id: true, status: true, number: true, title: true, clientId: true, projectId: true,
        total: true, currency: true, validUntil: true,
        client: { select: { name: true, phone: true, company: true } },
        potentialClientName: true, potentialClientEmail: true, potentialClientPhone: true, potentialClientCompany: true,
        potentialProjectTitle: true,
        organizationId: true, createdById: true,
      }
    })

    if (!quote) return fail(res, 404, 'Presupuesto no encontrado')
    if (quote.status === 'signed')   return fail(res, 400, 'El presupuesto ya fue firmado')
    if (quote.status === 'approved') return fail(res, 400, 'El presupuesto ya fue confirmado')
    if (quote.status === 'rejected') return fail(res, 400, 'El presupuesto fue rechazado')
    if (quote.status === 'expired' || isPastValidity(quote.validUntil)) return fail(res, 400, 'El presupuesto ha expirado')

    const updateData = { status: 'signed' }

    const { name, company, email, phone, website, cuit, address, province, city, postalCode, notes, signature } = req.body

    if (!quote.clientId && quote.potentialClientName) {
      const newClient = await prisma.client.create({
        data: {
          name:           name    || quote.potentialClientName,
          email:          email   || quote.potentialClientEmail   || null,
          phone:          phone   || quote.potentialClientPhone   || null,
          company:        company || quote.potentialClientCompany || null,
          website:        website    || null,
          cuit:           cuit       || null,
          address:        address    || null,
          province:       province   || null,
          city:           city       || null,
          postalCode:     postalCode || null,
          notes:          notes      || null,
          organizationId: quote.organizationId,
          createdById:    quote.createdById,
        }
      })
      updateData.clientId = newClient.id

      await prisma.clientHistory.create({
        data: {
          clientId:       newClient.id,
          userId:         quote.createdById,
          action:         'created',
          detail:         'Creado desde presupuesto firmado por el cliente',
          organizationId: quote.organizationId,
        }
      })
    }

    if (signature) {
      updateData.clientSignature = signature
      updateData.clientSignedAt  = new Date()
    }

    // Crear proyecto automáticamente si no hay uno vinculado y hay cliente
    const projectClientId = updateData.clientId || quote.clientId
    if (!quote.projectId && projectClientId) {
      const projectTitle    = quote.potentialProjectTitle || quote.title
      const newProject = await prisma.project.create({
        data: {
          title:          projectTitle,
          status:         'approved',
          clientId:       projectClientId,
          organizationId: quote.organizationId,
          createdById:    quote.createdById,
        }
      })
      updateData.projectId             = newProject.id
      updateData.potentialProjectTitle = null

      await prisma.projectHistory.create({
        data: {
          projectId:      newProject.id,
          userId:         quote.createdById,
          action:         'created',
          detail:         'Creado desde presupuesto firmado por el cliente',
          organizationId: quote.organizationId,
        }
      })

      await applyDefaultTasks(newProject.id, quote.organizationId, quote.createdById)
    }

    const resolvedClientId = updateData.clientId || quote.clientId || null

    await prisma.quote.update({ where: { id }, data: updateData })

    // Sincronizar movimientos financieros respetando el plan de cuotas
    try {
      const installments = await prisma.installment.findMany({
        where: { quoteId: quote.id, organizationId: quote.organizationId },
        orderBy: { number: 'asc' },
      })
      await syncQuoteMovements(quote.id, quote.organizationId, installments, quote.createdById)
    } catch (err) {
      console.error('[finances] Error sincronizando movimientos pendientes:', err.message)
    }

    await prisma.quoteHistory.create({
      data: {
        quoteId:        id,
        userId:         quote.createdById,
        action:         'status_changed',
        detail:         'Enviado → Firmado',
        organizationId: quote.organizationId,
      }
    })

    // Notificar a owners y admins
    const clientName    = quote.client?.name    || name    || quote.potentialClientName || 'Cliente'
    const clientCompany = quote.client?.company || company || quote.potentialClientCompany || null
    const clientPhone   = ((quote.client?.phone || phone || quote.potentialClientPhone || '')).replace(/\D/g, '')
    const numStr        = String(quote.number).padStart(3, '0')
    const displayName   = clientCompany ? `${clientCompany} (${clientName})` : clientName

    const members = await prisma.organizationMembership.findMany({
      where: { organizationId: quote.organizationId, status: 'active', role: { in: ['owner', 'admin'] } },
      select: { userId: true }
    })

    await Promise.all(members.map(m =>
      notify({
        type:    'quote_approved',
        title:   'Presupuesto confirmado',
        message: `${displayName} confirmó y firmó el presupuesto #${numStr} — ${quote.title}`,
        metadata: JSON.stringify({
          phone:       clientPhone || null,
          clientName,
          clientCompany,
          quoteNumber: numStr,
          quoteTitle:  quote.title,
        }),
        userId: m.userId,
        orgId:  quote.organizationId,
        refId:  quote.id
      })
    ))

    return success(res, 200, { message: 'Presupuesto confirmado exitosamente' })
  } catch (error) {
    return fail(res, 500, error.message)
  }
})

// El cliente pide un presupuesto actualizado desde el link de uno vencido.
// Se registra una sola vez por presupuesto (flag atómico) y se avisa a dueños y admins.
router.post('/quotes/:id/request-renewal', async (req, res) => {
  try {
    const { id } = req.params
    const quote = await prisma.quote.findUnique({
      where: { id },
      select: {
        id: true, status: true, number: true, title: true, validUntil: true, organizationId: true, createdById: true,
        client: { select: { name: true, phone: true, company: true } },
        potentialClientName: true, potentialClientPhone: true, potentialClientCompany: true,
      }
    })
    if (!quote) return fail(res, 404, 'Presupuesto no encontrado')

    const expired = quote.status === 'expired' ||
      (['draft', 'sent'].includes(quote.status) && isPastValidity(quote.validUntil))
    if (!expired) return fail(res, 400, 'Este presupuesto no está vencido')

    const { count } = await prisma.quote.updateMany({
      where: { id, renewalRequestedAt: null },
      data:  { renewalRequestedAt: new Date() },
    })
    if (count === 0) return success(res, 200, { message: 'La solicitud ya fue enviada', alreadyRequested: true })

    // Si está "Enviado" pero ya pasó la validez y el job horario todavía no lo venció, se vence ahora
    // (mismas reglas que el job: solo desde "sent"), así queda listo para Reactivar.
    if (quote.status === 'sent' && isPastValidity(quote.validUntil)) {
      const exp = await prisma.quote.updateMany({ where: { id, status: 'sent' }, data: { status: 'expired' } })
      if (exp.count > 0) {
        await prisma.quoteHistory.create({
          data: { quoteId: id, userId: quote.createdById, action: 'auto_expired', organizationId: quote.organizationId },
        })
      }
    }

    const clientName    = quote.client?.name    || quote.potentialClientName || 'Cliente'
    const clientCompany = quote.client?.company || quote.potentialClientCompany || null
    const clientPhone   = (quote.client?.phone  || quote.potentialClientPhone || '').replace(/\D/g, '')
    const numStr        = String(quote.number).padStart(3, '0')
    const displayName   = clientCompany ? `${clientCompany} (${clientName})` : clientName

    const members = await prisma.organizationMembership.findMany({
      where: { organizationId: quote.organizationId, status: 'active', role: { in: ['owner', 'admin'] } },
      select: { userId: true }
    })

    await Promise.all(members.map(m =>
      notify({
        type:    'quote_renewal_requested',
        title:   'Piden un presupuesto actualizado',
        message: `${displayName} pidió una versión actualizada del presupuesto vencido #${numStr} — ${quote.title}`,
        metadata: JSON.stringify({
          phone:       clientPhone || null,
          clientName,
          clientCompany,
          quoteNumber: numStr,
          quoteTitle:  quote.title,
        }),
        userId: m.userId,
        orgId:  quote.organizationId,
        refId:  quote.id,
        reactivate: true,
      })
    ))

    return success(res, 200, { message: 'Solicitud enviada' })
  } catch (error) {
    return fail(res, 500, error.message)
  }
})

router.post('/quotes/:id/reject', async (req, res) => {
  try {
    const { id } = req.params
    const { reason } = req.body

    const quote = await prisma.quote.findUnique({
      where: { id },
      select: {
        id: true, status: true, number: true, title: true, validUntil: true,
        organizationId: true, createdById: true,
        client: { select: { name: true, phone: true, company: true } },
        potentialClientName: true, potentialClientPhone: true, potentialClientCompany: true
      }
    })

    if (!quote) return fail(res, 404, 'Presupuesto no encontrado')
    if (quote.status === 'rejected') return fail(res, 400, 'El presupuesto ya fue rechazado')
    if (quote.status === 'signed')   return fail(res, 400, 'El presupuesto ya fue firmado')
    if (quote.status === 'expired' || isPastValidity(quote.validUntil)) return fail(res, 400, 'El presupuesto ha expirado')
    if (!['draft', 'sent'].includes(quote.status)) return fail(res, 400, 'Este presupuesto no puede ser rechazado')

    const trimmedReason = reason?.trim() || null

    await prisma.quote.update({
      where: { id },
      data: { status: 'rejected', rejectionReason: trimmedReason }
    })

    // Notificar a todos los miembros activos de la organización
    const clientName    = quote.client?.name    || quote.potentialClientName || 'Cliente'
    const clientCompany = quote.client?.company || quote.potentialClientCompany || null
    const clientPhone   = (quote.client?.phone  || quote.potentialClientPhone || '').replace(/\D/g, '')
    const numStr        = String(quote.number).padStart(3, '0')
    const displayName   = clientCompany ? `${clientCompany} (${clientName})` : clientName

    const members = await prisma.organizationMembership.findMany({
      where: { organizationId: quote.organizationId, status: 'active', role: { in: ['owner', 'admin'] } },
      select: { userId: true }
    })

    await Promise.all(members.map(m =>
      notify({
        type:    'quote_rejected',
        title:   'Presupuesto rechazado',
        message: `${displayName} rechazó el presupuesto #${numStr} — ${quote.title}`,
        metadata: JSON.stringify({
          phone:       clientPhone || null,
          clientName,
          clientCompany,
          quoteNumber: numStr,
          quoteTitle:  quote.title,
          reason:      trimmedReason
        }),
        userId: m.userId,
        orgId:  quote.organizationId,
        refId:  quote.id
      })
    ))

    return success(res, 200, { message: 'Presupuesto rechazado' })
  } catch (error) {
    return fail(res, 500, error.message)
  }
})

router.get('/quotes/:id/pdf', async (req, res) => {
  try {
    const { id } = req.params
    const quote = await prisma.quote.findUnique({ where: { id }, include: quotePublicInclude })
    if (!quote) return fail(res, 404, 'Presupuesto no encontrado')

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="presupuesto-${quote.number}.pdf"`)

    const doc = await buildPdf('quote', quote)
    doc.pipe(res)
  } catch (error) {
    return fail(res, 500, error.message)
  }
})

export default router
