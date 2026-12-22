// Aislamiento entre empresas en /api/organizations, contra la DB de DESARROLLO (nunca contra producción).
// Uso: node scripts/test-tenant-isolation.mjs — crea dos empresas de prueba y las borra al final.
import 'dotenv/config'
import jwt from 'jsonwebtoken'

if (process.env.NODE_ENV === 'production' || /postgres-index-redundant/.test(process.env.DATABASE_URL || '')) {
  console.error('Esta prueba modifica datos: no se corre contra producción.'); process.exit(1)
}
const { default: app } = await import('../src/app.js')
const { default: prisma } = await import('../src/config/db.js')

let pass = 0, failN = 0
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg) } else { failN++; console.log('  ✗', msg) } }
const tag = `aislaprueba${Date.now()}`
const srv = app.listen(0)
const base = `http://localhost:${srv.address().port}/api/organizations`
const call = async (method, p, token, body) => {
  const form = body instanceof FormData
  const r = await fetch(base + p, { method, headers: { Authorization: 'Bearer ' + token, ...(body && !form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const sign = (u, org, role) => jwt.sign({ uid: u.id, org, role }, process.env.JWT_SECRET, { expiresIn: '10m' })

const users = [], orgs = []
try {
  const mkUser = async n => { const u = await prisma.user.create({ data: { name: n, email: `${tag}-${n}@example.test`, password: 'x' } }); users.push(u); return u }
  const [ana, beto, caro] = await Promise.all(['ana', 'beto', 'caro'].map(mkUser))
  const mkOrg = async (n, owner) => { const o = await prisma.organization.create({ data: { name: n, slug: `${tag}-${n}`, ownerId: owner.id, planNote: 'nota interna' } }); orgs.push(o); return o }
  const [A, B] = await Promise.all([mkOrg('a', ana), mkOrg('b', beto)])
  await prisma.organizationMembership.createMany({ data: [
    { userId: ana.id, organizationId: A.id, role: 'owner', status: 'active' },
    { userId: beto.id, organizationId: B.id, role: 'owner', status: 'active' },
    { userId: caro.id, organizationId: B.id, role: 'member', status: 'active' },
  ] })
  const task = await prisma.defaultTask.create({ data: { organizationId: B.id, title: 'original', order: 0 } })
  const tA = sign(ana, A.id, 'owner'), tB = sign(beto, B.id, 'owner')
  const logo = () => { const f = new FormData(); f.append('logo', new Blob(['no es una imagen'], { type: 'image/png' }), 'x.png'); return f }

  console.log('Dueña de A contra la empresa B')
  const attacks = [
    ['PATCH', `/${B.id}`, { phone: 'HACKEADO' }], ['POST', `/${B.id}/logo`, logo()],
    ['GET', `/${B.id}/members`], ['POST', `/${B.id}/members`, { email: ana.email, role: 'admin' }], ['PATCH', `/${B.id}/members/${caro.id}`, { role: 'admin' }],
    ['GET', `/${B.id}/default-tasks`], ['POST', `/${B.id}/default-tasks`, { title: 'intrusa' }], ['PATCH', `/${B.id}/default-tasks/${task.id}`, { title: 'cambiada' }],
    ['PUT', `/${B.id}/default-tasks/order`, { ids: [task.id] }], ['DELETE', `/${B.id}/default-tasks/${task.id}`],
    ['DELETE', `/${B.id}/members/${caro.id}`], ['DELETE', `/${B.id}`],
  ]
  for (const [m, p, body] of attacks) { const r = await call(m, p, tA, body); ok(r.status === 403, `${m} ${p.replace(B.id, 'B').replace(caro.id, 'caro').replace(task.id, 'tarea')} → ${r.status}`) }
  const slug = await call('GET', `/${B.slug}`, tA)
  ok(slug.status === 404 && !slug.body?.data, `GET por nombre corto → ${slug.status}`)
  const [b, caroM, tasks] = await Promise.all([
    prisma.organization.findUnique({ where: { id: B.id } }),
    prisma.organizationMembership.findFirst({ where: { userId: caro.id, organizationId: B.id } }),
    prisma.defaultTask.findMany({ where: { organizationId: B.id } }),
  ])
  ok(b?.phone === null && caroM?.role === 'member' && tasks.length === 1 && tasks[0].title === 'original', 'los datos de B quedaron intactos')

  console.log('Uso normal del dueño de B')
  const own = [
    ['PATCH', `/${B.id}`, { phone: '341' }], ['GET', `/${B.id}/members`], ['PATCH', `/${B.id}/members/${caro.id}`, { role: 'admin' }],
    ['GET', `/${B.id}/default-tasks`], ['POST', `/${B.id}/default-tasks`, { title: 'propia' }], ['PUT', `/${B.id}/default-tasks/order`, { ids: [task.id] }],
    ['DELETE', `/${B.id}/default-tasks/${task.id}`], ['DELETE', `/${B.id}/members/${caro.id}`],
  ]
  for (const [m, p, body] of own) { const r = await call(m, p, tB, body); ok(r.status < 300, `${m} ${p.replace(B.id, 'B').replace(caro.id, 'caro').replace(task.id, 'tarea')} → ${r.status}`) }
  const mine = await call('GET', `/${B.slug}`, tB)
  ok(mine.status === 200 && !('planNote' in mine.body.data), 'GET por nombre corto propio, sin la nota interna')
  const admin = await prisma.user.findFirst({ where: { isSystemAdmin: true, disabledAt: null } })
  ok((await call('GET', `/${B.id}/members`, sign(admin, null, null))).status === 200, 'el administrador del sistema mantiene el acceso')
} catch (err) {
  failN++; console.error('ERROR', err)
} finally {
  // Solo lo creado por esta corrida
  for (const o of orgs) {
    await prisma.auditLog.deleteMany({ where: { organizationId: o.id } })
    for (const m of ['defaultTask', 'notification', 'organizationMembership']) await prisma[m].deleteMany({ where: { organizationId: o.id } })
    await prisma.organization.deleteMany({ where: { id: o.id } }).catch(e => console.error('No se pudo borrar', o.id, e.message))
  }
  await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } }).catch(e => console.error('No se pudieron borrar los usuarios de prueba', e.message))
  console.log(`\n${pass} bien, ${failN} mal`)
  await prisma.$disconnect(); srv.close()
  process.exit(failN ? 1 : 0)
}
