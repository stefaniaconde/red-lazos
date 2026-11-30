// Red Lazos — Seguimiento de pacientes con trasplante hepático pediátrico
// Servidor: Node.js + Express + PostgreSQL (por ejemplo Neon, plan gratuito)
'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
if (!process.env.DATABASE_URL) { console.error('Falta la variable DATABASE_URL (conexión a PostgreSQL)'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

// Ayudantes: las consultas se escriben con "?" y se convierten a $1, $2… de PostgreSQL
const conv = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };
const all = async (sql, ...a) => (await pool.query(conv(sql), a)).rows;
const one = async (sql, ...a) => (await all(sql, ...a))[0];
const run = async (sql, ...a) => { const r = await pool.query(conv(sql), a); return { changes: r.rowCount, rows: r.rows }; };
const NOW = "to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')";

const TURNOS_SQL = `SELECT t.*, m.nombre || ' ' || m.apellido medico_nombre, m.centro_atencion medico_centro, m.wa medico_wa,
  p.nombre, p.apellido, p.dni FROM turnos t JOIN patients p ON p.id=t.patient_id LEFT JOIN users m ON m.id=t.medico_id`;

// ---------------------------------------------------------------- Catálogos
const JURISDICCIONES = [
  'Buenos Aires', 'CABA', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes',
  'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones',
  'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán', 'Paraguay'
];
const GARRAHAN = 'Hospital Garrahan';
const ROLES = ['admin', 'provincial'];  // admin = Lazos Garrahan (coordinación, un solo usuario)
const COBERTURAS = ['Pública', 'Privada'];
const TIPOS_TURNO = ['Nuevo control', 'Control por intercurrencia'];
const DROGAS_IS = ['Tacrolimus', 'Micofenolato', 'Sirolimus', 'Meprednisona / Prednisona', 'Otro'];
const TIPOS_INTERCURRENCIA = ['Infección', 'Rechazo (sospecha/confirmado)', 'Complicación biliar', 'Complicación vascular', 'Alteración de laboratorio', 'Toxicidad por IS', 'Internación', 'Otro'];
const ESTADOS_TURNO = ['Solicitado', 'Confirmado', 'Realizado', 'Cancelado'];

// ---------------------------------------------------------------- Esquema
const ESQUEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, nombre TEXT NOT NULL, email TEXT NOT NULL,
  password_hash TEXT NOT NULL, rol TEXT NOT NULL, centro TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1, debe_cambiar INTEGER NOT NULL DEFAULT 1,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0, bloqueado_hasta BIGINT,
  creado TEXT NOT NULL DEFAULT (${NOW})
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unico ON users (lower(email));
CREATE TABLE IF NOT EXISTS patients (
  id SERIAL PRIMARY KEY, nombre TEXT NOT NULL, apellido TEXT NOT NULL,
  dni TEXT NOT NULL UNIQUE, fecha_nac TEXT NOT NULL, fecha_th TEXT NOT NULL,
  diagnostico TEXT, provincia TEXT NOT NULL, medico_referente TEXT, contacto TEXT,
  inmunosupresion TEXT NOT NULL DEFAULT '[]',
  creado_por INTEGER REFERENCES users(id), creado TEXT NOT NULL DEFAULT (${NOW}),
  actualizado TEXT
);
CREATE TABLE IF NOT EXISTS controles (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL, origen TEXT NOT NULL CHECK (origen IN ('Garrahan','Provincia')),
  centro TEXT NOT NULL, lab TEXT NOT NULL DEFAULT '{}', eco TEXT NOT NULL DEFAULT '{}',
  observaciones TEXT, cargado_por INTEGER REFERENCES users(id),
  creado TEXT NOT NULL DEFAULT (${NOW})
);
CREATE TABLE IF NOT EXISTS intercurrencias (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL, tipo TEXT NOT NULL, descripcion TEXT NOT NULL, conducta TEXT,
  estado TEXT NOT NULL DEFAULT 'Abierta', origen TEXT NOT NULL, centro TEXT NOT NULL,
  cargado_por INTEGER REFERENCES users(id), resuelta_fecha TEXT,
  creado TEXT NOT NULL DEFAULT (${NOW})
);
CREATE TABLE IF NOT EXISTS turnos (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL DEFAULT '', estado TEXT NOT NULL DEFAULT 'Solicitado', fecha_asignada TEXT, respuesta TEXT,
  solicitado_por INTEGER REFERENCES users(id), gestionado_por INTEGER REFERENCES users(id),
  creado TEXT NOT NULL DEFAULT (${NOW}), actualizado TEXT
);
CREATE TABLE IF NOT EXISTS auditoria (
  id SERIAL PRIMARY KEY, user_id INTEGER, accion TEXT NOT NULL, detalle TEXT,
  fecha TEXT NOT NULL DEFAULT (${NOW})
);
CREATE TABLE IF NOT EXISTS agenda (
  id SERIAL PRIMARY KEY, nombre TEXT NOT NULL, telefono TEXT, wa TEXT NOT NULL UNIQUE, provincia TEXT,
  creado TEXT NOT NULL DEFAULT (${NOW})
);
ALTER TABLE patients ADD COLUMN IF NOT EXISTS referente_tel TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS etapa TEXT NOT NULL DEFAULT 'Post-trasplante';
ALTER TABLE patients ADD COLUMN IF NOT EXISTS medicacion_base TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS complicaciones TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS vacunas TEXT;
ALTER TABLE patients ALTER COLUMN fecha_th DROP NOT NULL;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS sexo TEXT;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS colonizado INTEGER NOT NULL DEFAULT 0;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS germen TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS obs_medico TEXT;
ALTER TABLE controles ADD COLUMN IF NOT EXISTS documento_id INTEGER;
CREATE TABLE IF NOT EXISTS notificaciones (
  id SERIAL PRIMARY KEY, para INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  texto TEXT NOT NULL, patient_id INTEGER, link TEXT, tipo TEXT, leida INTEGER NOT NULL DEFAULT 0,
  creado TEXT NOT NULL DEFAULT (${NOW})
);
CREATE INDEX IF NOT EXISTS notif_para ON notificaciones (para, leida);
CREATE TABLE IF NOT EXISTS resumenes (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  estado TEXT NOT NULL DEFAULT 'Pendiente', solicitado_por INTEGER REFERENCES users(id),
  documento_id INTEGER, creado TEXT NOT NULL DEFAULT (${NOW}), atendido TEXT
);
CREATE TABLE IF NOT EXISTS documentos (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL, tamano INTEGER NOT NULL, datos BYTEA NOT NULL,
  subido_por INTEGER REFERENCES users(id), creado TEXT NOT NULL DEFAULT (${NOW})
);
CREATE TABLE IF NOT EXISTS especialidades (
  id SERIAL PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  especialidad TEXT NOT NULL, nota TEXT, estado TEXT NOT NULL DEFAULT 'Pendiente', fecha_turno TEXT, respuesta TEXT,
  solicitado_por INTEGER REFERENCES users(id), respondido_por INTEGER REFERENCES users(id),
  creado TEXT NOT NULL DEFAULT (${NOW}), actualizado TEXT
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS apellido TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS centro_atencion TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS cobertura TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS especialidad TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS telefono TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wa TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS aprobado INTEGER NOT NULL DEFAULT 0;
UPDATE users SET aprobado=1 WHERE rol='admin';
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS provincia TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS medico_id INTEGER REFERENCES users(id);
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS tipo TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS pedido TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS observaciones TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS fecha_aprox TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS fecha_turno TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS hora TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS lugar TEXT;
ALTER TABLE turnos ADD COLUMN IF NOT EXISTS indicaciones TEXT;
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, uid INTEGER, data TEXT NOT NULL, expira BIGINT NOT NULL);
`;

// Crea las tablas y, si no hay usuarios, el administrador inicial
async function iniciarBase() {
  await pool.query(ESQUEMA);
  if ((await one('SELECT COUNT(*)::int n FROM users')).n > 0) return;
  const email = process.env.ADMIN_EMAIL || 'admin@lazos.local';
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  await run('INSERT INTO users (nombre,email,password_hash,rol,centro,debe_cambiar,aprobado) VALUES (?,?,?,?,?,1,1)',
    'Lazos Garrahan', email, bcrypt.hashSync(pass, 12), 'admin', GARRAHAN);
  console.log('\n=== Usuario administrador creado: ' + email + ' ===');
  if (!process.env.ADMIN_PASSWORD) console.log('  Contraseña: ' + pass);
  console.log('  (se pedirá cambiar la contraseña en el primer ingreso)\n');
}

// ---------------------------------------------------------------- Sesiones en la base
class PgStore extends session.Store {
  get(sid, cb) {
    one('SELECT data, expira FROM sessions WHERE sid=?', sid)
      .then(r => cb(null, !r || Number(r.expira) < Date.now() ? null : JSON.parse(r.data))).catch(cb);
  }
  set(sid, s, cb) {
    const exp = s.cookie && s.cookie.expires ? new Date(s.cookie.expires).getTime() : Date.now() + 8 * 3600e3;
    run(`INSERT INTO sessions (sid,uid,data,expira) VALUES (?,?,?,?)
         ON CONFLICT (sid) DO UPDATE SET uid=EXCLUDED.uid, data=EXCLUDED.data, expira=EXCLUDED.expira`,
      sid, s.uid || null, JSON.stringify(s), exp).then(() => cb && cb(null)).catch(e => cb && cb(e));
  }
  destroy(sid, cb) { run('DELETE FROM sessions WHERE sid=?', sid).then(() => cb && cb(null)).catch(e => cb && cb(e)); }
  touch(sid, s, cb) { this.set(sid, s, cb); }
}
setInterval(() => run('DELETE FROM sessions WHERE expira < ?', Date.now()).catch(() => {}), 3600e3).unref();
const cerrarSesionesDe = uid => run('DELETE FROM sessions WHERE uid=?', uid);

function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  console.warn('Aviso: falta SESSION_SECRET; se usa una clave temporal (las sesiones se cierran al reiniciar).');
  return crypto.randomBytes(32).toString('hex');
}

// ---------------------------------------------------------------- App
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
    'Cache-Control': 'no-store'
  });
  next();
});
app.use(express.json({ limit: '200kb' }));
app.use(session({
  store: new PgStore(), secret: getSecret(), name: 'lazos.sid',
  resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', maxAge: 8 * 3600e3 }
}));
app.use(express.static(path.join(__dirname, 'public')));

// Protección CSRF: toda escritura requiere una cabecera propia (no la puede enviar un formulario ajeno)
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Lazos') !== '1') return res.status(403).json({ error: 'Solicitud no válida' });
  next();
});

// Notificaciones: lo que hace una parte le llega a la otra. para = {lazos} | {medico: id} | {provincia}
async function notificar(req, para, texto, pid, link, tipo) {
  try {
    let ids = [];
    if (para.lazos) ids = ids.concat((await all("SELECT id FROM users WHERE rol='admin' AND activo=1")).map(u => u.id));
    if (para.medico) ids.push(para.medico);
    if (para.provincia) ids = ids.concat((await all("SELECT id FROM users WHERE rol='provincial' AND activo=1 AND aprobado=1 AND centro=?", para.provincia)).map(u => u.id));
    for (const id of [...new Set(ids)].filter(i => i && i !== req.user.id))
      await run('INSERT INTO notificaciones (para,texto,patient_id,link,tipo) VALUES (?,?,?,?,?)', id, texto, pid || null, link || '', tipo || '');
  } catch (e) { console.error('No se pudo crear la notificación:', e.message); }   // la acción ya se hizo; no la frena
}
const quien = req => req.esGarrahan ? 'Lazos Garrahan' : req.user.nombre;
const nomPac = p => `${p.apellido}, ${p.nombre}`;
const fmtF = f => f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : '';
const audit = (req, accion, detalle) =>
  run('INSERT INTO auditoria (user_id,accion,detalle) VALUES (?,?,?)', req.user ? req.user.id : null, accion, detalle || null);

async function auth(req, res, next) {
  if (!req.session.uid) return res.status(401).json({ error: 'No autenticado' });
  const u = await one('SELECT id,nombre,apellido,email,rol,centro,activo,aprobado,debe_cambiar FROM users WHERE id=?', req.session.uid);
  if (!u || !u.activo || !u.aprobado) { req.session.destroy(() => {}); return res.status(401).json({ error: 'No autenticado' }); }
  req.user = u;
  req.esGarrahan = u.rol === 'admin';
  u.nombre = [u.nombre, u.apellido].filter(Boolean).join(' ');
  if (u.debe_cambiar && !['/me', '/password', '/logout'].includes(req.path))
    return res.status(403).json({ error: 'Debe cambiar su contraseña', debe_cambiar: true });
  next();
}
const soloAdmin = (req, res, next) => req.user.rol === 'admin' ? next() : res.status(403).json({ error: 'Solo administradores' });

// Acceso a un paciente: Garrahan ve todos; provinciales solo los de su jurisdicción
async function cargarPaciente(req, res, next) {
  const p = await one('SELECT * FROM patients WHERE id=?', Number(req.params.pid) || 0);
  if (!p || (!req.esGarrahan && p.provincia !== req.user.centro &&
      !(await one('SELECT 1 x FROM turnos WHERE patient_id=? AND medico_id=?', p.id, req.user.id))))
    return res.status(404).json({ error: 'Paciente no encontrado' });
  p.inmunosupresion = JSON.parse(p.inmunosupresion);
  req.paciente = p;
  next();
}

// ---------------------------------------------------------------- Validación
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v, max = 2000) => (v == null ? '' : String(v).trim().slice(0, max));
const fechaOk = v => FECHA.test(v || '') && !isNaN(Date.parse(v));
const num = v => (v === '' || v == null ? null : (isFinite(Number(String(v).replace(',', '.'))) ? Number(String(v).replace(',', '.')) : null));
const hoy = () => new Date().toISOString().slice(0, 10);
const esDuplicado = e => e && e.code === '23505';

const LAB_CAMPOS = ['peso', 'talla', 'pc', 'bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas',
  'urea', 'creatinina', 'na', 'k', 'cl', 'ca', 'mg', 'p', 'ph', 'hco3', 'tacrolimus', 'ciclosporina', 'everolimus', 'sirolimus'];
const ECO_CAMPOS = ['arteria_hepatica', 'vena_porta', 'vsh', 'via_biliar', 'liquido_libre', 'bazo'];
const ECO_VALORES = ['Normal', 'Anormal'];

function limpiarIS(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.filter(x => x && DROGAS_IS.includes(x.droga)).slice(0, 10)
    .map(x => ({ droga: x.droga, dosis: txt(x.dosis, 200), detalle: x.droga === 'Otro' ? txt(x.detalle, 100) : undefined }));
}

function validarPaciente(b, user, esG) {
  const p = {
    nombre: txt(b.nombre, 100), apellido: txt(b.apellido, 100), dni: txt(b.dni, 20).replace(/[.\s]/g, ''),
    fecha_nac: txt(b.fecha_nac, 10), etapa: b.etapa === 'Pre-trasplante' ? 'Pre-trasplante' : 'Post-trasplante',
    fecha_th: b.etapa === 'Pre-trasplante' ? null : txt(b.fecha_th, 10), diagnostico: txt(b.diagnostico, 300),
    medicacion_base: txt(b.medicacion_base, 2000), complicaciones: txt(b.complicaciones, 2000),
    sexo: ['Femenino', 'Masculino'].includes(b.sexo) ? b.sexo : '',
    colonizado: (b.colonizado === '1' || b.colonizado === true) ? 1 : 0, germen: (b.colonizado === '1' || b.colonizado === true) ? txt(b.germen, 200) : '',
    vacunas: ['Completo', 'Completar en ciudad de origen'].includes(b.vacunas) ? b.vacunas : '',
    provincia: esG ? txt(b.provincia, 50) : user.centro, medico_referente: txt(b.medico_referente, 200),
    contacto: txt(b.contacto, 300), inmunosupresion: JSON.stringify(limpiarIS(b.inmunosupresion))
  };
  if (!p.nombre || !p.apellido) return ['Nombre y apellido son obligatorios'];
  if (!/^[0-9A-Za-z-]{5,20}$/.test(p.dni)) return ['DNI / documento inválido'];
  if (!fechaOk(p.fecha_nac)) return ['Fecha de nacimiento inválida'];
  if (p.etapa === 'Post-trasplante') {
    if (!fechaOk(p.fecha_th)) return ['Fecha de trasplante inválida'];
    if (p.fecha_th < p.fecha_nac) return ['La fecha de trasplante es anterior al nacimiento'];
  }
  if (!JURISDICCIONES.includes(p.provincia)) return ['Provincia / país de seguimiento inválido'];
  if (p.colonizado && !p.germen) return ['Escribí qué germen coloniza al paciente'];
  return [null, p];
}

// ---------------------------------------------------------------- Autenticación
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);
app.post('/api/login', async (req, res) => {
  const email = txt(req.body.email, 200), pass = String(req.body.password || '');
  const u = await one('SELECT * FROM users WHERE lower(email)=lower(?)', email);
  const fallo = () => res.status(401).json({ error: 'Email o contraseña incorrectos' });
  if (!u || !u.activo) { bcrypt.compareSync(pass, DUMMY_HASH); return fallo(); }
  if (u.rol !== 'admin' && !u.aprobado) {
    if (!bcrypt.compareSync(pass, u.password_hash)) return fallo();
    return res.status(403).json({ error: 'Tu registro todavía está pendiente de aprobación por Lazos Garrahan.' });
  }
  if (u.bloqueado_hasta && Number(u.bloqueado_hasta) > Date.now())
    return res.status(429).json({ error: 'Cuenta bloqueada temporalmente por intentos fallidos. Intente en 15 minutos.' });
  if (!bcrypt.compareSync(pass, u.password_hash)) {
    const n = u.intentos_fallidos + 1;
    await run('UPDATE users SET intentos_fallidos=?, bloqueado_hasta=? WHERE id=?', n >= 5 ? 0 : n, n >= 5 ? Date.now() + 15 * 60e3 : null, u.id);
    await run('INSERT INTO auditoria (user_id,accion) VALUES (?,?)', u.id, 'login_fallido');
    return fallo();
  }
  await run('UPDATE users SET intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=?', u.id);
  req.session.regenerate(async err => {
    if (err) return res.status(500).json({ error: 'Error de sesión' });
    req.session.uid = u.id;
    await run('INSERT INTO auditoria (user_id,accion) VALUES (?,?)', u.id, 'login').catch(() => {});
    res.json({ ok: true });
  });
});

// Registro de médicos: queda pendiente hasta que Lazos Garrahan lo aprueba
function leerPerfil(b) {
  const p = { nombre: txt(b.nombre, 100), apellido: txt(b.apellido, 100), centro_atencion: txt(b.centro_atencion, 200),
    provincia: txt(b.provincia, 50), cobertura: txt(b.cobertura, 20), especialidad: txt(b.especialidad, 120),
    telefono: txt(b.telefono, 40), wa: String(b.wa || '').replace(/\D/g, '') };
  if (!p.nombre || !p.apellido) return ['Nombre y apellido son obligatorios'];
  if (!p.centro_atencion) return ['Indicá el centro de atención'];
  if (!JURISDICCIONES.includes(p.provincia)) return ['Elegí la provincia de atención'];
  if (!COBERTURAS.includes(p.cobertura)) return ['Elegí la cobertura'];
  if (!p.especialidad) return ['Indicá la especialidad'];
  if (p.wa.length < 10 || p.wa.length > 15) return ['Teléfono inválido'];
  return [null, p];
}
const passOk = p => p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p);
app.post('/api/registro', async (req, res) => {
  const [err, p] = leerPerfil(req.body);
  if (err) return res.status(400).json({ error: err });
  const email = txt(req.body.email, 200), pass = String(req.body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Mail inválido' });
  if (!passOk(pass)) return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres, con letras y números' });
  try {
    await run(`INSERT INTO users (nombre,apellido,email,password_hash,rol,centro,centro_atencion,cobertura,especialidad,telefono,wa,debe_cambiar,aprobado)
      VALUES (?,?,?,?,'provincial',?,?,?,?,?,?,0,0)`, p.nombre, p.apellido, email, bcrypt.hashSync(pass, 12), p.provincia, p.centro_atencion, p.cobertura, p.especialidad, p.telefono, p.wa);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya hay un usuario registrado con ese mail' });
    throw e;
  }
  await run('INSERT INTO auditoria (accion,detalle) VALUES (?,?)', 'registro', email);
  res.json({ ok: true });
});

app.use('/api', (req, res, next) => (['/login', '/catalogos', '/registro'].includes(req.path)) ? next() : auth(req, res, next));

app.get('/api/catalogos', (req, res) => res.json({ JURISDICCIONES, GARRAHAN, ROLES, DROGAS_IS, TIPOS_INTERCURRENCIA, ESTADOS_TURNO, COBERTURAS, TIPOS_TURNO }));
app.get('/api/perfil', async (req, res) =>
  res.json(await one('SELECT nombre,apellido,email,centro provincia,centro_atencion,cobertura,especialidad,telefono FROM users WHERE id=?', req.user.id)));
app.put('/api/perfil', async (req, res) => {
  if (req.user.rol === 'admin') {
    await run('UPDATE users SET nombre=?, telefono=?, wa=? WHERE id=?', txt(req.body.nombre, 100) || 'Lazos Garrahan', txt(req.body.telefono, 40), String(req.body.wa || '').replace(/\D/g, ''), req.user.id);
    return res.json({ ok: true });
  }
  const [err, p] = leerPerfil(req.body);
  if (err) return res.status(400).json({ error: err });
  // la provincia define qué pacientes ve: la mantiene la coordinación
  await run('UPDATE users SET nombre=?,apellido=?,centro_atencion=?,cobertura=?,especialidad=?,telefono=?,wa=? WHERE id=?',
    p.nombre, p.apellido, p.centro_atencion, p.cobertura, p.especialidad, p.telefono, p.wa, req.user.id);
  await audit(req, 'editar_perfil');
  res.json({ ok: true });
});
// Médicos aprobados (para pedirles turnos)
app.get('/api/medicos', async (req, res) => {
  if (!req.esGarrahan) return res.status(403).json({ error: 'Solo Lazos Garrahan' });
  const prov = txt(req.query.provincia, 50);
  const ms = await all(`SELECT id,nombre,apellido,email,centro provincia,centro_atencion,cobertura,especialidad,telefono,wa FROM users
    WHERE rol='provincial' AND activo=1 AND aprobado=1 AND (?='' OR centro=?) ORDER BY apellido,nombre`, prov, prov);
  res.json(ms.map(m => ({ ...m, id: String(m.id) })));
});
app.get('/api/me', (req, res) => res.json({ ...req.user, esGarrahan: req.esGarrahan }));
app.post('/api/logout', async (req, res) => { await audit(req, 'logout'); req.session.destroy(() => res.json({ ok: true })); });
app.post('/api/password', async (req, res) => {
  const actual = String(req.body.actual || ''), nueva = String(req.body.nueva || '');
  const u = await one('SELECT password_hash FROM users WHERE id=?', req.user.id);
  if (!bcrypt.compareSync(actual, u.password_hash)) return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  if (nueva.length < 10 || !/[A-Za-z]/.test(nueva) || !/\d/.test(nueva))
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 10 caracteres, con letras y números' });
  if (nueva === actual) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
  await run('UPDATE users SET password_hash=?, debe_cambiar=0 WHERE id=?', bcrypt.hashSync(nueva, 12), req.user.id);
  await audit(req, 'cambio_password');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Usuarios (admin)
app.get('/api/usuarios', soloAdmin, async (req, res) =>
  res.json(await all(`SELECT id,nombre,apellido,email,rol,centro,centro provincia,centro_atencion,cobertura,especialidad,telefono,activo,aprobado,debe_cambiar,creado
    FROM users ORDER BY (rol='admin') DESC, (aprobado=0 AND activo=1) DESC, centro, apellido, nombre`)));
app.post('/api/usuarios/:id/aprobar', soloAdmin, async (req, res) => {
  const id = Number(req.params.id) || 0;
  const r = await run("UPDATE users SET aprobado=1, activo=1 WHERE id=? AND rol='provincial'", id);
  if (!r.changes) return res.status(404).json({ error: 'Usuario no encontrado' });
  await audit(req, 'aprobar_usuario', String(id));
  res.json({ ok: true });
});
app.post('/api/usuarios/:id/reset', soloAdmin, async (req, res) => {
  const id = Number(req.params.id) || 0;
  const temp = crypto.randomBytes(9).toString('base64url');
  const r = await run('UPDATE users SET password_hash=?, debe_cambiar=1, intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=?', bcrypt.hashSync(temp, 12), id);
  if (!r.changes) return res.status(404).json({ error: 'Usuario no encontrado' });
  await cerrarSesionesDe(id);
  await audit(req, 'reset_password', String(id));
  res.json({ ok: true, password_temporal: temp });
});
app.post('/api/usuarios/:id/activo', soloAdmin, async (req, res) => {
  const id = Number(req.params.id) || 0;
  if (id === req.user.id) return res.status(400).json({ error: 'No puede desactivarse a sí mismo' });
  const activo = req.body.activo ? 1 : 0;
  await run('UPDATE users SET activo=? WHERE id=?', activo, id);
  if (!activo) await cerrarSesionesDe(id);
  await audit(req, activo ? 'activar_usuario' : 'desactivar_usuario', String(id));
  res.json({ ok: true });
});
app.get('/api/auditoria', soloAdmin, async (req, res) =>
  res.json(await all('SELECT a.fecha,a.accion,a.detalle,u.nombre,u.email FROM auditoria a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 500')));

// ---------------------------------------------------------------- Pacientes
app.get('/api/pacientes', async (req, res) => {
  const q = '%' + txt(req.query.q, 100) + '%';
  const prov = req.esGarrahan ? txt(req.query.provincia, 50) : req.user.centro;
  const rows = await all(`
    SELECT p.id,p.nombre,p.apellido,p.dni,p.fecha_nac,p.fecha_th,p.etapa,p.provincia,p.inmunosupresion,p.colonizado,p.germen,
      (SELECT MAX(fecha) FROM controles c WHERE c.patient_id=p.id) ultimo_control,
      (SELECT COUNT(*)::int FROM intercurrencias i WHERE i.patient_id=p.id AND i.estado='Abierta') intercurrencias_abiertas,
      (SELECT COUNT(*)::int FROM turnos t WHERE t.patient_id=p.id AND t.estado IN ('Solicitado','Confirmado')) turnos_pendientes
    FROM patients p
    WHERE (p.apellido ILIKE ? OR p.nombre ILIKE ? OR p.dni ILIKE ?)
      AND (?='' OR p.provincia=? OR EXISTS (SELECT 1 FROM turnos t WHERE t.patient_id=p.id AND t.medico_id=?))
    ORDER BY p.apellido, p.nombre`, q, q, q, prov, prov, req.esGarrahan ? 0 : req.user.id);
  rows.forEach(r => r.inmunosupresion = JSON.parse(r.inmunosupresion));
  res.json(rows);
});
app.post('/api/pacientes', async (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  let r;
  try {
    r = await run(`INSERT INTO patients (nombre,apellido,dni,fecha_nac,fecha_th,etapa,diagnostico,provincia,medico_referente,contacto,inmunosupresion,medicacion_base,complicaciones,vacunas,sexo,colonizado,germen,creado_por)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.etapa, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion,
      p.medicacion_base, p.complicaciones, p.vacunas, p.sexo, p.colonizado, p.germen, req.user.id);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya existe un paciente con ese DNI' });
    throw e;
  }
  const id = r.rows[0].id;
  await audit(req, 'crear_paciente', 'id=' + id);
  if (!req.esGarrahan) await notificar(req, { lazos: true }, `${quien(req)} cargó un paciente nuevo: ${nomPac(p)} (${p.provincia})`, id, '#/paciente/' + id, 'paciente');
  res.json({ ok: true, id, vacunatorio: await pedirVacunatorio(id, p.vacunas, req.user.id) });
});
app.get('/api/pacientes/:pid', cargarPaciente, async (req, res) => {
  const pid = req.paciente.id;
  const controles = await all(`SELECT c.*, TRIM(u.nombre || ' ' || COALESCE(u.apellido, '')) cargado_por_nombre, u.centro_atencion medico_centro, d.nombre pdf_nombre
    FROM controles c LEFT JOIN users u ON u.id=c.cargado_por LEFT JOIN documentos d ON d.id=c.documento_id WHERE c.patient_id=? ORDER BY c.fecha DESC, c.id DESC`, pid);
  controles.forEach(c => { c.lab = JSON.parse(c.lab); c.eco = JSON.parse(c.eco); c.pdf_url = c.documento_id ? '/api/documentos/' + c.documento_id : null; });
  const intercurrencias = await all('SELECT i.*, u.nombre cargado_por_nombre FROM intercurrencias i LEFT JOIN users u ON u.id=i.cargado_por WHERE patient_id=? ORDER BY fecha DESC, i.id DESC', pid);
  const turnos = await all(`${TURNOS_SQL} WHERE t.patient_id=? AND (?::int=0 OR t.medico_id=?) ORDER BY t.creado DESC`, pid, req.esGarrahan ? 0 : 1, req.user.id);
  const especialidades = await all('SELECT * FROM especialidades WHERE patient_id=? ORDER BY creado DESC, id DESC', pid);
  const documentos = (await all('SELECT id,nombre,tamano,creado FROM documentos WHERE patient_id=? ORDER BY id DESC', pid)).map(d => ({ ...d, url: '/api/documentos/' + d.id }));
  const resumenes = await all(`SELECT r.*, u.nombre || ' ' || u.apellido medico_nombre FROM resumenes r LEFT JOIN users u ON u.id=r.solicitado_por
    WHERE r.patient_id=? AND (?::int=0 OR r.solicitado_por=? OR r.estado='Enviado') ORDER BY r.id DESC`, pid, req.esGarrahan ? 0 : 1, req.user.id);
  await audit(req, 'ver_paciente', 'id=' + pid);
  res.json({ paciente: req.paciente, controles, intercurrencias, turnos, especialidades, documentos, resumenes });
});
app.put('/api/pacientes/:pid', cargarPaciente, async (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  try {
    await run(`UPDATE patients SET nombre=?,apellido=?,dni=?,fecha_nac=?,fecha_th=?,etapa=?,diagnostico=?,provincia=?,medico_referente=?,contacto=?,inmunosupresion=?,
      medicacion_base=?,complicaciones=?,vacunas=?,sexo=?,colonizado=?,germen=?,actualizado=${NOW} WHERE id=?`,
      p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.etapa, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion,
      p.medicacion_base, p.complicaciones, p.vacunas, p.sexo, p.colonizado, p.germen, req.paciente.id);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya existe un paciente con ese DNI' });
    throw e;
  }
  await audit(req, 'editar_paciente', 'id=' + req.paciente.id);
  await notificar(req, req.esGarrahan ? { provincia: p.provincia } : { lazos: true }, `${quien(req)} actualizó los datos de ${nomPac(p)}`, req.paciente.id, '#/paciente/' + req.paciente.id, 'paciente');
  res.json({ ok: true, vacunatorio: await pedirVacunatorio(req.paciente.id, p.vacunas, req.user.id) });
});

