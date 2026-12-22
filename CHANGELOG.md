# CHANGELOG — crm-backend

## 2026-12-22 — Mercado Pago: reintento cuando limita las consultas

Sin cambios de schema. En el primer pago real, MP mandó varios avisos en el mismo segundo y respondió 429 a nuestras consultas: la activación quedaba esperando el reintento del aviso o el cron horario. `mercadopago.service.js` ahora espera y reintenta hasta 3 veces ante un 429.

**Falla el cobro del mes** (requiere el frontend del mismo día): con la suscripción activa no sale ningún aviso de vencimiento. Si MP rechaza el cobro, en el momento se avisa al dueño (correo y campanita) y a los sysadmins, y corren 7 días de gracia; después, solo lectura hasta que entre el pago. Antes se esperaba a que MP pausara la suscripción. Si el aviso de MP no llega, el cron lo detecta a los 2 días. El dueño puede pagar con otra tarjeta: se corta la suscripción que falló y se abre una nueva. Sale solo con `PLAN_NOTICES=on`.

## 2026-12-22 — Seguridad: aislamiento entre empresas en /organizations

Sin cambios de schema. `requireMembership` valida la empresa activa del token, pero las rutas `/api/organizations/:id/...` operaban sobre el `:id` de la URL: con el id de otra empresa se podían cambiar sus datos y logo, ver y modificar su equipo y sus tareas predeterminadas. `GET /:slug` devolvía cualquier empresa a cualquier usuario con sesión.

- `requireSameOrganization` (nuevo, en `requireMembership.middleware.js`): el `:id` tiene que ser el de la empresa activa, si no 403. Los sysadmins no se bloquean.
- `GET /api/organizations/:slug`: solo empresas propias (si no, 404) y sin la nota interna.
- Prueba: `node scripts/test-tenant-isolation.mjs` (solo DB de desarrollo).

## 2026-12-22 — Fin de la prueba gratis y suscripción por Mercado Pago

**Schema** (aditivo, `prisma/manual-migrations/2026-12-22-plan-access.sql`, APLICAR EN PROD ANTES DEL DEPLOY): `Organization.paidUntil`, `planGraceUntil`, `planNotice`, `mpSubscriptionAt`, `mpPlanId`, `mpPreapprovalId`, `mpAmount` y `mpNextPaymentAt`.

**Variables**: `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET`. Sin las dos el cobro queda apagado y «Activar el plan» ofrece el contacto de soporte. Webhook en MP: `https://api.danteup.com/api/public/mercadopago`, eventos «Pagos» y «Planes y suscripciones». `PLAN_NOTICES=on` prende los avisos de vencimiento: sin esa variable no sale ninguno y nadie pasa a solo lectura.

- `config/plans.js` → `planAccess(org)`: `free` (sin prueba ni pagos, o precio 0: sin control), `active`, `grace` (7 días con acceso completo) y `readonly`. La gracia corre desde que se avisa, no desde el vencimiento.
- `services/plan-access.service.js`: cron cada hora, de 9 a 20 h. Correo al dueño y campanita a dueño y admins a los 7 días, 1 día y al vencer; al vencer también correo a los sysadmins. En planes pagos no se manda el de 7 días. Cada aviso sale una vez; si el correo falla se reintenta.
- `requireMembership`: en `readonly` toda escritura responde 403 con `code: 'PLAN_READONLY'` (salvo marcar avisos como leídos). Los sysadmins no se bloquean. Los presupuestos públicos siguen funcionando para los clientes finales.
- `services/plan-subscription.service.js` + `mercadopago.service.js`: un plan de MP por empresa, solo tarjeta, cobro mensual. Si se activa durante la prueba, el primer cobro es al terminar. Con la suscripción autorizada no hay avisos, vencimiento ni bloqueo; pausada o cancelada, rige lo ya pagado y después avisos y gracia. Todo se confirma contra la API de MP: webhook, vuelta del pago y cron horario solo disparan la sincronización.
- `POST /api/organizations/current/subscription` (enlace de pago), `/sync` y `DELETE` (cancelar): solo el dueño, también en solo lectura.
- `POST /api/admin/organizations/:id/subscription/amount` (sysadmin): lleva el monto de MP al precio vigente. No se cambia solo.
- Eliminar una empresa cancela antes su suscripción; si MP no responde, no se elimina.
- `GET /api/organizations/current/access`: estado para el cartel del front.
- Prueba: `node scripts/test-plan-access.mjs` (solo DB de desarrollo, correos simulados).

## 2026-12-14 — Panel Sistema: actividad con detalle y paginada

Sin cambios de schema. Requiere el frontend del mismo día (la actividad de empresa y usuario pasa de lista a `{ items, nextBefore }`).

