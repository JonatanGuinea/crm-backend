import { GRACE_DAYS, READONLY_DAYS } from '../config/plans.js'
import { sendTracked, systemFrom } from './email.service.js'

/* Correos de vencimiento de la prueba gratis o del plan (los dispara plan-access.service.js). */

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173'

const esc  = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const day  = d => new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const ars  = n => `$${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const bold = s => `<strong style="color:#F2EDE3;">${esc(s)}</strong>`

// title, paragraphs y footer llegan ya escapados
function buildHtml({ kicker, title, paragraphs, boxLabel, boxValue, buttonLabel, buttonUrl, footer }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">
        <tr><td style="padding:24px 32px;background:#0B0B0C;border-bottom:1px solid #2C2C2F;">
          <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:1px;">DANTEUP</span>
        </td></tr>
        <tr><td style="padding:32px;background:#1E1E20;border-bottom:1px solid #2C2C2F;">
          <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">${kicker}</p>
          <h1 style="margin:0;color:#F2EDE3;font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-0.5px;">${title}</h1>
        </td></tr>
        <tr><td style="padding:28px 32px 10px;">
          ${paragraphs.map(p => `<p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">${p}</p>`).join('\n          ')}
        </td></tr>
        <tr><td style="padding:0 32px 20px;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#1E1E20;border-radius:0 8px 8px 0;border:1px solid #2C2C2F;"><tr><td style="padding:12px 16px;">
            <p style="margin:0 0 2px;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;">${boxLabel}</p>
            <p style="margin:0;color:#F2EDE3;font-size:18px;font-weight:700;">${boxValue}</p>
          </td></tr></table>
        </td></tr>
        <tr><td style="padding:0 32px 28px;">
          <a href="${esc(buttonUrl)}" style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;text-align:center;">${buttonLabel}</a>
        </td></tr>
        <tr><td style="padding:18px 32px;text-align:center;background:#0B0B0C;border-top:1px solid #2C2C2F;">
          <p style="margin:0;color:#8C877E;font-size:11px;line-height:1.6;">${footer}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