// ---------------------------------------------------------------- Controles
const origenDe = req => (req.esGarrahan ? 'Garrahan' : 'Provincia');
function leerControl(b) {
  if (!fechaOk(b.fecha)) return ['Fecha de control inválida'];
  const lab = {};
  for (const k of LAB_CAMPOS) { const v = num((b.lab || {})[k]); if (v !== null) lab[k] = v; }
  const eco = {};
  for (const k of ECO_CAMPOS) { const v = (b.eco || {})[k]; if (ECO_VALORES.includes(v)) eco[k] = v; }
  const bazo_cm = num((b.eco || {}).bazo_cm); if (bazo_cm !== null) eco.bazo_cm = bazo_cm;
  const ecoObs = txt((b.eco || {}).observaciones, 1000); if (ecoObs) eco.observaciones = ecoObs;
  if (!Object.keys(lab).length && !Object.keys(eco).length && !txt(b.observaciones))
    return ['El control está vacío: cargue al menos un valor'];
  return [null, { fecha: b.fecha, lab: JSON.stringify(lab), eco: JSON.stringify(eco), observaciones: txt(b.observaciones, 3000) }];
}
app.post('/api/pacientes/:pid/controles', cargarPaciente, async (req, res) => {
  if (req.esGarrahan) return res.status(403).json({ error: 'Los controles los cargan los médicos referentes' });
  const [err, c] = leerControl(req.body);
  if (err) return res.status(400).json({ error: err });
  const r = await run('INSERT INTO controles (patient_id,fecha,origen,centro,lab,eco,observaciones,cargado_por) VALUES (?,?,?,?,?,?,?,?) RETURNING id',
    req.paciente.id, c.fecha, origenDe(req), req.user.centro, c.lab, c.eco, c.observaciones, req.user.id);
  await audit(req, 'crear_control', 'paciente=' + req.paciente.id);
  await notificar(req, { lazos: true }, `${quien(req)} cargó un control de ${nomPac(req.paciente)} (${fmtF(c.fecha)})`, req.paciente.id, `#/paciente/${req.paciente.id}/controles`, 'control');
  res.json({ ok: true, id: r.rows[0].id });
});
app.put('/api/pacientes/:pid/controles/:id', cargarPaciente, async (req, res) => {
  const c = await one('SELECT * FROM controles WHERE id=? AND patient_id=?', Number(req.params.id) || 0, req.paciente.id);
  if (!c) return res.status(404).json({ error: 'No encontrado' });
  if (c.cargado_por !== req.user.id && req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo quien cargó el control puede modificarlo' });
  const [err, n] = leerControl(req.body);
  if (err) return res.status(400).json({ error: err });
  await run('UPDATE controles SET fecha=?, lab=?, eco=?, observaciones=? WHERE id=?', n.fecha, n.lab, n.eco, n.observaciones, c.id);
  await audit(req, 'editar_control', `paciente=${req.paciente.id} antes: fecha=${c.fecha} datos=${c.lab}${c.eco}`);
  await notificar(req, req.esGarrahan ? { medico: c.cargado_por } : { lazos: true }, `${quien(req)} modificó el control del ${fmtF(n.fecha)} de ${nomPac(req.paciente)}`, req.paciente.id, `#/paciente/${req.paciente.id}/controles`, 'control');
  res.json({ ok: true });
});
app.delete('/api/pacientes/:pid/controles/:id', cargarPaciente, async (req, res) => {
  const c = await one('SELECT * FROM controles WHERE id=? AND patient_id=?', Number(req.params.id) || 0, req.paciente.id);
  if (!c) return res.status(404).json({ error: 'No encontrado' });
  if (c.cargado_por !== req.user.id && req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo quien cargó el control puede eliminarlo' });
  await run('DELETE FROM controles WHERE id=?', c.id);
  await audit(req, 'eliminar_control', `paciente=${req.paciente.id} fecha=${c.fecha} datos=${c.lab}${c.eco}`);
  await notificar(req, req.esGarrahan ? { medico: c.cargado_por } : { lazos: true }, `${quien(req)} eliminó el control del ${fmtF(c.fecha)} de ${nomPac(req.paciente)}`, req.paciente.id, `#/paciente/${req.paciente.id}/controles`, 'control');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Intercurrencias
app.post('/api/pacientes/:pid/intercurrencias', cargarPaciente, async (req, res) => {
  const b = req.body;
  if (!fechaOk(b.fecha)) return res.status(400).json({ error: 'Fecha inválida' });
  if (!TIPOS_INTERCURRENCIA.includes(b.tipo)) return res.status(400).json({ error: 'Tipo inválido' });
  if (!txt(b.descripcion)) return res.status(400).json({ error: 'Describa la intercurrencia' });
  await run('INSERT INTO intercurrencias (patient_id,fecha,tipo,descripcion,conducta,origen,centro,cargado_por) VALUES (?,?,?,?,?,?,?,?)',
    req.paciente.id, b.fecha, b.tipo, txt(b.descripcion, 3000), txt(b.conducta, 3000), origenDe(req), req.user.centro, req.user.id);
  await audit(req, 'crear_intercurrencia', 'paciente=' + req.paciente.id);
  res.json({ ok: true });
});
app.put('/api/pacientes/:pid/intercurrencias/:id', cargarPaciente, async (req, res) => {
  const i = await one('SELECT * FROM intercurrencias WHERE id=? AND patient_id=?', Number(req.params.id) || 0, req.paciente.id);
  if (!i) return res.status(404).json({ error: 'No encontrada' });
  const estado = req.body.estado === 'Resuelta' ? 'Resuelta' : 'Abierta';
  const agregado = txt(req.body.conducta_agregada, 3000);
  const conducta = agregado
    ? (i.conducta ? i.conducta + '\n' : '') + `[${hoy()} · ${req.user.nombre} (${req.user.centro})] ${agregado}`
    : i.conducta;
  await run('UPDATE intercurrencias SET estado=?, conducta=?, resuelta_fecha=? WHERE id=?',
    estado, conducta, estado === 'Resuelta' ? (i.resuelta_fecha || hoy()) : null, i.id);
  await audit(req, 'actualizar_intercurrencia', 'id=' + i.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Turnos (Lazos pide turno a un médico de la red; el médico lo confirma)
app.post('/api/pacientes/:pid/turnos', cargarPaciente, async (req, res) => {
  if (!req.esGarrahan) return res.status(403).json({ error: 'Los turnos los pide Lazos Garrahan' });
  const b = req.body;
  if (!JURISDICCIONES.includes(b.provincia)) return res.status(400).json({ error: 'Elegí la provincia' });
  if (!TIPOS_TURNO.includes(b.tipo)) return res.status(400).json({ error: 'Elegí para qué es el turno' });
  const inter = b.tipo === 'Control por intercurrencia';
  if (!inter && !txt(b.pedido)) return res.status(400).json({ error: 'Indicá qué le pedimos' });
  if (!inter && !txt(b.fecha_aprox)) return res.status(400).json({ error: 'Indicá la fecha aproximada' });
  if (inter && !txt(b.observaciones)) return res.status(400).json({ error: 'Escribí las observaciones para el médico' });
  const m = await one("SELECT id,nombre,apellido,wa FROM users WHERE id=? AND rol='provincial' AND activo=1 AND aprobado=1 AND centro=?", Number(b.medico_id) || 0, b.provincia);
  if (!m) return res.status(400).json({ error: 'Elegí un médico registrado de esa provincia' });
  const r = await run(`INSERT INTO turnos (patient_id,provincia,medico_id,tipo,pedido,observaciones,fecha_aprox,motivo,solicitado_por)
    VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`, req.paciente.id, b.provincia, m.id, b.tipo, txt(b.pedido, 2000), txt(b.observaciones, 2000), txt(b.fecha_aprox, 80), '', req.user.id);
  await audit(req, 'pedir_turno', `paciente=${req.paciente.id} medico=${m.id}`);
  await notificar(req, { medico: m.id }, `Lazos Garrahan te pidió un turno (${b.tipo}) para ${nomPac(req.paciente)}`, req.paciente.id, '#/turnos', 'turno');
  res.json({ ok: true, id: r.rows[0].id, medico: { nombre: m.nombre, apellido: m.apellido, wa: m.wa } });
});
app.get('/api/turnos', async (req, res) => {
  const estado = txt(req.query.estado, 20);
  res.json(await all(`${TURNOS_SQL}
    WHERE (?='' OR t.estado=?) AND (?::int=0 OR t.medico_id=?)
    ORDER BY CASE t.estado WHEN 'Solicitado' THEN 0 WHEN 'Confirmado' THEN 1 ELSE 2 END, COALESCE(t.fecha_turno, t.creado)`,
    estado, estado, req.esGarrahan ? 0 : 1, req.user.id));
});
app.put('/api/turnos/:id', async (req, res) => {
  const t = await one('SELECT * FROM turnos WHERE id=?', Number(req.params.id) || 0);
  if (!t || (!req.esGarrahan && t.medico_id !== req.user.id)) return res.status(404).json({ error: 'Turno no encontrado' });
  const b = req.body, estado = b.estado;
  if (!ESTADOS_TURNO.includes(estado)) return res.status(400).json({ error: 'Estado inválido' });
  if (estado === 'Confirmado') {
    if (!fechaOk(b.fecha_turno)) return res.status(400).json({ error: 'Indicá la fecha del turno' });
    if (!/^\d{2}:(00|30)$/.test(b.hora || '')) return res.status(400).json({ error: 'Elegí un horario de la lista (turnos de 30 minutos)' });
    if (!txt(b.lugar)) return res.status(400).json({ error: 'Indicá el lugar de encuentro' });
    const ocupado = await one(`SELECT p.apellido, p.nombre FROM turnos x JOIN patients p ON p.id=x.patient_id
      WHERE x.medico_id=? AND x.id<>? AND x.estado='Confirmado' AND x.fecha_turno=? AND x.hora=?`, t.medico_id, t.id, b.fecha_turno, b.hora);
    if (ocupado) return res.status(400).json({ error: `Ese horario ya está ocupado por ${ocupado.apellido}, ${ocupado.nombre}. Elegí otra franja.` });
    await run(`UPDATE turnos SET estado='Confirmado', fecha_turno=?, hora=?, lugar=?, indicaciones=?, obs_medico=?, gestionado_por=?, actualizado=${NOW} WHERE id=?`,
      b.fecha_turno, b.hora, txt(b.lugar, 300), txt(b.indicaciones, 2000), txt(b.obs_medico, 2000), req.user.id, t.id);
  } else {
    await run(`UPDATE turnos SET estado=?, gestionado_por=?, actualizado=${NOW} WHERE id=?`, estado, req.user.id, t.id);
  }
  await audit(req, 'turno_' + estado.toLowerCase(), 'id=' + t.id);
  {
    const p = await one('SELECT id,nombre,apellido FROM patients WHERE id=?', t.patient_id);
    const accion = estado === 'Confirmado' ? `confirmó el turno de ${nomPac(p)}: ${fmtF(b.fecha_turno)} a las ${b.hora} en ${txt(b.lugar, 300)}`
      : estado === 'Realizado' ? `marcó como realizado el turno de ${nomPac(p)}` : estado === 'Cancelado' ? `canceló el turno de ${nomPac(p)}` : `actualizó el turno de ${nomPac(p)}`;
    await notificar(req, req.esGarrahan ? { medico: t.medico_id } : { lazos: true }, `${quien(req)} ${accion}`, p.id, req.esGarrahan ? '#/turnos' : `#/paciente/${p.id}/turnos`, 'turno');
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Especialidades en la ciudad de origen
// Si las vacunas hay que completarlas en origen, se pide turno en el vacunatorio (una sola vez mientras esté pendiente)
async function pedirVacunatorio(pid, vacunas, uid) {
  return false;   // las especialidades se sacaron de la app
  if (vacunas !== 'Completar en ciudad de origen') return false;
  if (await one("SELECT 1 x FROM especialidades WHERE patient_id=? AND especialidad='Vacunatorio' AND estado IN ('Pendiente','Disponible')", pid)) return false;
  await run("INSERT INTO especialidades (patient_id,especialidad,nota,solicitado_por) VALUES (?,'Vacunatorio','Completar esquema de vacunas',?)", pid, uid);
  return true;
}
app.post('/api/pacientes/:pid/especialidades', cargarPaciente, async (req, res) => {
  if (!req.esGarrahan) return res.status(403).json({ error: 'Las especialidades las pide Lazos Garrahan' });
  const esp = (Array.isArray(req.body.especialidades) ? req.body.especialidades : []).map(x => txt(x, 80)).filter(Boolean).slice(0, 30);
  if (!esp.length) return res.status(400).json({ error: 'Elegí al menos una especialidad' });
  for (const e of esp)
    await run('INSERT INTO especialidades (patient_id,especialidad,nota,solicitado_por) VALUES (?,?,?,?)', req.paciente.id, e, txt(req.body.nota, 1000), req.user.id);
  await audit(req, 'pedir_especialidades', `paciente=${req.paciente.id} ${esp.join(', ')}`);
  await notificar(req, { provincia: req.paciente.provincia }, `Lazos Garrahan pidió especialidades para ${nomPac(req.paciente)}: ${esp.join(', ')}`, req.paciente.id, `#/paciente/${req.paciente.id}/especialidades`, 'especialidad');
  res.json({ ok: true });
});
app.put('/api/especialidades/:id', async (req, res, next) => {
  const x = await one('SELECT * FROM especialidades WHERE id=?', Number(req.params.id) || 0);
  if (!x) return res.status(404).json({ error: 'Pedido no encontrado' });
  req.params.pid = String(x.patient_id);
  // mismo control de acceso que la ficha del paciente
  await cargarPaciente(req, res, async () => {
    const b = req.body;
    if (!['Disponible', 'No disponible', 'Realizado', 'Cancelado'].includes(b.estado)) return res.status(400).json({ error: 'Estado inválido' });
    if (b.estado === 'Cancelado' && !req.esGarrahan) return res.status(403).json({ error: 'Solo Lazos Garrahan cancela pedidos' });
    if (b.fecha_turno && !fechaOk(b.fecha_turno)) return res.status(400).json({ error: 'Fecha inválida' });
    if (b.estado === 'Disponible')
      await run(`UPDATE especialidades SET estado='Disponible', fecha_turno=?, respuesta=?, respondido_por=?, actualizado=${NOW} WHERE id=?`, b.fecha_turno || null, txt(b.respuesta, 1000), req.user.id, x.id);
    else
      await run(`UPDATE especialidades SET estado=?, respondido_por=?, actualizado=${NOW} WHERE id=?`, b.estado, req.user.id, x.id);
    await audit(req, 'especialidad_' + b.estado.toLowerCase().replace(' ', '_'), `id=${x.id} ${x.especialidad}`);
    const resp = b.estado === 'Disponible' ? `hay en la provincia${b.fecha_turno ? ' (turno ' + fmtF(b.fecha_turno) + ')' : ''}` : b.estado === 'No disponible' ? 'no hay en la provincia' : b.estado === 'Realizado' ? 'realizado' : 'cancelado';
    await notificar(req, req.esGarrahan ? { provincia: req.paciente.provincia } : { lazos: true }, `${quien(req)} — ${x.especialidad} de ${nomPac(req.paciente)}: ${resp}`, req.paciente.id, `#/paciente/${req.paciente.id}/especialidades`, 'especialidad');
    res.json({ ok: true });
  });
});

// ---------------------------------------------------------------- Documentos PDF (solo Lazos Garrahan sube y borra)
app.post('/api/pacientes/:pid/documentos', express.raw({ type: 'application/pdf', limit: '8mb' }), cargarPaciente, async (req, res) => {
  if (req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo Lazos Garrahan sube documentos' });
  const datos = req.body;
  if (!Buffer.isBuffer(datos) || datos.length < 5 || datos.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'El archivo no es un PDF válido' });
  let nombre = 'documento.pdf';
  try { nombre = txt(decodeURIComponent(req.get('X-Nombre') || ''), 200) || nombre; } catch (e) { /* nombre por defecto */ }
  const esControl = req.get('X-Tipo') === 'control', fecha = req.get('X-Fecha') || '';
  if (esControl && !fechaOk(fecha)) return res.status(400).json({ error: 'Indicá la fecha del control' });
  const r = await run('INSERT INTO documentos (patient_id,nombre,tamano,datos,subido_por) VALUES (?,?,?,?,?) RETURNING id', req.paciente.id, nombre, datos.length, datos, req.user.id);
  // un control Garrahan en PDF también figura entre los controles del paciente
  if (esControl)
    await run(`INSERT INTO controles (patient_id,fecha,origen,centro,lab,eco,observaciones,cargado_por,documento_id) VALUES (?,?,'Garrahan',?,'{}','{}','',?,?)`,
      req.paciente.id, fecha, GARRAHAN, req.user.id, r.rows[0].id);
  // los pedidos de resumen pendientes de este paciente quedan como enviados
  await run(`UPDATE resumenes SET estado='Enviado', atendido=${NOW}, documento_id=? WHERE patient_id=? AND estado='Pendiente'`, r.rows[0].id, req.paciente.id);
  await audit(req, 'subir_documento', `paciente=${req.paciente.id} ${nombre}`);
  await notificar(req, { provincia: req.paciente.provincia }, esControl ? `Lazos Garrahan subió el control Garrahan del ${fmtF(fecha)} de ${nomPac(req.paciente)} (PDF)` : `Lazos Garrahan subió un documento de ${nomPac(req.paciente)}: ${nombre}`,
    req.paciente.id, `#/paciente/${req.paciente.id}/${esControl ? 'controles' : 'documentos'}`, 'documento');
  res.json({ ok: true, id: r.rows[0].id });
});
// Pedido de resumen del último control (lo hace el médico referente; le aparece a Lazos como alerta)
app.post('/api/pacientes/:pid/resumen', cargarPaciente, async (req, res) => {
  if (await one("SELECT 1 x FROM resumenes WHERE patient_id=? AND estado='Pendiente'", req.paciente.id)) return res.json({ ok: true, nuevo: false });
  await run('INSERT INTO resumenes (patient_id,solicitado_por) VALUES (?,?)', req.paciente.id, req.user.id);
  await audit(req, 'pedir_resumen', 'paciente=' + req.paciente.id);
  await notificar(req, { lazos: true }, `${quien(req)} pidió el resumen del último control de ${nomPac(req.paciente)}`, req.paciente.id, '#/resumenes', 'resumen');
  res.json({ ok: true, nuevo: true });
});
app.get('/api/resumenes', soloAdmin, async (req, res) => {
  const est = txt(req.query.estado, 20);
  res.json(await all(`SELECT r.*, p.nombre, p.apellido, p.dni, u.nombre || ' ' || u.apellido medico_nombre, u.centro provincia
    FROM resumenes r JOIN patients p ON p.id=r.patient_id LEFT JOIN users u ON u.id=r.solicitado_por
    WHERE (?='' OR r.estado=?) ORDER BY COALESCE(r.atendido, r.creado) DESC LIMIT 300`, est, est));
});
// Notificaciones de cada usuario
app.get('/api/notificaciones', async (req, res) => {
  const solo = req.query.noleidas === '1';
  res.json(await all(`SELECT id,texto,patient_id,link,tipo,leida,creado FROM notificaciones WHERE para=? AND (?::int=0 OR leida=0) ORDER BY id DESC LIMIT 200`, req.user.id, solo ? 1 : 0));
});
app.post('/api/notificaciones/leer', async (req, res) => {
  if (req.body.id) await run('UPDATE notificaciones SET leida=1 WHERE id=? AND para=?', Number(req.body.id) || 0, req.user.id);
  else await run('UPDATE notificaciones SET leida=1 WHERE para=?', req.user.id);
  res.json({ ok: true });
});
async function cargarDocumento(req, res, next) {
  const d = await one('SELECT id,patient_id,nombre FROM documentos WHERE id=?', Number(req.params.id) || 0);
  if (!d) return res.status(404).json({ error: 'Documento no encontrado' });
  req.params.pid = String(d.patient_id); req.documento = d;
  return cargarPaciente(req, res, next);   // mismo acceso que la ficha del paciente
}
app.get('/api/documentos/:id', cargarDocumento, async (req, res) => {
  const d = await one('SELECT datos FROM documentos WHERE id=?', req.documento.id);
  await audit(req, 'ver_documento', `id=${req.documento.id}`);
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${req.documento.nombre.replace(/[^\w.\- ]/g, '_')}"`,
    'Content-Security-Policy': "default-src 'none'; plugin-types application/pdf", 'X-Frame-Options': 'SAMEORIGIN' });
  res.send(d.datos);
});
app.delete('/api/documentos/:id', cargarDocumento, async (req, res) => {
  if (req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo Lazos Garrahan borra documentos' });
  await run('DELETE FROM controles WHERE documento_id=?', req.documento.id);
  await run('DELETE FROM documentos WHERE id=?', req.documento.id);
  await audit(req, 'borrar_documento', `id=${req.documento.id} ${req.documento.nombre}`);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Inicio
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Error interno' }); });
iniciarBase()
  .then(() => app.listen(PORT, () => console.log(`Red Lazos — escuchando en el puerto ${PORT}`)))
  .catch(e => { console.error('No se pudo conectar a la base de datos:', e.message); process.exit(1); });
