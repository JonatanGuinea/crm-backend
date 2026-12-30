// Prueba de la suscripción por Mercado Pago contra la DB de DESARROLLO (nunca contra producción).
// Uso: node scripts/test-plan-subscription.mjs [alta|activar|fallos|cortes|eliminar] (sin nada, todo; por partes se pueden correr a la vez)
// Mercado Pago y Resend son servidores falsos locales: no cobra ni envía nada.
import 'dotenv/config'
import http from 'http'
import crypto from 'crypto'
import jwt from 'jsonwebtoken'

if (process.env.NODE_ENV === 'production' || /postgres-index-redundant/.test(process.env.DATABASE_URL || '')) {
  console.error('Esta prueba modifica datos: no se corre contra producción.'); process.exit(1)
}

const plans = {}, pres = {}, payments = {}, mails = []
let mpDown = false, limited = 0, seq = 0
const part = process.argv[2], runs = p => !part || part === p
const fake = http.createServer((req, res) => {
  let raw = ''
  req.on('data', c => { raw += c })
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : null, u = new URL(req.url, 'http://x'), [, a, b, c] = u.pathname.split('/')
    const send = (d, s = 200) => { res.writeHead(d ? s : 404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d || { message: 'not found' })) }
    if (a === 'emails') { mails.push(body); return send({ id: 'x' }) }
    if (mpDown) return send({ message: 'caído' }, 500)
    if (limited > 0) { limited--; return send({ message: 'local_rate_limited' }, 429) }
    if (a === 'preapproval_plan') {
      if (req.method === 'POST') { const id = `${tag}-plan${++seq}`; plans[id] = { id, status: 'active', init_point: `https://mp.test/${id}`, ...body }; return send(plans[id], 201) }
      if (req.method === 'PUT') { Object.assign(plans[b], body); for (const p of Object.values(pres)) if (p.preapproval_plan_id === b && body.auto_recurring) p.auto_recurring = { ...body.auto_recurring } }
      return send(plans[b])
    }
    if (a === 'preapproval' && b === 'search') return send({ results: Object.values(pres).filter(p => p.preapproval_plan_id === u.searchParams.get('preapproval_plan_id')) })
    if (a === 'preapproval') { if (req.method === 'PUT') Object.assign(pres[b], body); return send(pres[b]) }
    if (a === 'v1' && b === 'payments') return send(payments[c])
    send(null)
  })
})
const tag = `mpprueba${process.pid}x${Date.now()}`
await new Promise(ok => fake.listen(0, ok))
const fakeUrl = `http://localhost:${fake.address().port}`
Object.assign(process.env, { MP_API_URL: fakeUrl, MP_ACCESS_TOKEN: 'prueba', MP_WEBHOOK_SECRET: 'secreto-prueba', RESEND_API_KEY: 'prueba-local', RESEND_API_URL: fakeUrl + '/emails', MAIL_FROM_ADDRESS: 'prueba@example.test' })

const { default: app } = await import('../src/app.js')
const { default: prisma } = await import('../src/config/db.js')
const { todayArg, planAccess, subscriptionInfo } = await import('../src/config/plans.js')
const { runPlanNotices } = await import('../src/services/plan-access.service.js')
const { invalidateOrg } = await import('../src/services/account-status.service.js')
const { syncSubscription } = await import('../src/services/plan-subscription.service.js')

