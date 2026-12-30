// Prueba del fin de la prueba gratis contra la DB de DESARROLLO (nunca contra producción).
// Uso: node scripts/test-plan-access.mjs [carpeta donde guardar los correos en HTML]
// Crea empresas y usuarios de prueba y los borra al final. Los correos van a un Resend falso local: no sale ninguno real.
import 'dotenv/config'
import http from 'http'
import fs from 'fs'
import path from 'path'
import jwt from 'jsonwebtoken'

if (process.env.NODE_ENV === 'production' || /postgres-index-redundant/.test(process.env.DATABASE_URL || '')) {
  console.error('Esta prueba modifica datos: no se corre contra producción.'); process.exit(1)
}

const mails = []
let failMail = false
const fake = http.createServer((req, res) => {
  let raw = ''
  req.on('data', c => { raw += c })
  req.on('end', () => {
    if (failMail) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"name":"boom","message":"falla simulada"}') }
    mails.push(JSON.parse(raw)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"id":"x"}')
  })
})
await new Promise(ok => fake.listen(0, ok))
process.env.RESEND_API_KEY = 'prueba-local'
process.env.RESEND_API_URL = `http://localhost:${fake.address().port}`
delete process.env.MP_ACCESS_TOKEN // sin Mercado Pago: ver test-plan-subscription.mjs
process.env.MAIL_FROM_ADDRESS = 'prueba@example.test'

const { default: app } = await import('../src/app.js')
const { default: prisma } = await import('../src/config/db.js')
const { todayArg, planAccess } = await import('../src/config/plans.js')
const { runPlanNotices } = await import('../src/services/plan-access.service.js')
const { invalidateOrg } = await import('../src/services/account-status.service.js')

let pass = 0, failN = 0
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg) } else { failN++; console.log('  ✗', msg) } }
const D = n => new Date(todayArg() + n * 86400000)
const iso = d => d.toISOString().slice(0, 10)
const tag = `planprueba${Date.now()}`

const srv = app.listen(0)
const base = `http://localhost:${srv.address().port}/api`
const call = async (method, p, token, body) => {
  const r = await fetch(base + p, { method, headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => null) }
}

