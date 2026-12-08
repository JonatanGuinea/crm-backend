import nodemailer from 'nodemailer'
import { recordMail, setAlertSender } from './mail-usage.service.js'

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173'
const BACKEND_URL  = process.env.BACKEND_URL  || `http://localhost:${process.env.PORT || 8000}`

// Remitente de los emails del sistema (recuperación, verificación, invitaciones, alertas).
// Siempre se envía desde la cuenta autenticada (SMTP_USER), que el servidor SMTP acepta; de
// EMAIL_FROM se toma solo el nombre visible. Acepta "Nombre <dir>" o solo "Nombre".
// Antes se usaba EMAIL_FROM tal cual: en prod era solo un nombre, sin dirección, y Migadu
// rechazaba el envío ("550 sender address rejected") → recuperación/verificación/invitaciones fallaban.
function systemFrom() {
  const raw  = (process.env.EMAIL_FROM || '').trim()
  const name = raw.includes('<')
    ? raw.slice(0, raw.indexOf('<'))
    : (raw.includes('@') ? '' : raw)
  const clean = name.replace(/["']/g, '').trim() || 'DANTEUP CRM'
  return `${clean} <${process.env.SMTP_USER}>`
}

export async function sendPasswordResetEmail({ to, name, token }) {
  const resetUrl = `${FRONTEND_URL}/reset-password?token=${token}`
  const subject  = 'Restablecer contraseña — DANTEUP CRM'
  const html     = buildPasswordResetEmailHtml({ name, resetUrl })

  await sendTracked('password_reset', {
    from: systemFrom(),
    to,
    subject,
    html,
  })

  console.log(`[email] Reset de contraseña → ${to} | ${resetUrl}`)
}

function buildPasswordResetEmailHtml({ name, resetUrl }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Restablecer contraseña — DANTEUP</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">DANTEUP</span>
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Recuperar acceso</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Solicitud recibida</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">Restablecer contraseña</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">Usá el botón para crear una nueva contraseña.</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 8px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${name}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong style="color:#F2EDE3;">DANTEUP</strong>.
              </p>
              <p style="margin:0 0 28px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Si no fuiste vos, podés ignorar este email — tu contraseña actual no cambiará. El enlace expira en <strong style="color:#F2EDE3;">30 minutos</strong>.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 32px;background:#141415;">
              <a href="${resetUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Crear nueva contraseña
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;text-align:center;">O copiá este enlace en tu navegador:</p>
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${resetUrl}" style="color:#B9B4AA;text-decoration:none;">${resetUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendPasswordChangeEmail({ to, name, token }) {
  const confirmUrl = `${FRONTEND_URL}/confirm-password-change?token=${token}`
  const subject    = 'Confirmá el cambio de contraseña — DANTEUP CRM'
  const html       = buildPasswordChangeEmailHtml({ name, confirmUrl })

  await sendTracked('password_change', {
    from: systemFrom(),
    to,
    subject,
    html,
  })

  console.log(`[email] Cambio de contraseña → ${to} | ${confirmUrl}`)
}

function buildPasswordChangeEmailHtml({ name, confirmUrl }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Confirmá el cambio de contraseña — DANTEUP</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">DANTEUP</span>
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Seguridad</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Solicitud de cambio</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">Cambio de contraseña</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">Confirmá para aplicar el cambio.</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 8px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${name}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Recibimos una solicitud para cambiar la contraseña de tu cuenta en <strong style="color:#F2EDE3;">DANTEUP</strong>.
              </p>
              <p style="margin:0 0 28px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Hacé clic en el botón para confirmar el cambio. Si no fuiste vos, ignorá este email — tu contraseña actual seguirá siendo la misma.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 32px;background:#141415;">
              <a href="${confirmUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Confirmar cambio de contraseña
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;text-align:center;">O copiá este enlace en tu navegador:</p>
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${confirmUrl}" style="color:#B9B4AA;text-decoration:none;">${confirmUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;">Este enlace expira en 30 minutos. Si no solicitaste este cambio, ignorá este email.</p>
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendVerificationEmail({ to, name, token }) {
  const verifyUrl = `${FRONTEND_URL}/verify-email?token=${token}`
  const subject   = 'Confirmá tu cuenta en DANTEUP CRM'
  const html      = buildVerificationEmailHtml({ name, verifyUrl })

  await sendTracked('verification', {
    from: systemFrom(),
    to,
    subject,
    html,
  })

  console.log(`[email] Verificación → ${to} | ${verifyUrl}`)
}

function buildVerificationEmailHtml({ name, verifyUrl }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Confirmá tu cuenta — DANTEUP</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">

  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">DANTEUP</span>
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Verificación</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Nueva cuenta</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">Confirmá tu cuenta</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">Estás a un paso de empezar.</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 8px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${name}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Gracias por registrarte en <strong style="color:#F2EDE3;">DANTEUP</strong>. Para activar tu cuenta y comenzar a usarla, confirmá tu dirección de email haciendo clic en el botón de abajo.
              </p>
              <p style="margin:0 0 28px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Este enlace es válido por <strong style="color:#F2EDE3;">24 horas</strong>.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 32px;background:#141415;">
              <a href="${verifyUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Confirmar email
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;text-align:center;">O copiá este enlace en tu navegador:</p>
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${verifyUrl}" style="color:#B9B4AA;text-decoration:none;">${verifyUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;">Si no creaste esta cuenta, ignorá este email.</p>
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>

</body>
</html>`
}

function createTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 465,
    secure: true,
    authMethod: 'PLAIN',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })
}

// Todo envío pasa por acá: manda y anota el resultado en el registro de correos (MailUsage).
async function sendTracked(kind, options) {
  try {
    const info = await createTransporter().sendMail(options)
    await recordMail(kind, true)
    return info
  } catch (err) {
    await recordMail(kind, false)
    throw err
  }
}

export async function sendInvitationEmail({ to, inviteeName, orgName, role, inviteLink, isNewUser }) {
  const subject = `Te invitaron a unirse a ${orgName}`
  const html    = buildInvitationEmailHtml({ inviteeName, orgName, role, inviteLink, isNewUser })

  await sendTracked('invitation', {
    from: systemFrom(),
    to,
    subject,
    html,
  })

  console.log(`[email] Invitación → ${to} | ${orgName} | ${role} | ${inviteLink}`)
}

function buildInvitationEmailHtml({ inviteeName, orgName, role, inviteLink, isNewUser }) {
  const roleLabel = role === 'admin' ? 'Administrador' : 'Miembro'
  const greeting  = inviteeName ? `Hola, ${inviteeName}` : '¡Hola!'
  const ctaText   = isNewUser ? 'Crear cuenta y unirse' : 'Aceptar invitación'
  const subtitle  = isNewUser
    ? 'Creá tu cuenta para comenzar'
    : 'Hacé clic para unirte al equipo'

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Invitación a ${orgName} — DANTEUP</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">DANTEUP</span>
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Invitación</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Nueva invitación</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">${orgName}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">${subtitle}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 8px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">${greeting}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Te invitaron a unirte a <strong style="color:#F2EDE3;">${orgName}</strong> en DANTEUP con el rol de <strong style="color:#F2EDE3;">${roleLabel}</strong>.
              </p>
              <p style="margin:0 0 28px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Este enlace es válido por <strong style="color:#F2EDE3;">7 días</strong>. Si no esperabas esta invitación, podés ignorar este email.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 32px;background:#141415;">
              <a href="${inviteLink}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                ${ctaText}
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0 0 4px;color:#8C877E;font-size:11px;text-align:center;">O copiá este enlace en tu navegador:</p>
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${inviteLink}" style="color:#B9B4AA;text-decoration:none;">${inviteLink}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendMonthlyReportEmail({ to, ownerName, orgName, year, month, pdfBuffer }) {
  const monthStr = new Date(year, month - 1, 1)
    .toLocaleDateString('es-AR', { month: 'long', year: 'numeric' })
  const monthId  = `${year}-${String(month).padStart(2, '0')}`
  const filename = `informe-${orgName.toLowerCase().replace(/\s+/g, '-')}-${monthId}.pdf`
  const subject  = `Informe mensual ${monthStr} — ${orgName}`
  const html     = buildReportEmailHtml({ ownerName, orgName, monthStr, filename })

  await sendTracked('monthly_report', {
    from: `${orgName} - Informe mensual <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
    attachments: [{ filename, content: pdfBuffer }],
  })

  console.log(`[email] Informe mensual → ${to} | ${subject} | PDF: ${pdfBuffer.length} bytes`)
}

function buildReportEmailHtml({ ownerName, orgName, monthStr, filename }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Informe mensual ${monthStr}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">DANTEUP</span>
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Informe mensual</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">${orgName}</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;text-transform:capitalize;">${monthStr}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">Resumen ejecutivo del período.</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 8px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${ownerName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Adjunto encontrás el informe mensual de <strong style="color:#F2EDE3;">${orgName}</strong> correspondiente a <strong style="color:#F2EDE3;">${monthStr}</strong>.
              </p>
              <p style="margin:0 0 8px;color:#B9B4AA;font-size:14px;line-height:1.65;">El reporte incluye:</p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr><td style="padding:6px 0;color:#B9B4AA;font-size:13px;line-height:1.5;">
                  <span style="display:inline-block;width:10px;height:2px;background:#2C2C2F;vertical-align:middle;margin-right:10px;"></span>Resumen financiero del mes
                </td></tr>
                <tr><td style="padding:6px 0;color:#B9B4AA;font-size:13px;line-height:1.5;">
                  <span style="display:inline-block;width:10px;height:2px;background:#2C2C2F;vertical-align:middle;margin-right:10px;"></span>Estado de presupuestos
                </td></tr>
                <tr><td style="padding:6px 0;color:#B9B4AA;font-size:13px;line-height:1.5;">
                  <span style="display:inline-block;width:10px;height:2px;background:#2C2C2F;vertical-align:middle;margin-right:10px;"></span>Situación de proyectos
                </td></tr>
                <tr><td style="padding:6px 0;color:#B9B4AA;font-size:13px;line-height:1.5;">
                  <span style="display:inline-block;width:10px;height:2px;background:#2C2C2F;vertical-align:middle;margin-right:10px;"></span>Inventario y alertas de stock
                </td></tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;">Archivo adjunto: <strong style="color:#B9B4AA;">${filename}</strong></p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Generado automáticamente por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendQuoteReminderEmail({ to, clientName, orgName, orgLogo, quoteId, quoteNumber, quoteTitle, total, currency }) {
  const publicUrl  = `${FRONTEND_URL}/p/presupuesto/${quoteId}`
  const orgLogoUrl = orgLogo ? `${BACKEND_URL}/uploads/${orgLogo}` : null
  const num        = String(quoteNumber).padStart(3, '0')
  const sym        = currency === 'USD' ? 'US$' : '$'
  const totalFmt   = `${sym}${Number(total).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const subject = `Recordatorio · Presupuesto #${num} — ${orgName}`
  const html    = buildReminderEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, totalFmt, publicUrl })

  await sendTracked('quote_reminder', {
    from: `${orgName} - Recordatorio <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  })

  console.log(`[email] Recordatorio → ${to} | Presupuesto #${num} | ${publicUrl}`)
}

function buildReminderEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, totalFmt, publicUrl }) {
  const logoBlock = orgLogoUrl
    ? `<img src="${orgLogoUrl}" alt="${orgName}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;">`
    : `<span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">${orgName}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Recordatorio · Presupuesto #${num}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoBlock}
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Recordatorio</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Presupuesto</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">#${num}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">${quoteTitle}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 16px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${clientName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Hace unos días te enviamos el presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong> y aún no recibimos tu respuesta.
              </p>
              <p style="margin:0 0 20px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Si tenés alguna consulta o necesitás algún ajuste, no dudes en contactarnos. El presupuesto sigue disponible en el enlace de abajo.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 24px;background:#141415;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#1E1E20;border-radius:0 8px 8px 0;border:1px solid #2C2C2F;">
                <tr>
                  <td style="padding:12px 16px;">
                    <p style="margin:0 0 2px;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;">Total</p>
                    <p style="margin:0;color:#F2EDE3;font-size:18px;font-weight:700;">${totalFmt}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <a href="${publicUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Ver presupuesto
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${publicUrl}" style="color:#B9B4AA;text-decoration:none;">${publicUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendPaymentReminderEmail({
  to, clientName, orgName, orgLogo,
  quoteId, quoteNumber, quoteTitle,
  installmentNumber, installmentTotal, amount, currency
}) {
  const publicUrl  = `${FRONTEND_URL}/p/presupuesto/${quoteId}`
  const orgLogoUrl = orgLogo ? `${BACKEND_URL}/uploads/${orgLogo}` : null
  const num        = String(quoteNumber).padStart(3, '0')
  const sym        = currency === 'USD' ? 'US$' : '$'
  const amountFmt  = `${sym}${Number(amount).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const isFirst   = installmentNumber === 1
  const cuotaLabel = isFirst
    ? 'Primer pago'
    : installmentTotal > 1
      ? `Cuota ${installmentNumber} de ${installmentTotal}`
      : 'Pago'

  const subject = `Recordatorio de pago · ${cuotaLabel} — Presupuesto #${num} — ${orgName}`
  const html    = buildPaymentReminderEmailHtml({
    clientName, orgName, orgLogoUrl, num, quoteTitle,
    cuotaLabel, amountFmt, publicUrl
  })

  await sendTracked('payment_reminder', {
    from: `${orgName} - Recordatorio <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  })

  console.log(`[email] Recordatorio de pago → ${to} | ${cuotaLabel} | Presupuesto #${num}`)
}

function buildPaymentReminderEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, cuotaLabel, amountFmt, publicUrl }) {
  const logoBlock = orgLogoUrl
    ? `<img src="${orgLogoUrl}" alt="${orgName}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;">`
    : `<span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">${orgName}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Recordatorio de pago · ${cuotaLabel}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoBlock}
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Recordatorio de pago</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Presupuesto #${num}</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">${cuotaLabel}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">${quoteTitle}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 16px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${clientName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Te recordamos que hoy vence el <strong style="color:#F2EDE3;">${cuotaLabel}</strong> del presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong>.
              </p>
              <p style="margin:0 0 20px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Podés revisar el detalle completo en el enlace de abajo. Si ya realizaste el pago, ignorá este mensaje.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 24px;background:#141415;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#1E1E20;border-radius:0 8px 8px 0;border:1px solid #2C2C2F;">
                <tr>
                  <td style="padding:12px 16px;">
                    <p style="margin:0 0 2px;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;">Monto a abonar</p>
                    <p style="margin:0;color:#F2EDE3;font-size:18px;font-weight:700;">${amountFmt}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <a href="${publicUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Ver presupuesto
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${publicUrl}" style="color:#B9B4AA;text-decoration:none;">${publicUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendMembershipReminderEmail({
  to, clientName, orgName, orgLogo,
  membershipName, periodLabel, dueDate, amount, currency
}) {
  const orgLogoUrl = orgLogo ? `${BACKEND_URL}/uploads/${orgLogo}` : null
  const isUSD      = currency === 'USD'
  const amountFmt  = `${isUSD ? 'US$' : '$'}${Number(amount).toLocaleString('es-AR', { minimumFractionDigits: isUSD ? 2 : 0, maximumFractionDigits: isUSD ? 2 : 0 })}`
  const dueFmt     = new Date(dueDate).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  const subject = `Recordatorio de pago · ${membershipName} (${periodLabel}) — ${orgName}`
  const html    = buildMembershipReminderEmailHtml({
    clientName: esc(clientName), orgName: esc(orgName), orgLogoUrl,
    membershipName: esc(membershipName), periodLabel, dueFmt, amountFmt
  })

  await sendTracked('membership_reminder', {
    from: `${orgName} - Recordatorio <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  })

  console.log(`[email] Recordatorio de membresía → ${to} | ${membershipName} | ${periodLabel}`)
}