let pass = 0, failN = 0
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg) } else { failN++; console.log('  ✗', msg) } }
const D = n => new Date(todayArg() + n * 86400000)
const srv = app.listen(0)
const base = `http://localhost:${srv.address().port}/api`
const call = async (method, p, token, body) => {
  const r = await fetch(base + p, { method, headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const hook = async (type, id, secret = 'secreto-prueba') => {
  const ts = Date.now(), v1 = crypto.createHmac('sha256', secret).update(`id:${id};request-id:r1;ts:${ts};`).digest('hex')
  return (await fetch(`${base}/public/mercadopago?data.id=${id}&type=${type}`, { method: 'POST', headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'r1', 'Content-Type': 'application/json' }, body: JSON.stringify({ type, data: { id } }) })).status
}
const subscribe = (planId, extra = {}) => {
  const id = `${tag}-pre${++seq}`
  pres[id] = { id, status: 'authorized', preapproval_plan_id: planId, auto_recurring: { transaction_amount: plans[planId].auto_recurring.transaction_amount }, next_payment_date: D(30).toISOString(), summarized: {}, ...extra }
  return id
}
const charge = (preId, status = 'approved') => {
  const id = String(9e9 + ++seq)
  payments[id] = { id, status, date_approved: new Date().toISOString(), point_of_interaction: { transaction_data: { subscription_id: preId } } }
  return id
}

let owner, member
const extraUsers = []
const orgIds = []
const get = id => prisma.organization.findUnique({ where: { id } })
try {
  owner = await prisma.user.create({ data: { name: 'Dueño', email: `${tag}-d@example.test`, password: 'x' } })
  member = await prisma.user.create({ data: { name: 'Admin', email: `${tag}-a@example.test`, password: 'x' } })
  const mk = async (name, data) => {
    const o = await prisma.organization.create({ data: { name, slug: `${tag}-${name.toLowerCase()}`, ownerId: owner.id, ...data } })
    orgIds.push(o.id)
    await prisma.organizationMembership.createMany({ data: [{ userId: owner.id, organizationId: o.id, role: 'owner', status: 'active' }, { userId: member.id, organizationId: o.id, role: 'admin', status: 'active' }] })
    return o
  }
  const sign = (u, org, role) => jwt.sign({ uid: u.id, org, role }, process.env.JWT_SECRET, { expiresIn: '10m' })
  const [locked, trial, gone, zero] = await Promise.all([
    mk('Bloqueada', { trialEndsAt: D(-20), planGraceUntil: D(-1) }), mk('EnPrueba', { trialEndsAt: D(4) }), mk('Borrada', { trialEndsAt: D(0) }), mk('SinCargo', { planPrice: 0 }),
  ])
  const S = '/organizations/current/subscription'
  const tL = sign(owner, locked.id, 'owner'), tT = sign(owner, trial.id, 'owner'), tG = sign(owner, gone.id, 'owner')

  if (runs('alta')) {
  console.log('Alta de una empresa nueva')
  const [nuevo] = [await prisma.user.create({ data: { name: 'Nuevo', email: `${tag}-n@example.test`, password: 'x' } })]
  extraUsers.push(nuevo)
  const create = async name => { const r = await call('POST', '/organizations', sign(nuevo, null, null), { name: `${tag} ${name}` }); orgIds.push(r.body.data.id); return r.body.data.id }
  const n1 = await create('Uno'), t1 = sign(nuevo, n1, 'owner')
  let acc = (await call('GET', '/organizations/current/access', t1)).body.data
  ok(acc.state === 'pending' && acc.canActivate && acc.offer.trialDays === 30 && acc.offer.monthlyTotal === 16300, 'arranca sin acceso y ofrece 30 días de prueba a $16.300')
  const no = await Promise.all([call('GET', '/clients', t1), call('POST', '/clients', t1, { name: 'x' }), call('GET', '/notifications', t1), call('GET', `/organizations/${n1}/members`, t1)])
  ok(no.every(r => r.status === 403 && r.body.code === 'PLAN_BLOCKED'), 'sin tarjeta no puede ver ni crear nada')
  await runPlanNotices({ orgIds: [n1] })
  ok(mails.length === 0, 'sin tarjeta no recibe avisos de vencimiento')
  await call('POST', S, t1)
  const p1 = (await get(n1)).mpPlanId
  ok(plans[p1].auto_recurring.free_trial?.frequency === 30, 'Mercado Pago cobra recién a los 30 días')
  const s1 = subscribe(p1)
  ok((await call('POST', S + '/sync', t1)).body.data.active, 'al cargar la tarjeta se activa')
  let o1 = await get(n1)
  ok(+o1.trialEndsAt === +D(29) && planAccess(o1).state === 'active' && (await call('GET', '/clients', t1)).status === 200, 'prueba de 30 días contando hoy, con acceso completo')
  ok((await prisma.user.findUnique({ where: { id: nuevo.id } })).trialUsedAt, 'queda registrado que usó su prueba')
  await call('DELETE', S, t1)
  o1 = await get(n1)
  ok(pres[s1].status === 'cancelled' && planAccess(o1).state === 'active' && planAccess(o1).kind === 'trial', 'si cancela durante la prueba, la usa hasta el final')
  await prisma.organization.update({ where: { id: n1 }, data: { trialEndsAt: D(-16), planGraceUntil: D(-11) } })
  invalidateOrg(n1)
  const [bG, bA, bN] = await Promise.all([call('GET', '/clients', t1), call('GET', '/organizations/current/access', t1), call('GET', '/organizations', t1)])
  ok(bG.body.code === 'PLAN_BLOCKED' && bA.body.data.state === 'blocked' && bA.body.data.offer.trialDays === 0 && bN.status === 200, 'pasada la solo lectura: bloqueada, pero puede ver el estado y cambiar de empresa')
  ok((await call('POST', S, t1)).status === 200, 'bloqueada: puede pagar')
  await hook('payment', charge(subscribe((await get(n1)).mpPlanId)))
  ok((await call('GET', '/clients', t1)).status === 200, 'al pagar vuelve el acceso')
  const n2 = await create('Dos'), t2 = sign(nuevo, n2, 'owner')
  acc = (await call('GET', '/organizations/current/access', t2)).body.data
  await call('POST', S, t2)
  const p2 = (await get(n2)).mpPlanId
  ok(acc.offer.trialDays === 0 && !plans[p2].auto_recurring.free_trial, 'segunda empresa del mismo dueño: sin otra prueba')
  await hook('payment', charge(subscribe(p2)))
  const o2 = await get(n2)
  ok(!o2.trialEndsAt && o2.paidUntil > D(26) && planAccess(o2).state === 'active', 'y se activa al pagar')
  mails.length = 0
  }

  if (runs('activar')) {
  console.log('Activar')
  ok((await call('POST', S, sign(member, trial.id, 'admin'))).status === 403, 'un administrador no puede activar')
  ok((await call('POST', S, sign(owner, zero.id, 'owner'))).status === 400, 'plan sin cargo → no crea suscripción')
  const url = (await call('POST', S, tL)).body.data?.url
  const planL = (await get(locked.id)).mpPlanId
  ok(url === plans[planL]?.init_point && plans[planL].auto_recurring.transaction_amount === 16300 && !plans[planL].auto_recurring.free_trial, 'en solo lectura puede activar: cobra ya el precio del plan')
  ok((await call('POST', S, tL)).body.data.url === url && Object.keys(plans).length === 1, 'tocar de nuevo reusa el mismo enlace')
  ok((await call('POST', S + '/sync', tL)).body.data.active === false, 'volver sin suscribirse no activa nada')
  await call('POST', S, tT)
  const planT = (await get(trial.id)).mpPlanId
  ok(plans[planT].auto_recurring.free_trial?.frequency === 5, 'en prueba (faltan 4 días): primer cobro al día siguiente del fin')
  mpDown = true
  ok((await call('POST', S, tL)).status === 502, 'Mercado Pago caído → error claro')
  mpDown = false

  console.log('Avisos de Mercado Pago')
  const preL = subscribe(planL)
  ok(await hook('payment', charge(preL), 'otra-clave') === 401 && !(await get(locked.id)).mpSubscriptionAt, 'firma falsa → 401 y no cambia nada')
  ok(await hook('payment', '123') === 200, 'pago inexistente (simulador) → 200')
  mpDown = true
  ok(await hook('payment', charge(preL)) === 500, 'si no se puede confirmar → 500 para que reintente')
  mpDown = false
  const payId = charge(preL)
  limited = 3
  ok((await Promise.all([hook('payment', payId), hook('payment', payId)])).every(s => s === 200), 'cobro aprobado (dos avisos a la vez, con MP limitando las consultas) → 200')
  let o = await get(locked.id)
  ok(o.mpSubscriptionAt && o.mpPreapprovalId === preL && o.paidUntil > D(26) && o.paidUntil < D(31), 'queda activa y cubierta por un mes')
  ok((await call('POST', '/clients', tL, { name: 'Reactivada' })).body?.code !== 'PLAN_READONLY', 'se reactiva en el momento')
  ok(await prisma.auditLog.count({ where: { organizationId: locked.id, action: 'plan.subscription_on' } }) === 1, 'una sola activación en la auditoría')
  ok((await call('POST', S, tL)).status === 409, 'activar de nuevo → 409')
  const dup = subscribe(planL)
  await hook('payment', charge(dup))
  ok(pres[dup].status === 'cancelled' && pres[preL].status === 'authorized' && (await get(locked.id)).mpPreapprovalId === preL, 'segunda suscripción → se cancela la repetida')

  console.log('Sin correos con suscripción activa')
  const preT = subscribe(planT)
  ok((await call('POST', S + '/sync', tT)).body.data.active === true, 'al volver de Mercado Pago se activa, aunque no llegue el aviso')
  await prisma.organization.updateMany({ where: { id: { in: [trial.id, locked.id] } }, data: { trialEndsAt: D(-5) } })
  await runPlanNotices({ orgIds: [trial.id, locked.id] })
  ok(mails.length === 0, 'con la prueba vencida y suscripción activa → ningún correo')
  ok(subscriptionInfo({ mpSubscriptionAt: D(-10), trialEndsAt: D(-5) }, 1).overdue && !subscriptionInfo({ mpSubscriptionAt: D(-10), trialEndsAt: D(-1) }, 1).overdue, 'cobro atrasado: se marca a los 2 días')

  console.log('Monto')
  const admin = await prisma.user.findFirst({ where: { isSystemAdmin: true, disabledAt: null } })
  const tA = jwt.sign({ uid: admin.id, org: null, role: null }, process.env.JWT_SECRET, { expiresIn: '10m' })
  await prisma.organization.update({ where: { id: locked.id }, data: { planPrice: 20000 } })
  await syncSubscription(locked.id)
  ok((await call('GET', `/admin/organizations/${locked.id}`, tA)).body.data.danteupPlan.subscription.amountDue === 20000, 'cambio de precio: el panel marca la diferencia')
  ok(plans[planL].auto_recurring.transaction_amount === 16300, 'no se cambia solo en Mercado Pago')
  const amt = `/admin/organizations/${locked.id}/subscription/amount`
  ok((await call('POST', amt, tL)).status === 403 && (await call('POST', amt, tA)).status === 200 && pres[preL].auto_recurring.transaction_amount === 20000, 'solo un sysadmin lo actualiza')

  }

  if (runs('fallos')) {
  console.log('Falla el cobro del mes')
  await prisma.organization.update({ where: { id: trial.id }, data: { trialEndsAt: D(4), planGraceUntil: null, planNotice: null, mpPlanId: null, mpPreapprovalId: null, mpSubscriptionAt: null, paidUntil: null } })
  await call('POST', S, tT)
  const preT = subscribe((await get(trial.id)).mpPlanId)
  await hook('subscription_preapproval', preT)
  mails.length = 0
  const access = async id => planAccess(await get(id))
  const T = (data) => prisma.organization.update({ where: { id: trial.id }, data })
  await runPlanNotices({ orgIds: [trial.id], chargeFailed: true })
  ok(mails.length === 0, 'cobro rechazado con el mes todavía cubierto → no avisa')
  await T({ mpSubscriptionAt: D(-40), trialEndsAt: D(-5), paidUntil: D(-1) })
  await runPlanNotices({ orgIds: [trial.id] })
  ok(mails.length === 0 && (await access(trial.id)).state === 'active', 'día del cobro, sin rechazo → ningún aviso')
  await hook('payment', charge(preT, 'rejected'))
  ok(mails.length === 0, 'con los avisos apagados, el rechazo no manda nada')
  process.env.PLAN_NOTICES = 'on'
  const bad = charge(preT, 'rejected')
  await Promise.all([hook('payment', bad), hook('payment', bad)])
  await hook('payment', charge(preT, 'rejected'))
  let a = await access(trial.id)
  ok(mails.length === 2 && mails.some(m => /No pudimos cobrar/.test(m.subject)) && mails.some(m => /Falló el cobro/.test(m.subject)), 'falla el cobro del mes → un solo aviso (cliente y sysadmins), aunque MP reintente')
  ok(a.state === 'grace' && a.kind === 'subscription' && +a.graceUntil === +D(5), 'y arrancan 5 días de gracia')
  await T({ planGraceUntil: D(-1), paidUntil: D(-9) })
  ok((await access(trial.id)).state === 'readonly', 'termina la gracia sin pago → solo lectura')
  await hook('payment', charge(preT))
  a = await access(trial.id)
  ok(a.state === 'active' && a.kind === 'subscription', 'entra el pago → se normaliza sola')
  await T({ paidUntil: D(-3), planGraceUntil: null, planNotice: null })
  mails.length = 0
  await runPlanNotices({ orgIds: [trial.id] })
  ok(mails.length === 2 && (await access(trial.id)).state === 'grace', 'si no llega el aviso de MP, se detecta a los 2 días')
  pres[preT].status = 'paused'
  await hook('subscription_preapproval', preT)
  await runPlanNotices({ orgIds: [trial.id] })
  a = await access(trial.id)
  ok(mails.length === 2 && a.kind === 'paid' && +a.graceUntil === +D(5), 'si después MP la pausa → no repite el aviso ni reinicia la gracia')
  pres[preT].status = 'authorized'
  await T({ mpSubscriptionAt: D(-40), mpPreapprovalId: preT })
  ok((await call('POST', S, tT)).status === 200 && pres[preT].status === 'cancelled' && !plans[(await get(trial.id)).mpPlanId].auto_recurring.free_trial, 'pagar con otra tarjeta: corta la que falló y cobra en el momento')
  const preN = subscribe((await get(trial.id)).mpPlanId)
  await hook('payment', charge(preN))
  ok((await access(trial.id)).state === 'active', 'y queda al día')
  delete process.env.PLAN_NOTICES
  }

  if (runs('cortes')) {
  console.log('Cortes')
  await prisma.organization.updateMany({ where: { id: { in: [locked.id, trial.id] } }, data: { trialEndsAt: D(-5), planGraceUntil: null, planNotice: null, mpPlanId: null, mpPreapprovalId: null, mpSubscriptionAt: null, paidUntil: null } })
  mails.length = 0
  await Promise.all([call('POST', S, tL), call('POST', S, tT)])
  const [planL, planT] = (await Promise.all([get(locked.id), get(trial.id)])).map(o => o.mpPlanId)
  const preL = subscribe(planL), preT = subscribe(planT)
  await Promise.all([hook('payment', charge(preL)), hook('subscription_preapproval', preT)])
  let o
  ok((await call('DELETE', S, sign(member, locked.id, 'admin'))).status === 403, 'un administrador no puede cancelar')
  ok((await call('DELETE', S, tL)).status === 200 && pres[preL].status === 'cancelled' && plans[planL].status === 'cancelled', 'el dueño cancela: se corta en Mercado Pago')
  o = await get(locked.id)
  ok(!o.mpSubscriptionAt && planAccess(o).kind === 'paid' && planAccess(o).state === 'active', 'conserva lo ya pagado')
  await call('POST', S, tL)
  const planL2 = (await get(locked.id)).mpPlanId
  ok(planL2 !== planL && plans[planL2].auto_recurring.free_trial?.frequency > 20, 'si vuelve a activar, no paga dos veces el mismo mes')
  await prisma.organization.update({ where: { id: locked.id }, data: { mpPlanId: 'otro' } })
  plans.otro = { ...plans[planL2], id: 'otro' }
  const late = subscribe(planL2)
  await hook('subscription_preapproval', late)
  ok((await get(locked.id)).mpPreapprovalId === late, 'suscripción con un enlace anterior → se asigna a su empresa')
  pres[preT].status = 'paused'
  await hook('subscription_preapproval', preT)
  await runPlanNotices({ orgIds: [trial.id] })
  o = await get(trial.id)
  ok(!o.mpSubscriptionAt && planAccess(o).state === 'grace' && +o.planGraceUntil === +D(5), 'Mercado Pago la pausa por falta de pago → aviso y 5 días de gracia')
  ok(mails.length === 2 && mails[0].html.includes('/profile#mi-plan'), 'recién ahí sale el correo (cliente y sysadmins), con enlace a Mi plan')
  ok((await call('POST', S, tT)).status === 200 && pres[preT].status === 'cancelled', 'pausada: activar la reemplaza por una nueva')
  }

  if (runs('eliminar')) {
  console.log('Eliminar empresa')
  await call('POST', S, tG)
  const preG = subscribe((await get(gone.id)).mpPlanId)
  await syncSubscription(gone.id)
  mpDown = true
  ok((await call('DELETE', `/organizations/${gone.id}`, tG)).status === 502 && await get(gone.id), 'si Mercado Pago no responde, no se elimina')
  mpDown = false
  ok((await call('DELETE', `/organizations/${gone.id}`, tG)).status === 200 && pres[preG].status === 'cancelled', 'al eliminarla se corta la suscripción')
  }
} catch (err) {
  failN++; console.error('ERROR', err)
} finally {
  // Solo lo creado por esta corrida
  await Promise.all(orgIds.map(async id => {
    await prisma.auditLog.deleteMany({ where: { organizationId: id } })
    for (const m of ['notification', 'client', 'organizationMembership']) await prisma[m].deleteMany({ where: { organizationId: id } })
    await prisma.organization.update({ where: { id }, data: { defaultCashAccountId: null } }).catch(() => {})
    for (const m of ['cashAccount', 'financialCategory']) await prisma[m].deleteMany({ where: { orgId: id } })
    await prisma.organization.deleteMany({ where: { id } }).catch(e => console.error('No se pudo borrar la empresa de prueba', id, e.message))
  }))
  for (const u of [owner, member, ...extraUsers]) if (u) await prisma.user.delete({ where: { id: u.id } }).catch(e => console.error('No se pudo borrar el usuario de prueba', u.id, e.message))
  console.log(`\n${pass} bien, ${failN} mal`)
  await prisma.$disconnect()
  srv.close(); fake.close()
  process.exit(failN ? 1 : 0)
}