- `admin-activity.service.js`: cada evento trae el registro al que apunta (presupuesto con número, cliente y total; movimiento de caja con monto, cuenta, fecha, medio de pago y estado; proyecto, cliente, tarea) y, si es de auditoría, resultado, código, ruta e IP. Una consulta por tipo, sin N+1.
- Se ocultan las filas de auditoría exitosas que repiten un evento de historial (mismo tipo y usuario, ±10 s). Los errores se muestran siempre.
- Paginado con cursor `fecha|id` (hay eventos con el mismo instante por cargas en lote). Detalle de empresa y de usuario traen 10; `GET /api/admin/activity?organizationId|userId&before&limit` trae los siguientes.

## 2026-12-14 — Envío de correos por Resend

Sin cambios de schema. Si está `RESEND_API_KEY`, todos los correos salen por la API de Resend (como en Hermes I); si no, siguen por SMTP (Migadu), igual que antes.

- `email.service.js`: `sendTracked` elige el proveedor. Con Resend usa `POST /emails` (adjuntos en base64, `reply_to` opcional, reintento ante `rate_limit_exceeded`) y guarda el consumo que informa Resend (`x-resend-daily-quota` / `x-resend-monthly-quota`) con `recordProviderUsage`. El panel Sistema → Correos pasa a mostrar ese número.
- Remitente: `MAIL_FROM_ADDRESS` (dirección del dominio verificado en Resend). Si falta, `SMTP_USER` como antes. El nombre visible sigue saliendo de `EMAIL_FROM` o del nombre de la empresa.
- Env nuevas: `RESEND_API_KEY`, `MAIL_FROM_ADDRESS`, `MAIL_REPLY_TO` (opcional), `MAIL_ADMIN_TO` (alerta de backup fallido; si falta, `SMTP_USER`).
- Un error al registrar el consumo ya no hace fallar un envío ni tapa el error real del proveedor.
- Panel Sistema → Infraestructura: el servicio de correo muestra "Email (Resend)" con el remitente.

## 2026-12-08 — Condiciones del plan editables desde el panel Sistema

**Schema** (aditivo, `prisma/manual-migrations/2026-12-08-plan-terms.sql`, APLICAR EN PROD ANTES DEL DEPLOY): `Organization.planPrice` (precio mensual especial), `planIncludedUsers` (usuarios incluidos especiales) y `planNote` (nota interna). Null = lo del plan.

- `PATCH /api/admin/organizations/:id/plan-terms` (sysadmin): prueba gratis (`trialEndsAt` AAAA-MM-DD o null), precio, usuarios incluidos, nota y motivo. Queda en la auditoría como `admin.organization.plan_terms` con antes/después.
- `GET /api/admin/organizations/:id` devuelve `danteupPlan` (plan efectivo, prueba, usuarios activos, nota).
- `config/plans.js`: `effectivePlan(org)` y `trialInfo(fecha)`. `GET /api/organizations/current/plan` usa el precio y los usuarios especiales; la nota interna nunca se envía al cliente.

## 2026-12-08 — Prueba gratis en «Mi plan»

**Schema** (aditivo, `prisma/manual-migrations/2026-12-08-trial.sql`, APLICAR EN PROD ANTES DEL DEPLOY): `Organization.trialEndsAt` (último día de la prueba, medianoche UTC; null = sin prueba). El mismo SQL carga Friwood hasta el 20/12/2026 (90 días desde el alta del 21/09).

- `GET /api/organizations/current/plan` devuelve `trial` ({ endsAt, daysLeft, active }), con los días contados en hora de Argentina.

## 2026-12-08 — «Mi plan» (plan de DanteUP contratado)

- `src/config/plans.js`: catálogo de planes (hoy solo `beta_fundador`, copiado de `OFERTA_BETA` de la landing) y datos de soporte (`SUPPORT_EMAIL`, `SUPPORT_WHATSAPP` opcionales por env).
- `GET /api/organizations/current/plan` (dueño y admins; colaboradores → 403): plan, uso de usuarios (activos, invitados, adicionales y costo), total mensual, soporte y `canRequestChange` (solo el dueño).
- `Organization.plan` (free/pro/enterprise) no se usa para esto.

## 2026-12-08 — Fecha de cobro al confirmar en hora de Argentina

- `confirmMovement` (Confirmar en Finanzas y en Membresías) toma la fecha de hoy en Argentina (UTC-3), guardada como medianoche UTC. Antes usaba el reloj del servidor (UTC) y confirmar entre las 21 y las 24 h quedaba con fecha del día siguiente (p. ej. 31/12 22 h → 1/1, ingreso en el mes equivocado).

