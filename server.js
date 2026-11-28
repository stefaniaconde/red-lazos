// Red Lazos — Seguimiento de pacientes con trasplante hepático pediátrico
// Servidor: Node.js + Express + SQLite (node:sqlite)
'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'lazos.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// ---------------------------------------------------------------- Catálogos
const JURISDICCIONES = [
  'Buenos Aires', 'CABA', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes',
  'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones',
  'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe',
  'Santiago del Estero', 'Tierra del Fuego', 'Tucumán', 'Paraguay'
];
const GARRAHAN = 'Hospital Garrahan';
const ROLES = ['admin', 'garrahan', 'provincial'];
const DROGAS_IS = ['Tacrolimus', 'Ciclosporina', 'Micofenolato', 'Everolimus', 'Sirolimus', 'Meprednisona / Prednisona', 'Otro'];
const TIPOS_INTERCURRENCIA = ['Infección', 'Rechazo (sospecha/confirmado)', 'Complicación biliar', 'Complicación vascular', 'Alteración de laboratorio', 'Toxicidad por IS', 'Internación', 'Otro'];
const PRIORIDADES = ['Programado', 'Preferente', 'Urgente'];
const ESTADOS_TURNO = ['Solicitado', 'Asignado', 'Realizado', 'Cancelado'];

