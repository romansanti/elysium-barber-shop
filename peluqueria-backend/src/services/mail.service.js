const nodemailer = require('nodemailer');

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const formatAppointmentDate = (date) => {
  const formatted = new Date(date).toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
};

const createTransporter = () => {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

const sendNewAppointmentEmail = async (appointment) => {
  const transporter = createTransporter();
  if (!transporter) {
    console.warn('Correos de turnos omitidos: faltan SMTP_USER o SMTP_PASS.');
    return;
  }

  const clientName = `${appointment.customer.firstName} ${appointment.customer.lastName}`.trim();
  const dateStr = formatAppointmentDate(appointment.appointmentDate);
  const details = `
    <p><strong>Día:</strong> ${escapeHtml(dateStr)}</p>
    <p><strong>Hora:</strong> ${escapeHtml(appointment.startTime)} hs</p>
    <p><strong>Barbero:</strong> ${escapeHtml(appointment.barber.displayName)}</p>
    <p><strong>Servicio:</strong> ${escapeHtml(appointment.service.name)}</p>
    <p><strong>Dirección:</strong> Av. Juan B. Justo 2219, San Miguel de Tucumán</p>
  `;
  const wrapper = (title, content) => `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #111; color: #f4f4f5; padding: 24px; border-radius: 12px;">
      <h2 style="color: #f59e0b;">${title}</h2>
      ${content}
      <div style="line-height: 1.6;">${details}</div>
    </div>
  `;
  const messages = [];
  if (appointment.clientEmail) {
    messages.push(transporter.sendMail({
      from: `"Elysium Barber Shop" <${process.env.SMTP_USER}>`,
      to: appointment.clientEmail,
      subject: 'Confirmación de tu turno - Elysium Barber Shop',
      html: wrapper('¡Tu turno está confirmado!', `<p>Hola ${escapeHtml(appointment.customer.firstName)}, recibimos tu reserva en <strong>Elysium Barber Shop</strong>.</p>`),
    }));
  }
  if (process.env.ADMIN_EMAIL) {
    messages.push(transporter.sendMail({
      from: `"Elysium Barber Shop" <${process.env.SMTP_USER}>`,
      to: process.env.ADMIN_EMAIL,
      subject: `Nuevo turno reservado: ${clientName} (${dateStr}, ${appointment.startTime} hs)`,
      html: wrapper('Nuevo turno reservado', `
        <p>Se registró una nueva reserva en Elysium Barber Shop.</p>
        <p><strong>Cliente:</strong> ${escapeHtml(clientName)}</p>
        <p><strong>Correo:</strong> ${escapeHtml(appointment.clientEmail || '')}</p>
        <p><strong>WhatsApp:</strong> ${escapeHtml(appointment.customer.whatsapp)}</p>
        ${appointment.notes ? `<p><strong>Notas:</strong> ${escapeHtml(appointment.notes)}</p>` : ''}
      `),
    }));
  } else {
    console.warn('Correo al administrador omitido: falta ADMIN_EMAIL.');
  }
  const results = await Promise.allSettled(messages);
  results.forEach((result) => {
    if (result.status === 'rejected') console.error('Error enviando correo de turno:', result.reason);
  });
};

module.exports = { sendNewAppointmentEmail };