function buildMembershipReminderEmailHtml({ clientName, orgName, orgLogoUrl, membershipName, periodLabel, dueFmt, amountFmt }) {
  const logoBlock = orgLogoUrl
    ? `<img src="${orgLogoUrl}" alt="${orgName}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;">`
    : `<span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">${orgName}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Recordatorio de pago · ${membershipName}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoBlock}
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Recordatorio de pago</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Membresía</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">${membershipName}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;text-transform:capitalize;">${periodLabel}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 16px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${clientName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Te recordamos que el pago de tu membresía <strong style="color:#F2EDE3;">${membershipName}</strong> venció el <strong style="color:#F2EDE3;">${dueFmt}</strong> y todavía figura como pendiente.
              </p>
              <p style="margin:0 0 20px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Si ya realizaste el pago, ignorá este mensaje. Ante cualquier duda, respondé este correo o contactá a ${orgName}.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#1E1E20;border-radius:0 8px 8px 0;border:1px solid #2C2C2F;">
                <tr>
                  <td style="padding:12px 16px;">
                    <p style="margin:0 0 2px;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;">Monto a abonar</p>
                    <p style="margin:0;color:#F2EDE3;font-size:18px;font-weight:700;">${amountFmt}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendQuoteExpiredEmail({ to, clientName, orgName, orgLogo, quoteId, quoteNumber, quoteTitle, validUntil }) {
  const esc        = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const publicUrl  = `${FRONTEND_URL}/p/presupuesto/${quoteId}`
  const orgLogoUrl = orgLogo ? `${BACKEND_URL}/uploads/${orgLogo}` : null
  const num        = String(quoteNumber).padStart(3, '0')
  const validFmt   = new Date(validUntil).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

  const subject = `Tu presupuesto #${num} venció — ${orgName}`
  const html    = buildQuoteExpiredEmailHtml({
    clientName: esc(clientName), orgName: esc(orgName), orgLogoUrl,
    num, quoteTitle: esc(quoteTitle), validFmt, publicUrl
  })

  await sendTracked('quote_expired', {
    from: `${orgName} - Presupuesto <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  })

  console.log(`[email] Presupuesto vencido → ${to} | Presupuesto #${num}`)
}

function buildQuoteExpiredEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, validFmt, publicUrl }) {
  const logoBlock = orgLogoUrl
    ? `<img src="${orgLogoUrl}" alt="${orgName}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;">`
    : `<span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">${orgName}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Tu presupuesto #${num} venció</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoBlock}
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Presupuesto vencido</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">Presupuesto #${num}</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">${quoteTitle}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">Válido hasta el ${validFmt}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 16px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${clientName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                El presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong> que te enviamos venció el <strong style="color:#F2EDE3;">${validFmt}</strong> sin que llegáramos a confirmarlo.
              </p>
              <p style="margin:0 0 20px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Si seguís interesado, pedinos una versión actualizada desde el botón de abajo y te la preparamos.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <a href="${publicUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Quiero un presupuesto actualizado
              </a>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// variant: undefined (envío normal) | 'resend' (reenvío sin cambios) | 'updated' (presupuesto actualizado)
export async function sendQuoteEmail({ to, clientName, orgName, orgLogo, quoteId, quoteNumber, quoteTitle, total, currency, variant, validUntil }) {
  const publicUrl   = `${FRONTEND_URL}/p/presupuesto/${quoteId}`
  const orgLogoUrl  = orgLogo ? `${BACKEND_URL}/uploads/${orgLogo}` : null
  const num         = String(quoteNumber).padStart(3, '0')
  const sym         = currency === 'USD' ? 'US$' : '$'
  const totalFmt    = `${sym}${Number(total).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const validFmt    = validUntil ? new Date(validUntil).toLocaleDateString('es-AR', { timeZone: 'UTC' }) : null

  const subject = variant === 'updated' ? `Presupuesto actualizado #${num} — ${orgName}`
                : variant === 'resend'  ? `Te reenviamos el presupuesto #${num} — ${orgName}`
                :                         `Presupuesto #${num} — ${orgName}`
  const html    = buildEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, totalFmt, publicUrl, variant, validFmt })

  await sendTracked('quote', {
    from: `${orgName} - Presupuesto <${process.env.SMTP_USER}>`,
    to,
    subject,
    html,
  })

  console.log(`[email] Presupuesto → ${to} | #${num} | ${publicUrl}`)
}

