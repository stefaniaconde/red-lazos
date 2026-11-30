// ===== Red Lazos dentro de Claude: los datos se guardan en la base del artefacto (persisten entre visitas) =====
const STORE = (() => {
  const CAT = {
    JURISDICCIONES: ['Buenos Aires', 'CABA', 'Catamarca', 'Chaco', 'Chubut', 'Córdoba', 'Corrientes', 'Entre Ríos', 'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones', 'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz', 'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán', 'Paraguay'],
    GARRAHAN: 'Hospital Garrahan', ROLES: ['admin', 'garrahan', 'provincial'],
    DROGAS_IS: ['Tacrolimus', 'Micofenolato', 'Sirolimus', 'Meprednisona / Prednisona', 'Otro'],
    TIPOS_INTERCURRENCIA: ['Infección', 'Rechazo (sospecha/confirmado)', 'Complicación biliar', 'Complicación vascular', 'Alteración de laboratorio', 'Toxicidad por IS', 'Internación', 'Otro'],
    ESTADOS_TURNO: ['Solicitado', 'Confirmado', 'Realizado', 'Cancelado']
  };
  const LAB_CAMPOS = ['peso', 'talla', 'pc', 'bt', 'bd', 'got', 'gpt', 'fal', 'ggt', 'rin', 'albumina', 'hb', 'hto', 'gb', 'neutrofilos', 'linfocitos', 'plaquetas', 'urea', 'creatinina', 'na', 'k', 'cl', 'ca', 'mg', 'p', 'ph', 'hco3', 'tacrolimus', 'ciclosporina', 'everolimus', 'sirolimus'];
  const ECO_CAMPOS = ['arteria_hepatica', 'vena_porta', 'vsh', 'via_biliar', 'liquido_libre', 'bazo'];

  let db = null, user = null, me = null, yo = null, listo = null;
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
      me = { id: perfil && perfil.id || 'yo', nombre: 'Lazos Garrahan', email: '', rol: 'admin', centro: CAT.GARRAHAN,
        activo: 1, debe_cambiar: 0, esGarrahan: true, elegirOrigen: true, editaTodo: true, cargaMedicos: true, sinCuenta: true };
      yo = me;
      // los contactos de la agenda anterior pasan a "Médicos"
      try {
        const viejos = (await db.collection('agenda').get()).docs;
        for (const d of viejos) {
          const a = d.data();
          await db.collection('medicos').doc(d.id).set({ nombre: a.nombre || '', apellido: '', centro_atencion: '', provincia: a.provincia || '', cobertura: '', especialidad: '',
            telefono: a.telefono || '', wa: a.wa || '', email: '', creado: a.creado || ahora() });
          await db.collection('agenda').doc(d.id).delete();
        }
      } catch (e) { /* sin agenda anterior */ }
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
      fecha_nac: txt(b.fecha_nac, 10), etapa: b.etapa === 'Pre-trasplante' ? 'Pre-trasplante' : 'Post-trasplante',
      fecha_th: b.etapa === 'Pre-trasplante' ? '' : txt(b.fecha_th, 10), diagnostico: txt(b.diagnostico, 300),
      medicacion_base: txt(b.medicacion_base, 2000), complicaciones: txt(b.complicaciones, 2000),
      sexo: ['Femenino', 'Masculino'].includes(b.sexo) ? b.sexo : '',
      colonizado: b.colonizado === '1' || b.colonizado === true, germen: (b.colonizado === '1' || b.colonizado === true) ? txt(b.germen, 200) : '',
      vacunas: ['Completo', 'Completar en ciudad de origen'].includes(b.vacunas) ? b.vacunas : '',
      provincia: txt(b.provincia, 50), medico_referente: txt(b.medico_referente, 200), contacto: txt(b.contacto, 300),
      inmunosupresion: (Array.isArray(b.inmunosupresion) ? b.inmunosupresion : []).filter(x => x && CAT.DROGAS_IS.includes(x.droga)).slice(0, 10)
        .map(x => { const o = { droga: x.droga, dosis: txt(x.dosis, 200) }; if (x.droga === 'Otro') o.detalle = txt(x.detalle, 100); return o; })
    };
    if (!p.nombre || !p.apellido) err(400, 'Nombre y apellido son obligatorios');
    if (!/^[0-9A-Za-z-]{5,20}$/.test(p.dni)) err(400, 'DNI / documento inválido');
    if (!fechaOk(p.fecha_nac)) err(400, 'Fecha de nacimiento inválida');
    if (p.etapa === 'Post-trasplante') {
      if (!fechaOk(p.fecha_th)) err(400, 'Fecha de trasplante inválida');
      if (p.fecha_th < p.fecha_nac) err(400, 'La fecha de trasplante es anterior al nacimiento');
    }
    if (!CAT.JURISDICCIONES.includes(p.provincia)) err(400, 'Elegí la provincia / país de seguimiento');
    if (p.colonizado && !p.germen) err(400, 'Escribí qué germen coloniza al paciente');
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
  // Si las vacunas hay que completarlas en origen, se pide turno en el vacunatorio (una sola vez mientras esté pendiente)
  async function pedirVacunatorio(pid, vacunas) {
    return false;   // las especialidades se sacaron de la app
    if (vacunas !== 'Completar en ciudad de origen') return false;
    const ya = (await deUno('especialidades', 'patient_id', pid)).some(x => x.especialidad === 'Vacunatorio' && ['Pendiente', 'Disponible'].includes(x.estado));
    if (ya) return false;
    await nuevo('especialidades', { patient_id: pid, especialidad: 'Vacunatorio', nota: 'Completar esquema de vacunas', estado: 'Pendiente',
      fecha_turno: null, respuesta: '', solicitado_por: me.id, creado: ahora() });
    return true;
  }
  // Notificaciones: lo que hace una parte le llega a la otra. para = {lazos} | {medico: id} | {provincia}
  async function notificar(para, texto, pid, link, tipo) {
    try {
      let ids = [];
      if (para.lazos && yo) ids.push(yo.id);
      if (para.medico) ids.push('medico-' + para.medico);
      if (para.provincia) ids = ids.concat((await lista('medicos')).filter(x => x.provincia === para.provincia).map(x => 'medico-' + x.id));
      for (const id of [...new Set(ids)].filter(i => i && i !== me.id))
        await nuevo('notificaciones', { para: id, texto, patient_id: pid || null, link: link || '', tipo: tipo || '', leida: false, creado: ahora() });
    } catch (e) { /* la acción ya se hizo; la notificación no la frena */ }
  }
  const nomPac = p => `${p.apellido}, ${p.nombre}`;
  const fmtF = f => f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : '';
  async function getP(pid) {
    const p = await leer('pacientes', pid); if (!p) err(404, 'Paciente no encontrado');
    if (me.rol === 'provincial' && p.provincia !== me.centro && !(await deUno('turnos', 'patient_id', p.id)).some(t => t.medico_id === me.medico_id))
      err(404, 'Paciente no encontrado');
    return p;
  }
  const conMedico = (t, ms) => {
    const md = ms.find(x => x.id === t.medico_id) || {};
    return Object.assign(t, { medico_nombre: [md.nombre, md.apellido].filter(Boolean).join(' ') || t.medico_nombre || '', medico_centro: md.centro_atencion || '', medico_wa: md.wa || '' });
  };
  const porFecha = (a, b) => (b.fecha || '').localeCompare(a.fecha || '') || (b.creado || '').localeCompare(a.creado || '');

  async function handle(method, url, b) {
    const [path, qs] = url.split('?'); const q = new URLSearchParams(qs || ''); let m;
    if (path === '/catalogos') return CAT;
    await iniciar();
    if (path === '/me') return me;
    if (path === '/simular') {
      if (!b.medico_id) { me = yo; return { ok: true }; }
      const md = await leer('medicos', b.medico_id); if (!md) err(404, 'Médico no encontrado');
      if (!CAT.JURISDICCIONES.includes(md.provincia)) err(400, 'Ese médico no tiene provincia cargada: editalo en “Médicos”');
      me = { id: 'medico-' + md.id, medico_id: md.id, nombre: [md.nombre, md.apellido].filter(Boolean).join(' '), rol: 'provincial', centro: md.provincia,
        activo: 1, debe_cambiar: 0, esGarrahan: false, sinCuenta: true, simulando: true };
      return { ok: true };
    }
    const prov = me.rol === 'provincial';
    if (prov && (path === '/medicos' || path.startsWith('/medicos/'))) err(403, 'Solo Lazos Garrahan');
    if (['/login', '/logout', '/password'].includes(path) || path.startsWith('/usuarios') || path === '/auditoria')
      err(400, 'En esta versión se entra con la cuenta de Claude; no hay usuarios ni contraseñas propias.');

    if (path === '/pacientes' && method === 'GET') {
      const t = (q.get('q') || '').toLowerCase();
      const [ps, cs, is, ts] = await Promise.all([lista('pacientes'), lista('controles'), lista('intercurrencias'), lista('turnos')]);
      return ps.filter(p => !prov || p.provincia === me.centro || ts.some(x => x.patient_id === p.id && x.medico_id === me.medico_id))
        .filter(p => (p.apellido + ' ' + p.nombre + ' ' + p.dni).toLowerCase().includes(t))
        .sort((a, b) => (a.apellido + ' ' + a.nombre).localeCompare(b.apellido + ' ' + b.nombre, 'es'))
        .map(p => Object.assign({}, p, {
          ultimo_control: cs.filter(c => c.patient_id === p.id).map(c => c.fecha).sort().pop() || null,
          intercurrencias_abiertas: is.filter(i => i.patient_id === p.id && i.estado === 'Abierta').length,
          turnos_pendientes: ts.filter(x => x.patient_id === p.id && (!prov || x.medico_id === me.medico_id) && ['Solicitado', 'Confirmado'].includes(x.estado)).length
        }));
    }
    if (path === '/pacientes' && method === 'POST') {
      if (prov) b.provincia = me.centro;
      const p = validarPaciente(b); await dniLibre(p.dni);
      const id = await nuevo('pacientes', Object.assign(p, { creado_por: me.id, creado: ahora() }));
      if (prov) await notificar({ lazos: true }, `${me.nombre} cargó un paciente nuevo: ${nomPac(p)} (${p.provincia})`, id, '#/paciente/' + id, 'paciente');
      return { ok: true, id, vacunatorio: await pedirVacunatorio(id, p.vacunas) };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)$/))) {
      const p = await getP(m[1]);
      if (method === 'PUT') {
        if (prov) b.provincia = p.provincia;
        const n = validarPaciente(b); await dniLibre(n.dni, p.id);
        await guardar('pacientes', p.id, Object.assign({}, p, n, { actualizado: ahora() }));
        await notificar(prov ? { lazos: true } : { provincia: n.provincia }, `${me.nombre} actualizó los datos de ${nomPac(n)}`, p.id, '#/paciente/' + p.id, 'paciente');
        return { ok: true, vacunatorio: await pedirVacunatorio(p.id, n.vacunas) };
      }
      const [controles, intercurrencias, turnos, medicos, especialidades, documentos, resumenes] = await Promise.all([deUno('controles', 'patient_id', p.id), deUno('intercurrencias', 'patient_id', p.id), deUno('turnos', 'patient_id', p.id), lista('medicos'), deUno('especialidades', 'patient_id', p.id), deUno('documentos', 'patient_id', p.id), deUno('resumenes', 'patient_id', p.id)]);
      const ns = await nombres([...controles.map(c => c.cargado_por), ...intercurrencias.map(i => i.cargado_por), ...turnos.map(t => t.solicitado_por), ...turnos.map(t => t.gestionado_por)]);
      const medDe = id => String(id || '').startsWith('medico-') ? medicos.find(x => 'medico-' + x.id === id) : null;
      const nom = id => { const md = medDe(id); return md ? [md.nombre, md.apellido].filter(Boolean).join(' ') : (ns[id] || ''); };
      return {
        paciente: p,
        especialidades: especialidades.sort((a, b) => (b.creado || '').localeCompare(a.creado || '')),
        resumenes: resumenes.filter(r => !prov || r.solicitado_por === me.id || r.estado === 'Enviado').sort((a, b) => (b.creado || '').localeCompare(a.creado || '')),
        documentos: documentos.sort((a, b) => (b.creado || '').localeCompare(a.creado || '')).map(d => Object.assign({}, d, { url: '/_blob/' + d.asset_id })),
        controles: controles.sort(porFecha).map(c => Object.assign({ lab: {}, eco: {} }, c, { cargado_por_nombre: nom(c.cargado_por),
          medico_centro: (medDe(c.cargado_por) || {}).centro_atencion || '', pdf_url: c.pdf_asset ? '/_blob/' + c.pdf_asset : null })),
        intercurrencias: intercurrencias.sort(porFecha).map(i => Object.assign({}, i, { cargado_por_nombre: nom(i.cargado_por) })),
        turnos: turnos.filter(t => !prov || t.medico_id === me.medico_id).sort((a, b) => b.creado.localeCompare(a.creado)).map(t => conMedico(Object.assign({}, t, { nombre: p.nombre, apellido: p.apellido, dni: p.dni }), medicos))
      };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/especialidades$/))) {
      if (prov) err(403, 'Las especialidades las pide Lazos Garrahan');
      const p = await getP(m[1]);
      const esp = (Array.isArray(b.especialidades) ? b.especialidades : []).map(x => txt(x, 80)).filter(Boolean).slice(0, 30);
      if (!esp.length) err(400, 'Elegí al menos una especialidad');
      for (const e of esp) await nuevo('especialidades', { patient_id: p.id, especialidad: e, nota: txt(b.nota, 1000), estado: 'Pendiente',
        fecha_turno: null, respuesta: '', solicitado_por: me.id, creado: ahora() });
      await notificar({ provincia: p.provincia }, `Lazos Garrahan pidió especialidades para ${nomPac(p)}: ${esp.join(', ')}`, p.id, `#/paciente/${p.id}/especialidades`, 'especialidad');
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/resumen$/))) {
      const p = await getP(m[1]);
      const ya = (await deUno('resumenes', 'patient_id', p.id)).find(r => r.estado === 'Pendiente');
      if (ya) return { ok: true, nuevo: false };
      await nuevo('resumenes', { patient_id: p.id, estado: 'Pendiente', solicitado_por: me.id, medico_nombre: me.nombre, provincia: prov ? me.centro : '', creado: ahora(), atendido: null });
      await notificar({ lazos: true }, `${me.nombre} pidió el resumen del último control de ${nomPac(p)}`, p.id, '#/resumenes', 'resumen');
      return { ok: true, nuevo: true };
    }
    if (path === '/resumenes') {
      if (prov) err(403, 'Solo Lazos Garrahan');
      const est = q.get('estado') || '';
      const [rs, ps] = await Promise.all([lista('resumenes'), lista('pacientes')]);
      const pm = Object.fromEntries(ps.map(p => [p.id, p]));
      return rs.filter(r => pm[r.patient_id] && (!est || r.estado === est))
        .map(r => Object.assign({}, r, { nombre: pm[r.patient_id].nombre, apellido: pm[r.patient_id].apellido, dni: pm[r.patient_id].dni }))
        .sort((a, b) => (b.atendido || b.creado || '').localeCompare(a.atendido || a.creado || ''));
    }
    if ((m = path.match(/^\/documentos\/([\w-]+)$/)) && method === 'DELETE') {
      if (me.rol !== 'admin') err(403, 'Solo Lazos Garrahan borra documentos');
      const d = await leer('documentos', m[1]); if (!d) err(404, 'Documento no encontrado');
      try { const as = await claude.use('assets'); if (as) await as.delete(d.asset_id); } catch (e) { /* ya no estaba */ }
      await borrar('documentos', d.id);
      for (const c of (await deUno('controles', 'patient_id', d.patient_id)).filter(c => c.documento_id === d.id)) await borrar('controles', c.id);
      return { ok: true };
    }
    if ((m = path.match(/^\/especialidades\/([\w-]+)$/))) {
      const x = await leer('especialidades', m[1]); if (!x) err(404, 'Pedido no encontrado');
      const pe = await getP(x.patient_id);
      if (!['Disponible', 'No disponible', 'Realizado', 'Cancelado'].includes(b.estado)) err(400, 'Estado inválido');
      if (b.estado === 'Cancelado' && prov) err(403, 'Solo Lazos Garrahan cancela pedidos');
      if (b.fecha_turno && !fechaOk(b.fecha_turno)) err(400, 'Fecha inválida');
      Object.assign(x, { estado: b.estado, respondido_por: me.id, actualizado: ahora() });
      if (b.estado === 'Disponible') Object.assign(x, { fecha_turno: b.fecha_turno || null, respuesta: txt(b.respuesta, 1000) });
      await guardar('especialidades', x.id, x);
      const resp = b.estado === 'Disponible' ? `hay en la provincia${b.fecha_turno ? ' (turno ' + fmtF(b.fecha_turno) + ')' : ''}` : b.estado === 'No disponible' ? 'no hay en la provincia' : b.estado === 'Realizado' ? 'realizado' : 'cancelado';
      await notificar(prov ? { lazos: true } : { provincia: pe.provincia }, `${me.nombre} — ${x.especialidad} de ${nomPac(pe)}: ${resp}`, pe.id, `#/paciente/${pe.id}/especialidades`, 'especialidad');
      return { ok: true };
    }
    if (prov) { b.origen = 'Provincia'; b.centro = me.centro; }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/controles$/))) {
      if (!prov) err(403, 'Los controles los cargan los médicos referentes');
      const p = await getP(m[1]); const c = leerControl(b);
      await nuevo('controles', Object.assign(c, { patient_id: p.id, cargado_por: me.id, creado: ahora() }));
      await notificar({ lazos: true }, `${me.nombre} cargó un control de ${nomPac(p)} (${fmtF(c.fecha)})`, p.id, `#/paciente/${p.id}/controles`, 'control');
      return { ok: true };
    }
    if ((m = path.match(/^\/pacientes\/([\w-]+)\/controles\/([\w-]+)$/))) {
      const p = await getP(m[1]); const c = await leer('controles', m[2]);
      if (!c || c.patient_id !== p.id) err(404, 'Control no encontrado');
      if (prov && c.cargado_por !== me.id) err(403, 'Solo quien cargó el control puede modificarlo');
      const paraOtro = prov ? { lazos: true } : (String(c.cargado_por || '').startsWith('medico-') ? { medico: c.cargado_por.slice(7) } : {});
      if (method === 'DELETE') {
        await borrar('controles', c.id);
        await notificar(paraOtro, `${me.nombre} eliminó el control del ${fmtF(c.fecha)} de ${nomPac(p)}`, p.id, `#/paciente/${p.id}/controles`, 'control');
        return { ok: true };
      }
      const n = leerControl(b);
      await guardar('controles', c.id, Object.assign(n, { patient_id: p.id, cargado_por: c.cargado_por, creado: c.creado, actualizado: ahora() }));
      await notificar(paraOtro, `${me.nombre} modificó el control del ${fmtF(n.fecha)} de ${nomPac(p)}`, p.id, `#/paciente/${p.id}/controles`, 'control');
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
      if (prov) err(403, 'Los turnos los pide Lazos Garrahan');
      const p = await getP(m[1]);
      if (!CAT.JURISDICCIONES.includes(b.provincia)) err(400, 'Elegí la provincia');
      if (!['Nuevo control', 'Control por intercurrencia'].includes(b.tipo)) err(400, 'Elegí para qué es el turno');
      const inter = b.tipo === 'Control por intercurrencia';
      if (!inter && !txt(b.pedido)) err(400, 'Indicá qué le pedimos');
      if (inter && !txt(b.observaciones)) err(400, 'Escribí las observaciones para el médico');
      let medico;
      if (b.medico_nuevo) {
        const n = b.medico_nuevo;
        if (!txt(n.nombre) || !txt(n.apellido)) err(400, 'Poné nombre y apellido del médico');
        medico = { nombre: txt(n.nombre, 100), apellido: txt(n.apellido, 100), centro_atencion: '', provincia: b.provincia, cobertura: '', especialidad: '',
          telefono: txt(n.telefono, 40), wa: String(n.wa || '').replace(/\D/g, ''), email: '', creado: ahora() };
        medico.id = await nuevo('medicos', medico);
      } else {
        medico = b.medico_id ? await leer('medicos', b.medico_id) : null;
        if (!medico) err(400, 'Elegí un médico');
      }
      const id = await nuevo('turnos', { patient_id: p.id, provincia: b.provincia, medico_id: medico.id, tipo: b.tipo, pedido: txt(b.pedido, 2000),
        observaciones: txt(b.observaciones, 2000), fecha_aprox: txt(b.fecha_aprox, 80), estado: 'Solicitado', fecha_turno: null, hora: null, lugar: null, indicaciones: null,
        solicitado_por: me.id, creado: ahora() });
      await notificar({ medico: medico.id }, `Lazos Garrahan te pidió un turno (${b.tipo}) para ${nomPac(p)}`, p.id, '#/turnos', 'turno');
      return { ok: true, id, medico: { nombre: medico.nombre, apellido: medico.apellido, wa: medico.wa } };
    }
    if (path === '/turnos') {
      const est = q.get('estado') || '';
      const [ts, ps, ms] = await Promise.all([lista('turnos'), lista('pacientes'), lista('medicos')]);
      const pm = Object.fromEntries(ps.map(p => [p.id, p]));
      const ord = { Solicitado: 0, Confirmado: 1 };
      return ts.filter(t => pm[t.patient_id] && (!est || t.estado === est) && (!prov || t.medico_id === me.medico_id))
        .map(t => conMedico(Object.assign({}, t, { nombre: pm[t.patient_id].nombre, apellido: pm[t.patient_id].apellido, dni: pm[t.patient_id].dni }), ms))
        .sort((a, b) => ((ord[a.estado] ?? 2) - (ord[b.estado] ?? 2)) || String(a.fecha_turno || a.creado).localeCompare(String(b.fecha_turno || b.creado)));
    }
    if ((m = path.match(/^\/turnos\/([\w-]+)$/))) {
      const t = await leer('turnos', m[1]); if (!t || (prov && t.medico_id !== me.medico_id)) err(404, 'Turno no encontrado');
      if (!CAT.ESTADOS_TURNO.includes(b.estado)) err(400, 'Estado inválido');
      if (b.estado === 'Confirmado') {
        if (!fechaOk(b.fecha_turno)) err(400, 'Indicá la fecha del turno');
        if (!/^\d{2}:(00|30)$/.test(b.hora || '')) err(400, 'Elegí un horario de la lista (turnos de 30 minutos)');
        if (!txt(b.lugar)) err(400, 'Indicá el lugar de encuentro');
        const ocupado = (await deUno('turnos', 'medico_id', t.medico_id)).find(x => x.id !== t.id && x.estado === 'Confirmado' && x.fecha_turno === b.fecha_turno && x.hora === b.hora);
        if (ocupado) { const op = await leer('pacientes', ocupado.patient_id); err(400, `Ese horario ya está ocupado${op ? ' por ' + op.apellido + ', ' + op.nombre : ''}. Elegí otra franja.`); }
        Object.assign(t, { fecha_turno: b.fecha_turno, hora: b.hora, lugar: txt(b.lugar, 300), indicaciones: txt(b.indicaciones, 2000), obs_medico: txt(b.obs_medico, 2000) });
      }
      t.estado = b.estado; t.actualizado = ahora();
      await guardar('turnos', t.id, t);
      const pt = await leer('pacientes', t.patient_id) || { nombre: '', apellido: '' };
      const accion = b.estado === 'Confirmado' ? `confirmó el turno de ${nomPac(pt)}: ${fmtF(t.fecha_turno)} a las ${t.hora} en ${t.lugar}`
        : b.estado === 'Realizado' ? `marcó como realizado el turno de ${nomPac(pt)}` : b.estado === 'Cancelado' ? `canceló el turno de ${nomPac(pt)}` : `actualizó el turno de ${nomPac(pt)}`;
      await notificar(prov ? { lazos: true } : { medico: t.medico_id }, `${me.nombre} ${accion}`, t.patient_id, prov ? `#/paciente/${t.patient_id}/turnos` : '#/turnos', 'turno');
      return { ok: true };
    }
    if (path === '/notificaciones') {
      const solo = q.get('noleidas') === '1';
      return (await deUno('notificaciones', 'para', me.id)).filter(n => !solo || !n.leida).sort((a, b) => (b.creado || '').localeCompare(a.creado || '')).slice(0, 200);
    }
    if (path === '/notificaciones/leer') {
      const mias = await deUno('notificaciones', 'para', me.id);
      for (const n of mias.filter(n => !n.leida && (!b.id || n.id === b.id))) await guardar('notificaciones', n.id, Object.assign(n, { leida: true }));
      return { ok: true };
    }
    if (path === '/medicos' && method === 'GET') {
      const pv = q.get('provincia') || '';
      return (await lista('medicos')).filter(x => !pv || x.provincia === pv)
        .sort((x, y) => ((x.apellido || '') + (x.nombre || '')).localeCompare((y.apellido || '') + (y.nombre || ''), 'es'));
    }
    if (path === '/medicos' || (m = path.match(/^\/medicos\/([\w-]+)$/))) {
      const id = m && m[1];
      if (method === 'DELETE') { await borrar('medicos', id); return { ok: true }; }
      const d = { nombre: txt(b.nombre, 100), apellido: txt(b.apellido, 100), centro_atencion: txt(b.centro_atencion, 200), provincia: CAT.JURISDICCIONES.includes(b.provincia) ? b.provincia : '',
        cobertura: txt(b.cobertura, 20), especialidad: txt(b.especialidad, 120), telefono: txt(b.telefono, 40), wa: String(b.wa || '').replace(/\D/g, ''), email: txt(b.email, 200) };
      if (!d.nombre || !d.apellido) err(400, 'Nombre y apellido son obligatorios');
      if (!d.provincia) err(400, 'Elegí la provincia');
      if (method === 'PUT') { const ant = await leer('medicos', id); if (!ant) err(404, 'Médico no encontrado'); await guardar('medicos', id, Object.assign(ant, d, { actualizado: ahora() })); return { ok: true }; }
      return { ok: true, id: await nuevo('medicos', Object.assign(d, { creado: ahora() })) };
    }
    err(404, 'No encontrado');
  }
  // Subida de PDF (solo Lazos Garrahan): el archivo va al almacenamiento del artefacto y la base guarda la referencia
  async function subirDocumento(pid, archivo, extra) {
    extra = extra || {};
    if (extra.tipo === 'control' && !fechaOk(extra.fecha)) err(400, 'Indicá la fecha del control');
    await iniciar();
    if (me.rol !== 'admin') err(403, 'Solo Lazos Garrahan sube documentos');
    const pac = await getP(pid);
    const as = await claude.use('assets');
    if (!as) err(503, 'No se pueden subir archivos en esta vista.');
    let a;
    try { a = await as.upload(archivo); } catch (e) { err(500, 'No se pudo subir el archivo. Probá de nuevo.'); }
    const docId = await nuevo('documentos', { patient_id: pid, nombre: txt(archivo.name, 200) || 'documento.pdf', tamano: a.sizeBytes || archivo.size, asset_id: a.id, subido_por: me.id, creado: ahora(),
      tipo: extra.tipo === 'control' ? 'control' : 'documento' });
    // un control Garrahan en PDF también figura entre los controles del paciente
    if (extra.tipo === 'control')
      await nuevo('controles', { patient_id: pid, fecha: extra.fecha, origen: 'Garrahan', centro: CAT.GARRAHAN, lab: {}, eco: {}, observaciones: '',
        documento_id: docId, pdf_asset: a.id, pdf_nombre: txt(archivo.name, 200), cargado_por: me.id, creado: ahora() });
    // los pedidos de resumen pendientes de este paciente quedan como enviados
    for (const r of (await deUno('resumenes', 'patient_id', pid)).filter(r => r.estado === 'Pendiente'))
      await guardar('resumenes', r.id, Object.assign(r, { estado: 'Enviado', atendido: ahora(), documento_id: docId }));
    const nomArch = txt(archivo.name, 200) || 'documento.pdf';
    await notificar({ provincia: pac.provincia }, extra.tipo === 'control' ? `Lazos Garrahan subió el control Garrahan del ${fmtF(extra.fecha)} de ${nomPac(pac)} (PDF)` : `Lazos Garrahan subió un documento de ${nomPac(pac)}: ${nomArch}`,
      pid, `#/paciente/${pid}/${extra.tipo === 'control' ? 'controles' : 'documentos'}`, 'documento');
    return { ok: true };
  }
  return { handle, subirDocumento };
})();

// Ruteo interno sin cambiar la dirección del artefacto
const R = {
  _h: '#/inicio',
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
