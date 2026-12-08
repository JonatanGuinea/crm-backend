// Catálogo de planes de DanteUP (sección «Mi plan» del perfil).
// Hoy todas las empresas están en la Beta paga con precio fundador. Fuente: danteup-landing/src/sitio.ts
// (OFERTA_BETA). Si cambia el precio o se suman planes, actualizar acá y en la landing.
// Organization.plan (free/pro/enterprise) NO se usa para esto: es un dato viejo sin efecto.

export const PLANS = {
  beta_fundador: {
    id: 'beta_fundador',
    name: 'Beta · Precio fundador',
    stage: 'Beta paga',
    currency: 'ARS',
    monthlyPrice: 16263.69,
    includedUsers: 3,
    extraUserPrice: 3469.59,
    billing: 'Mensual, en pesos argentinos, por Mercado Pago',
    futureDiscountPct: 30,
    includes: [
      'Una empresa con su dueño y dos usuarios más (administradores o colaboradores)',
      'Una hora de configuración inicial, por única vez',
      'Acceso a todos los módulos actuales: clientes, presupuestos, proyectos, tareas, agenda, stock, finanzas, membresías y reportes',
      'Soporte por WhatsApp de lunes a viernes de 14 a 18 h (hora de Argentina), con primera respuesta dentro del siguiente día hábil',
      'Precio fundador permanente para el alcance contratado',
      'Usuarios adicionales: se cobran aparte, por mes',
    ],
    notes: [
      'El sistema está en etapa beta: sigue en mejora y pueden aparecer inconvenientes, que se atienden por soporte.',
      'Las funciones avanzadas nuevas podrán ser parte de otros planes. Cambiar será opcional y, como fundador, tenés 30 % de descuento.',
    ],
  },
}

export const DEFAULT_PLAN_ID = 'beta_fundador'

export const SUPPORT = {
  email: process.env.SUPPORT_EMAIL || 'soporte@danteup.com',
  // Número en formato internacional sin signos (ej. 5493415550000). Si no está, se ofrece el correo.
  whatsapp: (process.env.SUPPORT_WHATSAPP || '').replace(/\D/g, '') || null,
  hours: 'Lunes a viernes de 14 a 18 h (hora de Argentina)',
}

// Plan efectivo de una empresa: catálogo + condiciones especiales cargadas desde el panel Sistema
// (Organization.planPrice / planIncludedUsers). Lo usan «Mi plan» y el detalle de empresa del panel.
export function effectivePlan(org) {
  const base = PLANS[DEFAULT_PLAN_ID]
  const customPrice = org?.planPrice != null
  const customUsers = org?.planIncludedUsers != null
  const monthlyPrice = customPrice ? Number(org.planPrice) : base.monthlyPrice
  const includedUsers = customUsers ? org.planIncludedUsers : base.includedUsers
  const includes = base.includes.slice()
  if (customUsers) includes[0] = `Una empresa con hasta ${includedUsers} usuario${includedUsers !== 1 ? 's' : ''}, dueño incluido`
  return { ...base, monthlyPrice, includedUsers, includes, customPrice, customUsers, catalogPrice: base.monthlyPrice, catalogUsers: base.includedUsers }
}

// Prueba gratis: vigente hasta trialEndsAt inclusive, días contados en hora de Argentina.
export function trialInfo(trialEndsAt) {
  if (!trialEndsAt) return null
  const arg = new Date(Date.now() - 3 * 60 * 60 * 1000)
  const today = Date.UTC(arg.getUTCFullYear(), arg.getUTCMonth(), arg.getUTCDate())
  const daysLeft = Math.round((new Date(trialEndsAt).getTime() - today) / 86400000)
  return { endsAt: trialEndsAt, daysLeft: Math.max(0, daysLeft), active: daysLeft >= 0 }
}