let owner, member
const orgIds = []
try {
  console.log('Reglas (sin DB)')
  const st = o => planAccess(o).state
  ok(st({}) === 'free', 'sin prueba ni pagos → sin control')
  ok(st({ trialEndsAt: D(0) }) === 'active', 'último día → vigente')
  ok(st({ trialEndsAt: D(-1) }) === 'grace' && st({ trialEndsAt: D(-90) }) === 'grace', 'vencida sin aviso → gracia, nunca solo lectura')
  ok(st({ trialEndsAt: D(-7), planGraceUntil: D(0) }) === 'grace', 'último día de gracia → gracia')
  ok(st({ trialEndsAt: D(-8), planGraceUntil: D(-1) }) === 'readonly', 'gracia terminada → solo lectura')
  ok(st({ trialEndsAt: D(-20), planGraceUntil: D(-10) }) === 'readonly' && st({ trialEndsAt: D(-20), planGraceUntil: D(-11) }) === 'blocked', '10 días de solo lectura y después bloqueada')
  ok(st({ planRequired: true }) === 'pending' && st({ planRequired: true, planPrice: 0 }) === 'free' && st({ planRequired: true, trialEndsAt: D(3) }) === 'active', 'empresa nueva sin tarjeta → sin acceso, salvo precio 0 o prueba cargada a mano')
  ok(st({ trialEndsAt: D(-8), planGraceUntil: D(-1), paidUntil: D(20) }) === 'active', 'con pago vigente → vigente')
  ok(st({ trialEndsAt: D(-60), planGraceUntil: D(-50), paidUntil: D(-1) }) === 'grace', 'una gracia vieja no cuenta para un vencimiento nuevo')
  ok(st({ trialEndsAt: D(-90), planGraceUntil: D(-80), mpSubscriptionAt: new Date() }) === 'active', 'suscripción de Mercado Pago activa → vigente aunque todo haya vencido')
  ok(st({ trialEndsAt: D(-90), planGraceUntil: D(-80), planPrice: 0 }) === 'free', 'precio 0 → sin control')

  owner = await prisma.user.create({ data: { name: 'Dueño <Prueba>', email: `${tag}-d@example.test`, password: 'x' } })
  member = await prisma.user.create({ data: { name: 'Colaborador', email: `${tag}-c@example.test`, password: 'x' } })
  const mk = async (name, data) => {
    const o = await prisma.organization.create({ data: { name, slug: `${tag}-${name.toLowerCase()}`, ownerId: owner.id, ...data } })
    orgIds.push(o.id)
    await prisma.organizationMembership.createMany({ data: [{ userId: owner.id, organizationId: o.id, role: 'owner', status: 'active' }, { userId: member.id, organizationId: o.id, role: 'member', status: 'active' }] })
    return o
  }
  const [week, , today, ended, , , locked] = await Promise.all([
    mk('Semana', { trialEndsAt: D(6) }),
    mk('Manana', { trialEndsAt: D(1) }),
    mk('Hoy', { trialEndsAt: D(0) }),
    mk('Vencida', { trialEndsAt: D(-2) }),
    mk('Lejos', { trialEndsAt: D(30) }),
    mk('Paga', { paidUntil: D(6) }),
    mk('Bloqueada', { trialEndsAt: D(-20), planGraceUntil: D(-1), planNotice: `${iso(D(-20))}:end` }),
    mk('SubHoy', { trialEndsAt: D(0), mpSubscriptionAt: new Date() }),
    mk('SubVencida', { trialEndsAt: D(-20), planGraceUntil: D(-1), mpSubscriptionAt: new Date() }),
  ])

  console.log('Avisos')
  failMail = true
  await runPlanNotices({ orgIds: [week.id] })
  const afterFail = await prisma.organization.findUnique({ where: { id: week.id } })
  ok(mails.length === 0 && afterFail.planNotice === null, 'si el correo falla, queda para reintentar')
  failMail = false
  await Promise.all([runPlanNotices({ orgIds }), runPlanNotices({ orgIds })])
  const sent = n => mails.filter(m => m.to.includes(owner.email) && m.subject.endsWith(`— ${n}`))
  ok(sent('Semana').length === 1 && /en 6 días/.test(sent('Semana')[0].subject), 'faltan 6 días → un correo (aun con dos corridas a la vez)')
  ok(sent('Manana').length === 1 && /mañana/.test(sent('Manana')[0].subject), 'falta 1 día → un correo')
  ok(sent('Hoy').length === 1 && /hoy/.test(sent('Hoy')[0].subject), 'último día → un correo')
  ok(sent('Vencida').length === 1 && /terminó/.test(sent('Vencida')[0].subject), 'ya vencida → un correo')
  ok(!sent('Lejos').length && !sent('Paga').length, 'lejos y paga a 6 días → sin correo')
  ok(sent('Bloqueada').length === 1 && /solo lectura/.test(sent('Bloqueada')[0].subject), 'terminó la gracia → un correo con la fecha del bloqueo')
  ok(!mails.some(m => /SubHoy|SubVencida/.test(m.subject)), 'con suscripción activa → ningún correo, ni al cliente ni a sysadmins')
  ok(sent('Hoy')[0]?.html.includes('Dueño &lt;Prueba&gt;'), 'el nombre se escapa en el correo')
  ok(mails.filter(m => m.subject.startsWith('[DANTEUP]')).length === 2, 'aviso a sysadmins solo por las 2 que vencieron')
  const rows = Object.fromEntries((await prisma.organization.findMany({ where: { id: { in: orgIds } } })).map(o => [o.id, o]))
  ok(+rows[ended.id].planGraceUntil === +D(5), 'vencida hace 2 días → la gracia cuenta desde hoy')
  ok(+rows[today.id].planGraceUntil === +D(5), 'vence hoy → 5 días de gracia')
  const count = mails.length
  await runPlanNotices({ orgIds })
  ok(mails.length === count, 'otra corrida no repite avisos')
  const bells = await prisma.notification.findMany({ where: { organizationId: { in: orgIds } } })
  ok(bells.length === 5 && bells.every(b => b.userId === owner.id), `campanita solo para dueño y admins (${bells.length})`)

  console.log('Solo lectura')
  const sign = (u, org, role) => jwt.sign({ uid: u.id, org, role }, process.env.JWT_SECRET, { expiresIn: '10m' })
  const tL = sign(owner, locked.id, 'owner'), tE = sign(owner, ended.id, 'owner'), tM = sign(member, locked.id, 'member')
  orgIds.forEach(invalidateOrg)
  ok((await call('GET', '/clients', tL)).status === 200, 'bloqueada: puede ver clientes')
  const post = await call('POST', '/clients', tL, { name: 'No debería' })
  ok(post.status === 403 && post.body.code === 'PLAN_READONLY', 'bloqueada: no puede crear')
  const others = await Promise.all([call('PUT', '/quotes/x', tL, {}), call('DELETE', '/products/x', tL), call('PUT', '/tasks/x', tL, {}), call('PATCH', `/organizations/${locked.id}`, tL, { name: 'x' })])
  ok(others.every(r => r.status === 403 && r.body.code === 'PLAN_READONLY'), 'bloqueada: no puede editar ni borrar')
  ok((await call('PATCH', '/notifications/read-all', tL)).status !== 403, 'bloqueada: puede marcar avisos como leídos')
  ok(await prisma.client.count({ where: { organizationId: locked.id } }) === 0, 'no quedó nada creado')
  ok((await call('POST', '/clients', tE, { name: 'En gracia' })).body?.code !== 'PLAN_READONLY', 'en gracia: puede crear')
  const [aO, aM] = await Promise.all([call('GET', '/organizations/current/access', tL), call('GET', '/organizations/current/access', tM)])
  ok(aO.body.data.state === 'readonly' && aO.body.data.manages && aO.body.data.support && !aO.body.data.canActivate, 'estado: sin Mercado Pago configurado, el dueño recibe el contacto')
  ok((await call('POST', '/organizations/current/subscription', tL)).status === 503, 'sin Mercado Pago configurado, activar → 503')
  ok(aM.body.data.state === 'readonly' && !aM.body.data.manages && !aM.body.data.support, 'estado: el colaborador no')

  console.log('Panel Sistema')
  const admin = await prisma.user.findFirst({ where: { isSystemAdmin: true, disabledAt: null } })
  const tA = jwt.sign({ uid: admin.id, org: null, role: null }, process.env.JWT_SECRET, { expiresIn: '10m' })
  ok((await call('PATCH', `/admin/organizations/${ended.id}/plan-terms`, tA, { trialEndsAt: iso(D(10)) })).status === 200, 'extender la prueba')
  const ext = await prisma.organization.findUnique({ where: { id: ended.id } })
  ok(ext.planGraceUntil === null && ext.planNotice === null, 'extender la prueba reinicia gracia y avisos')

  const out = process.argv[2]
  if (out) { fs.mkdirSync(out, { recursive: true }); mails.forEach((m, i) => fs.writeFileSync(path.join(out, `correo-${i + 1}.html`), m.html)) }
  if (out) mails.forEach((m, i) => console.log(`  correo-${i + 1}: ${m.subject}`))
} catch (err) {
  failN++; console.error('ERROR', err)
} finally {
  // Solo lo creado por esta corrida
  await Promise.all(orgIds.map(async id => {
    await prisma.auditLog.deleteMany({ where: { organizationId: id } })
    await prisma.organization.update({ where: { id }, data: { defaultCashAccountId: null } }).catch(() => {})
    for (const m of ['notification', 'client', 'organizationMembership']) await prisma[m].deleteMany({ where: { organizationId: id } })
    await prisma.organization.delete({ where: { id } }).catch(e => console.error('No se pudo borrar la empresa de prueba', id, e.message))
  }))
  for (const u of [owner, member]) if (u) await prisma.user.delete({ where: { id: u.id } }).catch(e => console.error('No se pudo borrar el usuario de prueba', u.id, e.message))
  console.log(`\n${pass} bien, ${failN} mal`)
  await prisma.$disconnect()
  srv.close(); fake.close()
  process.exit(failN ? 1 : 0)
}
