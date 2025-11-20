const express = require('express');
const { auth, requireDoctor } = require('../middleware/auth');
const Cita = require('../models/Cita');
const Usuario = require('../models/Usuario');
const Tratamiento = require('../models/Tratamiento');

const router = express.Router();

// GET /api/admin/citas/hoy - Get today's appointments for doctor
router.get('/citas/hoy', auth, requireDoctor, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const citas = await Cita.find({
      fecha: { $gte: today, $lt: tomorrow },
      estado: { $in: ['pendiente', 'confirmada', 'completada', 'cancelada'] }
    })
      .populate('tratamientoId', 'nombre descripcion')
      .populate('pacienteId', 'nombre email telefono')
      .sort({ horaInicio: 1 });

    const citasHoy = citas.map(cita => ({
      id: cita._id,
      horaInicio: cita.horaInicio,
      estado: cita.estado,
      tratamiento: {
        id: cita.tratamientoId?._id,
        nombre: cita.tratamientoId?.nombre,
        descripcion: cita.tratamientoId?.descripcion
      },
      paciente: {
        id: cita.pacienteId?._id,
        nombre: cita.pacienteId?.nombre,
        email: cita.pacienteId?.email,
        telefono: cita.pacienteId?.telefono
      },
      creado_en: cita.createdAt
    }));

    // Get summary statistics
    const estadisticas = {
      total: citasHoy.length,
      pendientes: citasHoy.filter(c => c.estado === 'pendiente').length,
      confirmadas: citasHoy.filter(c => c.estado === 'confirmada').length,
      completadas: citasHoy.filter(c => c.estado === 'completada').length,
      canceladas: citasHoy.filter(c => c.estado === 'cancelada').length
    };

    res.json({
      fecha: today.toISOString().split('T')[0],
      estadisticas,
      citas: citasHoy
    });

  } catch (error) {
    console.error('Get today appointments error:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to get today\'s appointments'
    });
  }
});

// GET /api/admin/citas/semana - Get weekly schedule for doctor
router.get('/citas/semana', auth, requireDoctor, async (req, res) => {
  try {
    const { fecha } = req.query;
    
    // Calculate week start and end dates
    let startDate, endDate;
    
    if (fecha) {
      const inputDate = new Date(fecha);
      const day = inputDate.getDay();
      startDate = new Date(inputDate);
      startDate.setDate(inputDate.getDate() - day); // Start of week (Sunday)
      endDate = new Date(startDate);
      endDate.setDate(startDate.getDate() + 6); // End of week (Saturday)
    } else {
      // Current week
      const today = new Date();
      const day = today.getDay();
      startDate = new Date(today);
      startDate.setDate(today.getDate() - day);
      endDate = new Date(startDate);
      endDate.setDate(startDate.getDate() + 6);
    }

    endDate.setHours(23, 59, 59, 999);

    const citas = await Cita.find({
      fecha: { $gte: startDate, $lte: endDate }
    })
      .populate('tratamientoId', 'nombre descripcion')
      .populate('pacienteId', 'nombre email telefono')
      .sort({ fecha: 1, horaInicio: 1 });

    // Group appointments by date
    const citasPorDia = {};
    const diasSemana = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    
    // Initialize all days of the week
    for (let i = 0; i < 7; i++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(startDate.getDate() + i);
      const dateStr = currentDate.toISOString().split('T')[0];
      citasPorDia[dateStr] = {
        dia: diasSemana[i],
        fecha: dateStr,
        citas: []
      };
    }

    // Populate with actual appointments
    citas.forEach(cita => {
      const fechaStr = cita.fecha.toISOString().split('T')[0];
      if (citasPorDia[fechaStr]) {
        citasPorDia[fechaStr].citas.push({
          id: cita._id,
          horaInicio: cita.horaInicio,
          estado: cita.estado,
          tratamiento: {
            id: cita.tratamientoId?._id,
            nombre: cita.tratamientoId?.nombre,
            descripcion: cita.tratamientoId?.descripcion
          },
          paciente: {
            id: cita.pacienteId?._id,
            nombre: cita.pacienteId?.nombre,
            email: cita.pacienteId?.email,
            telefono: cita.pacienteId?.telefono
          },
          creado_en: cita.createdAt
        });
      }
    });

    // Calculate statistics
    const totalCitas = citas.length;
    const estadisticas = {
      total: totalCitas,
      pendientes: citas.filter(c => c.estado === 'pendiente').length,
      confirmadas: citas.filter(c => c.estado === 'confirmada').length,
      completadas: citas.filter(c => c.estado === 'completada').length,
      canceladas: citas.filter(c => c.estado === 'cancelada').length,
      dias_con_citas: Object.values(citasPorDia).filter(dia => dia.citas.length > 0).length
    };

    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];

    res.json({
      semana: {
        inicio: startDateStr,
        fin: endDateStr
      },
      estadisticas,
      agenda_semanal: Object.values(citasPorDia)
    });

  } catch (error) {
    console.error('Get weekly schedule error:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to get weekly schedule'
    });
  }
});

