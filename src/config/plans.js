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