## 2026-12-08 — Membresías: estado del pago del mes

- `GET /api/memberships` devuelve por membresía `currentCharge` (cobro del mes en curso, buscado por `period`, con estado paid/pending/overdue) y `oldestOverdue` (atrasado más viejo de meses anteriores y cuántos hay), y `currentPeriod` en la respuesta. Sin cambios de schema.

## 2026-12-08 — Registro de correos enviados (panel Sistema → Correos)

**Cambio:** cada correo que manda el CRM queda registrado, para saber cuántos se usaron y cuántos quedan del cupo del proveedor.

**Schema** (aditivo, `prisma/manual-migrations/2026-12-08-mail-usage.sql`, aplicado en prod antes del deploy): tabla `MailUsage`, una fila por día (`D:AAAA-MM-DD`) y una por mes (`M:AAAA-MM`) con enviados, fallidos, desglose por tipo (`byKind`), `providerCount` y `alertLevel`. Fechas en hora de Argentina.

- `email.service.js`: los 11 envíos pasan por `sendTracked(tipo, opciones)`, que manda y registra el resultado. El registro nunca hace fallar un envío.
- `mail-usage.service.js`: conteo atómico (INSERT … ON CONFLICT), límites por env `MAIL_DAILY_LIMIT` y `MAIL_MONTHLY_LIMIT` (vacío o 0 = sin límite), alerta por correo a los administradores del sistema al pasar el 70 % y el 90 % (una vez por período).
- Hoy (Migadu) el número es conteo propio. Para Resend queda `recordProviderUsage({ day, month })`: guarda el consumo que informa el proveedor y la pantalla lo usa en lugar del conteo propio.
- Endpoint nuevo: `GET /api/admin/mail-usage` (auth + requireSystemAdmin).

## 2026-11-17 — Consola de super administración (panel Sistema)

**Cambio:** se amplía el panel Sistema a una consola completa, con auditoría, suspensión de empresas, cuentas deshabilitables y monitoreo.

**Schema** (aditivo, `prisma/manual-migrations/2026-11-17-super-admin.sql`):
- `Organization`: `status` (enum `OrgStatus` active/suspended, por defecto active), `suspendedAt` y `suspendedReason`.
- `User`: `disabledAt`, `disabledReason` y `lastLoginAt`.
- Tabla `AuditLog` con 5 índices. No tiene FKs, para que el evento sobreviva al borrado del usuario o la empresa.
- Generator: `previewFeatures = ["metrics"]` para las métricas del pool de Prisma.

**Endpoints nuevos.** Todos pasan por `auth`, `requireSystemAdmin` y un rate limit por admin:
- `GET /api/admin/dashboard?period=30d|90d|12m`
- `GET /api/admin/organizations` (búsqueda, filtros, orden y paginación en el servidor), `GET /api/admin/organizations/:id` y `PATCH /api/admin/organizations/:id/status`
- `GET /api/admin/users` y `GET /api/admin/users/:id`, `PATCH /api/admin/users/:id/status`
- `GET /api/admin/explorer/entities`, `GET /api/admin/explorer/orphans`, `GET /api/admin/explorer/:entity` y `GET /api/admin/explorer/:entity/:id`
- `GET /api/admin/finance`
- `GET /api/admin/audit`, `GET /api/admin/audit/filters` y `GET /api/admin/audit/:id`
- `GET /api/admin/infra`, `GET /api/admin/backups` y `POST /api/admin/backups/run`
- `GET /api/admin/export/:dataset?format=csv|xlsx`
- `POST /api/auth/logout`, que solo registra el cierre de sesión en la auditoría.

**Seguridad:**
- `auth` verifica en la DB, con caché de 30 s, si la cuenta está deshabilitada o borrada. El valor de `isSystemAdmin` sale de la DB, no del claim del JWT.
- `requireMembership` bloquea a los miembros de una empresa suspendida.
- El login rechaza las cuentas deshabilitadas, guarda `lastLoginAt`, audita los ingresos exitosos y los fallidos, y prefiere una empresa no suspendida como empresa inicial.
- `switch-organization` no permite entrar a una empresa suspendida.
- Validación con listas blancas de todos los filtros y órdenes (`utils/admin-params.js`). No hay SQL arbitrario.
- El explorador y las exportaciones nunca exponen password, hashes, tokens ni firmas.
- Un admin no puede deshabilitarse a sí mismo ni deshabilitar a otro systemadmin.
- El backup manual se bloquea fuera de producción, porque el bucket es compartido.
- Rate limits: 600 pedidos cada 15 min en general, 30 cada 15 min en acciones y exportaciones, y 3 backups por hora.