export async function sendBackupFailureEmail(errorMessage) {
  const to      = process.env.SMTP_USER
  const subject = '[DANTEUP CRM] Error en backup automático de base de datos'
  const html    = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Error en backup</title></head>
<body style="margin:0;padding:40px 16px;background:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table width="100%" style="max-width:540px;border-radius:0 16px 16px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">
        <tr><td style="padding:20px 28px;background:#0B0B0C;">
          <span style="color:#F2EDE3;font-size:14px;font-weight:700;">DANTEUP CRM</span>
          <span style="float:right;background:#E58373;color:#0B0B0C;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;padding:3px 8px;border-radius:0 4px 4px 0;">Error backup</span>
        </td></tr>
        <tr><td style="padding:28px;background:#141415;">
          <p style="margin:0 0 12px;color:#F2EDE3;font-size:15px;font-weight:600;">Falló el backup automático</p>
          <p style="margin:0 0 20px;color:#B9B4AA;font-size:13px;line-height:1.6;">
            El backup diario de la base de datos no pudo completarse. Revisá el servidor lo antes posible.
          </p>
          <div style="background:#0B0B0C;border:1px solid #2C2C2F;border-radius:0 8px 8px 0;padding:14px 16px;">
            <p style="margin:0;color:#E58373;font-size:12px;font-family:monospace;word-break:break-word;">${errorMessage}</p>
          </div>
        </td></tr>
        <tr><td style="padding:16px 28px;background:#0B0B0C;text-align:center;">
          <p style="margin:0;color:#5C5850;font-size:11px;">DANTEUP CRM — alerta automática</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

  await sendTracked('system_alert', { from: systemFrom(), to, subject, html })
  console.log(`[backup] Alerta de error enviada → ${to}`)
}

