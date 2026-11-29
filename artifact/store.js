// ===== Red Lazos dentro de Claude: los datos se guardan en la base del artefacto (persisten entre visitas) =====
const STORE = (() => {
  const CAT = {
    JURISDICCIONES: ['Buenos Aires', 'CABA', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán', 'Paraguay'],
    GARRAHAN: 'Hospital Garrahan', ROLES: ['admin', 'garrahan', 'provincial'],
    DROGAS_IS: ['Tacrolimus', 'Ciclosporina', 'Micofenolato', 'Everolimus', 'Sirolimus', 'Meprednisona / Prednisona', 'Otro'],
    TIPOS_INTERCURRENCIA: ['Infección', 'Rechazo (sospecha/confirmado)', 'Complicación biliar', 'Complicación vascular', 'Alteración de laboratorio', 'Toxicidad por IS', 'Internación', 'Otro'],
    ESTADOS_TURNO: ['Solicitado', 'Asignado', 'Realizado', 'Cancelado']
  };
  const LAB_CAMPOS = ['peso', 'talla', 'bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas', 'urea', 'creatinina', 'na', 'k', 'cl', 'ca', 'mg', 'p', 'ph', 'hco3', 'tacrolimus', 'ciclosporina', 'everolimus', 'sirolimus'];
  const ECO_CAMPOS = ['arteria_hepatica', 'vena_porta', 'vsh', 'via_biliar', 'liquido_libre', 'bazo'];

  let db = null, user = null, me = null, listo = null;
  const err = (status, error) => { const e = new Error(error); e.status = status; throw e; };
  const ahora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const hoyISO = () => new Date().toISOString().slice(0, 10);
  const txt = (v, max = 2000) => (v == null ? '' : String(v).trim().slice(0, max));
  const fechaOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(Date.parse(v));
  const num = v => (v === '' || v == null ? null : (isFinite(Number(String(v).replace(',', '.'))) ? Number(String(v).replace(',', '.')) : null));

  function iniciar() {
    if (!listo) listo = (async () => {
      db = await claude.use('db');
      user = await claude.use('user');
      if (!db) err(503, 'No se pudo abrir la base de datos. Abrí esta página con tu sesión de Claude iniciada.');
      let perfil = null;
      try { perfil = user ? await user.me() : null; } catch (e) { /* sin perfil */ }
      me = { id: perfil && perfil.id || 'yo', nombre: (perfil && perfil.name) || 'Equipo TH', email: '', rol: 'garrahan', centro: CAT.GARRAHAN,
        activo: 1, debe_cambiar: 0, esGarrahan: true, elegirOrigen: true, editaTodo: true };
    })();
    return listo;
  }

  // Acceso a la base, con un reintento ante cortes momentáneos
  async function intento(fn) {
    try { return await fn(); }
    catch (e) {
      if (e && e.code === 'unavailable') { await new Promise(r => setTimeout(r, 800 + Math.random() * 600)); try { return await fn(); } catch (e2) { e = e2; } }
      if (e && e.code === 'quota_exceeded') err(507, 'Se llenó el espacio disponible para datos. Avisale a quien administra la app.');
      if (e && e.status) throw e;
      err(500, 'No se pudo guardar o leer. Revisá la conexión e intentá de nuevo.');
    }
  }
  const lista = async nombre => (await intento(() => db.collection(nombre).get())).docs.map(d => Object.assign({}, d.data(), { id: d.id }));
  const deUno = async (nombre, campo, valor) => (await intento(() => db.collection(nombre).where(campo, '==', valor).get())).docs.map(d => Object.assign({}, d.data(), { id: d.id }));
  const leer = async (nombre, id) => { const s = await intento(() => db.collection(nombre).doc(String(id)).get()); return s.exists ? Object.assign({}, s.data(), { id: s.id }) : null; };
  const guardar = (nombre, id, datos) => { const c = Object.assign({}, datos); delete c.id; return intento(() => db.collection(nombre).doc(String(id)).set(c)); };
  const nuevo = async (nombre, datos) => { const ref = db.collection(nombre).doc(); await intento(() => ref.set(datos)); return ref.id; };
  const borrar = (nombre, id) => intento(() => db.collection(nombre).doc(String(id)).delete());

  async function nombres(ids) {
    const unicos = [...new Set(ids.filter(Boolean))];
    if (!user || !unicos.length || !user.profiles) return {};
    try { const ps = await user.profiles(unicos); const r = {}; unicos.forEach(i => r[i] = (ps[i] && ps[i].name) || ''); return r; } catch (e) { return {}; }
  }

  function validarPaciente(b) {
    const p = {
      nombre: txt(b.nombre, 100), apellido: txt(b.apellido, 100), dni: txt(b.dni, 20).replace(/[.\s]/g, ''),
      fecha_nac: txt(b.fecha_nac, 10), fecha_th: txt(b.fecha_th, 10), diagnostico: txt(b.diagnostico, 300),
      provincia: txt(b.provincia, 50), medico_referente: txt(b.medico_referente, 200), contacto: txt(b.contacto, 300),
      inmunosupresion: (Array.isArray(b.inmunosupresion) ? b.inmunosupresion : []).filter(x => x && CAT.DROGAS_IS.includes(x.droga)).slice(0, 10)
        .map(x => { const o = { droga: x.droga, dosis: txt(x.dosis, 200) }; if (x.droga === 'Otro') o.detalle = txt(x.detalle, 100); return o; })
    };
    if (!p.nombre || !p.apellido) err(400, 'Nombre y apellido son obligatorios');
    if (!/^[0-9A-Za-z-]{5,20}$/.test(p.dni)) err(400, 'DNI / documento inválido');
    if (!fechaOk(p.fecha_nac)) err(400, 'Fecha de nacimiento inválida');
    if (!fechaOk(p.fecha_th)) err(400, 'Fecha de trasplante inválida');
    if (p.fecha_th < p.fecha_nac) err(400, 'La fecha de trasplante es anterior al nacimiento');
    if (!CAT.JURISDICCIONES.includes(p.provincia)) err(400, 'Elegí la provincia / país de seguimiento');
    return p;
  }
  function leerControl(b) {
    if (!fechaOk(b.fecha)) err(400, 'Fecha de control inválida');
    const lab = {}; LAB_CAMPOS.forEach(k => { const v = num((b.lab || {})[k]); if (v !== null) lab[k] = v; });
    const eco = {}; ECO_CAMPOS.forEach(k => { const v = (b.eco || {})[k]; if (v === 'Normal' || v === 'Anormal') eco[k] = v; });
    const cm = num((b.eco || {}).bazo_cm); if (cm !== null) eco.bazo_cm = cm;
    const eo = txt((b.eco || {}).observaciones, 1000); if (eo) eco.observaciones = eo;
    const obs = txt(b.observaciones, 3000);
    if (!Object.keys(lab).length && !Object.keys(eco).length && !obs) err(400, 'El control está vacío: cargá al menos un valor');
    const origen = b.origen === 'Provincia' ? 'Provincia' : 'Garrahan';
    const centro = origen === 'Garrahan' ? CAT.GARRAHAN : txt(b.centro, 50);
    if (origen === 'Provincia' && !CAT.JURISDICCIONES.includes(centro)) err(400, 'Elegí la provincia / país del control');
    return { fecha: b.fecha, origen, centro, lab, eco, observaciones: obs };
  }
  async function dniLibre(dni, salvoId) {
    const mismos = await deUno('pacientes', 'dni', dni);
    if (mismos.some(p => p.id !== salvoId)) err(400, 'Ya existe un paciente con ese DNI');
  }
  async function getP(pid) { const p = await leer('pacientes', pid); if (!p) err(404, 'Paciente no encontrado'); return p; }
  const porFecha = (a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.creado || '').localeCompare(a.creado || '');

  async function handle(method, url, b) {
    const [path, qs] = url.split('?'); const q = new URLSearchParams(qs || ''); let m;
    if (path === '/catalogos') return CAT;
    await iniciar();
    if (path === '/me') return me;
    if (['/login', '/logout', '/password'].includes(path) || path.startsWith('/usuarios') || path === '/auditoria')
      err(400, 'En esta versión se entra con la cuenta de Claude; no hay usuarios ni contraseñas propias.');

    if (path === '/pacientes' && method === 'GET') {
      const t = (q.get('q') || '').toLowerCase();
      const [ps, cs, is, ts] = await Promise.all([lista('pacientes'), lista('controles'), lista('intercurrencias'), lista('turnos')]);
      return ps.filter(p => (p.apellido + ' ' + p.nombre + ' ' + p.dni).toLowerCase().includes(t))
        .sort((a, b) => (a.apellido + ' ' + a.nombre).localeCompare(b.apellido + ' ' + b.nombre, 'es'))
        .map(p => Object.assign({}, p, {
          ultimo_control: cs.filter(c => c.patient_id === p.id).map(c => c.fecha).sort().pop() || null,
          intercurrencias_abiertas: is.filter(i => i.patient_id === p.id && i.estado === 'Abierta').length,
          turnos_pendientes: ts.filter(x => x.patient_id === p.id && ['Solicitado', 'Asignado'].includes(x.estado)).length
        }));
    }
    if (path === '/pacientes' && method === 'POST') {
      const p = validarPaciente(b); await dniLibre(p.dni);
      const id = await nuevo('pacientes', Object.assign(p, { creado_por: me.id, creado: ahora() }));
      return { ok: true, id };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)$/))) {
      const p = await getP(m[1]);
      if (method === 'PUT') {
        const n = validarPaciente(b); await dniLibre(n.dni, p.id);
        await guardar('pacientes', p.id, Object.assign({}, p, n, { actualizado: ahora() }));
        return { ok: true };
      }
      const [controles, intercurrencias, turnos] = await Promise.all([deUno('controles', 'patient_id', p.id), deUno('intercurrencias', 'patient_id', p.id), deUno('turnos', 'patient_id', p.id)]);
      const ns = await nombres([...controles.map(c => c.cargado_por), ...intercurrencias.map(i => i.cargado_por), ...turnos.map(t => t.solicitado_por), ...turnos.map(t => t.gestionado_por)]);
      const nom = id => ns[id] || '';
      return {
        paciente: p,
        controles: controles.sort(porFecha).map(c => Object.assign({ lab: {}, eco: {} }, c, { cargado_por_nombre: nom(c.cargado_por) })),
        intercurrencias: intercurrencias.sort(porFecha).map(i => Object.assign({}, i, { cargado_por_nombre: nom(i.cargado_por) })),
        turnos: turnos.sort((a, b) => b.creado.localeCompare(a.creado)).map(t => Object.assign({}, t, {
          nombre: p.nombre, apellido: p.apellido, dni: p.dni, provincia: p.provincia,
          solicitado_por_nombre: nom(t.solicitado_por), solicitado_por_centro: '', gestionado_por_nombre: nom(t.gestionado_por) }))
      };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/controles$/))) {
      const p = await getP(m[1]); const c = leerControl(b);
      await nuevo('controles', Object.assign(c, { patient_id: p.id, cargado_por: me.id, creado: ahora() }));
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/controles\/([\w-]+)$/))) {
      const p = await getP(m[1]); const c = await leer('controles', m[2]);
      if (!c || c.patient_id !== p.id) err(404, 'Control no encontrado');
      if (method === 'DELETE') { await borrar('controles', c.id); return { ok: true }; }
      const n = leerControl(b);
      await guardar('controles', c.id, Object.assign(n, { patient_id: p.id, cargado_por: c.cargado_por, creado: c.creado, actualizado: ahora() }));
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/intercurrencias$/))) {
      const p = await getP(m[1]);
      if (!fechaOk(b.fecha)) err(400, 'Fecha inválida');
      if (!CAT.TIPOS_INTERCURRENCIA.includes(b.tipo)) err(400, 'Tipo inválido');
      if (!txt(b.descripcion)) err(400, 'Describí la intercurrencia');
      await nuevo('intercurrencias', { patient_id: p.id, fecha: b.fecha, tipo: b.tipo, descripcion: txt(b.descripcion, 3000), conducta: txt(b.conducta, 3000),
        estado: 'Abierta', origen: 'Garrahan', centro: CAT.GARRAHAN, cargado_por: me.id, resuelta_fecha: null, creado: ahora() });
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/intercurrencias\/([\w-]+)$/))) {
      const p = await getP(m[1]); const i = await leer('intercurrencias', m[2]);
      if (!i || i.patient_id !== p.id) err(404, 'Intercurrencia no encontrada');
      const agregado = txt(b.conducta_agregada, 3000);
      if (agregado) i.conducta = (i.conducta ? i.conducta + '\n' : '') + `[${hoyISO()} · ${me.nombre}] ${agregado}`;
      i.estado = b.estado === 'Resuelta' ? 'Resuelta' : 'Abierta';
      i.resuelta_fecha = i.estado === 'Resuelta' ? (i.resuelta_fecha || hoyISO()) : null;
      await guardar('intercurrencias', i.id, i);
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/turnos$/))) {
      const p = await getP(m[1]);
      await nuevo('turnos', { patient_id: p.id, motivo: txt(b.motivo, 2000), estado: 'Solicitado', fecha_asignada: null, respuesta: null,
        solicitado_por: me.id, gestionado_por: null, creado: ahora() });
      return { ok: true };
    }
    if (path === '/agenda' && method === 'GET')
      return (await lista('agenda')).sort((x, y) => (x.nombre || '').localeCompare(y.nombre || '', 'es'));
    if (path === '/agenda' && method === 'POST') {
      const wa = String(b.wa || '').replace(/\D/g, '');
      if (wa.length < 10) err(400, 'Teléfono inválido');
      const datos = { nombre: txt(b.nombre, 150) || 'Sin nombre', telefono: txt(b.telefono, 40), wa, provincia: CAT.JURISDICCIONES.includes(b.provincia) ? b.provincia : '' };
      const ya = await deUno('agenda', 'wa', wa);
      if (ya.length) { await guardar('agenda', ya[0].id, Object.assign({}, ya[0], datos, { actualizado: ahora() })); return { ok: true, id: ya[0].id }; }
      return { ok: true, id: await nuevo('agenda', Object.assign(datos, { creado: ahora() })) };
    }
    if ((m = path.match(/^\/agenda\/([\w-]+)$/)) && method === 'DELETE') { await borrar('agenda', m[1]); return { ok: true }; }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/referente$/))) {
      const p = await getP(m[1]); const wa = String(b.wa || '').replace(/\D/g, '');
      if (wa) await guardar('pacientes', p.id, Object.assign({}, p, { referente_tel: wa }));
      return { ok: true };
    }
    if (path === '/turnos') {
      const est = q.get('estado') || '';
      const [ts, ps] = await Promise.all([lista('turnos'), lista('pacientes')]);
      const pm = Object.fromEntries(ps.map(p => [p.id, p]));
      const ns = await nombres([...ts.map(t => t.solicitado_por), ...ts.map(t => t.gestionado_por)]);
      const ord = { Solicitado: 0, Asignado: 1 };
      return ts.filter(t => pm[t.patient_id] && (!est || t.estado === est)).map(t => {
        const p = pm[t.patient_id];
        return Object.assign({}, t, { nombre: p.nombre, apellido: p.apellido, dni: p.dni, provincia: p.provincia,
          solicitado_por_nombre: ns[t.solicitado_por] || '', solicitado_por_centro: '', gestionado_por_nombre: ns[t.gestionado_por] || '' });
      }).sort((a, b) => ((ord[a.estado] ?? 2) - (ord[b.estado] ?? 2)) || String(a.fecha_asignada || a.creado).localeCompare(String(b.fecha_asignada || b.creado)));
    }
    if ((m = path.match(/^\/turnos\/([\w-]+)$/))) {
      const t = await leer('turnos', m[1]); if (!t) err(404, 'Turno no encontrado');
      if (!CAT.ESTADOS_TURNO.includes(b.estado)) err(400, 'Estado inválido');
      const fa = b.fecha_asignada ? txt(b.fecha_asignada, 16) : t.fecha_asignada;
      if (b.estado === 'Asignado' && !(fa && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(fa))) err(400, 'Indicá fecha y hora del turno');
      await guardar('turnos', t.id, Object.assign(t, { estado: b.estado, fecha_asignada: fa || null, respuesta: txt(b.respuesta, 2000) || t.respuesta || null, gestionado_por: me.id, actualizado: ahora() }));
      return { ok: true };
    }
    err(404, 'No encontrado');
  }
  return { handle };
})();

// Ruteo interno sin cambiar la dirección del artefacto
const R = {
  _h: '#/pacientes',
  get hash() { return this._h; },
  set hash(v) { this._h = v; setTimeout(router, 0); },
  replace(v) { this._h = v; }
};
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/"]');
  if (a) { e.preventDefault(); R.hash = a.getAttribute('href'); }
});
// El visor no permite alert/confirm: se reemplazan por avisos propios
window.alert = m => toast(m);