// GET /api/admin/dashboard - Get admin dashboard summary
router.get('/dashboard', auth, requireDoctor, async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    endOfMonth.setHours(23, 59, 59, 999);

    // Today's appointments
    const todayCitas = await Cita.find({ fecha: { $gte: today, $lt: tomorrow } });
    const todayStats = {
      total: todayCitas.length,
      pendientes: todayCitas.filter(c => c.estado === 'pendiente').length,
      confirmadas: todayCitas.filter(c => c.estado === 'confirmada').length,
      completadas: todayCitas.filter(c => c.estado === 'completada').length
    };

    // Monthly statistics
    const monthlyCitas = await Cita.find({ fecha: { $gte: startOfMonth, $lte: endOfMonth } });
    const monthlyStats = {
      total: monthlyCitas.length,
      completadas: monthlyCitas.filter(c => c.estado === 'completada').length,
      canceladas: monthlyCitas.filter(c => c.estado === 'cancelada').length
    };

    // Total patients
    const totalPatients = await Usuario.countDocuments({ rol: 'paciente' });

    // Recent notifications
    const recentNotifications = await Notificacion.find()
      .populate('usuarioId', 'nombre')
      .sort({ createdAt: -1 })
      .limit(5);

    // Upcoming appointments (next 7 days)
    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 7);
    const upcomingCitas = await Cita.find({
      fecha: { $gte: today, $lte: nextWeek },
      estado: { $in: ['pendiente', 'confirmada'] }
    });

    // Most requested treatments
    const treatmentStats = await Cita.aggregate([
      { $group: { _id: '$tratamientoId', total: { $sum: 1 } } },
      { $sort: { total: -1 } },
      { $limit: 3 },
      { $lookup: { from: 'tratamientos', localField: '_id', foreignField: '_id', as: 'tratamiento' } }
    ]);

    const dashboard = {
      hoy: todayStats,
      mes_actual: monthlyStats,
      pacientes_totales: totalPatients,
      proximas_citas: upcomingCitas.length,
      tratamientos_populares: treatmentStats.map(t => ({
        nombre: t.tratamiento[0]?.nombre || 'N/A',
        total_citas: t.total
      })),
      notificaciones_recientes: recentNotifications.map(n => ({
        id: n._id,
        tipo: n.tipo,
        mensaje: n.mensaje.substring(0, 100) + (n.mensaje.length > 100 ? '...' : ''),
        fecha_envio: n.createdAt,
        destinatario: n.usuarioId?.nombre || 'N/A'
      }))
    };

    res.json({
      dashboard,
      fecha_consulta: today.toISOString().split('T')[0]
    });

  } catch (error) {
    console.error('Get dashboard error:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to get dashboard data'
    });
  }
});

// POST /api/admin/citas/:id/completar - Mark appointment as completed
router.post('/citas/:id/completar', auth, requireDoctor, async (req, res) => {
  try {
    const citaId = req.params.id;
    const { notas } = req.body;

    // Check if appointment exists and is not already completed
    const cita = await Cita.findById(citaId).populate('pacienteId', 'nombre');

    if (!cita) {
      return res.status(404).json({
        error: 'Not Found',
        message: 'Appointment not found'
      });
    }

    if (cita.estado === 'completada') {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Appointment is already completed'
      });
    }

    if (cita.estado === 'cancelada') {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Cannot complete a cancelled appointment'
      });
    }

    // Update appointment status
    cita.estado = 'completada';
    await cita.save();

    // Create completion notification if notes provided
    if (notas) {
      const notif = new Notificacion({
        usuarioId: cita.pacienteId._id,
        citaId: cita._id,
        tipo: 'cita_completada',
        titulo: 'Cita Completada',
        mensaje: `Cita completada. Notas: ${notas}`,
        leida: false,
        enviada: true
      });
      await notif.save();
    }

    res.json({
      message: 'Appointment marked as completed',
      cita: {
        id: citaId,
        estado: 'completada',
        paciente_nombre: cita.pacienteId?.nombre,
        notas: notas || null
      }
    });

  } catch (error) {
    console.error('Complete appointment error:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to complete appointment'
    });
  }
});

// GET /api/admin/reportes/mensual - Get monthly report
router.get('/reportes/mensual', auth, requireDoctor, async (req, res) => {
  try {
    const { año, mes } = req.query;
    
    const year = año ? parseInt(año) : new Date().getFullYear();
    const month = mes ? parseInt(mes) : new Date().getMonth() + 1;

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0);
    endDate.setHours(23, 59, 59, 999);

    // Monthly statistics
    const citas = await Cita.find({
      fecha: { $gte: startDate, $lte: endDate }
    }).populate('tratamientoId', 'nombre');

    const stats = {
      total_citas: citas.length,
      completadas: citas.filter(c => c.estado === 'completada').length,
      canceladas: citas.filter(c => c.estado === 'cancelada').length,
      pendientes: citas.filter(c => c.estado === 'pendiente').length
    };

    // Daily breakdown
    const porDia = {};
    citas.forEach(cita => {
      const fechaStr = cita.fecha.toISOString().split('T')[0];
      if (!porDia[fechaStr]) {
        porDia[fechaStr] = { total_citas: 0, completadas: 0 };
      }
      porDia[fechaStr].total_citas++;
      if (cita.estado === 'completada') {
        porDia[fechaStr].completadas++;
      }
    });

    const por_dia = Object.entries(porDia)
      .map(([fecha, data]) => ({ fecha, ...data }))
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

    // Treatment breakdown
    const treatmentMap = {};
    citas.forEach(cita => {
      const nombre = cita.tratamientoId?.nombre || 'N/A';
      if (!treatmentMap[nombre]) {
        treatmentMap[nombre] = 0;
      }
      treatmentMap[nombre]++;
    });

    const por_tratamiento = Object.entries(treatmentMap)
      .map(([tratamiento, total_citas]) => ({ tratamiento, total_citas }))
      .sort((a, b) => b.total_citas - a.total_citas);

    const reporte = {
      periodo: {
        año,
        mes,
        inicio: startDate.toISOString().split('T')[0],
        fin: endDate.toISOString().split('T')[0]
      },
      resumen: stats,
      por_dia,
      por_tratamiento
    };

    res.json({ reporte });

  } catch (error) {
    console.error('Get monthly report error:', error);
    res.status(500).json({
      error: 'Internal Server Error',
      message: 'Failed to get monthly report'
    });
  }
});

module.exports = router;