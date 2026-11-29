// ===== DEMO: servidor simulado en el navegador con pacientes ficticios. Los datos se reinician al recargar. =====
const DEMO = (() => {
  const CAT = {
    JURISDICCIONES: ['Buenos Aires', 'CABA', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán', 'Paraguay'],
    GARRAHAN: 'Hospital Garrahan', ROLES: ['admin', 'garrahan', 'provincial'],
    DROGAS_IS: ['Tacrolimus', 'Ciclosporina', 'Micofenolato', 'Everolimus', 'Sirolimus', 'Meprednisona / Prednisona', 'Otro'],
    TIPOS_INTERCURRENCIA: ['Infección', 'Rechazo (sospecha/confirmado)', 'Complicación biliar', 'Complicación vascular', 'Alteración de laboratorio', 'Toxicidad por IS', 'Internación', 'Otro'],
    PRIORIDADES: ['Programado', 'Preferente', 'Urgente'], ESTADOS_TURNO: ['Solicitado', 'Asignado', 'Realizado', 'Cancelado']
  };
  const users = [
    { id: 1, nombre: 'Dra. Coordinadora (demo)', email: 'garrahan@demo', pass: 'demo', rol: 'admin', centro: 'Hospital Garrahan', activo: 1, debe_cambiar: 0, creado: '2026-01-10 12:00:00' },
    { id: 2, nombre: 'Dr. Hepatólogo TH (demo)', email: 'th@demo', pass: 'demo', rol: 'garrahan', centro: 'Hospital Garrahan', activo: 1, debe_cambiar: 0, creado: '2026-01-10 12:00:00' },
    { id: 3, nombre: 'Dra. Pediatra Salta (demo)', email: 'salta@demo', pass: 'demo', rol: 'provincial', centro: 'Salta', activo: 1, debe_cambiar: 0, creado: '2026-02-01 12:00:00' },
    { id: 4, nombre: 'Dr. Pediatra Paraguay (demo)', email: 'paraguay@demo', pass: 'demo', rol: 'provincial', centro: 'Paraguay', activo: 1, debe_cambiar: 0, creado: '2026-02-01 12:00:00' },
    { id: 5, nombre: 'Dra. Pediatra Misiones (demo)', email: 'misiones@demo', pass: 'demo', rol: 'provincial', centro: 'Misiones', activo: 1, debe_cambiar: 0, creado: '2026-02-01 12:00:00' }
  ];
  const IS = (...a) => a.map(([droga, dosis]) => ({ droga, dosis }));
  const patients = [
    { id: 1, nombre: 'Martina', apellido: 'Ficticia', dni: '55000111', fecha_nac: '2019-03-10', fecha_th: '2020-06-01', diagnostico: 'Atresia de vías biliares', provincia: 'Salta', medico_referente: 'Dra. Pediatra Salta (demo)', contacto: 'Madre: 387 000-0000', inmunosupresion: IS(['Tacrolimus', '1 mg c/12 h'], ['Micofenolato', '250 mg c/12 h']) },
    { id: 2, nombre: 'Tomás', apellido: 'Ejemplar', dni: '52000222', fecha_nac: '2014-08-22', fecha_th: '2016-02-14', diagnostico: 'Hepatitis fulminante', provincia: 'Misiones', medico_referente: 'Dra. Pediatra Misiones (demo)', contacto: 'Padre: 376 000-0000', inmunosupresion: IS(['Tacrolimus', '2 mg c/12 h']) },
    { id: 3, nombre: 'Sofía', apellido: 'Modelo', dni: '6000333', fecha_nac: '2021-11-05', fecha_th: '2023-01-20', diagnostico: 'Atresia de vías biliares', provincia: 'Paraguay', medico_referente: 'Dr. Pediatra Paraguay (demo)', contacto: 'Madre: +595 000 000', inmunosupresion: IS(['Tacrolimus', '0,5 mg c/12 h'], ['Meprednisona / Prednisona', '2,5 mg/día']) },
    { id: 4, nombre: 'Benjamín', apellido: 'Prueba', dni: '54000444', fecha_nac: '2017-05-30', fecha_th: '2018-04-11', diagnostico: 'Síndrome de Alagille', provincia: 'Salta', medico_referente: 'Dra. Pediatra Salta (demo)', contacto: '', inmunosupresion: IS(['Ciclosporina', '50 mg c/12 h']) },
    { id: 5, nombre: 'Valentina', apellido: 'Simulada', dni: '51000555', fecha_nac: '2012-12-01', fecha_th: '2013-09-09', diagnostico: 'Hepatoblastoma', provincia: 'Córdoba', medico_referente: '', contacto: '', inmunosupresion: IS(['Everolimus', '1 mg c/12 h'], ['Tacrolimus', '0,5 mg c/12 h']) },
    { id: 6, nombre: 'Lautaro', apellido: 'Inventado', dni: '57000666', fecha_nac: '2022-07-14', fecha_th: '2026-08-03', diagnostico: 'Atresia de vías biliares', provincia: 'Misiones', medico_referente: 'Dra. Pediatra Misiones (demo)', contacto: 'Madre: 376 000-1111', inmunosupresion: IS(['Tacrolimus', '1 mg c/12 h'], ['Micofenolato', '200 mg c/12 h'], ['Meprednisona / Prednisona', '5 mg/día']) }
  ];
  const N = { n: 'Normal', a: 'Anormal' };
  const eco = (ah, vp, vsh, vb, ll, bz, cm, obs) => Object.assign({ arteria_hepatica: N[ah], vena_porta: N[vp], vsh: N[vsh], via_biliar: N[vb], liquido_libre: N[ll], bazo: N[bz] }, cm ? { bazo_cm: cm } : {}, obs ? { observaciones: obs } : {});
  const L = (bt, bd, got, gpt, fal, ggt, alb, hb, plaq, cr, tac, extra) => Object.assign({ bt, bd, got, gpt, fal, ggt, albumina: alb, hb, plaquetas: plaq, creatinina: cr, na: 139, k: 4.3 }, tac != null ? { tacrolimus: tac } : {}, extra || {});
  let cid = 0;
  const C = (pid, fecha, origen, centro, uid, lab, ec, obs) => ({ id: ++cid, patient_id: pid, fecha, origen, centro, cargado_por: uid, lab, eco: ec || {}, observaciones: obs || '', creado: fecha + ' 13:00:00' });
  const controles = [
    C(1, '2026-05-12', 'Garrahan', 'Hospital Garrahan', 2, L(0.5, 0.1, 38, 40, 280, 35, 4.2, 12.1, 230000, 0.38, 7.2), eco('n', 'n', 'n', 'n', 'n', 'n', 7.8), 'Control anual. Buen crecimiento.'),
    C(1, '2026-08-20', 'Provincia', 'Salta', 3, L(0.6, 0.2, 41, 52, 300, 64, 4.1, 11.9, 215000, 0.4, 6.5)),
    C(1, '2026-10-30', 'Provincia', 'Salta', 3, L(0.6, 0.2, 45, 62, 310, 88, 4.1, 11.8, 210000, 0.4, 6.8), eco('n', 'n', 'n', 'a', 'n', 'n', 8.5, 'Leve dilatación de vía biliar intrahepática.'), 'GGT en ascenso. Se solicita turno.'),
    C(2, '2026-03-02', 'Garrahan', 'Hospital Garrahan', 2, L(0.4, 0.1, 25, 22, 190, 18, 4.4, 13.5, 260000, 0.62, 5.1), eco('n', 'n', 'n', 'n', 'n', 'n', 9.5)),
    C(2, '2026-09-15', 'Provincia', 'Misiones', 5, L(0.5, 0.1, 27, 25, 200, 20, 4.3, 13.2, 250000, 0.71, 4.4, { urea: 32 }), null, 'Asintomático.'),
    C(3, '2026-06-10', 'Provincia', 'Paraguay', 4, L(0.7, 0.2, 55, 70, 410, 45, 3.9, 10.8, 180000, 0.3, 9.8)),
    C(3, '2026-11-18', 'Provincia', 'Paraguay', 4, L(1.9, 1.2, 160, 210, 520, 140, 3.7, 10.5, 165000, 0.32, 4.1), eco('n', 'n', 'n', 'n', 'n', 'a', 11, 'Esplenomegalia leve.'), 'Hipertransaminasemia con nivel de tacrolimus bajo. Consulta con equipo TH.'),
    C(4, '2025-10-01', 'Garrahan', 'Hospital Garrahan', 2, L(0.8, 0.3, 60, 58, 520, 110, 4.0, 12.4, 200000, 0.45, null, { ciclosporina: 95 })),
    C(5, '2026-07-07', 'Garrahan', 'Hospital Garrahan', 1, L(0.4, 0.1, 22, 19, 150, 15, 4.5, 13.9, 240000, 0.7, 3.2, { everolimus: 4.1 }), eco('n', 'n', 'n', 'n', 'n', 'n', 10)),
    C(6, '2026-10-02', 'Garrahan', 'Hospital Garrahan', 2, L(0.9, 0.4, 48, 55, 350, 75, 3.8, 10.2, 190000, 0.28, 8.5), eco('n', 'n', 'n', 'n', 'n', 'n', 7)),
    C(6, '2026-11-20', 'Provincia', 'Misiones', 5, L(0.7, 0.3, 40, 44, 320, 60, 3.9, 10.6, 205000, 0.29, 8.9), eco('n', 'n', 'n', 'n', 'n', 'n', 7.1))
  ];
  const intercurrencias = [
    { id: 1, patient_id: 3, fecha: '2026-11-18', tipo: 'Alteración de laboratorio', descripcion: 'GOT 160 / GPT 210, BT 1,9. Tacrolimus 4,1 ng/mL. Afebril.', conducta: 'Se aumenta tacrolimus a 0,75 mg c/12 h. Control en 72 h.', estado: 'Abierta', origen: 'Provincia', centro: 'Paraguay', cargado_por: 4, resuelta_fecha: null },
    { id: 2, patient_id: 2, fecha: '2026-04-03', tipo: 'Infección', descripcion: 'Neumonía de la comunidad. Internación 4 días.', conducta: 'Amoxicilina-clavulánico. Se mantuvo IS.', estado: 'Resuelta', origen: 'Provincia', centro: 'Misiones', cargado_por: 5, resuelta_fecha: '2026-04-10' }
  ];
  const turnos = [
    { id: 1, patient_id: 1, motivo: 'GGT en ascenso y dilatación de vía biliar intrahepática.', prioridad: 'Programado', fecha_preferida: null, estado: 'Solicitado', fecha_asignada: null, respuesta: null, solicitado_por: 3, gestionado_por: null, creado: '2026-10-30 15:20:00' },
    { id: 2, patient_id: 3, motivo: 'Hipertransaminasemia, sospecha de rechazo. Evaluar biopsia.', prioridad: 'Programado', fecha_preferida: null, estado: 'Solicitado', fecha_asignada: null, respuesta: null, solicitado_por: 4, gestionado_por: null, creado: '2026-11-18 18:05:00' },
    { id: 3, patient_id: 2, motivo: 'Control anual post-TH.', prioridad: 'Programado', fecha_preferida: '2027-03-01', estado: 'Asignado', fecha_asignada: '2027-03-04T09:00', respuesta: 'Consultorio TH. Traer laboratorio y ecografía Doppler.', solicitado_por: 5, gestionado_por: 2, creado: '2026-09-15 11:00:00' }
  ];
  const auditoria = [];
  const agenda = [];
  let me = null;
  const ahora = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  const hoyISO = () => new Date().toISOString().slice(0, 10);
  const err = (status, error) => { const e = new Error(error); e.status = status; throw e; };
  const uName = id => (users.find(u => u.id === id) || {}).nombre;
  const uCentro = id => (users.find(u => u.id === id) || {}).centro;
  const esG = () => me.rol !== 'provincial';
  const log = (accion, detalle) => auditoria.unshift({ fecha: ahora(), accion, detalle: detalle || null, nombre: me && me.nombre, email: me && me.email });
  const visible = p => p && (esG() || p.provincia === me.centro);
  const getP = pid => { const p = patients.find(x => x.id === Number(pid)); if (!visible(p)) err(404, 'Paciente no encontrado'); return p; };
  const clone = o => JSON.parse(JSON.stringify(o));
  const fechaOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  const num = v => (v === '' || v == null ? null : (isFinite(Number(String(v).replace(',', '.'))) ? Number(String(v).replace(',', '.')) : null));
  const LAB_CAMPOS = ['peso', 'talla', 'bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas', 'urea', 'creatinina', 'na', 'k', 'cl', 'ca', 'mg', 'p', 'ph', 'hco3', 'tacrolimus', 'ciclosporina', 'everolimus', 'sirolimus'];
  const ECO_CAMPOS = ['arteria_hepatica', 'vena_porta', 'vsh', 'via_biliar', 'liquido_libre', 'bazo'];
  let nextId = 100;

  function validarPaciente(b) {
    const p = { nombre: (b.nombre || '').trim(), apellido: (b.apellido || '').trim(), dni: (b.dni || '').replace(/[.\s]/g, ''), fecha_nac: b.fecha_nac, fecha_th: b.fecha_th,
      diagnostico: b.diagnostico || '', provincia: esG() ? b.provincia : me.centro, medico_referente: b.medico_referente || '', contacto: b.contacto || '',
      inmunosupresion: (b.inmunosupresion || []).map(x => ({ droga: x.droga, dosis: x.dosis || '', detalle: x.droga === 'Otro' ? x.detalle : undefined })) };
    if (!p.nombre || !p.apellido) err(400, 'Nombre y apellido son obligatorios');
    if (!/^[0-9A-Za-z-]{5,20}$/.test(p.dni)) err(400, 'DNI / documento inválido');
    if (!fechaOk(p.fecha_nac)) err(400, 'Fecha de nacimiento inválida');
    if (!fechaOk(p.fecha_th)) err(400, 'Fecha de trasplante inválida');
    if (p.fecha_th < p.fecha_nac) err(400, 'La fecha de trasplante es anterior al nacimiento');
    if (!CAT.JURISDICCIONES.includes(p.provincia)) err(400, 'Provincia / país de seguimiento inválido');
    return p;
  }
  const turnoFull = t => { const p = patients.find(x => x.id === t.patient_id); return Object.assign(clone(t), { nombre: p.nombre, apellido: p.apellido, dni: p.dni, provincia: p.provincia,
    solicitado_por_nombre: uName(t.solicitado_por), solicitado_por_centro: uCentro(t.solicitado_por), gestionado_por_nombre: uName(t.gestionado_por) }); };

  function handle(method, url, b) {
    const [path, qs] = url.split('?'); const q = new URLSearchParams(qs || ''); let m;
    if (path === '/catalogos') return CAT;
    if (path === '/login') { const u = users.find(x => x.email.toLowerCase() === String(b.email).toLowerCase() && x.pass === b.password && x.activo); if (!u) err(401, 'Email o contraseña incorrectos'); me = u; log('login'); return { ok: true }; }
    if (!me) err(401, 'No autenticado');
    if (path === '/me') return Object.assign({}, me, { pass: undefined, esGarrahan: esG() });
    if (path === '/logout') { log('logout'); me = null; return { ok: true }; }
    if (path === '/password') err(400, 'En la demostración no se cambian contraseñas');
    if (path === '/usuarios' && method === 'GET') { if (me.rol !== 'admin') err(403, 'Solo administradores'); return users.map(u => Object.assign({}, u, { pass: undefined })); }
    if (path === '/usuarios' && method === 'POST') {
      if (me.rol !== 'admin') err(403, 'Solo administradores');
      if (!b.nombre || !/^[^@\s]+@[^@\s]+$/.test(b.email || '')) err(400, 'Nombre o email inválido');
      if (users.some(u => u.email === b.email)) err(400, 'Ya existe un usuario con ese email');
      const centro = b.rol === 'provincial' ? b.centro : 'Hospital Garrahan';
      if (b.rol === 'provincial' && !CAT.JURISDICCIONES.includes(centro)) err(400, 'Seleccione la provincia / país');
      users.push({ id: ++nextId, nombre: b.nombre, email: b.email, pass: 'demo', rol: b.rol, centro, activo: 1, debe_cambiar: 0, creado: ahora() }); log('crear_usuario', b.email);
      return { ok: true, password_temporal: 'demo' };
    }
    if ((m = path.match(/^\/usuarios\/(\d+)\/reset$/))) return { ok: true, password_temporal: 'demo' };
    if ((m = path.match(/^\/usuarios\/(\d+)\/activo$/))) { const u = users.find(x => x.id == m[1]); if (u.id === me.id) err(400, 'No puede desactivarse a sí mismo'); u.activo = b.activo ? 1 : 0; return { ok: true }; }
    if (path === '/auditoria') return auditoria.slice(0, 500);
    if (path === '/pacientes' && method === 'GET') {
      const t = (q.get('q') || '').toLowerCase(), prov = esG() ? q.get('provincia') || '' : me.centro;
      return patients.filter(p => visible(p) && (!prov || p.provincia === prov) && (p.apellido + ' ' + p.nombre + ' ' + p.dni).toLowerCase().includes(t))
        .sort((a, b) => (a.apellido + a.nombre).localeCompare(b.apellido + b.nombre))
        .map(p => Object.assign(clone(p), {
          ultimo_control: controles.filter(c => c.patient_id === p.id).map(c => c.fecha).sort().pop() || null,
          intercurrencias_abiertas: intercurrencias.filter(i => i.patient_id === p.id && i.estado === 'Abierta').length,
          turnos_pendientes: turnos.filter(x => x.patient_id === p.id && ['Solicitado', 'Asignado'].includes(x.estado)).length }));
    }
    if (path === '/pacientes' && method === 'POST') {
      const p = validarPaciente(b); if (patients.some(x => x.dni === p.dni)) err(400, 'Ya existe un paciente con ese DNI');
      p.id = ++nextId; patients.push(p); log('crear_paciente', 'id=' + p.id); return { ok: true, id: p.id };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)$/))) {
      const p = getP(m[1]);
      if (method === 'PUT') { const n = validarPaciente(b); if (patients.some(x => x.dni === n.dni && x.id !== p.id)) err(400, 'Ya existe un paciente con ese DNI'); Object.assign(p, n); log('editar_paciente', 'id=' + p.id); return { ok: true }; }
      log('ver_paciente', 'id=' + p.id);
      const byFecha = (a, b) => (b.fecha + String(b.id).padStart(6, '0')).localeCompare(a.fecha + String(a.id).padStart(6, '0'));
      return {
        paciente: clone(p),
        controles: controles.filter(c => c.patient_id === p.id).sort(byFecha).map(c => Object.assign(clone(c), { cargado_por_nombre: uName(c.cargado_por) })),
        intercurrencias: intercurrencias.filter(i => i.patient_id === p.id).sort(byFecha).map(i => Object.assign(clone(i), { cargado_por_nombre: uName(i.cargado_por) })),
        turnos: turnos.filter(t => t.patient_id === p.id).sort((a, b) => b.creado.localeCompare(a.creado)).map(turnoFull)
      };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)\/controles$/))) {
      const p = getP(m[1]); if (!fechaOk(b.fecha)) err(400, 'Fecha de control inválida');
      const lab = {}; LAB_CAMPOS.forEach(k => { const v = num((b.lab || {})[k]); if (v !== null) lab[k] = v; });
      const ec = {}; ECO_CAMPOS.forEach(k => { const v = (b.eco || {})[k]; if (v === 'Normal' || v === 'Anormal') ec[k] = v; });
      const cm = num((b.eco || {}).bazo_cm); if (cm !== null) ec.bazo_cm = cm;
      if ((b.eco || {}).observaciones) ec.observaciones = b.eco.observaciones;
      if (!Object.keys(lab).length && !Object.keys(ec).length && !b.observaciones) err(400, 'El control está vacío: cargue al menos un valor');
      controles.push(C(p.id, b.fecha, esG() ? 'Garrahan' : 'Provincia', me.centro, me.id, lab, ec, b.observaciones)); log('crear_control', 'paciente=' + p.id); return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)\/controles\/(\d+)$/))) {
      const p = getP(m[1]); const i = controles.findIndex(c => c.id == m[2] && c.patient_id === p.id); if (i < 0) err(404, 'No encontrado');
      if (controles[i].cargado_por !== me.id && me.rol !== 'admin') err(403, 'Solo quien cargó el control puede eliminarlo');
      controles.splice(i, 1); log('eliminar_control', 'paciente=' + p.id); return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)\/intercurrencias$/))) {
      const p = getP(m[1]); if (!fechaOk(b.fecha)) err(400, 'Fecha inválida'); if (!b.descripcion) err(400, 'Describa la intercurrencia');
      intercurrencias.push({ id: ++nextId, patient_id: p.id, fecha: b.fecha, tipo: b.tipo, descripcion: b.descripcion, conducta: b.conducta || '', estado: 'Abierta', origen: esG() ? 'Garrahan' : 'Provincia', centro: me.centro, cargado_por: me.id, resuelta_fecha: null });
      log('crear_intercurrencia', 'paciente=' + p.id); return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)\/intercurrencias\/(\d+)$/))) {
      const p = getP(m[1]); const i = intercurrencias.find(x => x.id == m[2] && x.patient_id === p.id); if (!i) err(404, 'No encontrada');
      if (b.conducta_agregada) i.conducta = (i.conducta ? i.conducta + '\n' : '') + `[${hoyISO()} · ${me.nombre} (${me.centro})] ${b.conducta_agregada}`;
      i.estado = b.estado === 'Resuelta' ? 'Resuelta' : 'Abierta'; i.resuelta_fecha = i.estado === 'Resuelta' ? (i.resuelta_fecha || hoyISO()) : null;
      log('actualizar_intercurrencia', 'id=' + i.id); return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/(\d+)\/turnos$/))) {
      const p = getP(m[1]);
      turnos.push({ id: ++nextId, patient_id: p.id, motivo: b.motivo, prioridad: 'Programado', fecha_preferida: null, estado: 'Solicitado', fecha_asignada: null, respuesta: null, solicitado_por: me.id, gestionado_por: null, creado: ahora() });
      log('solicitar_turno', 'paciente=' + p.id); return { ok: true };
    }
    if (path === '/agenda' && method === 'GET') return clone(agenda).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
    if (path === '/agenda' && method === 'POST') {
      const wa = String(b.wa || '').replace(/\D/g, ''); if (wa.length < 10) err(400, 'Teléfono inválido');
      const ya = agenda.find(x => x.wa === wa), datos = { nombre: b.nombre || 'Sin nombre', telefono: b.telefono || '', wa, provincia: b.provincia || '' };
      if (ya) { Object.assign(ya, datos); return { ok: true, id: ya.id }; }
      const id = String(++nextId); agenda.push(Object.assign({ id }, datos)); return { ok: true, id };
    }
    if ((m = path.match(/^\/agenda\/(\w+)$/))) { const i = agenda.findIndex(x => x.id === m[1]); if (i >= 0) agenda.splice(i, 1); return { ok: true }; }
    if ((m = path.match(/^\/pacientes\/(\d+)\/referente$/))) { const p = getP(m[1]); p.referente_tel = String(b.wa || '').replace(/\D/g, ''); return { ok: true }; }
    if (path === '/turnos') {
      const est = q.get('estado') || '', ord = { Solicitado: 0, Asignado: 1 }, pr = { Urgente: 0, Preferente: 1 };
      return turnos.filter(t => (!est || t.estado === est) && visible(patients.find(p => p.id === t.patient_id))).map(turnoFull)
        .sort((a, b) => ((ord[a.estado] ?? 2) - (ord[b.estado] ?? 2)) || String(a.fecha_asignada || a.fecha_preferida || a.creado).localeCompare(String(b.fecha_asignada || b.fecha_preferida || b.creado)));
    }
    if ((m = path.match(/^\/turnos\/(\d+)$/))) {
      const t = turnos.find(x => x.id == m[1]); if (!t || !visible(patients.find(p => p.id === t.patient_id))) err(404, 'No encontrado');
      if (!esG() && b.estado !== 'Cancelado') err(403, 'Solo el equipo Garrahan asigna turnos');
      if (b.estado === 'Asignado' && !(b.fecha_asignada || t.fecha_asignada)) err(400, 'Indique fecha (y hora) del turno');
      Object.assign(t, { estado: b.estado, fecha_asignada: b.fecha_asignada || t.fecha_asignada, respuesta: b.respuesta || t.respuesta, gestionado_por: me.id });
      log('turno_' + b.estado.toLowerCase(), 'id=' + t.id); return { ok: true };
    }
    err(404, 'No encontrado');
  }
  return { handle };
})();

// Ruteo interno sin cambiar la URL del artefacto
const R = {
  _h: '',
  get hash() { return this._h; },
  set hash(v) { this._h = v; setTimeout(router, 0); },
  replace(v) { this._h = v; }
};
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#/"]');
  if (a) { e.preventDefault(); R.hash = a.getAttribute('href'); }
});
const _aviso = m => toast(m);
window.alert = _aviso;