**Auditoría:**
- El middleware `auditMutations` registra toda escritura de la API: usuario, empresa, entidad, id, IP, user-agent y resultado. No guarda el body.
- Las acciones administrativas guardan los valores antes y después.
- También se auditan los backups (cron o manual) y las exportaciones.

**Monitoreo:**
- Postgres: versión, tamaño, conexiones y máximo de conexiones, tamaño de tablas e índices, uso de índices y `pg_stat_statements` cuando está disponible.
- Prisma: pool, cantidad de queries, consultas lentas sin parámetros y errores.
- Proceso: memoria, CPU y uptime.
- La respuesta se cachea 20 s.

**Capacidad de la base:**
- Postgres colapsa al quedarse sin disco, así que la capacidad sale de dos fuentes:
  - `DB_CAPACITY_BYTES`, una cuota explícita, si está definida;
  - si no, el disco del servidor medido con `statfs`, solo cuando la base comparte host con el backend.
- En prod (Dokploy) el disco del VPS es de 96 GB.
- Las bases remotas se informan como no disponibles.
- Alertas al 80 % y al 90 % en el dashboard.

**Finanzas:**
- Todo se agrupa por moneda.
- Presupuestado, facturado y cobrado son conceptos separados. Cobrado son los ingresos de caja confirmados.
- Los ingresos propios del SaaS se informan como no disponibles, porque no hay un modelo de cobro de planes.

**Otros:**
- `backup.service.js` devuelve el resultado de cada ejecución y lo registra en la auditoría.
- CORS expone `Content-Disposition` y `X-Row-Count`.
- Dependencia nueva: `exceljs`.

**Archivos:**
- Servicios `admin-*.service.js`, `audit.service.js`, `account-status.service.js` y `db-metrics.service.js`.
- `controllers/admin-console.controller.js`, `utils/admin-params.js` y `routes/admin.routes.js`.
- `config/db.js` y los middlewares `auth` y `requireMembership`.
- Controladores `login` y `auth`, `app.js` y `backup.service.js`.
- Scripts `scripts/apply-sql.js` y `scripts/test-admin-console.mjs`.

**Validación:**
- `scripts/test-admin-console.mjs` contra la DB de desarrollo: 74 de 74 OK.
- Lo que cubre: permisos (401, 403, claim falsificado), cálculos contra sumas directas, filtros, paginación, campos sensibles, suspensión y deshabilitación con efecto inmediato, auditoría con valores antes y después, exportaciones CSV y XLSX, infraestructura y el bloqueo del backup.

**Deploy:** aplicar primero el SQL en la DB de Dokploy, que es aditivo, y recién después deployar.

## 2026-11-16 — Panel de sistema (`/api/admin`)

**Cambio:** endpoints nuevos, solo para administradores del sistema (`User.isSystemAdmin`).

- `GET /api/admin/overview` (solo lectura):
  - **Base de datos:** ping y latencia, tamaño (`pg_database_size`), versión de Postgres, conexiones a la DB y filas de las tablas principales.
  - **Backups:** archivos del bucket `backups` de Supabase Storage, con fecha y peso.
  - **Resumen:** usuarios (total, verificados, sin empresa, altas de 7 y 30 días) y empresas (total, por plan, altas).
  - **Usuarios:** nombre, email, verificación, alta y empresas con rol y estado.
  - **Empresas:** dueño, equipo (activos, invitados, deshabilitados), clientes, presupuestos, proyectos, plan y alta.
- `PATCH /api/admin/organizations/:id/plan` con body `{ plan: 'free' | 'pro' | 'enterprise' }`. Queda registrado en el log como `[admin] Plan de …`.

**Motivo:** ver desde el CRM el estado de la base, los usuarios registrados y las empresas, y cambiar el plan de una empresa.

**Archivos:**
- `src/middlewares/requireSystemAdmin.middleware.js` (nuevo): además del claim del JWT, vuelve a leer `isSystemAdmin` en la DB en cada pedido. Así, quitar el permiso tiene efecto inmediato y no a las 24 h, cuando vence el token.
- `src/controllers/admin.controller.js` (nuevo)
- `src/routes/admin.routes.js` (nuevo)
- `src/app.js`: monta `/api/admin`.

**Impacto:**
- No cambia el schema ni las rutas existentes.
- Hoy `Organization.plan` no habilita ni limita ninguna función: cambiarlo solo actualiza el dato.
- Para usarlo en producción, el usuario necesita `isSystemAdmin = true` en la DB de Dokploy.

**Validación (DB de desarrollo):**
- Sin token: 401. Usuario común: 403, incluso con un JWT que dice `isSystemAdmin: true`.
- Systemadmin: 200, con datos correctos.
- Plan inválido: 400. Cambio de plan y vuelta atrás: 200.
