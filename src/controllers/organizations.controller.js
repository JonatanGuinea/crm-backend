import { stopBeforeDelete } from '../services/plan-subscription.service.js'
import prisma from '../config/db.js'
import { TRIAL_DAYS, todayArg } from '../config/plans.js'
import { mpEnabled } from '../services/mercadopago.service.js'
import { success, fail } from '../utils/response.js'
import { seedDefaultCategories } from './financial-categories.controller.js'
import { toWebp } from '../utils/toWebp.js'
import { uploadFile, deleteFile } from '../config/supabase.js'

// Empresa nueva: sin acceso hasta cargar la tarjeta en Mercado Pago. Si el cobro no está configurado, arranca la prueba igual.
const newOrgPlan = () => (mpEnabled() ? { planRequired: true } : { trialEndsAt: new Date(todayArg() + (TRIAL_DAYS - 1) * 86400000) })

export const createOrganization = async (req, res) => {
  try {
    const { name, cuit, email, website, phone, address, city, province, postalCode, defaultCurrency } = req.body
    const userId = req.user.id

    if (!name) {
      return fail(res, 400, 'El nombre es requerido')
    }

    const organizationsCount = await prisma.organizationMembership.count({
      where: { userId, role: 'owner' }
    })

    if (organizationsCount >= 5) {
      return fail(res, 403, 'Tu plan solo permite cinco organizaciones')
    }

    let baseSlug = name
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^\w-]+/g, '')

    let slug = baseSlug
    let counter = 1

    while (await prisma.organization.findFirst({ where: { slug } })) {
      slug = `${baseSlug}-${counter++}`
    }

    const organization = await prisma.organization.create({
      data: {
        name, ownerId: userId, slug, ...newOrgPlan(),
        cuit:            cuit?.trim()    || null,
        email:           email?.trim()   || null,
        website:         website?.trim() || null,
        phone:           phone?.trim()    || null,
        address:         address?.trim()  || null,
        city:            city?.trim()       || null,
        province:        province?.trim()   || null,
        postalCode:      postalCode?.trim() || null,
        defaultCurrency: ['USD', 'ARS'].includes(defaultCurrency) ? defaultCurrency : 'ARS',
      }
    })

    await prisma.organizationMembership.create({
      data: {
        userId,
        organizationId: organization.id,
        role: 'owner',
        status: 'active'
      }
    })

    const cashAccount = await prisma.cashAccount.create({
      data: {
        orgId: organization.id,
        name: 'Caja principal',
        type: 'cash',
        currency: organization.defaultCurrency,
      }
    })

    const updatedOrg = await prisma.organization.update({
      where: { id: organization.id },
      data: { defaultCashAccountId: cashAccount.id }
    })

    await seedDefaultCategories(organization.id)

    return success(res, 201, updatedOrg)

  } catch (error) {
    return fail(res, 500, error.message)
  }
}

export const getOrganizations = async (req, res) => {
  try {
    const userId = req.user.id

    const memberships = await prisma.organizationMembership.findMany({
      where: { userId, status: 'active' },
      include: { organization: { select: { id: true, name: true, plan: true, cuit: true, email: true, website: true, phone: true, address: true, city: true, province: true, postalCode: true, logo: true, defaultCurrency: true, defaultCashAccountId: true, signature: true, signatureOwnerName: true, brandPrimary: true, brandSecondary: true } } }
    })

    if (memberships.length === 0) {
      return success(res, 200, [])
    }

    const organizations = memberships.map(m => ({
      id:      m.organization.id,
      name:    m.organization.name,
      plan:    m.organization.plan,
      cuit:    m.organization.cuit,
      email:   m.organization.email,
      website: m.organization.website,
      phone:   m.organization.phone,
      address:  m.organization.address,
      city:       m.organization.city,
      province:   m.organization.province,
      postalCode: m.organization.postalCode,
      logo:               m.organization.logo,
      defaultCurrency:      m.organization.defaultCurrency,
      defaultCashAccountId: m.organization.defaultCashAccountId,
      signature:            m.organization.signature,
      signatureOwnerName:   m.organization.signatureOwnerName,
      brandPrimary:         m.organization.brandPrimary,
      brandSecondary:       m.organization.brandSecondary,
      role:                 m.role
    }))

    return success(res, 200, organizations)

  } catch (error) {
    return fail(res, 500, error.message)
  }
}

export const getOrganizationBySlug = async (req, res) => {
  try {
    const { slug } = req.params

    // Solo empresas propias (para el resto, 404: no se revela si existe). La nota interna nunca se envía.
    const organization = await prisma.organization.findFirst({
      where: {
        slug,
        ...(!req.user.isSystemAdmin && { memberships: { some: { userId: req.user.id, status: 'active' } } }),
      },
      omit: { planNote: true },
    })

    if (!organization) {
      return fail(res, 404, 'Organización no encontrada')
    }

    return success(res, 200, organization)
  } catch (error) {
    return fail(res, 500, error.message)
  }
}