export async function sendPlanNoticeEmail({ to, name, orgName, stage, kind, daysLeft, endedAlready, endsAt, graceUntil, readonlyUntil, monthlyTotal, support, online }) {
  const trial = kind === 'trial'
  const failed = kind === 'subscription' // falló el cobro del mes
  const the   = trial ? 'Tu prueba gratis' : 'Tu plan'
  const what  = trial ? 'La prueba gratis' : 'El plan'
  const verb  = trial ? 'activar' : 'renovar'
  const when  = stage === 'end' ? (endedAlready ? 'terminó' : 'termina hoy')
    : stage === '1d' ? 'termina mañana' : `termina en ${daysLeft} días`
  const readonly = stage === 'readonly'
  const title = readonly ? 'Tu empresa está en solo lectura en DANTEUP' : failed ? 'No pudimos cobrar tu plan de DANTEUP' : `${the} de DANTEUP ${when}`

  const paragraphs = readonly
    ? [
        `Hola, ${esc(name)}. No registramos el pago del plan de ${bold(orgName)}: desde hoy podés entrar y ver tus datos, pero no crear ni modificar.`,
        `Si no se hace el pago, después del ${bold(day(readonlyUntil))} se bloquea el acceso para todo el equipo.`,
        'No se borra nada: en cuanto se hace el pago, vuelve todo como estaba.',
      ]
    : failed
    ? [
        `Hola, ${esc(name)}. Mercado Pago no pudo hacer el cobro de este mes del plan de ${bold(orgName)}.`,
        `Tenés ${GRACE_DAYS} días de gracia: seguís usando todo hasta el ${bold(day(graceUntil))}. Después quedan ${READONLY_DAYS} días de solo lectura y, si no se hace el pago, el ${bold(day(readonlyUntil))} es el último día con acceso.`,
        'Revisá que la tarjeta esté vigente y tenga saldo, por si Mercado Pago vuelve a intentarlo, o pagá con otra tarjeta desde el botón. Si el pago ya se hizo, no tenés que hacer nada.',
      ]
    : stage === 'end'
    ? [
        `Hola, ${esc(name)}. ${what} de ${bold(orgName)} ${endedAlready ? 'terminó' : 'termina hoy,'} el ${bold(day(endsAt))}.`,
        `No se corta nada de golpe: seguís usando todo hasta el ${bold(day(graceUntil))}. Después vas a poder entrar y ver tus datos, pero no crear ni modificar, hasta el ${bold(day(readonlyUntil))}. Pasada esa fecha se bloquea el acceso hasta ${verb} el plan.`,
        'Tus clientes, presupuestos y movimientos quedan guardados: no se borra nada.',
      ]
    : [
        `Hola, ${esc(name)}. ${what} de ${bold(orgName)} termina el ${bold(day(endsAt))}.`,
        online
          ? `Podés ${verb} el plan desde el botón, con tarjeta por Mercado Pago. Si lo hacés antes, el primer cobro es recién al día siguiente de esa fecha.`
          : `Para ${verb} el plan y seguir sin cortes, escribinos desde el botón. Tus datos quedan tal como están.`,
      ]

  const ask = `Hola, quiero ${verb} el plan de ${orgName} en DANTEUP.`
  const buttonUrl = online ? `${FRONTEND_URL}/profile#mi-plan` : support.whatsapp
    ? `https://wa.me/${support.whatsapp}?text=${encodeURIComponent(ask)}`
    : `mailto:${support.email}?subject=${encodeURIComponent(`Quiero ${verb} el plan — ${orgName}`)}&body=${encodeURIComponent(ask)}`

  await sendTracked('plan_notice', {
    from: systemFrom(),
    to,
    subject: `${title} — ${orgName}`,
    html: buildHtml({
      kicker: 'Tu plan', title, paragraphs,
      boxLabel: 'Plan mensual', boxValue: `${ars(monthlyTotal)} por mes`,
      buttonLabel: failed && online ? 'Revisar mi plan' : online ? `${trial ? 'Activar' : 'Renovar'} el plan` : `Quiero ${verb} el plan`, buttonUrl,
      footer: `Consultas: ${esc(support.email)} · ${esc(support.hours)}`,
    }),
  })
  console.log(`[email] Aviso de plan (${stage}) enviado → ${to}`)
}

export async function sendPlanEndedAdminEmail({ to, orgId, orgName, ownerName, ownerEmail, kind, endsAt, graceUntil, monthlyTotal }) {
  const what = kind === 'trial' ? 'la prueba gratis' : 'el plan pago'
  const failed = kind === 'subscription'
  await sendTracked('system_alert', {
    from: systemFrom(),
    to,
    subject: failed ? `[DANTEUP] Falló el cobro de ${orgName}` : `[DANTEUP] Vence ${what} de ${orgName}`,
    html: buildHtml({
      kicker: 'Panel Sistema', title: failed ? `${esc(orgName)}: falló el cobro del mes` : `${esc(orgName)}: vence ${what}`,
      paragraphs: [
        `${failed ? 'Cubierto hasta el' : 'Vencimiento:'} ${bold(day(endsAt))}. Tiene acceso completo hasta el ${bold(day(graceUntil))}; después pasa a ${READONLY_DAYS} días de solo lectura y al final se bloquea.`,
        `Dueño: ${bold(ownerName)} (${esc(ownerEmail)}).`,
        failed ? 'Cuando entre el pago en Mercado Pago, se normaliza sola.' : 'Cuando active la suscripción en Mercado Pago, se habilita sola.',
      ],
      boxLabel: 'A cobrar', boxValue: `${ars(monthlyTotal)} por mes`,
      buttonLabel: 'Abrir la empresa en el panel', buttonUrl: `${FRONTEND_URL}/admin/organizations/${orgId}`,
      footer: 'Aviso automático para los administradores del sistema',
    }),
  })
}
