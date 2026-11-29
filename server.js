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
const ESTADOS_TURNO = ['Solicitado', 'Asignado', 'Realizado', 'Cancelado'];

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
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, uid INTEGER, data TEXT NOT NULL, expira BIGINT NOT NULL);
`;

// Crea las tablas y, si no hay usuarios, el administrador inicial
async function iniciarBase() {
  await pool.query(ESQUEMA);
  if ((await one('SELECT COUNT(*)::int n FROM users')).n > 0) return;
  const email = process.env.ADMIN_EMAIL || 'admin@lazos.local';
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  await run('INSERT INTO users (nombre,email,password_hash,rol,centro,debe_cambiar) VALUES (?,?,?,?,?,1)',
    'Administrador', email, bcrypt.hashSync(pass, 12), 'admin', GARRAHAN);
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

const audit = (req, accion, detalle) =>
  run('INSERT INTO auditoria (user_id,accion,detalle) VALUES (?,?,?)', req.user ? req.user.id : null, accion, detalle || null);

async function auth(req, res, next) {
  if (!req.session.uid) return res.status(401).json({ error: 'No autenticado' });
  const u = await one('SELECT id,nombre,email,rol,centro,activo,debe_cambiar FROM users WHERE id=?', req.session.uid);
  if (!u || !u.activo) { req.session.destroy(() => {}); return res.status(401).json({ error: 'No autenticado' }); }
  req.user = u;
  req.esGarrahan = u.rol === 'admin' || u.rol === 'garrahan';
  if (u.debe_cambiar && !['/me', '/password', '/logout'].includes(req.path))
    return res.status(403).json({ error: 'Debe cambiar su contraseña', debe_cambiar: true });
  next();
}
const soloAdmin = (req, res, next) => req.user.rol === 'admin' ? next() : res.status(403).json({ error: 'Solo administradores' });

// Acceso a un paciente: Garrahan ve todos; provinciales solo los de su jurisdicción
async function cargarPaciente(req, res, next) {
  const p = await one('SELECT * FROM patients WHERE id=?', Number(req.params.pid) || 0);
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
const hoy = () => new Date().toISOString().slice(0, 10);
const esDuplicado = e => e && e.code === '23505';

const LAB_CAMPOS = ['peso', 'talla', 'bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas',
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
app.post('/api/login', async (req, res) => {
  const email = txt(req.body.email, 200), pass = String(req.body.password || '');
  const u = await one('SELECT * FROM users WHERE lower(email)=lower(?)', email);
  const fallo = () => res.status(401).json({ error: 'Email o contraseña incorrectos' });
  if (!u || !u.activo) { bcrypt.compareSync(pass, DUMMY_HASH); return fallo(); }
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

app.use('/api', (req, res, next) => (req.path === '/login' || req.path === '/catalogos') ? next() : auth(req, res, next));

app.get('/api/catalogos', (req, res) => res.json({ JURISDICCIONES, GARRAHAN, ROLES, DROGAS_IS, TIPOS_INTERCURRENCIA, ESTADOS_TURNO }));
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
  res.json(await all('SELECT id,nombre,email,rol,centro,activo,debe_cambiar,creado FROM users ORDER BY centro,nombre')));
app.post('/api/usuarios', soloAdmin, async (req, res) => {
  const nombre = txt(req.body.nombre, 150), email = txt(req.body.email, 200), rol = txt(req.body.rol, 20);
  const centro = rol === 'provincial' ? txt(req.body.centro, 50) : GARRAHAN;
  if (!nombre || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Nombre o email inválido' });
  if (!ROLES.includes(rol)) return res.status(400).json({ error: 'Rol inválido' });
  if (rol === 'provincial' && !JURISDICCIONES.includes(centro)) return res.status(400).json({ error: 'Seleccione la provincia / país' });
  const temp = crypto.randomBytes(9).toString('base64url');
  try {
    await run('INSERT INTO users (nombre,email,password_hash,rol,centro) VALUES (?,?,?,?,?)', nombre, email, bcrypt.hashSync(temp, 12), rol, centro);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya existe un usuario con ese email' });
    throw e;
  }
  await audit(req, 'crear_usuario', email);
  res.json({ ok: true, password_temporal: temp });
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
    SELECT p.id,p.nombre,p.apellido,p.dni,p.fecha_nac,p.fecha_th,p.provincia,p.inmunosupresion,
      (SELECT MAX(fecha) FROM controles c WHERE c.patient_id=p.id) ultimo_control,
      (SELECT COUNT(*)::int FROM intercurrencias i WHERE i.patient_id=p.id AND i.estado='Abierta') intercurrencias_abiertas,
      (SELECT COUNT(*)::int FROM turnos t WHERE t.patient_id=p.id AND t.estado IN ('Solicitado','Asignado')) turnos_pendientes
    FROM patients p
    WHERE (p.apellido ILIKE ? OR p.nombre ILIKE ? OR p.dni ILIKE ?) AND (?='' OR p.provincia=?)
    ORDER BY p.apellido, p.nombre`, q, q, q, prov, prov);
  rows.forEach(r => r.inmunosupresion = JSON.parse(r.inmunosupresion));
  res.json(rows);
});
app.post('/api/pacientes', async (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  let r;
  try {
    r = await run(`INSERT INTO patients (nombre,apellido,dni,fecha_nac,fecha_th,diagnostico,provincia,medico_referente,contacto,inmunosupresion,creado_por)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion, req.user.id);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya existe un paciente con ese DNI' });
    throw e;
  }
  const id = r.rows[0].id;
  await audit(req, 'crear_paciente', 'id=' + id);
  res.json({ ok: true, id });
});
app.get('/api/pacientes/:pid', cargarPaciente, async (req, res) => {
  const pid = req.paciente.id;
  const controles = await all('SELECT c.*, u.nombre cargado_por_nombre FROM controles c LEFT JOIN users u ON u.id=c.cargado_por WHERE patient_id=? ORDER BY fecha DESC, c.id DESC', pid);
  controles.forEach(c => { c.lab = JSON.parse(c.lab); c.eco = JSON.parse(c.eco); });
  const intercurrencias = await all('SELECT i.*, u.nombre cargado_por_nombre FROM intercurrencias i LEFT JOIN users u ON u.id=i.cargado_por WHERE patient_id=? ORDER BY fecha DESC, i.id DESC', pid);
  const turnos = await all(`SELECT t.*, u.nombre solicitado_por_nombre, u.centro solicitado_por_centro, g.nombre gestionado_por_nombre FROM turnos t
    LEFT JOIN users u ON u.id=t.solicitado_por LEFT JOIN users g ON g.id=t.gestionado_por WHERE patient_id=? ORDER BY t.creado DESC`, pid);
  await audit(req, 'ver_paciente', 'id=' + pid);
  res.json({ paciente: req.paciente, controles, intercurrencias, turnos });
});
app.put('/api/pacientes/:pid', cargarPaciente, async (req, res) => {
  const [err, p] = validarPaciente(req.body, req.user, req.esGarrahan);
  if (err) return res.status(400).json({ error: err });
  try {
    await run(`UPDATE patients SET nombre=?,apellido=?,dni=?,fecha_nac=?,fecha_th=?,diagnostico=?,provincia=?,medico_referente=?,contacto=?,inmunosupresion=?,actualizado=${NOW} WHERE id=?`,
      p.nombre, p.apellido, p.dni, p.fecha_nac, p.fecha_th, p.diagnostico, p.provincia, p.medico_referente, p.contacto, p.inmunosupresion, req.paciente.id);
  } catch (e) {
    if (esDuplicado(e)) return res.status(400).json({ error: 'Ya existe un paciente con ese DNI' });
    throw e;
  }
  await audit(req, 'editar_paciente', 'id=' + req.paciente.id);
  res.json({ ok: true });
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
  const [err, c] = leerControl(req.body);
  if (err) return res.status(400).json({ error: err });
  const r = await run('INSERT INTO controles (patient_id,fecha,origen,centro,lab,eco,observaciones,cargado_por) VALUES (?,?,?,?,?,?,?,?) RETURNING id',
    req.paciente.id, c.fecha, origenDe(req), req.user.centro, c.lab, c.eco, c.observaciones, req.user.id);
  await audit(req, 'crear_control', 'paciente=' + req.paciente.id);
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
  res.json({ ok: true });
});
app.delete('/api/pacientes/:pid/controles/:id', cargarPaciente, async (req, res) => {
  const c = await one('SELECT * FROM controles WHERE id=? AND patient_id=?', Number(req.params.id) || 0, req.paciente.id);
  if (!c) return res.status(404).json({ error: 'No encontrado' });
  if (c.cargado_por !== req.user.id && req.user.rol !== 'admin') return res.status(403).json({ error: 'Solo quien cargó el control puede eliminarlo' });
  await run('DELETE FROM controles WHERE id=?', c.id);
  await audit(req, 'eliminar_control', `paciente=${req.paciente.id} fecha=${c.fecha} datos=${c.lab}${c.eco}`);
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

// ---------------------------------------------------------------- Turnos (solicitud simple; Garrahan asigna fecha)
app.post('/api/pacientes/:pid/turnos', cargarPaciente, async (req, res) => {
  await run('INSERT INTO turnos (patient_id,motivo,solicitado_por) VALUES (?,?,?)', req.paciente.id, txt(req.body.motivo, 2000), req.user.id);
  await audit(req, 'solicitar_turno', 'paciente=' + req.paciente.id);
  res.json({ ok: true });
});
app.get('/api/turnos', async (req, res) => {
  const estado = txt(req.query.estado, 20);
  res.json(await all(`
    SELECT t.*, p.nombre, p.apellido, p.dni, p.provincia, u.nombre solicitado_por_nombre, u.centro solicitado_por_centro, g.nombre gestionado_por_nombre
    FROM turnos t JOIN patients p ON p.id=t.patient_id LEFT JOIN users u ON u.id=t.solicitado_por LEFT JOIN users g ON g.id=t.gestionado_por
    WHERE (?='' OR t.estado=?) AND (?::int=1 OR p.provincia=?)
    ORDER BY CASE t.estado WHEN 'Solicitado' THEN 0 WHEN 'Asignado' THEN 1 ELSE 2 END, COALESCE(t.fecha_asignada, t.creado)`,
    estado, estado, req.esGarrahan ? 1 : 0, req.user.centro));
});
app.put('/api/turnos/:id', async (req, res) => {
  const t = await one('SELECT t.*, p.provincia FROM turnos t JOIN patients p ON p.id=t.patient_id WHERE t.id=?', Number(req.params.id) || 0);
  if (!t || (!req.esGarrahan && t.provincia !== req.user.centro)) return res.status(404).json({ error: 'No encontrado' });
  const estado = req.body.estado;
  if (!ESTADOS_TURNO.includes(estado)) return res.status(400).json({ error: 'Estado inválido' });
  // Provinciales solo pueden cancelar; asignar/realizar es del equipo Garrahan
  if (!req.esGarrahan && estado !== 'Cancelado') return res.status(403).json({ error: 'Solo el equipo Garrahan asigna turnos' });
  const fa = req.body.fecha_asignada ? txt(req.body.fecha_asignada, 16) : t.fecha_asignada;
  if (estado === 'Asignado' && !(fa && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(fa))) return res.status(400).json({ error: 'Indique fecha (y hora) del turno' });
  await run(`UPDATE turnos SET estado=?, fecha_asignada=?, respuesta=?, gestionado_por=?, actualizado=${NOW} WHERE id=?`,
    estado, fa || null, txt(req.body.respuesta, 2000) || t.respuesta, req.user.id, t.id);
  await audit(req, 'turno_' + estado.toLowerCase(), 'id=' + t.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Agenda de médicos referentes
app.get('/api/agenda', async (req, res) =>
  res.json((await all('SELECT * FROM agenda ORDER BY nombre')).map(a => ({ ...a, id: String(a.id) }))));
app.post('/api/agenda', async (req, res) => {
  const wa = String(req.body.wa || '').replace(/\D/g, '');
  if (wa.length < 10 || wa.length > 15) return res.status(400).json({ error: 'Teléfono inválido' });
  const prov = JURISDICCIONES.includes(req.body.provincia) ? req.body.provincia : '';
  const r = await run(`INSERT INTO agenda (nombre,telefono,wa,provincia) VALUES (?,?,?,?)
    ON CONFLICT (wa) DO UPDATE SET nombre=EXCLUDED.nombre, telefono=EXCLUDED.telefono, provincia=EXCLUDED.provincia RETURNING id`,
    txt(req.body.nombre, 150) || 'Sin nombre', txt(req.body.telefono, 40), wa, prov);
  await audit(req, 'agenda_guardar', wa);
  res.json({ ok: true, id: String(r.rows[0].id) });
});
app.delete('/api/agenda/:id', async (req, res) => {
  await run('DELETE FROM agenda WHERE id=?', Number(req.params.id) || 0);
  await audit(req, 'agenda_borrar', String(req.params.id));
  res.json({ ok: true });
});
app.post('/api/pacientes/:pid/referente', cargarPaciente, async (req, res) => {
  const wa = String(req.body.wa || '').replace(/\D/g, '');
  if (wa) await run('UPDATE patients SET referente_tel=? WHERE id=?', wa, req.paciente.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- Inicio
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Error interno' }); });
iniciarBase()
  .then(() => app.listen(PORT, () => console.log(`Red Lazos — escuchando en el puerto ${PORT}`)))
  .catch(e => { console.error('No se pudo conectar a la base de datos:', e.message); process.exit(1); });
