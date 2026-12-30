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
    monthlyPrice: 16300,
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

// Total por mes: plan + usuarios adicionales
export function monthlyTotal(plan, activeUsers) {
  const extra = Math.max(0, activeUsers - plan.includedUsers)
  return Math.round((plan.monthlyPrice + extra * plan.extraUserPrice) * 100) / 100
}

const DAY = 86400000

// Hoy en Argentina, como medianoche UTC (mismo formato que trialEndsAt / paidUntil)
export function todayArg() {
  const arg = new Date(Date.now() - 3 * 60 * 60 * 1000)
  return Date.UTC(arg.getUTCFullYear(), arg.getUTCMonth(), arg.getUTCDate())
}

// Prueba gratis: vigente hasta trialEndsAt inclusive, días contados en hora de Argentina.
export function trialInfo(trialEndsAt) {
  if (!trialEndsAt) return null
  const daysLeft = Math.round((new Date(trialEndsAt).getTime() - todayArg()) / DAY)
  return { endsAt: trialEndsAt, daysLeft: Math.max(0, daysLeft), active: daysLeft >= 0 }
}

// Recorrido de una empresa nueva: 30 días de prueba (con la tarjeta ya cargada), cobro, y si no entra el
// pago 5 días de gracia con acceso completo, 10 de solo lectura y después acceso bloqueado (no se borra nada).
export const TRIAL_DAYS = 30
export const GRACE_DAYS = 5
export const READONLY_DAYS = 10

// Campos de Organization que necesita planAccess()
export const ACCESS_FIELDS = { trialEndsAt: true, paidUntil: true, planGraceUntil: true, planPrice: true, mpSubscriptionAt: true, planRequired: true }

/* Estado de acceso según la prueba y los pagos. Vence en la fecha más lejana de las dos (inclusive).
     free     → sin control: no tiene prueba ni pagos cargados, o su precio acordado es 0
     pending  → empresa nueva que todavía no cargó la tarjeta: sin acceso, solo puede activar el plan
     active   → vigente. Con suscripción activa en Mercado Pago (kind «subscription») no vence
                mientras se cobre: solo pasa a gracia si falló el cobro del mes y ya se avisó
     grace    → venció, sigue con acceso completo
     readonly → terminó la gracia: puede ver, no puede crear ni editar (hasta readonlyUntil inclusive)
     blocked  → terminó la solo lectura: sin acceso hasta pagar. Los datos se conservan
   La gracia empieza cuando se avisa (planGraceUntil lo fija el aviso), así nadie queda en
   solo lectura sin haber recibido el correo, aunque los crons hayan estado apagados. */
const afterGrace = left => (left >= 0 ? 'grace' : left >= -READONLY_DAYS ? 'readonly' : 'blocked')
const readonlyUntil = grace => new Date(grace + READONLY_DAYS * DAY)

export function planAccess(org) {
  const trial = org?.trialEndsAt ? new Date(org.trialEndsAt).getTime() : null
  const paid = org?.paidUntil ? new Date(org.paidUntil).getTime() : null
  const free = { state: 'free', kind: null, endsAt: null, daysLeft: null, graceUntil: null, graceDaysLeft: null, readonlyUntil: null }
  if (org?.mpSubscriptionAt) {
    const covered = Math.max(trial ?? 0, paid ?? 0) // hasta dónde llega lo ya cubierto, si se cancela
    const ends = subscriptionCovered(org)
    const g = org.planGraceUntil ? new Date(org.planGraceUntil).getTime() : 0
    // Al entrar el cobro, lo cubierto pasa la fecha de gracia y esta deja de contar
    if (g > ends && Number(org.planPrice ?? 1) !== 0) {
      const left = Math.round((g - todayArg()) / DAY)
      return { state: afterGrace(left), kind: 'subscription', endsAt: new Date(ends), daysLeft: 0, graceUntil: new Date(g), graceDaysLeft: Math.max(0, left), readonlyUntil: readonlyUntil(g), coveredUntil: null }
    }
    return { ...free, state: 'active', kind: 'subscription', coveredUntil: covered >= todayArg() ? new Date(covered) : null }
  }
  if (org?.planPrice != null && Number(org.planPrice) === 0) return free
  if (trial == null && paid == null) return org?.planRequired ? { ...free, state: 'pending' } : free

  const today = todayArg()
  const kind = paid != null && paid >= (trial ?? -Infinity) ? 'paid' : 'trial'
  const ends = kind === 'paid' ? paid : trial
  const daysLeft = Math.round((ends - today) / DAY)
  // Una gracia de un vencimiento anterior no cuenta
  const g = org.planGraceUntil ? new Date(org.planGraceUntil).getTime() : null
  const grace = g != null && g > ends ? g : null
  const base = { kind, endsAt: new Date(ends), daysLeft: Math.max(0, daysLeft), graceUntil: grace && new Date(grace), graceDaysLeft: null, readonlyUntil: grace && readonlyUntil(grace) }
  if (daysLeft >= 0) return { ...base, state: 'active' }
  if (grace == null) return { ...base, state: 'grace', graceDaysLeft: GRACE_DAYS }
  const graceDaysLeft = Math.round((grace - today) / DAY)
  return { ...base, state: afterGrace(graceDaysLeft), graceDaysLeft: Math.max(0, graceDaysLeft) }
}

// Último día cubierto con suscripción (medianoche UTC): el alta, la prueba o el último cobro
export function subscriptionCovered(org) {
  const since = new Date(new Date(org.mpSubscriptionAt).getTime() - 3 * 60 * 60 * 1000).setUTCHours(0, 0, 0, 0)
  return Math.max(since, ...[org.trialEndsAt, org.paidUntil].filter(Boolean).map(d => new Date(d).getTime()))
}
export const subscriptionOverdue = org => subscriptionCovered(org) < todayArg() - 2 * DAY

// Suscripción de Mercado Pago para mostrar. overdue: MP todavía no pudo hacer el cobro que correspondía
// (2 días de margen). amountDue: precio vigente, si no coincide con lo que cobra MP.
export function subscriptionInfo(org, total) {
  const active = !!org?.mpSubscriptionAt
  if (!active) return { active }
  const amount = org.mpAmount == null ? null : Number(org.mpAmount)
  return {
    active, amount, since: org.mpSubscriptionAt, nextPaymentAt: org.mpNextPaymentAt,
    overdue: subscriptionOverdue(org) || planAccess(org).state !== 'active', amountDue: amount != null && amount !== total ? total : null,
  }
}