function buildEmailHtml({ clientName, orgName, orgLogoUrl, num, quoteTitle, totalFmt, publicUrl, variant, validFmt }) {
  const kicker = variant === 'updated' ? 'Presupuesto actualizado' : variant === 'resend' ? 'Presupuesto reenviado' : 'Nuevo presupuesto'
  const intro  = variant === 'updated'
    ? `Como nos pediste, te enviamos el presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong> actualizado${validFmt ? `, válido hasta el <strong style="color:#F2EDE3;">${validFmt}</strong>` : ''}.`
    : variant === 'resend'
    ? `Como nos pediste, te reenviamos el presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong> con una nueva fecha de validez${validFmt ? `: <strong style="color:#F2EDE3;">hasta el ${validFmt}</strong>` : ''}. Las condiciones se mantienen.`
    : `Te compartimos el presupuesto <strong style="color:#F2EDE3;">${quoteTitle}</strong> para tu revisión.`
  const logoBlock = orgLogoUrl
    ? `<img src="${orgLogoUrl}" alt="${orgName}" style="max-height:36px;max-width:120px;object-fit:contain;display:block;">`
    : `<span style="color:#F2EDE3;font-size:15px;font-weight:700;letter-spacing:-0.5px;">${orgName}</span>`

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Presupuesto #${num}</title>
</head>
<body style="margin:0;padding:0;background-color:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#0B0B0C;padding:48px 16px;">
    <tr>
      <td align="center">
        <table width="100%" style="max-width:540px;border-radius:0 20px 20px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">

          <tr>
            <td style="padding:24px 32px;background:#0B0B0C;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    ${logoBlock}
                  </td>
                  <td style="vertical-align:middle;text-align:right;">
                    <span style="display:inline-block;background:#1E1E20;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;padding:4px 10px;border:1px solid #2C2C2F;border-radius:0 6px 6px 0;">Presupuesto</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px;background:#1E1E20;">
              <p style="margin:0 0 8px;color:#8C877E;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">${kicker}</p>
              <h1 style="margin:0 0 8px;color:#F2EDE3;font-size:26px;font-weight:700;letter-spacing:-0.5px;">#${num}</h1>
              <p style="margin:0;color:#B9B4AA;font-size:14px;">${quoteTitle}</p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:32px 32px 16px;background:#141415;">
              <p style="margin:0 0 16px;color:#F2EDE3;font-size:15px;font-weight:600;">Hola, ${clientName}</p>
              <p style="margin:0 0 14px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                ${intro}
              </p>
              <p style="margin:0 0 20px;color:#B9B4AA;font-size:14px;line-height:1.65;">
                Podés ver el detalle completo, aceptar o solicitar modificaciones desde el enlace de abajo.
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 24px;background:#141415;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#1E1E20;border-radius:0 8px 8px 0;border:1px solid #2C2C2F;">
                <tr>
                  <td style="padding:12px 16px;">
                    <p style="margin:0 0 2px;color:#8C877E;font-size:10px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;">Total</p>
                    <p style="margin:0;color:#F2EDE3;font-size:18px;font-weight:700;">${totalFmt}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px 28px;background:#141415;">
              <a href="${publicUrl}"
                 style="display:block;background:#F2EDE3;color:#0B0B0C;text-decoration:none;padding:14px 32px;border-radius:0 10px 10px 0;font-size:14px;font-weight:700;letter-spacing:0.2px;text-align:center;">
                Ver presupuesto
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:0 32px;background:#141415;">
              <div style="height:1px;background:#2C2C2F;"></div>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 24px;background:#141415;">
              <p style="margin:0;color:#8C877E;font-size:11px;text-align:center;word-break:break-all;">
                <a href="${publicUrl}" style="color:#B9B4AA;text-decoration:none;">${publicUrl}</a>
              </p>
            </td>
          </tr>

          <tr><td style="height:1px;font-size:0;line-height:0;background:#2C2C2F;">&nbsp;</td></tr>

          <tr>
            <td style="padding:18px 32px;text-align:center;background:#0B0B0C;">
              <p style="margin:0;color:#8C877E;font-size:11px;">
                Enviado por <a href="https://danteup.com" target="_blank" style="color:#B9B4AA;font-weight:600;text-decoration:none;">DANTEUP</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// Alerta de cupo de correos (70 % y 90 % del límite diario o mensual), a los administradores del sistema.
async function sendMailQuotaAlert({ to, scope, level, used, limit, provider }) {
  const periodo = scope === 'day' ? 'diario' : 'mensual'
  const subject = `[DANTEUP CRM] Correos: ${level} % del límite ${periodo}`
  const quedan  = Math.max(0, limit - used)
  const html = `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Cupo de correos</title></head>
<body style="margin:0;padding:40px 16px;background:#0B0B0C;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center">
      <table width="100%" style="max-width:540px;border-radius:0 16px 16px 0;overflow:hidden;border:1px solid #2C2C2F;background:#141415;">
        <tr><td style="padding:20px 28px;background:#0B0B0C;">
          <span style="color:#F2EDE3;font-size:14px;font-weight:700;">DANTEUP CRM</span>
          <span style="float:right;background:${level >= 90 ? '#E58373' : '#E5C373'};color:#0B0B0C;font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;padding:3px 8px;border-radius:0 4px 4px 0;">Correos ${level} %</span>
        </td></tr>
        <tr><td style="padding:28px;background:#141415;">
          <p style="margin:0 0 12px;color:#F2EDE3;font-size:15px;font-weight:600;">Se usó el ${level} % del límite ${periodo} de correos</p>
          <p style="margin:0 0 20px;color:#B9B4AA;font-size:13px;line-height:1.6;">
            Van <strong style="color:#F2EDE3;">${used}</strong> de <strong style="color:#F2EDE3;">${limit}</strong> correos (${provider}). Quedan <strong style="color:#F2EDE3;">${quedan}</strong>.
            Si se llega al límite, los envíos (recuperación de contraseña, presupuestos, recordatorios) pueden fallar hasta el próximo ${scope === 'day' ? 'día' : 'mes'}.
          </p>
          <p style="margin:0;color:#B9B4AA;font-size:13px;line-height:1.6;">El detalle está en el panel Sistema → Correos.</p>
        </td></tr>
        <tr><td style="padding:16px 28px;background:#0B0B0C;text-align:center;">
          <p style="margin:0;color:#5C5850;font-size:11px;">DANTEUP CRM — alerta automática</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
  try {
    await sendTracked('system_alert', { from: systemFrom(), to, subject, html })
    console.log(`[mail-usage] Alerta ${level} % (${periodo}) → ${to.join(', ')}`)
  } catch (err) {
    console.error('[mail-usage] No se pudo mandar la alerta:', err.message)
  }
}
setAlertSender(sendMailQuotaAlert)
