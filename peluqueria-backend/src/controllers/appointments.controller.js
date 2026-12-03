const crypto = require('crypto');
const { sendNewAppointmentEmail } = require('../services/mail.service');
const prisma = require('../lib/prisma');

const timeToMinutes = (timeStr) => {
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
};

const minutesToTime = (mins) => {
  const h = String(Math.floor(mins / 60)).padStart(2, '0');
  const m = String(mins % 60).padStart(2, '0');
  return `${h}:${m}`;
};

const getAppointments = async (req, res) => {
  try {
    const { date } = req.query;
    const where = {
      status: { notIn: ['CANCELLED', 'CANCELADO'] },
    };

    if (date) {
      const dateObj = new Date(`${date}T00:00:00.000Z`);
      if (Number.isNaN(dateObj.getTime())) {
        return res.status(400).json({ error: 'Fecha inválida.' });
      }
      where.appointmentDate = dateObj;
    }

    const appointments = await prisma.appointment.findMany({
      where,
      include: { customer: true, barber: true, service: true },
      orderBy: [{ appointmentDate: 'asc' }, { startTime: 'asc' }],
    });
    res.json(appointments);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al obtener los turnos' });
  }
};

const createAppointment = async (req, res) => {
  try {
    const body = req.body || {};
    const customerInput = body.customer || {};
    const firstName = body.firstName || customerInput.firstName || customerInput.name || '';
    const lastName = body.lastName || customerInput.lastName || '';
    const whatsapp = body.whatsapp || customerInput.whatsapp || '';
    const email = String(body.clientEmail || body.email || customerInput.email || '').trim();
    const barberValue = body.barberId ?? body.barber?.id;
    const serviceId = body.serviceId ?? body.service?.id;
    const date = body.appointmentDate || body.date;
    const startTime = body.startTime || body.time;
    const notes = body.notes || null;

    if (!firstName || !whatsapp || !serviceId || !date || !startTime || !email) {
      return res.status(400).json({ error: 'Faltan datos obligatorios para reservar el turno.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Ingresá un correo electrónico válido.' });
    }

    const service = await prisma.service.findUnique({ where: { id: parseInt(serviceId) } });
    if (!service) return res.status(404).json({ error: 'Servicio no encontrado.' });

    const startMins = timeToMinutes(startTime);
    const endMins = startMins + service.durationMinutes;
    const endTime = minutesToTime(endMins);
    const dateObj = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(dateObj.getTime())) return res.status(400).json({ error: 'Fecha inválida.' });
    const weekday = dateObj.getUTCDay();

    let barberId = null;
    const chooseAny = !barberValue || String(barberValue).toUpperCase() === 'ANY';

    if (chooseAny) {
      const barbers = await prisma.barber.findMany({
        where: { active: true, user: { active: true } },
        include: { schedules: true },
        orderBy: { id: 'asc' },
      });
      for (const barber of barbers) {
        const schedules = await prisma.barberSchedule.findMany({
          where: { barberId: barber.id, weekday, active: true },
        });
        const fits = schedules.some((s) => startMins >= timeToMinutes(s.startTime) && endMins <= timeToMinutes(s.endTime));
        if (!fits) continue;
        const occupied = await prisma.appointment.findMany({
          where: { barberId: barber.id, appointmentDate: dateObj, status: { in: ['PENDING', 'CONFIRMED'] } },
        });
        const free = !occupied.some((appt) => startMins < timeToMinutes(appt.endTime) && endMins > timeToMinutes(appt.startTime));
        if (free) { barberId = barber.id; break; }
      }
      if (!barberId) return res.status(409).json({ error: 'No hay un barbero disponible en ese horario.' });
    } else {
      barberId = parseInt(barberValue);
      const activeBarber = await prisma.barber.findFirst({
        where: { id: barberId, active: true, user: { active: true } },
      });
      if (!activeBarber) return res.status(404).json({ error: 'El barbero seleccionado no está disponible.' });

      const schedules = await prisma.barberSchedule.findMany({
        where: { barberId, weekday, active: true },
      });
      if (schedules.length === 0) return res.status(400).json({ error: 'El local permanece cerrado ese día.' });
      const fits = schedules.some((s) => startMins >= timeToMinutes(s.startTime) && endMins <= timeToMinutes(s.endTime));
      if (!fits) return res.status(400).json({ error: 'El horario elegido está fuera del horario de atención.' });

      const occupied = await prisma.appointment.findMany({
        where: { barberId, appointmentDate: dateObj, status: { in: ['PENDING', 'CONFIRMED'] } },
      });
      const conflict = occupied.some((appt) => startMins < timeToMinutes(appt.endTime) && endMins > timeToMinutes(appt.startTime));
      if (conflict) return res.status(409).json({ error: 'Ese horario ya fue ocupado. Por favor elegí otro.' });
    }

    const customer = await prisma.customer.upsert({
      where: { whatsapp },
      update: { firstName, lastName, ...(email && { email }) },
      create: { firstName, lastName, whatsapp, email },
    });

    const newAppointment = await prisma.$transaction(async (tx) => {
      const appointment = await tx.appointment.create({
        data: {
          customerId: customer.id,
          barberId,
          serviceId: parseInt(serviceId),
          appointmentDate: dateObj,
          startTime,
          endTime,
          priceSnapshot: service.price,
          durationSnapshot: service.durationMinutes,
          status: 'CONFIRMED',
          cancellationCode: crypto.randomBytes(8).toString('hex'),
          notes,
          clientEmail: email,
        },
        include: { customer: true, barber: true, service: true },
      });
      const weekdayDate = new Date(dateObj);
      const formattedDate = weekdayDate.toLocaleDateString('es-AR', {
        weekday: 'long',
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
      const clientName = `${appointment.customer.firstName} ${appointment.customer.lastName}`.trim();
      const notificationMessage = `${clientName} reservó un turno para el ${formattedDate} a las ${appointment.startTime} con ${appointment.barber.displayName}`;
      await tx.notification.create({
        data: {
          appointmentId: appointment.id,
          barberName: appointment.barber.displayName,
          source: 'WEB',
          isRead: false,
          channel: 'WEB',
          recipient: process.env.ADMIN_EMAIL || 'ADMIN',
          message: notificationMessage,
          status: 'PENDING',
        },
      });
      return appointment;
    });

    sendNewAppointmentEmail(newAppointment).catch((err) => console.error('Error enviando correo de turno:', err));
    res.status(201).json(newAppointment);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al crear el turno.' });
  }
};

const getAvailability = async (req, res) => {
  try {
    const { barberId, serviceId, date } = req.query;

    if (!barberId || !serviceId || !date) {
      return res.status(400).json({ error: 'Faltan parámetros: barberId, serviceId o date' });
    }

    const dateObj = new Date(date);
    const weekday = dateObj.getUTCDay();
    const barberIdNumber = parseInt(barberId);

    const [service, barber, schedules, bookedAppointments] = await Promise.all([
      prisma.service.findFirst({ where: { id: parseInt(serviceId), active: true } }),
      prisma.barber.findFirst({
        where: { id: barberIdNumber, active: true, user: { active: true } },
      }),
      prisma.barberSchedule.findMany({
        where: { barberId: barberIdNumber, weekday, active: true },
        orderBy: { startTime: 'asc' },
      }),
      prisma.appointment.findMany({
        where: {
          barberId: barberIdNumber,
          appointmentDate: dateObj,
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
      }),
    ]);

    if (!service) return res.status(404).json({ error: 'Servicio no encontrado' });
    if (!barber) return res.json({ message: 'Barbero no disponible.', availableSlots: [] });
    if (schedules.length === 0) {
      return res.json({ message: 'Los domingos el local permanece cerrado.', availableSlots: [] });
    }

    const availableSlots = [];

    for (const schedule of schedules) {
      const startMinutes = timeToMinutes(schedule.startTime);
      const endMinutes = timeToMinutes(schedule.endTime);
      let currentSlotMinutes = startMinutes;

      while (currentSlotMinutes + service.durationMinutes <= endMinutes) {
        const slotStart = currentSlotMinutes;
        const slotEnd = currentSlotMinutes + service.durationMinutes;

        const isBooked = bookedAppointments.some((appt) => {
          const apptStart = timeToMinutes(appt.startTime);
          const apptEnd = timeToMinutes(appt.endTime);
          return slotStart < apptEnd && slotEnd > apptStart;
        });

        if (!isBooked) {
          availableSlots.push(minutesToTime(slotStart));
        }

        currentSlotMinutes += service.durationMinutes;
      }
    }

    res.json({ date, availableSlots });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error calculando disponibilidad' });
  }
};

const cancelAppointmentByCode = async (req, res) => {
  try {
    const { code } = req.params;
    const appointment = await prisma.appointment.findUnique({
      where: { cancellationCode: code },
    });

    if (!appointment) return res.status(404).json({ error: 'Código de cancelación inválido.' });
    const currentStatus = String(appointment.status || '').toUpperCase();
    if (currentStatus === 'CANCELLED' || currentStatus === 'CANCELADO') return res.status(400).json({ error: 'Este turno ya fue cancelado.' });

    const updated = await prisma.appointment.update({
      where: { id: appointment.id },
      data: { status: 'CANCELLED' },
    });

    res.json({ message: 'Turno cancelado correctamente.', appointment: updated });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al cancelar el turno.' });
  }
};

const updateAppointmentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const validStatuses = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'CANCELADO', 'NO_SHOW'];

    if (!validStatuses.includes(String(status).toUpperCase())) return res.status(400).json({ error: 'Estado inválido.' });

    const normalizedStatus = String(status).toUpperCase() === 'CANCELADO' ? 'CANCELLED' : String(status).toUpperCase();
    const updated = await prisma.appointment.update({
      where: { id: parseInt(id) },
      data: { status: normalizedStatus },
    });

    res.json(updated);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Error al actualizar el estado del turno.' });
  }
};

module.exports = {
  getAppointments,
  createAppointment,
  getAvailability,
  cancelAppointmentByCode,
  updateAppointmentStatus,
};