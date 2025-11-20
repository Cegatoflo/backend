const express = require('express');
const router = express.Router();
const Usuario = require('../models/Usuario');
const { auth, requireDoctor, requirePatient, requireAdmin } = require('../middleware/auth');
const Joi = require('joi');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Multer setup for avatar uploads
const avatarsDir = path.join(__dirname, '..', 'public', 'uploads', 'avatars');
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, avatarsDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}_${Math.round(Math.random()*1e9)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Tipo de archivo no permitido'));
    cb(null, true);
  }
});

// Validation schemas
const registerSchema = Joi.object({
  nombre: Joi.string().min(2).max(100).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  rol: Joi.string().valid('paciente', 'doctor', 'admin').default('paciente'),
  especialidad: Joi.string().when('rol', { is: 'doctor', then: Joi.string().required() })
});

// Obtener usuario por id
router.get('/:id', auth, async (req, res, next) => {
  try {
    const usuario = await Usuario.findById(req.params.id).select('-password');
    if (!usuario) return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'Usuario no encontrado' } });
    res.json({ success: true, data: usuario });
  } catch (error) {
    next(error);
  }
});

// Cambiar contraseña
router.put('/:id/password', auth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'currentPassword y newPassword son requeridos' } });

    if (req.usuario.id !== req.params.id && req.usuario.rol !== 'admin') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No tienes permisos para cambiar esta contraseña' } });
    }

    const usuario = await Usuario.findById(req.params.id).select('+password');
    if (!usuario) return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'Usuario no encontrado' } });

    const esValida = await usuario.compararPassword(currentPassword);
    if (!esValida) return res.status(401).json({ success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Contraseña actual incorrecta' } });

    usuario.password = newPassword;
    await usuario.save();

    res.json({ success: true, message: 'Contraseña actualizada correctamente' });
  } catch (error) {
    next(error);
  }
});

// Subir avatar
router.post('/:id/avatar', auth, upload.single('avatar'), async (req, res, next) => {
  try {
    if (req.usuario.id !== req.params.id && req.usuario.rol !== 'admin') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No tienes permisos para subir avatar de este usuario' } });
    }

    if (!req.file) return res.status(400).json({ success: false, error: { code: 'NO_FILE', message: 'No se ha subido archivo' } });

    const usuario = await Usuario.findById(req.params.id);
    if (!usuario) return res.status(404).json({ success: false, error: { code: 'USER_NOT_FOUND', message: 'Usuario no encontrado' } });

    // Guardar ruta pública relativa
    usuario.foto = `/uploads/avatars/${req.file.filename}`;
    await usuario.save();

    res.status(201).json({ success: true, message: 'Avatar subido', foto: usuario.foto });
  } catch (error) {
    next(error);
  }
});

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required()
});

const updateSchema = Joi.object({
  nombre: Joi.string().min(2).max(100),
  telefono: Joi.string(),
  direccion: Joi.string(),
  especialidad: Joi.string()
});

// Registro de usuario
router.post('/register', async (req, res, next) => {
  try {
    const { error, value } = registerSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: error.details[0].message
        }
      });
    }

    const { nombre, email, password, rol, especialidad } = value;

    // Verificar si el usuario ya existe
    const usuarioExistente = await Usuario.findOne({ email });
    if (usuarioExistente) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_EMAIL',
          message: 'El email ya está registrado'
        }
      });
    }

    // Crear nuevo usuario
    const usuario = new Usuario({
      nombre,
      email,
      password,
      rol,
      ...(rol === 'doctor' && { especialidad })
    });

    await usuario.save();

    res.status(201).json({
      success: true,
      message: 'Usuario registrado exitosamente',
      data: {
        id: usuario._id,
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol
      }
    });
  } catch (error) {
    next(error);
  }
});

// Login
router.post('/login', async (req, res, next) => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: error.details[0].message
        }
      });
    }

    const { email, password } = value;

    // Buscar usuario
    const usuario = await Usuario.findOne({ email }).select('+password');
    if (!usuario) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email o contraseña incorrectos'
        }
      });
    }

    // Verificar contraseña
    const esValida = await usuario.compararPassword(password);
    if (!esValida) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email o contraseña incorrectos'
        }
      });
    }

    res.status(200).json({
      success: true,
      message: 'Login exitoso',
      data: {
        id: usuario._id,
        nombre: usuario.nombre,
        email: usuario.email,
        rol: usuario.rol
      }
    });
  } catch (error) {
    next(error);
  }
});

// Obtener usuario actual
router.get('/me', auth, async (req, res, next) => {
  try {
    const usuario = await Usuario.findById(req.usuario.id);
    if (!usuario) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'USER_NOT_FOUND',
          message: 'Usuario no encontrado'
        }
      });
    }

    res.status(200).json({
      success: true,
      data: usuario
    });
  } catch (error) {
    next(error);
  }
});

// Obtener doctores (para pacientes) - DEBE IR ANTES QUE /:id
router.get('/doctores/disponibles', async (req, res, next) => {
  try {
    const doctores = await Usuario.find({ rol: 'doctor', estado: 'activo' });
    res.status(200).json({
      success: true,
      data: doctores
    });
  } catch (error) {
    next(error);
  }
});

// Obtener todos los usuarios (admin solo)
router.get('/', auth, async (req, res, next) => {
  try {
    if (req.usuario.rol !== 'admin') {
      return res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Solo administradores pueden ver todos los usuarios'
        }
      });
    }

    const usuarios = await Usuario.find();
    res.status(200).json({
      success: true,
      data: usuarios
    });
  } catch (error) {
    next(error);
  }
});

// Actualizar perfil
router.put('/:id', auth, async (req, res, next) => {
  try {
    const { error, value } = updateSchema.validate(req.body);
    if (error) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: error.details[0].message
        }
      });
    }

    // Verificar que el usuario solo pueda actualizar su propio perfil
    if (req.usuario.id !== req.params.id && req.usuario.rol !== 'admin') {
      return res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'No tienes permisos para actualizar este perfil'
        }
      });
    }

    const usuario = await Usuario.findByIdAndUpdate(
      req.params.id,
      { ...value, updatedAt: new Date() },
      { new: true, runValidators: true }
    );

    if (!usuario) {
      return res.status(404).json({
        success: false,
        error: {
          code: 'USER_NOT_FOUND',
          message: 'Usuario no encontrado'
        }
      });
    }

    res.status(200).json({
      success: true,
      message: 'Perfil actualizado exitosamente',
      data: usuario
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;