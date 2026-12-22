import crypto from 'crypto'

/* Cliente de Mercado Pago (suscripciones). Variables: MP_ACCESS_TOKEN y MP_WEBHOOK_SECRET.
   Sin las dos, el cobro queda apagado y «Activar el plan» ofrece el contacto de soporte. */

// Fuera de producción se puede apuntar a un servidor falso (MP_API_URL) para probar sin tocar la cuenta
const api = () => (process.env.NODE_ENV !== 'production' && process.env.MP_API_URL) || 'https://api.mercadopago.com'

export const mpEnabled = () => !!(process.env.MP_ACCESS_TOKEN && process.env.MP_WEBHOOK_SECRET)

// Al cobrar, MP manda varios avisos juntos y limita las consultas seguidas (429): se espera y se reintenta
const RETRY_MS = [1000, 2000, 4000]

async function mp(method, path, body, attempt = 0) {
  const r = await fetch(api() + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  if (r.status === 429 && attempt < RETRY_MS.length) {
    await r.body?.cancel()
    await new Promise(ok => setTimeout(ok, RETRY_MS[attempt] + Math.random() * 1000))
    return mp(method, path, body, attempt + 1)
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(`MP ${method} ${path}: ${r.status} ${data.message || ''}`), { mpStatus: r.status })
  return data
}
const id = v => encodeURIComponent(v)

export const getPlan = planId => mp('GET', `/preapproval_plan/${id(planId)}`)
export const getPreapproval = preId => mp('GET', `/preapproval/${id(preId)}`)
export const getPayment = payId => mp('GET', `/v1/payments/${id(payId)}`)
export const getAuthorizedPayment = apId => mp('GET', `/authorized_payments/${id(apId)}`)
export const searchPlanSubscriptions = async planId => (await mp('GET', `/preapproval/search?preapproval_plan_id=${id(planId)}`)).results ?? []
export const cancelPreapproval = preId => mp('PUT', `/preapproval/${id(preId)}`, { status: 'cancelled' })
export const cancelPlan = planId => mp('PUT', `/preapproval_plan/${id(planId)}`, { status: 'cancelled' })

// Un plan por empresa, solo con tarjeta. freeDays: días ya cubiertos (prueba o último pago), el primer cobro es al terminar.
export const createPlan = ({ reason, amount, freeDays, reference, backUrl }) => mp('POST', '/preapproval_plan', {
  reason: reason.length > 60 ? `${reason.slice(0, 59)}…` : reason, // MP rechaza más de 60 caracteres
  external_reference: reference,
  auto_recurring: {
    frequency: 1, frequency_type: 'months', transaction_amount: amount, currency_id: 'ARS',
    ...(freeDays > 0 && { free_trial: { frequency: freeDays, frequency_type: 'days' } }),
  },
  payment_methods_allowed: { payment_types: [{ id: 'credit_card' }, { id: 'debit_card' }] },
  back_url: backUrl,
})

// Cambiar el monto del plan alcanza también al suscriptor activo: MP le avisa por correo
export async function updatePlanAmount(planId, amount) {
  const { auto_recurring: { free_trial: t, ...rest } } = await getPlan(planId)
  return mp('PUT', `/preapproval_plan/${id(planId)}`, {
    auto_recurring: { ...rest, transaction_amount: amount, ...(t && { free_trial: { frequency: t.frequency, frequency_type: t.frequency_type } }) },
  })
}

// Firma de los avisos: HMAC de «id:<data.id>;request-id:<x-request-id>;ts:<ts>;» con la clave secreta del webhook
export function validSignature({ signature, requestId, dataId }) {
  const parts = Object.fromEntries(String(signature || '').split(',').map(p => p.split('=').map(s => s.trim())))
  if (!parts.ts || !parts.v1 || !dataId || !process.env.MP_WEBHOOK_SECRET) return false
  const manifest = `id:${String(dataId).toLowerCase()};request-id:${requestId || ''};ts:${parts.ts};`
  const expected = crypto.createHmac('sha256', process.env.MP_WEBHOOK_SECRET).update(manifest).digest('hex')
  const a = Buffer.from(expected), b = Buffer.from(parts.v1)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