// ---------------------------------------------------------------- Esquema
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, rol TEXT NOT NULL, centro TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1, debe_cambiar INTEGER NOT NULL DEFAULT 1,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0, bloqueado_hasta INTEGER,
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, apellido TEXT NOT NULL,
  dni TEXT NOT NULL UNIQUE, fecha_nac TEXT NOT NULL, fecha_th TEXT NOT NULL,
  diagnostico TEXT, provincia TEXT NOT NULL, medico_referente TEXT, contacto TEXT,
  inmunosupresion TEXT NOT NULL DEFAULT '[]',
  creado_por INTEGER REFERENCES users(id), creado TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado TEXT
);
CREATE TABLE IF NOT EXISTS controles (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL, origen TEXT NOT NULL CHECK (origen IN ('Garrahan','Provincia')),
  centro TEXT NOT NULL, lab TEXT NOT NULL DEFAULT '{}', eco TEXT NOT NULL DEFAULT '{}',
  observaciones TEXT, cargado_por INTEGER REFERENCES users(id),
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS intercurrencias (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL, tipo TEXT NOT NULL, descripcion TEXT NOT NULL, conducta TEXT,
  estado TEXT NOT NULL DEFAULT 'Abierta', origen TEXT NOT NULL, centro TEXT NOT NULL,
  cargado_por INTEGER REFERENCES users(id), resuelta_fecha TEXT,
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS turnos (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL, prioridad TEXT NOT NULL, fecha_preferida TEXT,
  estado TEXT NOT NULL DEFAULT 'Solicitado', fecha_asignada TEXT, respuesta TEXT,
  solicitado_por INTEGER REFERENCES users(id), gestionado_por INTEGER REFERENCES users(id),
  creado TEXT NOT NULL DEFAULT (datetime('now')), actualizado TEXT
);
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY, user_id INTEGER, accion TEXT NOT NULL, detalle TEXT,
  fecha TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, data TEXT NOT NULL, expira INTEGER NOT NULL);
`);

// Usuario administrador inicial
if (db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
  const email = process.env.ADMIN_EMAIL || 'admin@lazos.local';
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.prepare('INSERT INTO users (nombre,email,password_hash,rol,centro,debe_cambiar) VALUES (?,?,?,?,?,1)')
    .run('Administrador', email, bcrypt.hashSync(pass, 12), 'admin', GARRAHAN);
  console.log('\n=== Usuario administrador creado ===');
  console.log('  Email:      ' + email);
  console.log('  Contraseña: ' + pass + '   (se pedirá cambiarla en el primer ingreso)\n');
}

// ---------------------------------------------------------------- Sesiones en SQLite
class SQLiteStore extends session.Store {
  get(sid, cb) {
    const r = db.prepare('SELECT data, expira FROM sessions WHERE sid=?').get(sid);
    if (!r || r.expira < Date.now()) return cb(null, null);
    cb(null, JSON.parse(r.data));
  }
  set(sid, s, cb) {
    const exp = s.cookie && s.cookie.expires ? new Date(s.cookie.expires).getTime() : Date.now() + 8 * 3600e3;
    db.prepare('INSERT OR REPLACE INTO sessions (sid,data,expira) VALUES (?,?,?)').run(sid, JSON.stringify(s), exp);
    cb && cb(null);
  }
  destroy(sid, cb) { db.prepare('DELETE FROM sessions WHERE sid=?').run(sid); cb && cb(null); }
  touch(sid, s, cb) { this.set(sid, s, cb); }
}
setInterval(() => db.prepare('DELETE FROM sessions WHERE expira < ?').run(Date.now()), 3600e3).unref();

function getSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, '.session_secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8');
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
  store: new SQLiteStore(), secret: getSecret(), name: 'lazos.sid',
  resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.COOKIE_SECURE === '1', maxAge: 8 * 3600e3 }
}));
app.use(express.static(path.join(__dirname, 'public')));

// Protección CSRF: toda escritura requiere cabecera propia (no la puede enviar un formulario ajeno)
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Lazos') !== '1') return res.status(403).json({ error: 'Solicitud no válida' });
  next();
});

const audit = (req, accion, detalle) =>
  db.prepare('INSERT INTO auditoria (user_id,accion,detalle) VALUES (?,?,?)').run(req.user ? req.user.id : null, accion, detalle || null);

function auth(req, res, next) {
  if (!req.session.uid) return res.status(401).json({ error: 'No autenticado' });
  const u = db.prepare('SELECT id,nombre,email,rol,centro,activo,debe_cambiar FROM users WHERE id=?').get(req.session.uid);
  if (!u || !u.activo) { req.session.destroy(() => {}); return res.status(401).json({ error: 'No autenticado' }); }
  req.user = u;
  req.esGarrahan = u.rol === 'admin' || u.rol === 'garrahan';
  if (u.debe_cambiar && !['/me', '/password', '/logout'].includes(req.path))
    return res.status(403).json({ error: 'Debe cambiar su contraseña', debe_cambiar: true });
  next();
}
const soloGarrahan = (req, res, next) => req.esGarrahan ? next() : res.status(403).json({ error: 'Solo equipo Garrahan' });
const soloAdmin = (req, res, next) => req.user.rol === 'admin' ? next() : res.status(403).json({ error: 'Solo administradores' });

// Acceso a un paciente: Garrahan ve todos; provinciales solo los de su jurisdicción
function cargarPaciente(req, res, next) {
  const p = db.prepare('SELECT * FROM patients WHERE id=?').get(Number(req.params.pid));
  if (!p || (!req.esGarrahan && p.provincia !== req.user.centro)) return res.status(404).json({ error: 'Paciente no encontrado' });
  p.inmunosupresion = JSON.parse(p.inmunosupresion);
  req.paciente = p;
  next();
}

// ---------------------------------------------------------------- Validación
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const txt = (v, max = 2000) => (v == null ? '' : String(v).trim().slice(0, max));
const fechaOk = v => FECHA.test(v || '') && !isNaN(Date.parse(v));
const num = v => (v === '' || v == null ? null : (isFinite(Number(String(v).replace(',', '.'))) ? Number(String(v).replace(',', '.')) : null));

const LAB_CAMPOS = ['bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas',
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
    fecha_nac: txt(b.fecha_nac, 10), fecha_th: txt(b.fecha_th, 10), diagnostico: txt(b.diagnostico, 300),
    provincia: esG ? txt(b.provincia, 50) : user.centro, medico_referente: txt(b.medico_referente, 200),
    contacto: txt(b.contacto, 300), inmunosupresion: JSON.stringify(limpiarIS(b.inmunosupresion))
  };
  if (!p.nombre || !p.apellido) return ['Nombre y apellido son obligatorios'];
  if (!/^[0-9A-Za-z-]{5,20}$/.test(p.dni)) return ['DNI / documento inválido'];
  if (!fechaOk(p.fecha_nac)) return ['Fecha de nacimiento inválida'];
  if (!fechaOk(p.fecha_th)) return ['Fecha de trasplante inválida'];
  if (p.fecha_th < p.fecha_nac) return ['La fecha de trasplante es anterior al nacimiento'];
  if (!JURISDICCIONES.includes(p.provincia)) return ['Provincia / país de seguimiento inválido'];
  return [null, p];
}

// ---------------------------------------------------------------- Autenticación
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 12);
app.post('/api/login', (req, res) => {
  const email = txt(req.body.email, 200), pass = String(req.body.password || '');
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const fallo = () => res.status(401).json({ error: 'Email o contraseña incorrectos' });
  if (!u || !u.activo) { bcrypt.compareSync(pass, DUMMY_HASH); return fallo(); }
  if (u.bloqueado_hasta && u.bloqueado_hasta > Date.now())
    return res.status(429).json({ error: 'Cuenta bloqueada temporalmente por intentos fallidos. Intente en 15 minutos.' });
  if (!bcrypt.compareSync(pass, u.password_hash)) {
    const n = u.intentos_fallidos + 1;
    db.prepare('UPDATE users SET intentos_fallidos=?, bloqueado_hasta=? WHERE id=?').run(n >= 5 ? 0 : n, n >= 5 ? Date.now() + 15 * 60e3 : null, u.id);
    db.prepare('INSERT INTO auditoria (user_id,accion) VALUES (?,?)').run(u.id, 'login_fallido');
    return fallo();
  }
  db.prepare('UPDATE users SET intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=?').run(u.id);
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Error de sesión' });
    req.session.uid = u.id;
    db.prepare('INSERT INTO auditoria (user_id,accion) VALUES (?,?)').run(u.id, 'login');
    res.json({ ok: true });
  });
});

app.use('/api', (req, res, next) => (req.path === '/login' || req.path === '/catalogos') ? next() : auth(req, res, next));

app.get('/api/catalogos', (req, res) => res.json({ JURISDICCIONES, GARRAHAN, ROLES, DROGAS_IS, TIPOS_INTERCURRENCIA, PRIORIDADES, ESTADOS_TURNO }));
app.get('/api/me', (req, res) => res.json({ ...req.user, esGarrahan: req.esGarrahan }));
app.post('/api/logout', (req, res) => { audit(req, 'logout'); req.session.destroy(() => res.json({ ok: true })); });
app.post('/api/password', (req, res) => {
  const actual = String(req.body.actual || ''), nueva = String(req.body.nueva || '');
  const u = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
  if (!bcrypt.compareSync(actual, u.password_hash)) return res.status(400).json({ error: 'La contraseña actual no es correcta' });
  if (nueva.length < 10 || !/[A-Za-z]/.test(nueva) || !/\d/.test(nueva))
    return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 10 caracteres, con letras y números' });
  if (nueva === actual) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la actual' });
  db.prepare('UPDATE users SET password_hash=?, debe_cambiar=0 WHERE id=?').run(bcrypt.hashSync(nueva, 12), req.user.id);
  audit(req, 'cambio_password');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Usuarios (admin)
app.get('/api/usuarios', soloAdmin, (req, res) =>
  res.json(db.prepare('SELECT id,nombre,email,rol,centro,activo,debe_cambiar,creado FROM users ORDER BY centro,nombre').all()));
app.post('/api/usuarios', soloAdmin, (req, res) => {
  const nombre = txt(req.body.nombre, 150), email = txt(req.body.email, 200), rol = txt(req.body.rol, 20);
  const centro = rol === 'provincial' ? txt(req.body.centro, 50) : GARRAHAN;
  if (!nombre || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Nombre o email inválido' });
  if (!ROLES.includes(rol)) return res.status(400).json({ error: 'Rol inválido' });
  if (rol === 'provincial' && !JURISDICCIONES.includes(centro)) return res.status(400).json({ error: 'Seleccione la provincia / país' });
  const temp = crypto.randomBytes(9).toString('base64url');
  try {
    db.prepare('INSERT INTO users (nombre,email,password_hash,rol,centro) VALUES (?,?,?,?,?)').run(nombre, email, bcrypt.hashSync(temp, 12), rol, centro);
  } catch (e) { return res.status(400).json({ error: 'Ya existe un usuario con ese email' }); }
  audit(req, 'crear_usuario', email);
  res.json({ ok: true, password_temporal: temp });
});
app.post('/api/usuarios/:id/reset', soloAdmin, (req, res) => {
  const temp = crypto.randomBytes(9).toString('base64url');
  const r = db.prepare('UPDATE users SET password_hash=?, debe_cambiar=1, intentos_fallidos=0, bloqueado_hasta=NULL WHERE id=?').run(bcrypt.hashSync(temp, 12), Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'Usuario no encontrado' });
  db.prepare("DELETE FROM sessions WHERE json_extract(data, '$.uid') = ?").run(Number(req.params.id));
  audit(req, 'reset_password', String(req.params.id));
  res.json({ ok: true, password_temporal: temp });
});
app.post('/api/usuarios/:id/activo', soloAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'No puede desactivarse a sí mismo' });
  const activo = req.body.activo ? 1 : 0;
  db.prepare('UPDATE users SET activo=? WHERE id=?').run(activo, id);
  if (!activo) db.prepare("DELETE FROM sessions WHERE json_extract(data, '$.uid') = ?").run(id);
  audit(req, activo ? 'activar_usuario' : 'desactivar_usuario', String(id));
  res.json({ ok: true });
});
app.get('/api/auditoria', soloAdmin, (req, res) =>
  res.json(db.prepare(`SELECT a.fecha,a.accion,a.detalle,u.nombre,u.email FROM auditoria a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 500`).all()));

// ---------------------------------------------------------------- Pacientes
app.get('/api/pacientes', (req, res) => {
  const q = '%' + txt(req.query.q, 100) + '%';
  const prov = req.esGarrahan ? txt(req.query.provincia, 50) : req.user.centro;
  const rows = db.prepare(`
    SELECT p.id,p.nombre,p.apellido,p.dni,p.fecha_nac,p.fecha_th,p.provincia,p.inmunosupresion,
      (SELECT MAX(fecha) FROM controles c WHERE c.patient_id=p.id) ultimo_control,
      (SELECT COUNT(*) FROM intercurrencias i WHERE i.patient_id=p.id AND i.estado='Abierta') intercurrencias_abiertas,
      (SELECT COUNT(*) FROM turnos t WHERE t.patient_id=p.id AND t.estado IN ('Solicitado','Asignado')) turnos_pendientes
    FROM patients p
    WHERE (p.apellido LIKE ? OR p.nombre LIKE ? OR p.dni LIKE ?) AND (?='' OR p.provincia=?)
    ORDER BY p.apellido, p.nombre`).all(q, q, q, prov, prov);
  rows.forEach(r => r.inmunosupresion = JSON.parse(r.inmunosupresion));
  res.json(rows);
});
app.post('/api/pacientes', (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  try {
    const r = db.prepare(`INSERT INTO patients (nombre,apellido,dni,fecha_nac,fecha_th,diagnostico,provincia,medico_referente,contacto,inmunosupresion,creado_por)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion, req.user.id);
    audit(req, 'crear_paciente', 'id=' + r.lastInsertRowid);
    res.json({ ok: true, id: Number(r.lastInsertRowid) });
  } catch (e) { res.status(400).json({ error: 'Ya existe un paciente con ese DNI' }); }
});
app.get('/api/pacientes/:pid', cargarPaciente, (req, res) => {
  const pid = req.paciente.id;
  const controles = db.prepare(`SELECT c.*, u.nombre cargado_por_nombre FROM controles c LEFT JOIN users u ON u.id=c.cargado_por WHERE patient_id=? ORDER BY fecha DESC, c.id DESC`).all(pid);
  controles.forEach(c => { c.lab = JSON.parse(c.lab); c.eco = JSON.parse(c.eco); });
  const intercurrencias = db.prepare(`SELECT i.*, u.nombre cargado_por_nombre FROM intercurrencias i LEFT JOIN users u ON u.id=i.cargado_por WHERE patient_id=? ORDER BY fecha DESC, i.id DESC`).all(pid);
  const turnos = db.prepare(`SELECT t.*, u.nombre solicitado_por_nombre, u.centro solicitado_por_centro, g.nombre gestionado_por_nombre FROM turnos t
    LEFT JOIN users u ON u.id=t.solicitado_por LEFT JOIN users g ON g.id=t.gestionado_por WHERE patient_id=? ORDER BY t.creado DESC`).all(pid);
  audit(req, 'ver_paciente', 'id=' + pid);
  res.json({ paciente: req.paciente, controles, intercurrencias, turnos });
});
app.put('/api/pacientes/:pid', cargarPaciente, (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  try {
    db.prepare(`UPDATE patients SET nombre=?,apellido=?,dni=?,fecha_nac=?,fecha_th=?,diagnostico=?,provincia=?,medico_referente=?,contacto=?,inmunosupresion=?,actualizado=datetime('now') WHERE id=?`)
      .run(p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion, req.paciente.id);
  } catch (e) { return res.status(400).json({ error: 'Ya existe un paciente con ese DNI' }); }
  audit(req, 'editar_paciente', 'id=' + req.paciente.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Controles
const origenDe = req => (req.esGarrahan ? 'Garrahan' : 'Provincia');
app.post('/api/pacientes/:pid/controles', cargarPaciente, (req, res) => {
  const b = req.body;
  if (!fechaOk(b.fecha)) return res.status(400).json({ error: 'Fecha de control inválida' });
  const lab = {};
  for (const k of LAB_CAMPOS) { const v = num((b.lab || {})[k]); if (v !== null) lab[k] = v; }
  const eco = {};
  for (const k of ECO_CAMPOS) { const v = (b.eco || {})[k]; if (ECO_VALORES.includes(v)) eco[k] = v; }
  const bazo_cm = num((b.eco || {}).bazo_cm); if (bazo_cm !== null) eco.bazo_cm = bazo_cm;
  const ecoObs = txt((b.eco || {}).observaciones, 1000); if (ecoObs) eco.observaciones = ecoObs;
  if (!Object.keys(lab).length && !Object.keys(eco).length && !txt(b.observaciones))
    return res.status(400).json({ error: 'El control está vacío: cargue al menos un valor' });
  const r = db.prepare('INSERT INTO controles (patient_id,fecha,origen,centro,lab,eco,observaciones,cargado_por) VALUES (?,?,?,?,?,?,?,?)')
    .run(req.paciente.id, b.fecha, origenDe(req), req.user.centro, JSON.stringify(lab), JSON.stringify(eco), txt(b.observaciones, 3000), req.user.id);
  audit(req, 'crear_control', 'paciente=' + req.paciente.id);
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});
app.delete('/api/pacientes/:pid/controles/:id', cargarPaciente, (req, res) => {
  const c = db.prepare('SELECT * FROM controles WHERE id=? AND patient_id=?').get(Number(req.params.id), req.paciente.id);
  if (!c) return res.status(404).json({ error: 'No encontrado' });
  if (c.cargado_por !== req.user.id && req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo quien cargó el control puede eliminarlo' });
  db.prepare('DELETE FROM controles WHERE id=?').run(c.id);
  audit(req, 'eliminar_control', `paciente=${req.paciente.id} fecha=${c.fecha} datos=${c.lab}${c.eco}`);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Intercurrencias
app.post('/api/pacientes/:pid/intercurrencias', cargarPaciente, (req, res) => {
  const b = req.body;
  if (!fechaOk(b.fecha)) return res.status(400).json({ error: 'Fecha inválida' });
  if (!TIPOS_INTERCURRENCIA.includes(b.tipo)) return res.status(400).json({ error: 'Tipo inválido' });
  if (!txt(b.descripcion)) return res.status(400).json({ error: 'Describa la intercurrencia' });
  db.prepare('INSERT INTO intercurrencias (patient_id,fecha,tipo,descripcion,conducta,origen,centro,cargado_por) VALUES (?,?,?,?,?,?,?,?)')
    .run(req.paciente.id, b.fecha, b.tipo, txt(b.descripcion, 3000), txt(b.conducta, 3000), origenDe(req), req.user.centro, req.user.id);
  audit(req, 'crear_intercurrencia', 'paciente=' + req.paciente.id);
  res.json({ ok: true });
});
app.put('/api/pacientes/:pid/intercurrencias/:id', cargarPaciente, (req, res) => {
  const i = db.prepare('SELECT * FROM intercurrencias WHERE id=? AND patient_id=?').get(Number(req.params.id), req.paciente.id);
  if (!i) return res.status(404).json({ error: 'No encontrada' });
  const estado = req.body.estado === 'Resuelta' ? 'Resuelta' : 'Abierta';
  const agregado = txt(req.body.conducta_agregada, 3000);
  const conducta = agregado
    ? (i.conducta ? i.conducta + '\n' : '') + `[${new Date().toISOString().slice(0, 10)} · ${req.user.nombre} (${req.user.centro})] ${agregado}`
    : i.conducta;
  db.prepare('UPDATE intercurrencias SET estado=?, conducta=?, resuelta_fecha=? WHERE id=?')
    .run(estado, conducta, estado === 'Resuelta' ? (i.resuelta_fecha || new Date().toISOString().slice(0, 10)) : null, i.id);
  audit(req, 'actualizar_intercurrencia', 'id=' + i.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Turnos
app.post('/api/pacientes/:pid/turnos', cargarPaciente, (req, res) => {
  const b = req.body;
  if (!txt(b.motivo)) return res.status(400).json({ error: 'Indique el motivo' });
  if (!PRIORIDADES.includes(b.prioridad)) return res.status(400).json({ error: 'Prioridad inválida' });
  if (b.fecha_preferida && !fechaOk(b.fecha_preferida)) return res.status(400).json({ error: 'Fecha preferida inválida' });
  db.prepare('INSERT INTO turnos (patient_id,motivo,prioridad,fecha_preferida,solicitado_por) VALUES (?,?,?,?,?)')
    .run(req.paciente.id, txt(b.motivo, 2000), b.prioridad, b.fecha_preferida || null, req.user.id);
  audit(req, 'solicitar_turno', 'paciente=' + req.paciente.id);
  res.json({ ok: true });
});
app.get('/api/turnos', (req, res) => {
  const estado = txt(req.query.estado, 20);
  const rows = db.prepare(`
    SELECT t.*, p.nombre, p.apellido, p.dni, p.provincia, u.nombre solicitado_por_nombre, u.centro solicitado_por_centro, g.nombre gestionado_por_nombre
    FROM turnos t JOIN patients p ON p.id=t.patient_id LEFT JOIN users u ON u.id=t.solicitado_por LEFT JOIN users g ON g.id=t.gestionado_por
    WHERE (?='' OR t.estado=?) AND (?=1 OR p.provincia=?)
    ORDER BY CASE t.estado WHEN 'Solicitado' THEN 0 WHEN 'Asignado' THEN 1 ELSE 2 END,
             CASE t.prioridad WHEN 'Urgente' THEN 0 WHEN 'Preferente' THEN 1 ELSE 2 END,
             COALESCE(t.fecha_asignada, t.fecha_preferida, t.creado)`).all(estado, estado, req.esGarrahan ? 1 : 0, req.user.centro);
  res.json(rows);
});
app.put('/api/turnos/:id', (req, res) => {
  const t = db.prepare('SELECT t.*, p.provincia FROM turnos t JOIN patients p ON p.id=t.patient_id WHERE t.id=?').get(Number(req.params.id));
  if (!t || (!req.esGarrahan && t.provincia !== req.user.centro)) return res.status(404).json({ error: 'No encontrado' });
  const estado = req.body.estado;
  if (!ESTADOS_TURNO.includes(estado)) return res.status(400).json({ error: 'Estado inválido' });
  // Provinciales solo pueden cancelar sus solicitudes; asignar/realizar es del equipo Garrahan
  if (!req.esGarrahan && estado !== 'Cancelado') return res.status(403).json({ error: 'Solo el equipo Garrahan asigna turnos' });
  const fa = req.body.fecha_asignada ? txt(req.body.fecha_asignada, 16) : t.fecha_asignada;
  if (estado === 'Asignado' && !(fa && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(fa))) return res.status(400).json({ error: 'Indique fecha (y hora) del turno' });
  db.prepare(`UPDATE turnos SET estado=?, fecha_asignada=?, respuesta=?, gestionado_por=?, actualizado=datetime('now') WHERE id=?`)
    .run(estado, fa || null, txt(req.body.respuesta, 2000) || t.respuesta, req.user.id, t.id);
  audit(req, 'turno_' + estado.toLowerCase(), 'id=' + t.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Inicio
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Error interno' }); });
app.listen(PORT, () => console.log(`Red Lazos — escuchando en http://localhost:${PORT}`));