export const updateOrganization = async (req, res) => {
  try {
    const { id } = req.params
    const { name, cuit, email, website, phone, address, city, province, postalCode, defaultCurrency, signature, signatureOwnerName, brandPrimary, brandSecondary } = req.body

    if (name !== undefined && !name?.trim()) {
      return fail(res, 400, 'El nombre es requerido')
    }

    const updates = {
      ...(name !== undefined && { name: name.trim() }),
      ...(cuit               !== undefined && { cuit:               cuit?.trim()               || null }),
      ...(email              !== undefined && { email:              email?.trim()              || null }),
      ...(website            !== undefined && { website:            website?.trim()            || null }),
      ...(phone              !== undefined && { phone:              phone?.trim()              || null }),
      ...(address            !== undefined && { address:            address?.trim()            || null }),
      ...(city               !== undefined && { city:               city?.trim()               || null }),
      ...(province           !== undefined && { province:           province?.trim()           || null }),
      ...(postalCode         !== undefined && { postalCode:         postalCode?.trim()         || null }),
      ...(signatureOwnerName !== undefined && { signatureOwnerName: signatureOwnerName?.trim() || null }),
      ...(brandPrimary       !== undefined && { brandPrimary:       brandPrimary              || null }),
      ...(brandSecondary     !== undefined && { brandSecondary:     brandSecondary            || null }),
      ...(defaultCurrency    !== undefined && { defaultCurrency:    ['USD', 'ARS'].includes(defaultCurrency) ? defaultCurrency : undefined }),
      ...(signature          !== undefined && { signature:          signature                 || null }),
    }

    if (name !== undefined) {
      const newSlug = name.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\w-]+/g, '')
      const slugConflict = await prisma.organization.findFirst({ where: { slug: newSlug, NOT: { id } } })
      updates.slug = slugConflict ? `${newSlug}-${Date.now()}` : newSlug
    }

    const organization = await prisma.organization.update({
      where: { id },
      data: updates,
      select: { id: true, name: true, slug: true, plan: true, cuit: true, email: true, website: true, phone: true, address: true, city: true, province: true, postalCode: true, logo: true, defaultCurrency: true, brandPrimary: true, brandSecondary: true, updatedAt: true }
    })

    return success(res, 200, organization)

  } catch (error) {
    if (error.code === 'P2025') {
      return fail(res, 404, 'Organización no encontrada')
    }
    return fail(res, 500, error.message)
  }
}

export const deleteOrganization = async (req, res) => {
  try {
    const { id } = req.params

    if (!req.user.isSystemAdmin) {
      const membership = await prisma.organizationMembership.findFirst({
        where: { userId: req.user.id, organizationId: id, status: 'active', role: 'owner' }
      })
      if (!membership) return fail(res, 403, 'Solo el dueño puede eliminar la organización')
    }

    const org = await prisma.organization.findUnique({ where: { id } })
    if (!org) return fail(res, 404, 'Organización no encontrada')

    // Primero se corta la suscripción: borrada la empresa, Mercado Pago seguiría cobrando
    try {
      await stopBeforeDelete(id)
    } catch (err) {
      console.error('[mp] No se borró la empresa', id, err.message)
      return fail(res, 502, 'No se pudo cancelar la suscripción en Mercado Pago, así que no se eliminó la organización. Probá de nuevo.')
    }

    // Cascade manual en orden de dependencias
    await prisma.$executeRawUnsafe(`DELETE FROM "CashMovement"           WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "CashAccount"            WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "FinancialCategory"      WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Notification"           WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "StockMovement"          WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Product"                WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "ProductCategory"        WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Supplier"               WHERE "orgId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Expense"                WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "TaskHistory"            WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Task"                   WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "ProjectHistory"         WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "ProjectMember"          WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "QuoteHistory"           WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "QuoteItem"              WHERE "quoteId" IN (SELECT id FROM "Quote" WHERE "organizationId" = $1)`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Installment"            WHERE "quoteId" IN (SELECT id FROM "Quote" WHERE "organizationId" = $1)`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Quote"                  WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Project"                WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "ClientHistory"          WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "Client"                 WHERE "organizationId" = $1`, id)
    await prisma.$executeRawUnsafe(`DELETE FROM "OrganizationMembership" WHERE "organizationId" = $1`, id)
    await prisma.organization.delete({ where: { id } })

    return success(res, 200, { message: 'Organización eliminada correctamente' })

  } catch (error) {
    return fail(res, 500, error.message)
  }
}

export const uploadOrgLogo = async (req, res) => {
  try {
    const { id } = req.params
    if (!req.file) return fail(res, 400, 'No se recibió ninguna imagen')

    const current = await prisma.organization.findFirst({ where: { id }, select: { logo: true } })
    if (current?.logo) await deleteFile(current.logo)

    const { buffer, name, mimetype } = await toWebp(req.file)
    const url = await uploadFile(buffer, name, mimetype)

    const org = await prisma.organization.update({
      where: { id },
      data: { logo: url },
      select: { id: true, logo: true }
    })

    return success(res, 200, org)
  } catch (error) {
    return fail(res, 500, error.message)
  }
}
