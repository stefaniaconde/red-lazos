'use strict';
// ============================================================ Utilidades
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoy = () => new Date().toISOString().slice(0, 10);
// Fechas: 'AAAA-MM-DD' (clínicas) se muestran tal cual; 'AAAA-MM-DD HH:MM:SS' (sistema, UTC) se convierten a hora local
const fmt = f => {
  if (!f) return '';
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(f)) {
    const t = new Date(f.replace(' ', 'T') + 'Z'), p = n => String(n).padStart(2, '0');
    return `${p(t.getDate())}/${p(t.getMonth() + 1)}/${t.getFullYear()} ${p(t.getHours())}:${p(t.getMinutes())}`;
  }
  const [a, m, d] = f.slice(0, 10).split('-'); return `${d}/${m}/${a}` + (f.length > 10 ? ' ' + f.slice(11, 16) : '');
};
const claseBadge = s => 'b-' + String(s).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
const badge = s => `<span class="badge ${claseBadge(s)}">${esc(s)}</span>`;

function edad(desde, hasta) {
  if (!desde) return '';
  const a = new Date(desde + 'T00:00'), b = hasta ? new Date(hasta + 'T00:00') : new Date();
  let meses = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) meses--;
  if (meses < 0) return '';
  if (meses < 1) return Math.floor((b - a) / 864e5) + ' días';
  const anios = Math.floor(meses / 12), m = meses % 12;
  return anios ? `${anios} a${m ? ' ' + m + ' m' : ''}` : `${m} m`;
}

let ME = null, CAT = null, AVISO = null;
// Número de WhatsApp de la coordinación de Red Lazos (formato internacional, sin + ni espacios)
const WPP_LAZOS = '5491144191242';
const linkWpp = (p, c) => 'https://wa.me/' + WPP_LAZOS + '?text=' + encodeURIComponent(
  `Red Lazos: se cargó un control nuevo de ${p.apellido}, ${p.nombre} (control del ${fmt(c.fecha)}, ${c.centro}). Revisalo en la app.`);
const botonWpp = (p, c, chico) => `<a class="btn verde${chico ? ' chico' : ''} noprint" href="${esc(linkWpp(p, c))}" target="_blank" rel="noopener">Avisar a Lazos por WhatsApp</a>`;
async function api(method, url, body) {
  const r = await fetch('/api' + url, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Lazos': '1' },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = {};
  try { data = await r.json(); } catch (e) { /* sin cuerpo */ }
  if (r.status === 401 && url !== '/login') { ME = null; location.hash = '#/login'; throw new Error(data.error || 'Sesión expirada'); }
  if (r.status === 403 && data.debe_cambiar) { location.hash = '#/password'; throw new Error(data.error); }
  if (!r.ok) throw new Error(data.error || 'Error');
  return data;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), 3000); }
function modal(html) { $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); }
// Confirmación propia (sirve también donde el navegador bloquea confirm())
function confirmar(msg) {
  return new Promise(res => {
    modal(`<h2>¿Confirmás?</h2><p>${esc(msg)}</p><div class="acciones mt"><button class="btn peligro" id="si">Sí</button><button class="btn sec" id="no">No</button></div>`);
    $('#si').onclick = () => { cerrarModal(); res(true); };
    $('#no').onclick = () => { cerrarModal(); res(false); };
  });
}
function cerrarModal() { const mb = document.querySelector('.modal-box'); if (mb) mb.classList.remove('ancho'); $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-cerrar]')) cerrarModal(); });
const formData = f => Object.fromEntries(new FormData(f).entries());
const opciones = (lista, sel) => lista.map(o => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('');
function mostrarError(form, e) {
  let d = form.querySelector('.error');
  if (!d) { d = document.createElement('div'); d.className = 'error'; form.prepend(d); }
  d.textContent = e.message; d.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ============================================================ Definición de campos clínicos
const LAB = [
  ['Peso, talla y perímetro cefálico', [['peso', 'Peso', 'kg'], ['talla', 'Talla', 'cm'], ['pc', 'Perímetro cefálico', 'cm']]],
  ['Hepatograma', [['bt', 'Bilirrubina total', 'mg/dL'], ['bd', 'Bilirrubina directa', 'mg/dL'], ['got', 'GOT / AST', 'U/L'], ['gpt', 'GPT / ALT', 'U/L'], ['fal', 'FAL', 'U/L'], ['ggt', 'GGT', 'U/L'], ['rin', 'RIN', '']]],
  ['Albúmina', [['albumina', 'Albúmina', 'g/dL']]],
  ['Hemograma', [['hb', 'Hemoglobina', 'g/dL'], ['hto', 'Hematocrito', '%'], ['gb', 'Glóbulos blancos', '/mm³'], ['neutrofilos', 'Neutrófilos', '/mm³'], ['linfocitos', 'Linfocitos', '/mm³'], ['plaquetas', 'Plaquetas', '/mm³']]],
  ['Función renal', [['urea', 'Urea', 'mg/dL'], ['creatinina', 'Creatinina', 'mg/dL']]],
  ['Medio interno', [['na', 'Sodio (Na)', 'mEq/L'], ['k', 'Potasio (K)', 'mEq/L'], ['cl', 'Cloro (Cl)', 'mEq/L'], ['ca', 'Calcio (Ca)', 'mg/dL'], ['mg', 'Magnesio (Mg)', 'mg/dL'], ['p', 'Fósforo (P)', 'mg/dL'], ['ph', 'pH', ''], ['hco3', 'Bicarbonato (HCO₃)', 'mEq/L']]],
  ['Dosaje de inmunosupresores', [['tacrolimus', 'Tacrolimus', 'ng/mL'], ['sirolimus', 'Sirolimus', 'ng/mL']]]
];
const ECO = [['arteria_hepatica', 'Arteria hepática'], ['vena_porta', 'Vena porta'], ['vsh', 'Venas suprahepáticas (VSH)'], ['via_biliar', 'Vía biliar'], ['liquido_libre', 'Líquido libre'], ['bazo', 'Bazo']];
const isTexto = lista => (lista || []).map(x => `${x.droga === 'Otro' && x.detalle ? x.detalle : x.droga}${x.dosis ? ' — ' + x.dosis : ''}`);

// ============================================================ Datos generales del paciente
const ETAPAS = ['Post-trasplante', 'Pre-trasplante'];
const VACUNAS = ['Completo', 'Completar en ciudad de origen'];
const esPre = p => p.etapa === 'Pre-trasplante';

// ============================================================ Navegación
function renderNav() {
  const top = $('#topbar');
  if (!ME) { top.classList.add('hidden'); return; }
  top.classList.remove('hidden');
  const h = location.hash;
  const activo = href => h.startsWith(href) || (href === '#/pacientes' && h.startsWith('#/paciente/'));
  const link = (href, largo, corto, id) => `<a href="${href}" ${id ? `id="${id}"` : ''} class="${activo(href) ? 'activo' : ''}"><span class="l-largo">${largo}</span><span class="l-corto">${corto || largo}</span>${id ? `<span id="${id}-n" class="notif hidden"></span>` : ''}</a>`;
  $('#nav').innerHTML = link('#/inicio', 'Inicio') + link('#/pacientes', 'Pacientes') + link('#/turnos', 'Turnos') +
    link('#/notificaciones', 'Notificaciones', 'Avisos', 'nav-not') +
    (ME.esGarrahan ? link('#/resumenes', 'Subir resumen', 'Resúmenes', 'nav-res') + link('#/medicos', 'Médicos') : '') +
    (ME.rol === 'admin' && !ME.sinCuenta ? link('#/usuarios', 'Usuarios') + link('#/auditoria', 'Auditoría') : '') +
    (ME.sinCuenta ? '' : link('#/perfil', 'Mi perfil', 'Perfil') + `<button id="salir">Salir</button>`) +
    `<span class="usuario">${esc(ME.nombre)}${ME.esGarrahan ? '' : ' · ' + esc(ME.centro)}</span>`;
  if ($('#salir')) $('#salir').onclick = async () => { await api('POST', '/logout').catch(() => {}); ME = null; location.hash = '#/login'; };
  actualizarAvisoResumenes();
  const banner = $('#banner');
  if (banner) {
    banner.innerHTML = !ME.sinCuenta ? '' : ME.simulando
      ? `<div class="simulando">Estás viendo la app como <b>${esc(ME.nombre)}</b> (${esc(ME.centro)}), igual que la va a ver ese médico. <button class="btn chico" id="sim-salir">Volver a Lazos Garrahan</button></div>`
      : `<div class="simular"><button class="btn chico sec" id="sim-entrar">Ver como médico de provincia</button></div>`;
    if ($('#sim-salir')) $('#sim-salir').onclick = async () => { await api('POST', '/simular', {}); ME = await api('GET', '/me'); location.hash = '#/inicio'; router(); };
    if ($('#sim-entrar')) $('#sim-entrar').onclick = async () => {
      const ms = await api('GET', '/medicos');
      if (!ms.length) return modal(`<h2>Ver como médico de provincia</h2><p>Primero cargá algún médico en “Médicos”.</p><div class="acciones mt"><button class="btn" data-cerrar>Entendido</button></div>`);
      modal(`<h2>Ver como médico de provincia</h2><p class="muted">La app se va a ver igual que para ese médico: solo los pacientes de su provincia y los turnos que le pidieron.</p>
        <form id="fm"><label>Médico/a</label><select name="medico_id" required>${ms.map(m => `<option value="${esc(m.id)}">${esc(nombreMedico(m))} · ${esc(m.provincia || 'sin provincia')}</option>`).join('')}</select>
        <div class="acciones mt"><button class="btn" type="submit">Ver la app como este médico</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
      $('#fm').onsubmit = async e => {
        e.preventDefault();
        try { await api('POST', '/simular', formData(e.target)); ME = await api('GET', '/me'); cerrarModal(); location.hash = '#/inicio'; router(); } catch (err) { mostrarError(e.target, err); }
      };
    };
  }
}

// Aviso en "Subir resumen": rojo y con la cantidad de pedidos pendientes. Se actualiza al navegar y cada minuto.
let NOTIF_ANT = null, NOTIF_DE = null;
async function actualizarNotificaciones() {
  if (!ME) return;
  try {
    const n = (await api('GET', '/notificaciones?noleidas=1')).length;
    const a = $('#nav-not'), b = $('#nav-not-n');
    if (a && b) { a.classList.toggle('con-pedidos', n > 0); b.classList.toggle('hidden', !n); b.textContent = n > 99 ? '99+' : n; a.title = n ? `${n} sin leer` : ''; }
    if (NOTIF_DE !== ME.id) { NOTIF_DE = ME.id; NOTIF_ANT = n; }
    else { if (n > NOTIF_ANT) toast(`Tenés ${n - NOTIF_ANT === 1 ? 'una notificación nueva' : (n - NOTIF_ANT) + ' notificaciones nuevas'}`); NOTIF_ANT = n; }
  } catch (e) { /* sin conexión: se reintenta en el próximo ciclo */ }
}
async function actualizarAvisoResumenes() {
  actualizarNotificaciones();
  if (!ME || !ME.esGarrahan) return;
  try {
    const n = (await api('GET', '/resumenes?estado=Pendiente')).length;
    const a = $('#nav-res'), b = $('#nav-res-n'); if (!a || !b) return;
    a.classList.toggle('con-pedidos', n > 0); b.classList.toggle('hidden', !n); b.textContent = n > 99 ? '99+' : n;
    a.title = n ? `${n} ${n === 1 ? 'pedido' : 'pedidos'} de resumen pendientes` : '';
  } catch (e) { /* sin conexión: se reintenta en el próximo ciclo */ }
}
setInterval(actualizarAvisoResumenes, 60000);

const rutas = [
  [/^#\/login$/, vistaLogin],
  [/^#\/registro$/, vistaRegistro],
  [/^#\/perfil$/, vistaPerfil],
  [/^#\/medicos$/, vistaMedicos],
  [/^#\/resumenes$/, vistaResumenes],
  [/^#\/notificaciones$/, vistaNotificaciones],
  [/^#\/password$/, vistaPassword],
  [/^#\/inicio$/, vistaInicio],
  [/^#\/pacientes$/, vistaPacientes],
  [/^#\/paciente\/nuevo$/, () => vistaFormPaciente(null)],
  [/^#\/paciente\/([\w-]+)\/editar$/, m => vistaFormPaciente(m[1])],
  [/^#\/paciente\/([\w-]+)\/control(?:\/([\w-]+))?$/, m => vistaFormControl(m[1], m[2])],
  [/^#\/paciente\/([\w-]+)(?:\/(\w+))?$/, m => vistaPaciente(m[1], m[2])],
  [/^#\/turnos$/, vistaTurnos],
  [/^#\/usuarios$/, vistaUsuarios],
  [/^#\/auditoria$/, vistaAuditoria]
];
async function router() {
  cerrarModal();
  document.body.classList.remove('portada');
  if (!CAT) CAT = await api('GET', '/catalogos');
  if (!ME && !['#/login', '#/registro'].includes(location.hash)) {
    try { ME = await api('GET', '/me'); } catch (e) { return; }
  }
  if (ME && ME.debe_cambiar && location.hash !== '#/password') { location.hash = '#/password'; return; }
  if (ME && (['#/login', '#/registro'].includes(location.hash) || !location.hash || location.hash === '#/')) { location.hash = '#/inicio'; return; }
  renderNav();
  for (const [re, fn] of rutas) {
    const m = location.hash.match(re);
    if (m) {
      try { await fn(m); } catch (e) { $('#app').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = ME ? '#/inicio' : '#/login';
}
window.addEventListener('hashchange', router);
router();

// ============================================================ Login y contraseña
function vistaLogin() {
  ME = null; renderNav(); document.body.classList.add('portada');
  $('#app').innerHTML = `
  <div class="portada-cab"><div class="logo-portada"><img src="logo-munecos.png" alt="Hospital Garrahan"></div><h1>Lazos - Trasplante hepático</h1><p class="lema">“Un trasplante a tiempo y para toda la vida”</p><p>Hospital Juan P. Garrahan</p></div>
  <div class="login"><div class="card">
    <form id="f">
      <div class="campo"><label>Email</label><input name="email" type="email" autocomplete="username" required autofocus></div>
      <div class="campo mt"><label>Contraseña</label><input name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn mt ancho" type="submit">Ingresar</button>
    </form>
    <p class="mt">¿No tenés usuario? <a href="#/registro">Registrate acá</a></p>
  </div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/login', formData(e.target)); ME = await api('GET', '/me'); location.hash = ME.debe_cambiar ? '#/password' : '#/inicio'; }
    catch (err) { mostrarError(e.target, err); }
  };
}

function vistaPassword() {
  $('#app').innerHTML = `
  <div class="login"><div class="card">
    <h1>Cambiar contraseña</h1>
    ${ME.debe_cambiar ? '<div class="aviso">Por seguridad debe definir una contraseña personal antes de continuar.</div>' : ''}
    <form id="f">
      <div class="campo"><label>Contraseña actual</label><input name="actual" type="password" autocomplete="current-password" required></div>
      <div class="campo mt"><label>Nueva contraseña (mín. 10 caracteres, letras y números)</label><input name="nueva" type="password" autocomplete="new-password" minlength="10" required></div>
      <div class="campo mt"><label>Repetir nueva contraseña</label><input name="nueva2" type="password" autocomplete="new-password" required></div>
      <button class="btn mt" type="submit">Guardar</button>
    </form>
  </div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const d = formData(e.target);
    if (d.nueva !== d.nueva2) return mostrarError(e.target, new Error('Las contraseñas no coinciden'));
    try { await api('POST', '/password', d); ME.debe_cambiar = 0; toast('Contraseña actualizada'); location.hash = '#/inicio'; }
    catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Inicio: lo pendiente de cada uno
const diasDesde = f => { if (!f) return Infinity; const d = f.length > 10 ? new Date(f.replace(' ', 'T') + 'Z') : new Date(f + 'T00:00'); return Math.floor((Date.now() - d) / 864e5); };
const sinControl = p => !esPre(p) && diasDesde(p.ultimo_control) > 182;
const masDias = (f, n) => { const d = new Date(f + 'T00:00'); d.setDate(d.getDate() + n); return iso(d); };
function proximoTurno(ts, pid) {
  return ts.filter(t => String(t.patient_id) === String(pid) && t.estado === 'Confirmado' && t.fecha_turno >= hoy())
    .sort((a, b) => (a.fecha_turno + a.hora).localeCompare(b.fecha_turno + b.hora))[0];
}
async function vistaInicio() {
  const [ps, ts, ns, rs] = await Promise.all([api('GET', '/pacientes'), api('GET', '/turnos'), api('GET', '/notificaciones?noleidas=1'),
    ME.esGarrahan ? api('GET', '/resumenes?estado=Pendiente') : Promise.resolve([])]);
  const nom = x => `${esc(x.apellido)}, ${esc(x.nombre)}`;
  const lim = 6;
  const lista = (xs, fila) => xs.length ? `<div class="ini-lista">${xs.slice(0, lim).map(fila).join('')}</div>${xs.length > lim ? `<p class="muted">y ${xs.length - lim} más</p>` : ''}` : '<p class="ini-vacio">Nada pendiente.</p>';
  const tarjeta = (titulo, xs, color, fila, pie) => `<section class="ini-tarjeta c-${color}"><header><h2>${titulo}</h2><span class="ini-n">${xs.length}</span></header>${lista(xs, fila)}${pie || ''}</section>`;
  const filaPac = (p, extra) => `<a class="ini-item" href="#/paciente/${esc(p.id)}"><b>${nom(p)}</b><span>${extra}</span></a>`;
  const sin6 = ps.filter(sinControl);
  const porConfirmar = ts.filter(t => t.estado === 'Solicitado').sort((a, b) => (a.creado || '').localeCompare(b.creado || ''));
  const semana = ts.filter(t => t.estado === 'Confirmado' && t.fecha_turno >= hoy() && t.fecha_turno <= masDias(hoy(), 7))
    .sort((a, b) => (a.fecha_turno + a.hora).localeCompare(b.fecha_turno + b.hora));
  // Novedades: solo pedidos de turno y resúmenes / PDF del Garrahan (el resto queda en "Notificaciones")
  const nov = ns.filter(n => n.tipo === 'documento' || (n.tipo === 'turno' && /pidió un turno/.test(n.texto)));
  const novedades = tarjeta('Novedades sin leer', nov, 'azul', n => `<a class="ini-item" href="${esc(n.link || '#/notificaciones')}" data-not="${esc(n.id)}"><b>${esc(n.texto)}</b><span>${fmt(n.creado)}</span></a>`,
    '<a class="ini-pie" href="#/notificaciones">Ver todas las notificaciones →</a>');
  const filaTurnoPend = t => `<a class="ini-item" href="#/${ME.esGarrahan ? 'paciente/' + esc(t.patient_id) + '/turnos' : 'turnos'}"><b>${nom(t)}</b><span>${esc(t.tipo === 'Seguimiento' ? 'Nuevo control' : t.tipo || '')}${ME.esGarrahan ? ' · ' + esc(t.medico_nombre || '') : ''} · pedido hace ${diasDesde(t.creado)} días${diasDesde(t.creado) > 7 ? ' <em class="atrasado">sin respuesta</em>' : ''}</span></a>`;
  const filaTurno = t => `<a class="ini-item" href="#/${ME.esGarrahan ? 'paciente/' + esc(t.patient_id) + '/turnos' : 'turnos'}"><b>${nom(t)}</b><span>${fmt(t.fecha_turno)} de ${esc(t.hora)} a ${esc(finFranja(t.hora))}${ME.esGarrahan ? ' · ' + esc(t.medico_nombre || '') : ''}${t.lugar ? ' · ' + esc(t.lugar) : ''}</span></a>`;
  const tarjetas = ME.esGarrahan ? [
    tarjeta('Resúmenes por subir', rs, 'rojo', r => `<a class="ini-item" href="#/resumenes"><b>${nom(r)}</b><span>lo pidió ${esc(r.medico_nombre || 'un médico')}${r.provincia ? ' (' + esc(r.provincia) + ')' : ''} · ${fmt(r.creado)}</span></a>`,
      rs.length ? '<a class="ini-pie" href="#/resumenes">Ir a Subir resumen →</a>' : ''),
    tarjeta('Turnos sin confirmar', porConfirmar, 'naranja', filaTurnoPend),
    tarjeta('Turnos de los próximos 7 días', semana, 'verde', filaTurno),
    tarjeta('Sin control hace más de 6 meses', sin6, 'gris', p => filaPac(p, `${esc(p.provincia)} · último control: ${p.ultimo_control ? fmt(p.ultimo_control) : 'nunca'}`))
  ] : [
    tarjeta('Mis turnos de los próximos 7 días', semana, 'verde', filaTurno, '<a class="ini-pie" href="#/turnos">Ver mi agenda →</a>'),
    tarjeta('Pedidos de turno por confirmar', porConfirmar, 'naranja', filaTurnoPend),
    novedades,
    tarjeta('Sin control hace más de 6 meses', sin6, 'gris', p => filaPac(p, `último control: ${p.ultimo_control ? fmt(p.ultimo_control) : 'nunca'}`))
  ];
  const post = ps.filter(p => !esPre(p)).length;
  $('#app').innerHTML = `<div class="lema-inicio">Programa Lazos · <i>“Un trasplante a tiempo y para toda la vida”</i></div>
    <div class="fila"><div><h1>Hola, ${esc(ME.nombre)}</h1>
      <div class="muted">${ps.length} pacientes${ME.esGarrahan ? ' en la red' : ' en ' + esc(ME.centro)} · ${post} post-trasplante · ${ps.length - post} pre-trasplante</div></div>
      <div class="acciones"><a class="btn sec" href="#/pacientes">Ver pacientes</a><a class="btn" href="#/paciente/nuevo">+ Cargar paciente</a></div></div>
    <div class="ini-grid mt">${tarjetas.join('')}</div>`;
  document.querySelectorAll('[data-not]').forEach(a => a.addEventListener('click', () => { api('POST', '/notificaciones/leer', { id: a.dataset.not }).then(actualizarNotificaciones).catch(() => {}); }));
}

// ============================================================ Lista de pacientes (con filtros)
async function vistaPacientes() {
  const [ps, ts] = await Promise.all([api('GET', '/pacientes'), api('GET', '/turnos')]);
  const provs = [...new Set(ps.map(p => p.provincia))].sort((a, b) => a.localeCompare(b, 'es'));
  $('#app').innerHTML = `
    <div class="fila"><div><h1>Pacientes</h1>
      <div class="muted">${ME.esGarrahan ? 'Todos los pacientes de la red' : 'Pacientes con seguimiento en ' + esc(ME.centro)}</div></div>
      <a class="btn" href="#/paciente/nuevo">+ Cargar paciente</a></div>
    <div class="card filtros mt">
      <input id="q" placeholder="Buscar por apellido, nombre o DNI…" class="flex1">
      ${ME.esGarrahan ? `<select id="f-prov"><option value="">Todas las provincias</option>${opciones(provs)}</select>` : ''}
      <select id="f-etapa"><option value="">Pre y post-trasplante</option>${opciones(ETAPAS)}</select>
      <div class="chips">
        <label class="chip"><input type="checkbox" id="f-colon"> Colonizados</label>
        <label class="chip"><input type="checkbox" id="f-sin"> Sin control +6 meses</label>
        <label class="chip"><input type="checkbox" id="f-turno"> Con turnos pendientes</label>
      </div>
    </div>
    <div id="lista"></div>`;
  const pintar = () => {
    const q = $('#q').value.trim().toLowerCase(), pv = $('#f-prov') ? $('#f-prov').value : '', et = $('#f-etapa').value;
    const xs = ps.filter(p => (!q || (p.apellido + ' ' + p.nombre + ' ' + p.dni).toLowerCase().includes(q)) && (!pv || p.provincia === pv)
      && (!et || (p.etapa || 'Post-trasplante') === et) && (!$('#f-colon').checked || p.colonizado) && (!$('#f-sin').checked || sinControl(p))
      && (!$('#f-turno').checked || p.turnos_pendientes > 0));
    $('#lista').innerHTML = !xs.length ? `<div class="card muted">${ps.length ? 'Ningún paciente coincide con los filtros.' : 'No hay pacientes cargados.'}</div>` : `
      <p class="muted">${xs.length} de ${ps.length} pacientes</p>
      <div class="tabla-scroll"><table class="stack"><thead><tr><th>Paciente</th><th>DNI</th><th>Edad</th><th>Trasplante</th><th>Provincia</th><th>Último control</th><th>Próximo turno</th></tr></thead><tbody>
      ${xs.map(p => { const pt = proximoTurno(ts, p.id); return `<tr class="clic" data-id="${esc(p.id)}">
        <td><b>${esc(p.apellido)}</b>, ${esc(p.nombre)}<div class="alertas-mini">${p.colonizado ? `<span class="badge b-colon">⚠ ${esc(p.germen || 'Colonizado')}</span>` : ''}${sinControl(p) ? '<span class="badge b-cancelado">Sin control +6 m</span>' : ''}${p.turnos_pendientes ? `<span class="badge b-asignado">${p.turnos_pendientes} turno(s)</span>` : ''}</div></td>
        <td>${esc(p.dni)}</td><td class="nw">${edad(p.fecha_nac)}</td>
        <td>${esPre(p) ? '<span class="badge b-pre">Pre-TH</span>' : `<span class="nw">${edad(p.fecha_th)}</span> <span class="muted">post-TH</span>`}</td>
        <td>${esc(p.provincia)}</td>
        <td>${p.ultimo_control ? fmt(p.ultimo_control) : '<span class="muted">—</span>'}</td>
        <td>${pt ? `<span class="nw">${fmt(pt.fecha_turno)} ${esc(pt.hora)}</span>` : '<span class="muted">—</span>'}</td>
      </tr>`; }).join('')}</tbody></table></div>`;
    document.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => location.hash = '#/paciente/' + tr.dataset.id);
  };
  $('#q').oninput = pintar;
  ['#f-prov', '#f-etapa', '#f-colon', '#f-sin', '#f-turno'].forEach(sel => { if ($(sel)) $(sel).onchange = pintar; });
  pintar();
}

// ============================================================ Alta / edición de paciente
async function vistaFormPaciente(id) {
  const p = id ? (await api('GET', '/pacientes/' + id)).paciente : { inmunosupresion: [], provincia: ME.esGarrahan ? '' : ME.centro };
  const isMap = Object.fromEntries((p.inmunosupresion || []).map(x => [x.droga, x]));
  $('#app').innerHTML = `
    <h1>${id ? 'Editar paciente' : 'Cargar paciente'}</h1>
    <form id="f" class="card">
      <fieldset class="grupo"><legend>Datos personales</legend><div class="grid">
        <div><label>Nombre *</label><input name="nombre" required value="${esc(p.nombre)}"></div>
        <div><label>Apellido *</label><input name="apellido" required value="${esc(p.apellido)}"></div>
        <div><label>DNI / Documento *</label><input name="dni" required value="${esc(p.dni)}" inputmode="numeric"></div>
        <div><label>Fecha de nacimiento * <span id="edad" class="unidad"></span></label><input name="fecha_nac" type="date" required max="${hoy()}" value="${esc(p.fecha_nac)}"></div>
        <div><label>Sexo</label><select name="sexo"><option value="">Sin dato</option>${opciones(['Femenino', 'Masculino'], p.sexo)}</select></div>
      </div></fieldset>
      <fieldset class="grupo"><legend>Trasplante y seguimiento</legend><div class="grid">
        <div><label>Etapa *</label><select name="etapa" id="etapa">${opciones(ETAPAS, p.etapa || 'Post-trasplante')}</select></div>
        <div id="c-fth"><label>Fecha del trasplante hepático *</label><input name="fecha_th" type="date" max="${hoy()}" value="${esc(p.fecha_th)}"></div>
        <div><label>Diagnóstico de base</label><input name="diagnostico" value="${esc(p.diagnostico)}" placeholder="Ej: atresia de vías biliares"></div>
        <div><label>Provincia / país de seguimiento *</label>
          ${ME.esGarrahan ? `<select name="provincia" required><option value="">Seleccionar…</option>${opciones(CAT.JURISDICCIONES, p.provincia)}</select>`
                          : `<input value="${esc(ME.centro)}" disabled>`}</div>
        <div><label>Médico/a referente local</label><input name="medico_referente" value="${esc(p.medico_referente)}"></div>
        <div class="ancho"><label>Contacto (teléfono / email del referente o familia)</label><input name="contacto" value="${esc(p.contacto)}"></div>
      </div></fieldset>
      <fieldset class="grupo"><legend>Inmunosupresión actual</legend>
        ${CAT.DROGAS_IS.map((d, i) => `<div class="is-item">
          <label class="chk"><input type="checkbox" data-droga="${esc(d)}" ${isMap[d] ? 'checked' : ''}> ${esc(d)}</label>
          ${d === 'Otro' ? `<input type="text" data-detalle="${i}" placeholder="¿Cuál?" value="${esc(isMap[d] && isMap[d].detalle)}">` : ''}
          <input type="text" data-dosis="${i}" placeholder="Dosis y frecuencia (ej: 1 mg c/12 h)" value="${esc(isMap[d] && isMap[d].dosis)}">
        </div>`).join('')}
      </fieldset>
      <fieldset class="grupo"><legend>Otros datos</legend><div class="grid">
        <div class="ancho colon-caja"><label class="chk-linea"><input type="checkbox" name="colonizado" id="colonizado" value="1" ${p.colonizado ? 'checked' : ''}> <b>Paciente colonizado</b></label>
          <div id="c-germen" class="mt"><label>¿Qué germen lo coloniza? *</label><input name="germen" id="germen" value="${esc(p.germen)}" placeholder="Ej: KPC, Enterococo vancomicina resistente, SAMR…"></div></div>
        <div class="ancho"><label>Medicación de base (además de la inmunosupresión)</label><textarea name="medicacion_base" placeholder="Ej: ácido ursodesoxicólico 150 mg c/12 h, vitamina D…">${esc(p.medicacion_base)}</textarea></div>
        <div class="ancho"><label>Complicaciones (si tuvo, ¿cuáles?)</label><textarea name="complicaciones" placeholder="Ej: estenosis biliar 2021, PTLD…">${esc(p.complicaciones)}</textarea></div>
        <div><label>Esquema de vacunas</label><select name="vacunas"><option value="">Sin dato</option>${opciones(VACUNAS, p.vacunas)}</select></div>
      </div></fieldset>
      <div class="acciones"><button class="btn" type="submit">Guardar</button><a class="btn sec" href="${id ? '#/paciente/' + id : '#/pacientes'}">Cancelar</a></div>
    </form>`;
  const et = $('#etapa'), fth = $('[name=fecha_th]');
  const updColon = () => { const on = $('#colonizado').checked; $('#c-germen').classList.toggle('hidden', !on); $('#germen').required = on; };
  $('#colonizado').onchange = updColon; updColon();
  const updEtapa = () => { const pre = et.value === 'Pre-trasplante'; $('#c-fth').classList.toggle('hidden', pre); fth.required = !pre; };
  et.onchange = updEtapa; updEtapa();
  const fn = $('[name=fecha_nac]'), upd = () => $('#edad').textContent = fn.value ? '(' + edad(fn.value) + ')' : '';
  fn.oninput = upd; upd();
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const d = formData(e.target);
    d.inmunosupresion = CAT.DROGAS_IS.map((droga, i) => {
      if (!document.querySelector(`[data-droga="${droga}"]`).checked) return null;
      const det = document.querySelector(`[data-detalle="${i}"]`);
      return { droga, dosis: document.querySelector(`[data-dosis="${i}"]`).value, detalle: det ? det.value : undefined };
    }).filter(Boolean);
    try {
      if (d.etapa === 'Pre-trasplante') d.fecha_th = '';
      const r = await api(id ? 'PUT' : 'POST', '/pacientes' + (id ? '/' + id : ''), d);
      toast(r.vacunatorio ? 'Paciente guardado. Se pidió turno en el vacunatorio.' : 'Paciente guardado');
      location.hash = '#/paciente/' + (id || r.id);
    } catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Ficha del paciente
const TAB_ANTERIOR = { evolucion: 'laboratorio', controles: 'linea', especialidades: 'linea' };
async function vistaPaciente(id, tab) {
  tab = TAB_ANTERIOR[tab] || tab || 'linea';
  const { paciente: p, controles, turnos, documentos = [], resumenes = [] } = await api('GET', '/pacientes/' + id);
  const resPend = resumenes.find(r => r.estado === 'Pendiente'), resUlt = resumenes.find(r => r.estado === 'Enviado');
  const pend = turnos.filter(t => ['Solicitado', 'Confirmado'].includes(t.estado)).length;
  const ultG = controles.find(c => c.origen === 'Garrahan'), ultP = controles.find(c => c.origen === 'Provincia');
  const hace = f => f === hoy() ? 'hoy' : 'hace ' + edad(f, hoy());
  const prox = proximoTurno(turnos, p.id), pedido = turnos.find(t => t.estado === 'Solicitado');
  const sinCtrl = sinControl({ etapa: p.etapa, ultimo_control: (controles[0] || {}).fecha });
  $('#app').innerHTML = `
    <div class="card ficha">
      <div class="fila"><div><h1>${esc(p.apellido)}, ${esc(p.nombre)}</h1>
        <span class="muted">DNI ${esc(p.dni)} · ${edad(p.fecha_nac)} · ${esc(p.provincia)}</span>
        <span class="badge ${esPre(p) ? 'b-pre' : 'b-asignado'}">${esc(p.etapa || 'Post-trasplante')}${esPre(p) ? '' : ' · ' + edad(p.fecha_th)}</span></div>
        <div class="acciones">
          ${ME.esGarrahan ? `
          <button class="btn" id="b-pdf">Cargar PDF</button>
          <button class="btn sec" id="b-turno">Solicitar turno</button>
          <a class="btn sec" href="#/paciente/${id}/editar">Editar datos</a>` : `
          <a class="btn" href="#/paciente/${id}/control">+ Nuevo control</a>
          <button class="btn sec" id="b-crec">Crecimiento</button>
          <button class="btn verde" id="b-resumen">Pedir resumen del último control</button>
          <button class="btn sec" id="b-biblio">Bibliografía Lazos</button>`}
        </div></div>
      ${p.colonizado ? `<div class="alerta-colon"><b>⚠ Paciente colonizado</b>${p.germen ? ` — germen: <b>${esc(p.germen)}</b>` : ''}</div>` : ''}
      ${sinCtrl ? '<div class="aviso">Sin controles en los últimos 6 meses.</div>' : ''}
      ${resPend ? `<div class="aviso">${ME.esGarrahan ? `<b>${esc(resPend.medico_nombre || 'El médico')}</b> pidió el resumen del último control el ${fmt(resPend.creado)}. Subilo con “Cargar PDF”.` : `Pediste el resumen del último control el ${fmt(resPend.creado)}. Lazos lo va a subir a “Documentos”.`}</div>`
        : (!ME.esGarrahan && resUlt ? `<div class="ok">El resumen que pediste ya está en <a href="#/paciente/${id}/documentos">Documentos</a>.</div>` : '')}
      <div class="claves">
        <div><span>Inmunosupresión</span>${isTexto(p.inmunosupresion).map(esc).join('<br>') || '—'}</div>
        <div><span>Último control Garrahan</span>${ultG ? `<b>${fmt(ultG.fecha)}</b> <small>${hace(ultG.fecha)}</small>` : '—'}</div>
        <div><span>Último control en provincia</span>${ultP ? `<b>${fmt(ultP.fecha)}</b> <small>${hace(ultP.fecha)} · ${esc(ultP.centro)}</small>` : '—'}</div>
        <div><span>Próximo turno</span>${prox ? `<b>${fmt(prox.fecha_turno)} ${esc(prox.hora)}</b> <small>${esc(prox.lugar || '')}</small>` : pedido ? '<small>Pedido, sin confirmar</small>' : '—'}</div>
      </div>
      <details class="mas-datos"><summary>Más datos del paciente</summary>
        <div class="datos">
          <div><span>Fecha de nacimiento</span>${fmt(p.fecha_nac)}</div>
          <div><span>Sexo</span>${esc(p.sexo) || '—'}</div>
          <div><span>Fecha de trasplante</span>${esPre(p) ? 'Pre-trasplante' : `${fmt(p.fecha_th)} (edad al TH ${edad(p.fecha_nac, p.fecha_th)})`}</div>
          <div><span>Diagnóstico de base</span>${esc(p.diagnostico) || '—'}</div>
          <div><span>Médico/a referente</span>${esc(p.medico_referente) || '—'}</div>
          <div><span>Contacto</span>${esc(p.contacto) || '—'}</div>
          <div><span>Medicación de base</span>${esc(p.medicacion_base) || '—'}</div>
          <div><span>Complicaciones</span>${esc(p.complicaciones) || 'Sin complicaciones registradas'}</div>
          <div><span>Esquema de vacunas</span>${p.vacunas === 'Completo' ? '<span class="badge b-realizado">Completo</span>' : p.vacunas ? `<span class="badge b-solicitado">${esc(p.vacunas)}</span>` : '—'}</div>
        </div>
      </details>
    </div>
    <div class="tabs">
      ${[['linea', 'Línea de tiempo'], ['laboratorio', 'Laboratorio y eco'], ['turnos', `Turnos${pend ? ' (' + pend + ')' : ''}`], ['documentos', `Documentos (${documentos.length})`]]
        .map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'activo' : ''}">${t}</button>`).join('')}
    </div>
    <div id="panel"></div>`;
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => history.replaceState(null, '', '#/paciente/' + id + '/' + b.dataset.tab) || vistaPaciente(id, b.dataset.tab));
  if ($('#b-turno')) $('#b-turno').onclick = () => modalTurno(p);
  if ($('#b-biblio')) $('#b-biblio').onclick = () => toast('Bibliografía Lazos: próximamente');
  if ($('#b-pdf')) $('#b-pdf').onclick = () => modalCargarPdf(p, async tipo => { await vistaPaciente(id, tipo === 'control' ? 'linea' : 'documentos'); actualizarAvisoResumenes(); });
  if ($('#b-crec')) $('#b-crec').onclick = () => modalCrecimiento(p, controles);
  if ($('#b-resumen')) $('#b-resumen').onclick = async () => {
    try {
      await api('POST', `/pacientes/${id}/resumen`, {});
      await vistaPaciente(id, tab);
      modal(`<h2>Resumen pedido</h2><p>Lazos Garrahan ya tiene el aviso. Cuando suba el resumen, lo vas a ver en la pestaña “Documentos” de este paciente.</p>
        <p class="muted">Si querés, avisales también por WhatsApp.</p>
        <div class="acciones mt"><a class="btn verde" target="_blank" rel="noopener" href="${esc(linkWa(WPP_LAZOS, `Hola, necesito que me envíes el resumen del último control en Garrahan de ${p.apellido}, ${p.nombre}, DNI ${p.dni}.`))}">Avisar por WhatsApp</a>
        <button class="btn sec" data-cerrar>Listo</button></div>`);
    } catch (e) { alert(e.message); }
  };

  const panel = $('#panel'), recargar = t => vistaPaciente(id, t || tab);
  if (tab === 'linea') panelLinea(panel, p, { controles, turnos, documentos, resumenes }, recargar);
  if (tab === 'laboratorio') panelLaboratorio(panel, controles);
  if (tab === 'turnos') {
    const proximos = turnos.filter(t => t.estado === 'Solicitado' || (t.estado === 'Confirmado' && t.fecha_turno >= hoy()))
      .sort((a, b) => (a.estado === 'Solicitado' ? '0' : '1' + a.fecha_turno + a.hora).localeCompare(b.estado === 'Solicitado' ? '0' : '1' + b.fecha_turno + b.hora));
    const anteriores = turnos.filter(t => !proximos.includes(t));
    panel.innerHTML = `<h3>Próximos</h3>${proximos.length ? tablaTurnos(proximos, false) : '<div class="card muted">No hay turnos pendientes.</div>'}
      ${anteriores.length ? `<h3 class="mt">Anteriores</h3>${tablaTurnos(anteriores, false)}` : ''}`;
    enlazarTurnos(panel, () => recargar('turnos'), turnos, p);
  }
  if (tab === 'documentos') panelDocumentos(panel, p, documentos, () => recargar('documentos'));
  if (AVISO) {
    const c = AVISO; AVISO = null;
    modal(`<h2>Control guardado</h2><p>Avisale al equipo de Lazos que cargaste este control:</p>
      <div class="acciones mt">${botonWpp(p, c)}<button class="btn sec" data-cerrar>Ahora no</button></div>`);
  }
}

// Línea de tiempo: todo lo que pasó con el paciente, de lo más reciente a lo más antiguo
function panelLinea(panel, p, { controles, turnos, documentos, resumenes }, recargar) {
  // Solo los controles realizados en la provincia
  const ev = controles.filter(c => c.origen === 'Provincia' && !c.pdf_url).map(c => ({ f: c.fecha, o: c.creado || '', k: 'control', c }));
  ev.sort((a, b) => (b.f + b.o).localeCompare(a.f + a.o));
  const filtros = [['todo', 'Todo'], ['control', 'Controles'], ['turno', 'Turnos'], ['doc', 'Documentos y resúmenes']];
  const grupo = e => e.k === 'control' ? 'control' : e.k === 'turno' ? 'turno' : 'doc';
  const tarjeta = e => {
    if (e.k === 'control' && e.c.pdf_url) { const c = e.c; return `<div class="item item-pdf">
      <div class="fila"><div><b>${fmt(c.fecha)}</b> <span class="badge b-garrahan-pdf">Control Garrahan</span> <span class="muted">en PDF${c.pdf_nombre ? ' · ' + esc(c.pdf_nombre) : ''}</span></div>
      <div class="acciones noprint"><a class="btn chico violeta" target="_blank" rel="noopener" href="${esc(c.pdf_url)}">Ver PDF</a>
      ${ME.rol === 'admin' ? `<button class="btn chico peligro" data-del-pdf="${esc(c.documento_id)}">Eliminar</button>` : ''}</div></div></div>`; }
    if (e.k === 'control') { const c = e.c; return `<div class="item ${c.origen === 'Provincia' ? 'item-prov' : ''}">
      <div class="fila"><div><b>${fmt(c.fecha)}</b> ${badge(c.origen === 'Garrahan' ? 'Garrahan' : 'Provincia')} <span class="muted">Control · ${esc(c.centro)}${c.cargado_por_nombre ? ' · ' + esc(c.cargado_por_nombre) : ''}</span></div>
      ${(c.cargado_por === ME.id || ME.rol === 'admin' || ME.editaTodo) ? `<div class="acciones noprint">${c.origen === 'Provincia' && !ME.esGarrahan ? botonWpp(p, c, true) : ''}<a class="btn chico sec" href="#/paciente/${esc(p.id)}/control/${esc(c.id)}">Editar</a><button class="btn chico peligro" data-del="${esc(c.id)}">Eliminar</button></div>` : ''}</div>
      ${detalleControl(c)}
      ${c.origen === 'Provincia' ? `<div class="acciones mt noprint"><button class="btn chico" data-hc="${esc(c.id)}">Resumen de HC</button></div>` : ''}</div>`; }
    if (e.k === 'doc') { const d = e.d; return `<div class="item tl-chico"><div class="fila"><div><b>${fmt(d.creado)}</b> <span class="badge b-garrahan-pdf">Documento</span> ${esc(d.nombre)}</div>
      <div class="acciones"><a class="btn chico violeta" target="_blank" rel="noopener" href="${esc(d.url)}">Ver PDF</a></div></div></div>`; }
    if (e.k === 'turno') { const t = e.t; return `<div class="item tl-chico"><div class="fila"><div><b>${t.fecha_turno ? fmt(t.fecha_turno) : fmt(t.creado)}</b>
      <span class="badge ${esIntercurrencia(t) ? 'b-urgente' : 'b-asignado'}">Turno · ${esc(t.tipo === 'Seguimiento' ? 'Nuevo control' : t.tipo || 'Nuevo control')}</span> ${badge(t.estado)}
      <span class="muted">${t.fecha_turno ? `${esc(t.hora)} a ${esc(finFranja(t.hora))}${t.lugar ? ' · ' + esc(t.lugar) : ''}` : 'pedido' + (t.fecha_aprox ? ' · fecha aproximada: ' + esc(t.fecha_aprox) : '')}${t.medico_nombre ? ' · ' + esc(t.medico_nombre) : ''}</span></div>
      <div class="acciones"><button class="btn chico sec" data-ir="turnos">Ver turno</button></div></div>
      ${t.pedido || t.observaciones ? `<div class="muted mt">${esc(t.pedido || '')}${t.pedido && t.observaciones ? ' · ' : ''}${esc(t.observaciones || '')}</div>` : ''}</div>`; }
    if (e.k === 'resumen') return `<div class="item tl-chico"><b>${fmt(e.r.creado)}</b> <span class="badge b-solicitado">Resumen</span> ${esc(e.r.medico_nombre || 'El médico')} pidió el resumen del último control</div>`;
    if (e.k === 'resumen-ok') return `<div class="item tl-chico"><b>${fmt(e.r.atendido)}</b> <span class="badge b-realizado">Resumen</span> Lazos Garrahan envió el resumen <a href="#/paciente/${esc(p.id)}/documentos">(ver en Documentos)</a></div>`;
    return '';
  };
  const pintar = filtro => {
    const xs = ev.filter(e => filtro === 'todo' || grupo(e) === filtro);
    let mes = '', html = '';
    for (const e of xs) {
      const m = (e.f || '').slice(0, 7);
      if (m !== mes) { mes = m; const [a, mm] = m.split('-'); html += `<h3 class="tl-mes">${mm ? MESES[+mm - 1] + ' ' + a : 'Sin fecha'}</h3>`; }
      html += `<div class="tl-ev tl-${grupo(e)}">${tarjeta(e)}</div>`;
    }
    $('#tl-cuerpo').innerHTML = html || '<div class="card muted">Todavía no hay controles realizados en la provincia.</div>';
    enlazar();
  };
  panel.innerHTML = `<p class="muted">Controles realizados en la provincia, del más reciente al más antiguo. Los controles Garrahan en PDF están en “Laboratorio y eco” y en “Documentos”.</p>
    <div class="linea" id="tl-cuerpo"></div>`;
  const enlazar = () => {
    panel.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => { history.replaceState(null, '', '#/paciente/' + p.id + '/turnos'); recargar('turnos'); });
    panel.querySelectorAll('[data-hc]').forEach(b => b.onclick = () => modalResumenHC(p, controles.find(c => String(c.id) === b.dataset.hc)));
    panel.querySelectorAll('[data-del-pdf]').forEach(b => b.onclick = async () => {
      if (!await confirmar('¿Eliminar este control en PDF? Se borra también el archivo.')) return;
      try { await api('DELETE', '/documentos/' + b.dataset.delPdf); toast('Control eliminado'); recargar('linea'); } catch (e) { alert(e.message); }
    });
    panel.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!await confirmar('¿Eliminar este control?')) return;
      try { await api('DELETE', `/pacientes/${p.id}/controles/${b.dataset.del}`); toast('Control eliminado'); recargar('linea'); } catch (e) { alert(e.message); }
    });
  };
  pintar('todo');
}

// Laboratorio y eco: gráficos de tendencia + tabla de evolución
const TEND_DEF = ['ggt', 'gpt', 'bt', 'tacrolimus'];
let TEND_SEL = null;
function panelLaboratorio(panel, controles) {
  const conValores = controles.filter(c => !c.pdf_url);
  const params = LAB.slice(1).flatMap(([, cs]) => cs).filter(([k]) => conValores.some(c => c.lab && c.lab[k] != null));
  if (!TEND_SEL) TEND_SEL = TEND_DEF.slice();
  const sel = () => TEND_SEL.filter(k => params.some(([x]) => x === k));
  panel.innerHTML = `${params.length ? `<div class="card"><h3>Tendencias</h3>
      <div class="chips">${params.map(([k, l]) => `<label class="chip"><input type="checkbox" value="${k}" ${TEND_SEL.includes(k) ? 'checked' : ''} class="tend-k"> ${esc(l)}</label>`).join('')}</div>
      <div id="tend" class="crec-grid mt"></div>
      <p class="muted">Puntos azules: Garrahan · verdes: provincia. Tocá un punto para ver el valor.</p></div>` : ''}
    <div class="mt">${tablaEvolucion(controles)}</div>`;
  const graficar = () => {
    const ks = sel();
    $('#tend').innerHTML = ks.length ? ks.map(k => {
      const [, l, u] = params.find(([x]) => x === k);
      const pts = conValores.filter(c => c.lab && c.lab[k] != null).map(c => ({ x: new Date(c.fecha + 'T00:00').getTime() / 864e5, y: c.lab[k], fecha: c.fecha, origen: c.origen })).sort((a, b) => a.x - b.x);
      return graficoCrec(l, u, pts, { fechas: true });
    }).join('') : '<p class="muted">Elegí qué valores graficar.</p>';
  };
  panel.querySelectorAll('.tend-k').forEach(ch => ch.onchange = () => {
    TEND_SEL = [...panel.querySelectorAll('.tend-k:checked')].map(x => x.value); graficar();
  });
  if ($('#tend')) graficar();
}

// ============================================================ Seguimiento de crecimiento
function graficoCrec(titulo, unidad, pts, o = {}) {
  if (!pts.length) return `<div class="crec-graf"><h3>${titulo}</h3><p class="muted">Sin datos cargados.</p></div>`;
  const W = 560, H = 210, ml = 44, mr = 14, mt = 12, mb = 32;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (o.fechas) { if (x1 - x0 < 30) { x0 -= 15; x1 += 15; } } else if (x1 - x0 < 1) { x0 = Math.max(0, x0 - 0.5); x1 = x0 + 1; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = Math.max((y1 - y0) * 0.15, y1 * 0.05, 1); y0 = Math.max(0, y0 - pad); y1 = y1 + pad;
  const sx = x => ml + (x - x0) / (x1 - x0) * (W - ml - mr), sy = y => H - mb - (y - y0) / (y1 - y0) * (H - mt - mb);
  const paso = v => { const r = v / 4, p10 = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 5, 10].map(m => m * p10).find(m => m >= r) || r; };
  const py = paso(y1 - y0), ty = []; for (let v = Math.ceil(y0 / py) * py; v <= y1; v += py) ty.push(+v.toFixed(2));
  let tx = [];
  if (o.fechas) tx = [0, 1, 2, 3].map(i => x0 + (x1 - x0) * i / 3);
  else { const px = (x1 - x0) > 6 ? 2 : (x1 - x0) > 2.5 ? 1 : 0.5; for (let v = Math.ceil(x0 / px) * px; v <= x1 + 1e-9; v += px) tx.push(+v.toFixed(2)); }
  const etX = v => { if (!o.fechas) return String(v).replace('.', ','); const d = new Date(v * 864e5); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getFullYear()).slice(2)}`; };
  const linea = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
  return `<div class="crec-graf"><h3>${titulo} <span class="unidad">${unidad}</span></h3>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${titulo} ${o.fechas ? 'a lo largo del tiempo' : 'según la edad'}">
      ${ty.map(v => `<line x1="${ml}" x2="${W - mr}" y1="${sy(v)}" y2="${sy(v)}" class="g-grid"/><text x="${ml - 6}" y="${sy(v) + 4}" text-anchor="end" class="g-txt">${String(v).replace('.', ',')}</text>`).join('')}
      ${tx.map((v, i) => `<text x="${sx(v)}" y="${H - mb + 18}" text-anchor="${o.fechas ? (i === 0 ? 'start' : i === tx.length - 1 ? 'end' : 'middle') : 'middle'}" class="g-txt">${etX(v)}</text>`).join('')}
      ${o.fechas ? '' : `<text x="${W - mr}" y="${H - 2}" text-anchor="end" class="g-txt">edad (años)</text>`}
      <path d="${linea}" class="g-linea"/>
      ${pts.map(p => `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="4.5" class="g-punto ${p.origen === 'Provincia' ? 'g-prov' : ''}"><title>${fmt(p.fecha)}${o.fechas ? '' : ' · ' + edadTexto(p.x)}: ${String(p.y).replace('.', ',')} ${unidad}</title></circle>`).join('')}
    </svg></div>`;
}
const edadTexto = anios => { const m = Math.round(anios * 12); return m < 24 ? m + ' meses' : Math.floor(m / 12) + ' a ' + (m % 12 ? (m % 12) + ' m' : ''); };
function modalCrecimiento(p, controles) {
  const nac = new Date(p.fecha_nac + 'T00:00');
  const filas = controles.filter(c => c.lab && (c.lab.peso != null || c.lab.talla != null || c.lab.pc != null))
    .map(c => ({ fecha: c.fecha, origen: c.origen, x: (new Date(c.fecha + 'T00:00') - nac) / (365.25 * 864e5), peso: c.lab.peso, talla: c.lab.talla, pc: c.lab.pc }))
    .sort((a, b) => a.x - b.x);
  const serie = k => filas.filter(f => f[k] != null).map(f => ({ x: f.x, y: f[k], fecha: f.fecha, origen: f.origen }));
  const imc = f => f.peso != null && f.talla ? (f.peso / Math.pow(f.talla / 100, 2)).toFixed(1).replace('.', ',') : '';
  const coma = v => v == null ? '' : String(v).replace('.', ',');
  document.querySelector('.modal-box').classList.add('ancho');
  modal(`<h2>Seguimiento de crecimiento</h2><p class="muted">${esc(p.apellido)}, ${esc(p.nombre)} · ${esc(p.sexo || 'sexo sin dato')} · nacimiento ${fmt(p.fecha_nac)}</p>
    ${!filas.length ? '<div class="aviso">Todavía no hay controles con peso, talla o perímetro cefálico.</div>' : `
    <div class="crec-grid">${graficoCrec('Peso', 'kg', serie('peso'))}${graficoCrec('Talla', 'cm', serie('talla'))}${graficoCrec('Perímetro cefálico', 'cm', serie('pc'))}</div>
    <p class="muted">Puntos azules: controles en Garrahan · verdes: controles en provincia. Tocá un punto para ver el valor.</p>
    <div class="tabla-scroll mt"><table><thead><tr><th>Fecha</th><th>Edad</th><th>Peso (kg)</th><th>Talla (cm)</th><th>PC (cm)</th><th>IMC</th></tr></thead><tbody>
      ${filas.slice().reverse().map(f => `<tr><td>${fmt(f.fecha)}</td><td class="nw">${edadTexto(f.x)}</td><td>${coma(f.peso)}</td><td>${coma(f.talla)}</td><td>${coma(f.pc)}</td><td>${imc(f)}</td></tr>`).join('')}
    </tbody></table></div>`}
    <div class="crec-ref mt"><b>Comparar con las referencias de la SAP</b><br>
      Usá la <i>Guía para la evaluación del crecimiento físico</i> (SAP, 2013) o la calculadora LMS del Servicio de Crecimiento y Desarrollo del Garrahan.
      <div class="acciones mt"><a class="btn chico sec" target="_blank" rel="noopener" href="https://www.sap.org.ar">Sociedad Argentina de Pediatría</a>
      <a class="btn chico sec" target="_blank" rel="noopener" href="https://www.garrahan.gov.ar/PDFS/crecimiento_y_desarrollo/manuallmsgrowth.pdf">Calculadora LMS del Garrahan (instructivo)</a></div></div>
    <div class="acciones mt"><button class="btn" data-cerrar>Cerrar</button></div>`);
}

// ============================================================ Notificaciones
const ICONO_NOTIF = { control: 'Control', turno: 'Turno', documento: 'PDF', resumen: 'Resumen', especialidad: 'Especialidad', paciente: 'Paciente' };
async function vistaNotificaciones() {
  const ns = await api('GET', '/notificaciones');
  const sinLeer = ns.filter(n => !n.leida).length;
  $('#app').innerHTML = `<div class="fila"><div><h1>Notificaciones</h1><div class="muted">${ME.esGarrahan ? 'Todo lo que envían y cargan los médicos de la red.' : 'Todo lo que te envía y carga Lazos Garrahan.'}</div></div>
    ${sinLeer ? '<button class="btn sec" id="not-todas">Marcar todas como leídas</button>' : ''}</div>
    ${ns.length ? `<div class="notif-lista mt">${ns.map(n => `<button class="notif-item ${n.leida ? '' : 'nueva'}" data-not="${esc(n.id)}" data-link="${esc(n.link || '')}">
        <span class="notif-tipo t-${esc(n.tipo || 'otro')}">${esc(ICONO_NOTIF[n.tipo] || 'Aviso')}</span>
        <span class="notif-txt">${esc(n.texto)}<small>${fmt(n.creado)}</small></span>${n.leida ? '' : '<span class="notif-punto" aria-label="sin leer"></span>'}</button>`).join('')}</div>`
      : '<div class="card muted mt">Todavía no hay notificaciones.</div>'}`;
  document.querySelectorAll('[data-not]').forEach(b => b.onclick = async () => {
    try { await api('POST', '/notificaciones/leer', { id: b.dataset.not }); } catch (e) { /* igual se abre */ }
    if (b.dataset.link) location.hash = b.dataset.link; else vistaNotificaciones();
    actualizarNotificaciones();
  });
  if ($('#not-todas')) $('#not-todas').onclick = async () => { await api('POST', '/notificaciones/leer', {}); await vistaNotificaciones(); actualizarNotificaciones(); };
}

// ============================================================ Subir resumen (pedidos de los médicos)
async function vistaResumenes() {
  const rs = await api('GET', '/resumenes');
  const pend = rs.filter(r => r.estado === 'Pendiente'), env = rs.filter(r => r.estado === 'Enviado').slice(0, 30);
  $('#app').innerHTML = `<h1>Subir resumen</h1><p class="muted">Pedidos de resumen del último control que hicieron los médicos referentes. Al subir el PDF, el pedido queda como enviado y el médico lo ve en “Documentos”.</p>
    <h2>Pendientes (${pend.length})</h2>
    ${pend.length ? `<div class="tabla-scroll"><table class="stack"><thead><tr><th>Paciente</th><th>Pedido por</th><th>Fecha del pedido</th><th></th></tr></thead><tbody>
      ${pend.map(r => `<tr><td><a href="#/paciente/${esc(r.patient_id)}"><b>${esc(r.apellido)}, ${esc(r.nombre)}</b></a><br><span class="muted">DNI ${esc(r.dni)}</span></td>
        <td>${esc(r.medico_nombre || '—')}<br><span class="muted">${esc(r.provincia || '')}</span></td><td>${fmt(r.creado)}</td>
        <td><label class="btn chico" for="up-${esc(r.id)}">Subir PDF</label><input type="file" id="up-${esc(r.id)}" data-pid="${esc(r.patient_id)}" accept="application/pdf" class="hidden subir-res"></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card muted">No hay pedidos pendientes.</div>'}
    <h2>Enviados</h2>
    ${env.length ? `<div class="tabla-scroll"><table class="stack"><thead><tr><th>Paciente</th><th>Pedido por</th><th>Pedido</th><th>Enviado</th></tr></thead><tbody>
      ${env.map(r => `<tr><td><a href="#/paciente/${esc(r.patient_id)}/documentos">${esc(r.apellido)}, ${esc(r.nombre)}</a></td><td>${esc(r.medico_nombre || '—')}</td><td>${fmt(r.creado)}</td><td>${fmt(r.atendido)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card muted">Todavía no se enviaron resúmenes.</div>'}`;
  document.querySelectorAll('.subir-res').forEach(inp => inp.onchange = async () => {
    const a = inp.files[0]; if (!a) return;
    if (a.type !== 'application/pdf' && !/\.pdf$/i.test(a.name)) return alert('Solo se aceptan archivos PDF.');
    if (a.size > 8 * 1024 * 1024) return alert('El archivo supera los 8 MB.');
    toast('Subiendo resumen…');
    try { await subirDocumento(inp.dataset.pid, a); toast('Resumen enviado'); await vistaResumenes(); actualizarAvisoResumenes(); } catch (e) { alert(e.message); }
  });
}

// ============================================================ Documentos (PDF que sube Lazos Garrahan)
async function subirDocumento(pid, archivo, extra) {
  extra = extra || {};
  if (typeof STORE !== 'undefined' && STORE.subirDocumento) return STORE.subirDocumento(pid, archivo, extra);
  const r = await fetch(`/api/pacientes/${pid}/documentos`, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/pdf', 'X-Lazos': '1', 'X-Nombre': encodeURIComponent(archivo.name), 'X-Tipo': extra.tipo || 'documento', 'X-Fecha': extra.fecha || '' }, body: archivo });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'No se pudo subir el archivo');
  return d;
}
// Lazos Garrahan: cargar un control en PDF o un resumen / documento
function modalCargarPdf(p, despues) {
  modal(`<h2>Cargar PDF</h2><p class="muted">${esc(p.apellido)}, ${esc(p.nombre)}</p><form id="fm">
    <label>¿Qué vas a cargar?</label>
    <div class="seg">
      <input type="radio" name="tipo" id="tp-c" value="control" checked><label class="n" for="tp-c">Control Garrahan</label>
      <input type="radio" name="tipo" id="tp-d" value="documento"><label class="n" for="tp-d">Resumen u otro documento</label>
    </div>
    <div class="mt" id="c-fecha-pdf"><label>Fecha del control *</label><input type="date" name="fecha" max="${hoy()}" value="${hoy()}"></div>
    <div class="mt"><label>Archivo PDF * <span class="unidad">(hasta 8 MB)</span></label><input type="file" name="archivo" accept="application/pdf" required></div>
    <div class="acciones mt"><button class="btn" type="submit">Subir</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
  const f = $('#fm');
  const upd = () => { const c = f.elements.tipo.value === 'control'; $('#c-fecha-pdf').classList.toggle('hidden', !c); f.elements.fecha.required = c; };
  f.querySelectorAll('[name=tipo]').forEach(r => r.onchange = upd); upd();
  f.onsubmit = async e => {
    e.preventDefault();
    const a = f.elements.archivo.files[0], tipo = f.elements.tipo.value;
    if (!a) return mostrarError(f, new Error('Elegí el archivo PDF'));
    if (a.type !== 'application/pdf' && !/\.pdf$/i.test(a.name)) return mostrarError(f, new Error('Solo se aceptan archivos PDF.'));
    if (a.size > 8 * 1024 * 1024) return mostrarError(f, new Error('El archivo supera los 8 MB.'));
    f.querySelector('button[type=submit]').disabled = true; f.querySelector('button[type=submit]').textContent = 'Subiendo…';
    try {
      await subirDocumento(p.id, a, { tipo, fecha: tipo === 'control' ? f.elements.fecha.value : '' });
      cerrarModal(); toast(tipo === 'control' ? 'Control Garrahan cargado' : 'Documento cargado'); await despues(tipo);
    } catch (err) { f.querySelector('button[type=submit]').disabled = false; f.querySelector('button[type=submit]').textContent = 'Subir'; mostrarError(f, err); }
  };
}

// "Resumen de HC": texto listo para copiar y pegar en la historia clínica
function textoResumenHC(p, c) {
  const valores = campos => campos.filter(([k]) => c.lab && c.lab[k] != null).map(([k, l, u]) => `${l} ${String(c.lab[k]).replace('.', ',')}${u ? ' ' + u : ''}`);
  const antropo = valores(LAB[0][1]), lab = LAB.slice(1).map(([, campos]) => valores(campos)).flat();
  const eco = ECO.filter(([k]) => c.eco && c.eco[k]).map(([k, l]) => `${l} ${c.eco[k].toLowerCase()}`);
  if (c.eco && c.eco.bazo_cm != null) eco.push(`bazo de ${String(c.eco.bazo_cm).replace('.', ',')} cm`);
  if (c.eco && c.eco.observaciones) eco.push(c.eco.observaciones);
  const lugar = c.medico_centro || (c.centro ? 'hospital de ' + c.centro : 'el hospital de origen');
  const medico = c.cargado_por_nombre ? `Dr/a. ${c.cargado_por_nombre}` : 'el médico referente';
  return `Me comunico con ${lugar}, ${medico}, por paciente ${p.apellido}, ${p.nombre} (DNI ${p.dni}), quien concurre a control el día ${fmt(c.fecha)}.\n` +
    (antropo.length ? `Antropometría: ${antropo.join(', ')}.\n` : '') +
    `Laboratorio: ${lab.length ? lab.join(', ') + '.' : 'no informado.'}\n` +
    `Ecografía: ${eco.length ? eco.join(', ') + '.' : 'no informada.'}\n` +
    (c.observaciones ? `Observaciones: ${c.observaciones}\n` : '') +
    `Conducta: `;
}
function modalResumenHC(p, c) {
  modal(`<h2>Resumen de HC</h2><p class="muted">Control del ${fmt(c.fecha)} · ${esc(c.centro)}. Completá la conducta y copialo a la historia clínica.</p>
    <textarea id="hc-texto" class="hc-texto">${esc(textoResumenHC(p, c))}</textarea>
    <div class="acciones mt"><button class="btn" id="hc-copiar">Copiar texto</button><button class="btn sec" data-cerrar>Cerrar</button><span id="hc-estado" class="muted"></span></div>`);
  const ta = $('#hc-texto');
  ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  $('#hc-copiar').onclick = async () => {
    try { await navigator.clipboard.writeText(ta.value); $('#hc-estado').textContent = 'Copiado. Ya lo podés pegar en la historia clínica.'; }
    catch (e) { ta.select(); try { document.execCommand('copy'); $('#hc-estado').textContent = 'Copiado.'; } catch (e2) { $('#hc-estado').textContent = 'Seleccioné el texto: copialo con Ctrl+C (o mantené apretado en el celular).'; } }
  };
}

function panelDocumentos(panel, p, docs, recargar) {
  panel.innerHTML = `${ME.rol === 'admin' ? `<div class="acciones"><label class="btn" for="doc-archivo">+ Subir PDF</label>
      <input type="file" id="doc-archivo" accept="application/pdf" class="hidden"><span id="doc-estado" class="muted"></span></div>` : ''}
    <p class="muted mt">Resúmenes de control y otros documentos del paciente en PDF. Los sube Lazos Garrahan; el médico de la provincia los puede ver.</p>
    ${docs.length ? `<div class="tabla-scroll"><table><thead><tr><th>Documento</th><th>Subido</th><th></th></tr></thead><tbody>
      ${docs.map(d => `<tr><td><b>${esc(d.nombre)}</b>${d.tamano ? ` <span class="muted">(${Math.max(1, Math.round(d.tamano / 1024))} KB)</span>` : ''}</td><td>${fmt(d.creado)}</td>
        <td><div class="acciones"><a class="btn chico" target="_blank" rel="noopener" href="${esc(d.url)}">Ver PDF</a>
        ${ME.rol === 'admin' ? `<button class="btn chico peligro" data-borrar-doc="${esc(d.id)}">Borrar</button>` : ''}</div></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card muted">Todavía no hay documentos.</div>'}`;
  const inp = $('#doc-archivo');
  if (inp) inp.onchange = async () => {
    const a = inp.files[0]; if (!a) return;
    if (a.type !== 'application/pdf' && !/\.pdf$/i.test(a.name)) { $('#doc-estado').textContent = 'Solo se aceptan archivos PDF.'; return; }
    if (a.size > 8 * 1024 * 1024) { $('#doc-estado').textContent = 'El archivo supera los 8 MB.'; return; }
    $('#doc-estado').textContent = 'Subiendo…';
    try { await subirDocumento(p.id, a); toast('Documento subido'); recargar(); } catch (e) { $('#doc-estado').textContent = e.message; }
  };
  panel.querySelectorAll('[data-borrar-doc]').forEach(b => b.onclick = async () => {
    if (!await confirmar('¿Borrar este documento? No se puede deshacer.')) return;
    try { await api('DELETE', '/documentos/' + b.dataset.borrarDoc); toast('Documento borrado'); recargar(); } catch (e) { alert(e.message); }
  });
}

function detalleControl(c) {
  let h = '';
  for (const [grupo, campos] of LAB) {
    const vals = campos.filter(([k]) => c.lab[k] != null);
    if (vals.length) h += `<div class="mt"><b>${grupo}:</b> ${vals.map(([k, l, u]) => `${l} <b>${c.lab[k]}</b> ${u}`).join(' · ')}</div>`;
  }
  const eco = ECO.filter(([k]) => c.eco[k]);
  if (eco.length || c.eco.observaciones) {
    h += `<div class="mt"><b>Ecografía abdominal:</b> ${eco.map(([k, l]) => `${l}: <span class="${c.eco[k] === 'Anormal' ? 'anormal' : ''}">${c.eco[k]}</span>`).join(' · ')}
      ${c.eco.bazo_cm != null ? ` · Tamaño del bazo: <b>${c.eco.bazo_cm} cm</b>` : ''}
      ${c.eco.observaciones ? `<pre>${esc(c.eco.observaciones)}</pre>` : ''}</div>`;
  }
  if (c.observaciones) h += `<div class="mt"><b>Observaciones:</b><pre>${esc(c.observaciones)}</pre></div>`;
  return h;
}

function tablaEvolucion(todos) {
  if (!todos.length) return `<div class="card muted">Todavía no hay controles.${ME.esGarrahan ? ' Los cargan los médicos referentes.' : ' Usá “+ Nuevo control” para cargar el primero.'}</div>`;
  const pdfs = todos.filter(c => c.pdf_url), controles = todos.filter(c => !c.pdf_url);
  const listaPdf = pdfs.length ? `<div class="pdf-lista"><b>Controles Garrahan en PDF:</b> ${pdfs.map(c => `<a class="btn chico violeta" target="_blank" rel="noopener" href="${esc(c.pdf_url)}">${fmt(c.fecha)} · Ver PDF</a>`).join(' ')}</div>` : '';
  if (!controles.length) return listaPdf + '<div class="card muted mt">Todavía no hay controles con valores cargados.</div>';
  const cols = controles.slice(0, 30); // más recientes primero
  let filas = '';
  for (const [grupo, campos] of LAB) {
    const usados = campos.filter(([k]) => cols.some(c => c.lab[k] != null));
    if (!usados.length) continue;
    filas += `<tr class="sec"><td colspan="${cols.length + 1}">${grupo}</td></tr>`;
    filas += usados.map(([k, l, u]) => `<tr><td>${l} <span class="unidad">${u}</span></td>${cols.map((c, i) => {
      const v = c.lab[k]; if (v == null) return '<td></td>';
      const ant = cols.slice(i + 1).find(x => x.lab[k] != null), pa = ant ? ant.lab[k] : null;
      const fl = pa != null && pa !== 0 && Math.abs(v - pa) / Math.abs(pa) >= 0.1 ? (v > pa ? '<span class="flecha sube" title="Subió respecto del control anterior">↑</span>' : '<span class="flecha baja" title="Bajó respecto del control anterior">↓</span>') : '';
      return `<td>${String(v).replace('.', ',')}${fl}</td>`;
    }).join('')}</tr>`).join('');
  }
  const ecoUsados = ECO.filter(([k]) => cols.some(c => c.eco[k]));
  if (ecoUsados.length || cols.some(c => c.eco.bazo_cm != null)) {
    filas += `<tr class="sec"><td colspan="${cols.length + 1}">Ecografía abdominal</td></tr>`;
    filas += ecoUsados.map(([k, l]) => `<tr><td>${l}</td>${cols.map(c => `<td>${c.eco[k] ? `<span class="badge ${claseBadge(c.eco[k])}">${c.eco[k]}</span>` : ''}</td>`).join('')}</tr>`).join('');
    if (cols.some(c => c.eco.bazo_cm != null)) filas += `<tr><td>Tamaño del bazo <span class="unidad">cm</span></td>${cols.map(c => `<td>${c.eco.bazo_cm != null ? c.eco.bazo_cm : ''}</td>`).join('')}</tr>`;
  }
  return `${listaPdf}<div class="tabla-scroll"><table class="evol"><thead><tr><th>Parámetro</th>
    ${cols.map(c => `<th>${fmt(c.fecha)}<br><span class="badge ${claseBadge(c.origen)}">${c.origen === 'Garrahan' ? 'Garrahan' : esc(c.centro)}</span></th>`).join('')}
    </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="muted">Columnas de la más reciente a la más antigua. Azul = Garrahan · Verde = provincia. ↑ ↓ = cambio de 10 % o más respecto del control anterior.</p>`;
}

// ============================================================ Dictado del laboratorio
// Nombres con que se puede decir cada valor (sin tildes, en minúscula)
const ALIAS_LAB = {
  peso: ['peso'], talla: ['talla', 'altura', 'estatura'], pc: ['perimetro cefalico', 'perimetro craneal', 'perimetro craneano', 'pc'],
  bt: ['bilirrubina total', 'bili total', 'bt'], bd: ['bilirrubina directa', 'bili directa', 'bd'],
  got: ['got', 'ast', 'tgo', 'transaminasa oxalacetica'], gpt: ['gpt', 'alt', 'tgp', 'transaminasa piruvica'],
  fal: ['fosfatasa alcalina', 'fosfatasa', 'fal'], ggt: ['gamma glutamil transpeptidasa', 'gamma glutamil', 'gammaglutamil', 'gamma gt', 'gama gt', 'ggt', 'gegete'],
  rin: ['rin', 'inr', 'kin'], albumina: ['albumina'],
  hb: ['hemoglobina', 'hb'], hto: ['hematocrito', 'hto'], gb: ['globulos blancos', 'blancos', 'leucocitos', 'gb'],
  neutrofilos: ['neutrofilos'], linfocitos: ['linfocitos'], plaquetas: ['plaquetas'],
  urea: ['urea'], creatinina: ['creatinina', 'creatininemia'],
  na: ['sodio', 'na'], k: ['potasio', 'k'], cl: ['cloro', 'cl'], ca: ['calcio', 'ca'], mg: ['magnesio'], p: ['fosforo'],
  ph: ['ph', 'pe hache'], hco3: ['bicarbonato', 'hco3'],
  tacrolimus: ['tacrolimus', 'tacrolimo', 'tacro', 'fk'], ciclosporina: ['ciclosporina'], everolimus: ['everolimus'], sirolimus: ['sirolimus']
};
const ALIAS_ECO = { arteria_hepatica: ['arteria hepatica'], vena_porta: ['vena porta', 'porta'], vsh: ['venas suprahepaticas', 'suprahepaticas', 'vsh'],
  via_biliar: ['via biliar', 'vias biliares'], liquido_libre: ['liquido libre'], bazo: ['bazo'] };
const CONTEOS = ['gb', 'neutrofilos', 'linfocitos', 'plaquetas'];
const NUM_PAL = { cero: 0, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const sinTildes = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
function leerDictado(texto) {
  let t = ' ' + sinTildes(String(texto).toLowerCase()) + ' ';
  t = t.replace(/\b(cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/g, m => NUM_PAL[m]);
  t = t.replace(/(\d)\s*(?:coma|punto)\s*(\d)/g, '$1,$2');
  const lab = {}, eco = {};
  const esc_ = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const numero = (txt, conteo) => {
    let n = txt.replace(/\s/g, '');
    if (conteo && /^\d{1,3}([.,]\d{3})+$/.test(n)) n = n.replace(/[.,]/g, '');   // 210.000 plaquetas
    else n = n.replace(',', '.');
    const v = Number(n); return isFinite(v) ? v : null;
  };
  for (const [k, nombres] of Object.entries(ALIAS_LAB)) {
    const re = new RegExp('(?:^|[^a-z0-9])(?:' + nombres.map(esc_).join('|') + ')\\s*(?:de|es|en|:|=)?\\s*(\\d+(?:[.,]\\d+)*)(\\s*mil\\b)?', 'g');
    let m, v = null;
    while ((m = re.exec(t))) { v = numero(m[1], CONTEOS.includes(k)); if (v !== null && m[2]) v *= 1000; }
    if (v !== null) lab[k] = v;
  }
  for (const [k, nombres] of Object.entries(ALIAS_ECO)) {
    const re = new RegExp('(?:^|[^a-z0-9])(?:' + nombres.map(esc_).join('|') + ')\\s*(?:es|:)?\\s*(normal|anormal|alterad[oa]s?|patologic[oa]s?|dilatad[oa]s?|presente|ausente|sin liquido|con liquido)', 'g');
    let m; while ((m = re.exec(t))) eco[k] = /^(normal|ausente|sin liquido)$/.test(m[1]) ? 'Normal' : 'Anormal';
  }
  const bz = /(?:^|[^a-z])bazo\s*(?:de|mide|:)?\s*(\d+(?:[.,]\d+)?)\s*(?:cm|centimetros)?/.exec(t);
  if (bz) eco.bazo_cm = Number(bz[1].replace(',', '.'));
  return { lab, eco };
}
// Micrófono: en Claude usa su dictado; en el navegador, el reconocimiento de voz si existe. Si no hay, queda el micrófono del teclado.
async function prepararMicrofono() {
  try {
    if (window.claude && claude.use) {
      const d = await claude.use('dictation');
      if (d) return { tipo: 'claude', d };
    }
  } catch (e) { /* sin dictado */ }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  return SR ? { tipo: 'web', SR } : null;
}
function enlazarDictado(f) {
  const caja = $('#dict-texto'), res = $('#dict-res'), btn = $('#dict-mic'), est = $('#dict-estado');
  const NOMBRES = Object.fromEntries(LAB.flatMap(([, cs]) => cs.map(([k, l, u]) => [k, [l, u]])));
  const NOM_ECO = Object.fromEntries(ECO);
  const aplicar = () => {
    const { lab, eco } = leerDictado(caja.value);
    const hechos = [];
    for (const [k, v] of Object.entries(lab)) {
      const el = f.elements['lab.' + k]; if (!el) continue;
      el.value = String(v).replace('.', ','); el.classList.add('dictado');
      hechos.push(`${NOMBRES[k][0]} <b>${esc(String(v).replace('.', ','))}</b> ${esc(NOMBRES[k][1])}`);
    }
    for (const [k, v] of Object.entries(eco)) {
      if (k === 'bazo_cm') { f.elements['eco.bazo_cm'].value = String(v).replace('.', ','); f.elements['eco.bazo_cm'].classList.add('dictado'); hechos.push(`Bazo <b>${esc(String(v).replace('.', ','))}</b> cm`); continue; }
      const r = $(`#${k}-${v === 'Normal' ? 'n' : 'a'}`); if (r) r.checked = true;
      hechos.push(`${esc(NOM_ECO[k])}: <b class="${v === 'Anormal' ? 'anormal' : ''}">${v}</b>`);
    }
    res.innerHTML = hechos.length ? `<div class="ok">Completé: ${hechos.join(' · ')}</div>` : (caja.value.trim() ? '<div class="aviso">No reconocí valores todavía. Decí el nombre y después el número, por ejemplo “GGT 88”.</div>' : '');
  };
  let tm; caja.oninput = () => { clearTimeout(tm); tm = setTimeout(aplicar, 300); };
  $('#dict-aplicar').onclick = aplicar;
  const agregar = txt => { caja.value = (caja.value ? caja.value.replace(/\s+$/, '') + ' ' : '') + txt.trim(); aplicar(); };
  prepararMicrofono().then(mic => {
    if (!mic) return;
    btn.classList.remove('hidden');
    let escuchando = false, rec = null;
    const dibujar = on => { escuchando = on; btn.textContent = on ? '■ Parar' : '● Dictar'; btn.classList.toggle('peligro', on); est.textContent = on ? 'Escuchando… decí los valores' : ''; };
    if (mic.tipo === 'claude') {
      mic.d.onFinal(({ text }) => agregar(text));
      mic.d.onPartial(({ text }) => { if (escuchando) est.textContent = text ? '… ' + text : 'Escuchando… decí los valores'; });
      mic.d.onState(({ state, reason }) => { dibujar(state !== 'idle'); if (state === 'idle' && reason === 'unavailable') btn.classList.add('hidden'); });
      btn.onclick = () => {
        if (escuchando) { mic.d.stop(); return; }
        mic.d.start({ language: 'es' }).catch(e => { est.textContent = e.code === 'not_granted' ? 'Sin permiso de micrófono: usá el micrófono del teclado.' : 'No se pudo usar el micrófono: usá el del teclado.'; if (e.code === 'not_granted' || e.code === 'unavailable') btn.classList.add('hidden'); });
      };
    } else {
      btn.onclick = () => {
        if (escuchando && rec) { rec.stop(); return; }
        rec = new mic.SR(); rec.lang = 'es-AR'; rec.continuous = true; rec.interimResults = true;
        rec.onresult = ev => {
          let parcial = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            if (ev.results[i].isFinal) agregar(ev.results[i][0].transcript); else parcial += ev.results[i][0].transcript;
          }
          est.textContent = parcial ? '… ' + parcial : 'Escuchando… decí los valores';
        };
        rec.onend = () => dibujar(false);
        rec.onerror = e => { dibujar(false); if (e.error === 'not-allowed') { est.textContent = 'Sin permiso de micrófono: usá el micrófono del teclado.'; btn.classList.add('hidden'); } };
        try { rec.start(); dibujar(true); } catch (e) { dibujar(false); }
      };
    }
  });
}

// ============================================================ Nuevo control
async function vistaFormControl(id, cid) {
  const datos = await api('GET', '/pacientes/' + id), p = datos.paciente;
  const c = cid ? datos.controles.find(x => String(x.id) === String(cid)) : null;
  if (cid && !c) throw new Error('Control no encontrado');
  const origen = c ? c.origen : (ME.esGarrahan ? 'Garrahan' : 'Provincia');
  const lugarOrigen = ME.elegirOrigen ? `
      <fieldset class="grupo"><legend>¿De dónde son estos datos?</legend><div class="grid">
        <div><label>Origen *</label><select name="origen" id="origen">${opciones(['Garrahan', 'Provincia'], origen)}</select></div>
        <div id="c-prov"><label>Provincia / país</label><select name="centro">${opciones(CAT.JURISDICCIONES, c && c.origen === 'Provincia' ? c.centro : p.provincia)}</select></div>
      </div></fieldset>`
    : `<p>Origen del control: ${badge(origen)} <span class="muted">${esc(c ? c.centro : ME.centro)}${c ? '' : ' (se asigna automáticamente según su usuario)'}</span></p>`;
  $('#app').innerHTML = `
    <h1>${c ? 'Editar control' : 'Nuevo control'} — ${esc(p.apellido)}, ${esc(p.nombre)}</h1>
    <form id="f" class="card">
      ${lugarOrigen}
      <div class="grid"><div><label>Fecha del control *</label><input type="date" name="fecha" required max="${hoy()}" value="${esc(c ? c.fecha : hoy())}"></div></div>
      <fieldset class="grupo dictar"><legend>Dictar el laboratorio</legend>
        <p class="muted">Tocá el recuadro y usá el <b>micrófono del teclado</b> del celular${' '}(o el botón “Dictar”). Decí el nombre y el valor, por ejemplo:
        <i>“GGT 88, GOT 45, GPT 62, bilirrubina total 0,6, tacrolimus 6,8, plaquetas 210 mil, vía biliar anormal, bazo 8,5”</i>. Los casilleros se completan solos; revisalos antes de guardar.</p>
        <textarea id="dict-texto" placeholder="Dictá o escribí acá los valores…"></textarea>
        <div class="acciones mt"><button type="button" class="btn hidden" id="dict-mic">● Dictar</button><button type="button" class="btn sec" id="dict-aplicar">Completar casilleros</button><span id="dict-estado" class="muted"></span></div>
        <div id="dict-res"></div>
      </fieldset>
      <h2>Laboratorio</h2><p class="muted">Cargue solo los valores disponibles; los campos vacíos no se guardan.</p>
      ${LAB.map(([grupo, campos], gi) => `<fieldset class="grupo"><legend>${grupo}</legend><div class="grid chica">
        ${campos.map(([k, l, u]) => `<div><label>${l} <span class="unidad">${u}</span></label><input name="lab.${k}" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*"></div>`).join('')}
      </div>${gi === 0 ? '<button type="button" class="btn chico sec mt" id="b-crec-f">Ver seguimiento de crecimiento</button>' : ''}</fieldset>`).join('')}
      <h2>Ecografía abdominal</h2>
      <fieldset class="grupo"><legend>Hallazgos</legend>
        ${ECO.map(([k, l]) => `<div class="eco-fila"><span>${l}</span><div class="seg">
          <input type="radio" name="eco.${k}" id="${k}-n" value="Normal"><label class="n" for="${k}-n">Normal</label>
          <input type="radio" name="eco.${k}" id="${k}-a" value="Anormal"><label class="a" for="${k}-a">Anormal</label>
          <input type="radio" name="eco.${k}" id="${k}-x" value="" checked><label class="x" for="${k}-x">No evaluado</label>
        </div></div>`).join('')}
        <div class="grid mt"><div><label>Tamaño del bazo <span class="unidad">cm</span></label><input name="eco.bazo_cm" inputmode="decimal"></div>
        <div class="ancho"><label>Detalle de hallazgos anormales (Doppler, dilatación, colecciones, etc.)</label><textarea name="eco.observaciones"></textarea></div></div>
      </fieldset>
      <h2>Observaciones generales</h2>
      <textarea name="observaciones" placeholder="Examen físico, peso/talla, cambios de medicación, plan…"></textarea>
      <div class="acciones mt"><button class="btn" type="submit">Guardar control</button><a class="btn sec" href="#/paciente/${id}${c ? '/controles' : ''}">Cancelar</a></div>
    </form>`;
  enlazarDictado($('#f'));
  $('#b-crec-f').onclick = () => modalCrecimiento(p, datos.controles);
  if ($('#origen')) { const upd = () => $('#c-prov').classList.toggle('hidden', $('#origen').value !== 'Provincia'); $('#origen').onchange = upd; upd(); }
  if (c) { // completar con los valores guardados
    const f = $('#f');
    for (const [k, v] of Object.entries(c.lab || {})) if (f.elements['lab.' + k]) f.elements['lab.' + k].value = v;
    for (const [k, v] of Object.entries(c.eco || {})) {
      const el = f.elements['eco.' + k];
      if (!el) continue;
      if (el instanceof RadioNodeList) { const r = [...el].find(x => x.value === v); if (r) r.checked = true; } else el.value = v;
    }
    f.elements.observaciones.value = c.observaciones || '';
  }
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const d = { lab: {}, eco: {} };
    for (const [k, v] of new FormData(e.target).entries()) {
      if (k.startsWith('lab.')) d.lab[k.slice(4)] = v;
      else if (k.startsWith('eco.')) d.eco[k.slice(4)] = v;
      else d[k] = v;
    }
    try {
      await api(c ? 'PUT' : 'POST', `/pacientes/${id}/controles` + (c ? '/' + c.id : ''), d);
      const origenFinal = d.origen || (ME.esGarrahan ? 'Garrahan' : 'Provincia');
      if (!c && origenFinal === 'Provincia') AVISO = { fecha: d.fecha, centro: d.centro || ME.centro };
      toast('Control guardado'); location.hash = '#/paciente/' + id + (c ? '/controles' : '');
    }
    catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Turnos (Lazos pide un turno a un médico de la red; el médico lo confirma)
const TIPOS_TURNO = ['Nuevo control', 'Control por intercurrencia'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const PERIODOS = ['Primera quincena de', 'Segunda quincena de', 'En el transcurso de'];
function mesesProximos() {
  const d = new Date(), r = [];
  for (let i = 0; i < 15; i++) { const x = new Date(d.getFullYear(), d.getMonth() + i, 1); r.push(MESES[x.getMonth()] + ' ' + x.getFullYear()); }
  return r;
}
const nombreMedico = m => [m.nombre, m.apellido].filter(Boolean).join(' ');
const linkWa = (wa, texto) => 'https://wa.me/' + wa + '?text=' + encodeURIComponent(texto);
const esIntercurrencia = t => /intercurrencia/i.test(t.tipo || '');
function mensajePedido(p, t) {
  if (esIntercurrencia(t))
    return `Red Lazos: te pedimos un control por intercurrencia para ${p.apellido}, ${p.nombre}.` + (t.observaciones ? ` Observaciones: ${t.observaciones}.` : '') + ' Confirmalo en la app de Red Lazos.';
  return `Red Lazos: te pedimos un nuevo control para ${p.apellido}, ${p.nombre}. Qué le pedimos: ${t.pedido}.` +
    (t.observaciones ? ` Observaciones: ${t.observaciones}.` : '') + ` Fecha aproximada: ${t.fecha_aprox}. Confirmalo en la app de Red Lazos.`;
}
function mensajeConfirmado(p, t) {
  return `Red Lazos: turno confirmado para ${p.apellido}, ${p.nombre} el ${fmt(t.fecha_turno)} a las ${t.hora} en ${t.lugar}.` + (t.indicaciones ? ` Indicaciones: ${t.indicaciones}` : '');
}

function modalTurno(p) {
  modal(`<h2>Solicitar turno</h2><p class="muted">${esc(p.apellido)}, ${esc(p.nombre)}</p>
    <div class="dos-botones">
      <button class="btn" id="tt-control">Nuevo control</button>
      <button class="btn naranja" id="tt-inter">Control por intercurrencia</button>
    </div><div class="acciones mt"><button class="btn sec" data-cerrar>Cancelar</button></div>`);
  $('#tt-control').onclick = () => formTurno(p, 'Nuevo control');
  $('#tt-inter').onclick = () => formTurno(p, 'Control por intercurrencia');
}
async function formTurno(p, tipo) {
  const id = p.id, inter = tipo === 'Control por intercurrencia';
  const mes = mesesProximos();
  modal(`<h2>${esc(tipo)}</h2><p class="muted">${esc(p.apellido)}, ${esc(p.nombre)}</p><form id="fm">
    <div class="grid">
      <div><label>Provincia / país *</label><select name="provincia" id="t-prov" required>${opciones(CAT.JURISDICCIONES, p.provincia)}</select></div>
      <div><label>Médico/a *</label><select name="medico_id" id="t-med" required></select></div>
    </div>
    <div id="t-nuevo" class="hidden mt"><div class="grid">
      <div><label>Nombre *</label><input name="m_nombre"></div><div><label>Apellido *</label><input name="m_apellido"></div>
      <div><label>Teléfono (WhatsApp)</label><input name="m_telefono" inputmode="tel" placeholder="Ej: 387 412 3456"></div>
    </div><p class="muted">Queda guardado en "Médicos".</p></div>
    ${inter ? '' : `<div class="mt"><label>¿Qué le pedimos? *</label><textarea name="pedido" required placeholder="Ej: hepatograma, dosaje de tacrolimus y ecografía Doppler"></textarea></div>`}
    <div class="mt"><label>Observaciones${inter ? ' *' : ''}</label><textarea name="observaciones" ${inter ? 'required placeholder="Contale al médico qué pasa"' : ''}></textarea></div>
    ${inter ? '' : `<div class="mt"><label>Fecha aproximada *</label><div class="grid">
      <select name="periodo">${opciones(PERIODOS)}</select><select name="mes">${opciones(mes, mes[1])}</select></div></div>`}
    <div class="acciones mt"><button class="btn" type="submit">Enviar pedido</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
  const f = $('#fm');
  const cargarMedicos = async () => {
    const ms = await api('GET', '/medicos?provincia=' + encodeURIComponent($('#t-prov').value));
    $('#t-med').innerHTML = (ms.length ? '<option value="">Elegí un médico…</option>' : '<option value="">No hay médicos registrados en esta provincia</option>') +
      ms.map(m => `<option value="${esc(m.id)}">${esc(nombreMedico(m))}${m.centro_atencion ? ' · ' + esc(m.centro_atencion) : ''}${m.especialidad ? ' · ' + esc(m.especialidad) : ''}</option>`).join('') +
      (ME.cargaMedicos ? '<option value="nuevo">+ Médico nuevo…</option>' : '');
    const ref = ms.find(m => p.medico_referente && nombreMedico(m).toLowerCase() === String(p.medico_referente).trim().toLowerCase());
    if (ref) $('#t-med').value = ref.id;
    mostrarNuevo();
  };
  const mostrarNuevo = () => { const n = $('#t-med').value === 'nuevo'; $('#t-nuevo').classList.toggle('hidden', !n); f.elements.m_nombre.required = n; f.elements.m_apellido.required = n; };
  $('#t-prov').onchange = cargarMedicos; $('#t-med').onchange = mostrarNuevo;
  await cargarMedicos();
  f.onsubmit = async e => {
    e.preventDefault();
    const d = formData(f);
    const t = { provincia: d.provincia, tipo, pedido: d.pedido || '', observaciones: d.observaciones, fecha_aprox: inter ? '' : d.periodo + ' ' + d.mes };
    if (d.medico_id === 'nuevo') t.medico_nuevo = { nombre: d.m_nombre, apellido: d.m_apellido, telefono: d.m_telefono, wa: telWpp(d.m_telefono), provincia: d.provincia };
    else t.medico_id = d.medico_id;
    try {
      const r = await api('POST', `/pacientes/${id}/turnos`, t);
      await vistaPaciente(id, 'turnos');
      const wa = r.medico && r.medico.wa;
      modal(`<h2>Pedido enviado</h2><p>${esc(r.medico ? nombreMedico(r.medico) : 'El médico')} lo va a ver en su app para confirmarlo.</p>
        ${wa ? '<p>¿Le avisás también por WhatsApp?</p>' : '<p class="muted">Este médico no tiene teléfono cargado para avisarle por WhatsApp.</p>'}
        <div class="acciones mt">${wa ? `<a class="btn verde" target="_blank" rel="noopener" href="${esc(linkWa(wa, mensajePedido(p, t)))}">Avisar por WhatsApp</a>` : ''}
        <button class="btn sec" data-cerrar>${wa ? 'Ahora no' : 'Listo'}</button></div>`);
    } catch (err) { mostrarError(f, err); }
  };
}

function tablaTurnos(turnos, conPaciente) {
  if (!turnos.length) return '<div class="card muted">No hay turnos.</div>';
  return `<div class="tabla-scroll"><table class="stack"><thead><tr>${conPaciente ? '<th>Paciente</th>' : ''}<th>Médico/a</th><th>Pedido</th><th>Fecha aprox.</th><th>Estado</th><th>Turno</th><th class="noprint"></th></tr></thead><tbody>
  ${turnos.map(t => `<tr>
    ${conPaciente ? `<td><a href="#/paciente/${esc(t.patient_id)}">${esc(t.apellido)}, ${esc(t.nombre)}</a><br><span class="muted">DNI ${esc(t.dni)}</span></td>` : ''}
    <td>${esc(t.medico_nombre || '—')}<br><span class="muted">${esc([t.medico_centro, t.provincia].filter(Boolean).join(' · '))}</span></td>
    <td><span class="badge ${esIntercurrencia(t) ? 'b-urgente' : 'b-asignado'}">${esc(t.tipo === 'Seguimiento' ? 'Nuevo control' : (t.tipo || 'Nuevo control'))}</span><br>${esc(t.pedido || t.motivo || '')}${t.observaciones ? `<br><span class="muted">Obs.: ${esc(t.observaciones)}</span>` : ''}
      <br><span class="muted">Pedido el ${fmt(t.creado)}</span></td>
    <td>${esc(t.fecha_aprox || '')}</td><td>${badge(t.estado)}</td>
    <td>${t.fecha_turno ? `<b class="nw">${fmt(t.fecha_turno)} ${esc(t.hora || '')}</b><br>${esc(t.lugar || '')}${t.indicaciones ? `<br><span class="muted">${esc(t.indicaciones)}</span>` : ''}` : ''}${t.obs_medico ? `<br><span class="muted">Obs. del médico: ${esc(t.obs_medico)}</span>` : ''}</td>
    <td class="noprint">${['Solicitado', 'Confirmado'].includes(t.estado) ? `<div class="acciones">
      <button class="btn chico" data-confirmar="${esc(t.id)}">${t.estado === 'Confirmado' ? 'Cambiar' : 'Confirmar turno'}</button>
      ${t.estado === 'Confirmado' ? `<button class="btn chico verde" data-estado="Realizado" data-id="${esc(t.id)}">Realizado</button>` : ''}
      ${ME.esGarrahan && t.medico_wa ? `<button class="btn chico verde" data-wa="${esc(t.id)}">WhatsApp al médico</button>` : ''}
      ${!ME.esGarrahan && t.estado === 'Confirmado' ? `<button class="btn chico verde" data-lazos="${esc(t.id)}">Avisar a Lazos</button>` : ''}
      <button class="btn chico sec" data-estado="Cancelado" data-id="${esc(t.id)}">Cancelar</button></div>` : ''}</td>
  </tr>`).join('')}</tbody></table></div>`;
}
function enlazarTurnos(cont, recargar, turnos, paciente) {
  const buscar = id => turnos.find(x => String(x.id) === String(id));
  const pacDe = t => paciente || { id: t.patient_id, nombre: t.nombre, apellido: t.apellido };
  cont.querySelectorAll('[data-estado]').forEach(b => b.onclick = async () => {
    if (b.dataset.estado === 'Cancelado' && !await confirmar('¿Cancelar este turno?')) return;
    try { await api('PUT', '/turnos/' + b.dataset.id, { estado: b.dataset.estado }); toast('Turno actualizado'); recargar(); } catch (e) { alert(e.message); }
  });
  cont.querySelectorAll('[data-wa]').forEach(b => b.onclick = () => {
    const t = buscar(b.dataset.wa), p = pacDe(t);
    const texto = t.estado === 'Confirmado' ? mensajeConfirmado(p, t) : mensajePedido(p, t);
    modal(`<h2>WhatsApp a ${esc(t.medico_nombre)}</h2><div class="mt"><label>Mensaje</label><textarea id="w-msg">${esc(texto)}</textarea></div>
      <div class="acciones mt"><a class="btn verde" id="w-ir" target="_blank" rel="noopener" href="#">Abrir WhatsApp</a><button class="btn sec" data-cerrar>Cancelar</button></div>`);
    const upd = () => $('#w-ir').href = linkWa(t.medico_wa, $('#w-msg').value);
    $('#w-msg').oninput = upd; upd();
  });
  cont.querySelectorAll('[data-lazos]').forEach(b => b.onclick = () => {
    const t = buscar(b.dataset.lazos);
    modal(`<h2>Avisar a Lazos</h2><p>${esc(mensajeConfirmado(pacDe(t), t))}</p>
      <div class="acciones mt"><a class="btn verde" target="_blank" rel="noopener" href="${esc(linkWa(WPP_LAZOS, mensajeConfirmado(pacDe(t), t)))}">Abrir WhatsApp</a><button class="btn sec" data-cerrar>Cancelar</button></div>`);
  });
  cont.querySelectorAll('[data-confirmar]').forEach(b => b.onclick = () => abrirConfirmar(buscar(b.dataset.confirmar), recargar, pacDe));
}
// Días hábiles de 8 a 16 h, en turnos de media hora
const HORA_INI = 8, HORA_FIN = 16;
// Franjas de 30 minutos: 08:00, 08:30 … 15:30
const FRANJAS = Array.from({ length: (HORA_FIN - HORA_INI) * 2 }, (_, k) => `${String(HORA_INI + Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`);
const finFranja = h => { const [a, b] = String(h).split(':').map(Number), m = a * 60 + b + 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
function horarioHabil(fecha, hora) {
  const d = new Date(fecha + 'T00:00').getDay();
  if (d === 0 || d === 6) return 'Elegí un día hábil (lunes a viernes).';
  const [h, m] = String(hora).split(':').map(Number), min = h * 60 + m;
  if (min < HORA_INI * 60 || min > HORA_FIN * 60 - 30) return `El horario de atención es de ${HORA_INI} a ${HORA_FIN} h.`;
  return '';
}
function abrirConfirmar(t, recargar, pacDe, prefill) {
  const v = Object.assign({}, t, prefill || {});
  const medico = !ME.esGarrahan;
  modal(`<h2>Confirmar turno</h2><p class="muted">${esc(t.apellido || '')}${t.nombre ? ', ' + esc(t.nombre) : ''} · ${esc(t.tipo === 'Seguimiento' ? 'Nuevo control' : (t.tipo || ''))}${t.fecha_aprox ? ' · fecha aproximada pedida: ' + esc(t.fecha_aprox) : ''}</p><form id="fm">
    <div class="grid"><div><label>Fecha *</label><input type="date" name="fecha_turno" required value="${esc(v.fecha_turno || '')}"></div>
    <div><label>Horario * <span class="unidad">(turnos de 30 min)</span></label><select name="hora" required><option value="">Elegí…</option>
      ${FRANJAS.map(h => `<option value="${h}" ${v.hora === h ? 'selected' : ''}>${h} a ${finFranja(h)}</option>`).join('')}</select></div></div>
    <div class="mt"><label>Lugar de encuentro *</label><input name="lugar" required value="${esc(v.lugar || '')}" placeholder="Ej: Hospital Materno Infantil, consultorio 4"></div>
    <div class="mt"><label>Indicaciones</label><textarea name="indicaciones" placeholder="Ayuno, estudios a traer…">${esc(v.indicaciones || '')}</textarea></div>
    ${esIntercurrencia(t) ? `${t.observaciones ? `<p class="muted mt">Lazos: ${esc(t.observaciones)}</p>` : ''}<div class="mt"><label>Observaciones del médico</label><textarea name="obs_medico" placeholder="Evaluación, conducta…">${esc(v.obs_medico || '')}</textarea></div>` : ''}
    <div class="acciones mt"><button class="btn" type="submit">Confirmar</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
  $('#fm').onsubmit = async e => {
    e.preventDefault(); const d = formData(e.target);
    if (medico) { const er = horarioHabil(d.fecha_turno, d.hora); if (er) return mostrarError(e.target, new Error(er)); }
    try {
      await api('PUT', '/turnos/' + t.id, { estado: 'Confirmado', ...d });
      cerrarModal();
      await recargar();
      if (medico) {
        const txt = mensajeConfirmado(pacDe(t), d);
        modal(`<h2>Turno confirmado</h2><p>Avisale a Lazos:</p><div class="acciones mt"><a class="btn verde" target="_blank" rel="noopener" href="${esc(linkWa(WPP_LAZOS, txt))}">Avisar a Lazos por WhatsApp</a><button class="btn sec" data-cerrar>Ahora no</button></div>`);
      } else toast('Turno confirmado');
    } catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Agenda de turnos del médico (semana hábil, estilo calendario)
let AGENDA_LUNES = null, TURNOS_MODO = 'agenda';
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lunesDe = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); return x; };
const sumarDias = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const tituloTipo = t => t.tipo === 'Seguimiento' ? 'Nuevo control' : (t.tipo || 'Nuevo control');
async function vistaAgendaTurnos() {
  if (!AGENDA_LUNES) AGENDA_LUNES = lunesDe(new Date());
  const ts = await api('GET', '/turnos');
  const recargar = () => vistaAgendaTurnos();
  const dias = [0, 1, 2, 3, 4].map(i => sumarDias(AGENDA_LUNES, i));
  const hoyIso = iso(new Date());
  const filas = (HORA_FIN - HORA_INI) * 2, ALTO = 46;
  const enSemana = ts.filter(t => ['Confirmado', 'Realizado'].includes(t.estado) && t.fecha_turno && dias.some(d => iso(d) === t.fecha_turno));
  const pendientes = ts.filter(t => t.estado === 'Solicitado');
  const fuera = enSemana.filter(t => { const [h, m] = String(t.hora || '0:0').split(':').map(Number); return h * 60 + m < HORA_INI * 60 || h * 60 + m >= HORA_FIN * 60; });
  const mesTxt = (() => {
    const a = dias[0], b = dias[4], M = x => MESES[x.getMonth()];
    return a.getMonth() === b.getMonth() ? `${a.getDate()} al ${b.getDate()} de ${M(a)} ${a.getFullYear()}` : `${a.getDate()} de ${M(a)} al ${b.getDate()} de ${M(b)} ${b.getFullYear()}`;
  })();
  const eventos = dia => {
    const del = enSemana.filter(t => t.fecha_turno === iso(dia) && !fuera.includes(t))
      .sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
    const porSlot = {};
    del.forEach(t => { const [h, m] = t.hora.split(':').map(Number); const k = Math.floor(((h * 60 + m) - HORA_INI * 60) / 30); (porSlot[k] = porSlot[k] || []).push(t); });
    return Object.entries(porSlot).map(([k, lista]) => lista.map((t, i) => {
      const [h, m] = t.hora.split(':').map(Number), top = ((h * 60 + m) - HORA_INI * 60) / 30 * ALTO;
      const w = 100 / lista.length;
      return `<button class="ev ${esIntercurrencia(t) ? 'ev-inter' : ''} ${t.estado === 'Realizado' ? 'ev-hecho' : ''}" data-ev="${esc(t.id)}"
        data-css="top:${top + 2}px;height:${ALTO - 4}px;left:calc(${i * w}% + 2px);width:calc(${w}% - 4px)">
        <b>${esc(t.apellido)}, ${esc(t.nombre)}</b><span>${esc(t.hora)} – ${esc(finFranja(t.hora))} · ${esc(tituloTipo(t))}</span></button>`;
    }).join('')).join('');
  };
  const ahora = new Date(), minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const lineaAhora = minAhora >= HORA_INI * 60 && minAhora <= HORA_FIN * 60 ? `<div class="ahora" data-css="top:${(minAhora - HORA_INI * 60) / 30 * ALTO}px"></div>` : '';
  $('#app').innerHTML = `
    <div class="fila"><div><h1>Mi agenda de turnos</h1><div class="muted">Turnos que te pidió Lazos. Días hábiles de ${HORA_INI} a ${HORA_FIN} h.</div></div>
      <div class="acciones"><button class="btn sec" id="ag-lista">Ver como lista</button></div></div>
    <div class="agenda-barra mt">
      <button class="btn sec" id="ag-hoy">Hoy</button>
      <button class="btn sec ag-flecha" id="ag-ant" aria-label="Semana anterior">‹</button>
      <button class="btn sec ag-flecha" id="ag-sig" aria-label="Semana siguiente">›</button>
      <h2>${mesTxt}</h2>
      <div class="ag-ir">
        <select id="ag-mes" aria-label="Mes">${MESES.map((m, i) => `<option value="${i}" ${i === dias[2].getMonth() ? 'selected' : ''}>${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select>
        <input id="ag-anio" type="number" inputmode="numeric" min="1900" max="2999" value="${dias[2].getFullYear()}" aria-label="Año">
        <label class="ag-fecha">Ir a fecha <input id="ag-fecha" type="date" value="${iso(dias[0])}"></label>
      </div>
    </div>
    <div class="agenda-cuerpo">
      <div class="agenda-scroll"><div class="cal" data-css="--alto:${ALTO}px;--filas:${filas}">
        <div class="cal-esq"></div>
        ${dias.map((d, i) => `<div class="cal-dia-cab ${iso(d) === hoyIso ? 'hoy' : ''}"><span>${DIAS[i].slice(0, 3)}</span><b>${d.getDate()}</b></div>`).join('')}
        <div class="cal-horas">${Array.from({ length: filas }, (_, k) => `<div>${k % 2 ? '' : String(HORA_INI + k / 2).padStart(2, '0') + ':00'}</div>`).join('')}</div>
        ${dias.map(d => `<div class="cal-col ${iso(d) === hoyIso ? 'hoy' : ''}" data-dia="${iso(d)}">
          ${Array.from({ length: filas }, (_, k) => `<div class="slot ${k % 2 ? 'media' : ''}" data-slot="${k}"></div>`).join('')}
          ${iso(d) === hoyIso ? lineaAhora : ''}${eventos(d)}</div>`).join('')}
      </div></div>
      <aside class="agenda-lado">
        <h3>Pendientes de confirmar (${pendientes.length})</h3>
        ${pendientes.length ? pendientes.map(t => `<button class="pend ${esIntercurrencia(t) ? 'ev-inter' : ''}" data-ev="${esc(t.id)}">
          <b>${esc(t.apellido)}, ${esc(t.nombre)}</b><span>${esc(tituloTipo(t))}${t.fecha_aprox ? ' · ' + esc(t.fecha_aprox) : ''}</span></button>`).join('')
          : '<p class="muted">No hay pedidos pendientes.</p>'}
        ${pendientes.length ? '<p class="muted">Tocá un pedido para ver el detalle, o tocá un horario libre de la agenda para asignarlo ahí.</p>' : ''}
        ${fuera.length ? `<h3 class="mt">Fuera del horario</h3>${fuera.map(t => `<button class="pend" data-ev="${esc(t.id)}"><b>${esc(t.apellido)}, ${esc(t.nombre)}</b><span>${fmt(t.fecha_turno)} ${esc(t.hora)}</span></button>`).join('')}` : ''}
        <div class="ag-ref mt"><span class="ref-azul"></span> Nuevo control <span class="ref-naranja"></span> Intercurrencia <span class="ref-gris"></span> Realizado</div>
      </aside>
    </div>`;
  document.querySelectorAll('[data-css]').forEach(el => { el.style.cssText = el.dataset.css; });   // por la política de seguridad, los estilos se aplican desde el código
  $('#ag-hoy').onclick = () => { AGENDA_LUNES = lunesDe(new Date()); recargar(); };
  // Agenda perpetua: cualquier mes de cualquier año. Va a la primera semana hábil del mes elegido.
  const irAMes = () => {
    const a = parseInt($('#ag-anio').value, 10), m = +$('#ag-mes').value;
    if (!(a >= 1900 && a <= 2999)) return;
    const d1 = new Date(a, m, 1), w = d1.getDay();
    if (w === 6) d1.setDate(3); else if (w === 0) d1.setDate(2);   // si el 1 cae fin de semana, la semana siguiente
    AGENDA_LUNES = lunesDe(d1); recargar();
  };
  $('#ag-mes').onchange = irAMes;
  $('#ag-anio').onchange = irAMes;
  $('#ag-anio').onkeydown = e => { if (e.key === 'Enter') irAMes(); };
  $('#ag-fecha').onchange = e => { if (!e.target.value) return; const d = new Date(e.target.value + 'T00:00'); const w = d.getDay(); if (w === 6) d.setDate(d.getDate() + 2); else if (w === 0) d.setDate(d.getDate() + 1); AGENDA_LUNES = lunesDe(d); recargar(); };
  $('#ag-ant').onclick = () => { AGENDA_LUNES = sumarDias(AGENDA_LUNES, -7); recargar(); };
  $('#ag-sig').onclick = () => { AGENDA_LUNES = sumarDias(AGENDA_LUNES, 7); recargar(); };
  $('#ag-lista').onclick = () => { TURNOS_MODO = 'lista'; vistaTurnos(); };
  const buscar = id => ts.find(x => String(x.id) === String(id));
  document.querySelectorAll('[data-ev]').forEach(b => b.onclick = e => { e.stopPropagation(); detalleTurno(buscar(b.dataset.ev), ts, recargar); });
  document.querySelectorAll('.cal-col .slot').forEach(sl => sl.onclick = () => {
    const fecha = sl.parentElement.dataset.dia, k = +sl.dataset.slot;
    const hora = `${String(HORA_INI + Math.floor(k / 2)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`;
    if (!pendientes.length) return toast('No hay pedidos pendientes para asignar');
    modal(`<h2>Asignar turno</h2><p class="muted">${DIAS[(new Date(fecha + 'T00:00').getDay() + 6) % 7]} ${fmt(fecha)} a las ${hora} h</p>
      <p>¿Qué pedido querés confirmar en este horario?</p>
      <div class="lista-elegir">${pendientes.map(t => `<button class="pend ${esIntercurrencia(t) ? 'ev-inter' : ''}" data-asig="${esc(t.id)}"><b>${esc(t.apellido)}, ${esc(t.nombre)}</b><span>${esc(tituloTipo(t))}${t.fecha_aprox ? ' · ' + esc(t.fecha_aprox) : ''}</span></button>`).join('')}</div>
      <div class="acciones mt"><button class="btn sec" data-cerrar>Cancelar</button></div>`);
    document.querySelectorAll('[data-asig]').forEach(b => b.onclick = () => {
      const t = buscar(b.dataset.asig);
      abrirConfirmar(t, recargar, x => ({ id: x.patient_id, nombre: x.nombre, apellido: x.apellido }), { fecha_turno: fecha, hora });
    });
  });
}
// Detalle del turno: datos del paciente y lo que se pide
async function detalleTurno(t, ts, recargar) {
  let p = null;
  try { p = (await api('GET', '/pacientes/' + t.patient_id)).paciente; } catch (e) { /* sin acceso a la ficha */ }
  const fila = (k, v) => v ? `<div><span>${k}</span>${v}</div>` : '';
  modal(`<h2>${esc(t.apellido)}, ${esc(t.nombre)}</h2>
    <p><span class="badge ${esIntercurrencia(t) ? 'b-urgente' : 'b-asignado'}">${esc(tituloTipo(t))}</span> ${badge(t.estado)}</p>
    ${p && p.colonizado ? `<div class="alerta-colon"><b>⚠ Paciente colonizado</b>${p.germen ? ` — germen: <b>${esc(p.germen)}</b>` : ''}</div>` : ''}
    <div class="datos">
      ${fila('DNI', esc(t.dni))}
      ${p ? fila('Edad', edad(p.fecha_nac)) + fila('Trasplante', esPre(p) ? 'Pre-trasplante' : `${fmt(p.fecha_th)} (${edad(p.fecha_th)} post-TH)`) + fila('Diagnóstico', esc(p.diagnostico)) + fila('Inmunosupresión', isTexto(p.inmunosupresion).map(esc).join('<br>')) : ''}
      ${fila('Turno', t.fecha_turno ? `<b>${fmt(t.fecha_turno)} de ${esc(t.hora || '')} a ${esc(finFranja(t.hora))} h</b>` : 'Sin confirmar')}
      ${fila('Lugar', esc(t.lugar))}
      ${fila('Fecha aproximada pedida', esc(t.fecha_aprox))}
    </div>
    ${t.pedido ? `<div class="mt"><b>Qué se pide:</b><pre>${esc(t.pedido)}</pre></div>` : ''}
    ${t.observaciones ? `<div class="mt"><b>Observaciones de Lazos:</b><pre>${esc(t.observaciones)}</pre></div>` : ''}
    ${t.indicaciones ? `<div class="mt"><b>Indicaciones:</b><pre>${esc(t.indicaciones)}</pre></div>` : ''}
    ${t.obs_medico ? `<div class="mt"><b>Observaciones del médico:</b><pre>${esc(t.obs_medico)}</pre></div>` : ''}
    <div class="acciones mt">
      ${['Solicitado', 'Confirmado'].includes(t.estado) ? `<button class="btn" data-confirmar="${esc(t.id)}">${t.estado === 'Confirmado' ? 'Cambiar horario' : 'Confirmar turno'}</button>` : ''}
      ${t.estado === 'Confirmado' ? `<button class="btn verde" data-estado="Realizado" data-id="${esc(t.id)}">Realizado</button><button class="btn verde" data-lazos="${esc(t.id)}">Avisar a Lazos</button>` : ''}
      ${p ? `<a class="btn sec" href="#/paciente/${esc(t.patient_id)}">Ver ficha</a>` : ''}
      ${['Solicitado', 'Confirmado'].includes(t.estado) ? `<button class="btn sec" data-estado="Cancelado" data-id="${esc(t.id)}">Cancelar turno</button>` : ''}
      <button class="btn sec" data-cerrar>Cerrar</button>
    </div>`);
  enlazarTurnos($('#modal-body'), async () => { cerrarModal(); await recargar(); }, ts);
}

async function vistaTurnos() {
  if (!ME.esGarrahan && TURNOS_MODO === 'agenda') return vistaAgendaTurnos();
  $('#app').innerHTML = `<div class="fila"><div><h1>Turnos</h1><div class="muted">${ME.esGarrahan ? 'Pedidos de turno a los médicos de la red. Primero los pendientes de confirmar.' : 'Turnos que te pidió el equipo de Lazos. Confirmalos con fecha, hora y lugar.'}</div></div>
    <select id="est" class="noprint"><option value="">Todos los estados</option>${opciones(CAT.ESTADOS_TURNO)}</select></div>
    ${ME.esGarrahan ? '<p class="muted">Para pedir un turno nuevo, entrá a la ficha del paciente → “Solicitar turno”.</p>' : '<button class="btn sec" id="ag-volver">Ver como agenda</button>'}<div id="lista" class="mt"></div>`;
  if ($('#ag-volver')) $('#ag-volver').onclick = () => { TURNOS_MODO = 'agenda'; vistaTurnos(); };
  const cargar = async () => {
    const ts = await api('GET', '/turnos?estado=' + encodeURIComponent($('#est').value));
    $('#lista').innerHTML = tablaTurnos(ts, true); enlazarTurnos($('#lista'), cargar, ts);
  };
  $('#est').onchange = cargar;
  await cargar();
}

// ============================================================ Médicos de la red
// Convierte un teléfono escrito como sea a formato de WhatsApp (Argentina por defecto; +595 para Paraguay)
function telWpp(tel) {
  const t = String(tel || '').trim();
  let d = t.replace(/\D/g, '');
  if (!d) return '';
  if (t.startsWith('+') || d.startsWith('00')) return d.replace(/^00/, '');
  if (d.startsWith('549')) return d;
  if (d.startsWith('54')) return '549' + d.slice(2);
  if (d.startsWith('595')) return d;
  d = d.replace(/^0/, '');
  if (d.length === 12) { for (const n of [2, 3, 4]) if (d.substr(n, 2) === '15') { d = d.slice(0, n) + d.slice(n + 2); break; } }
  return d.length === 10 ? '549' + d : '';
}
const COBERTURAS = ['Pública', 'Privada'];
// Campos del perfil de un médico (los mismos en el registro, en "Mi perfil" y en la lista de médicos)
function camposPerfil(m, conEmail) {
  m = m || {};
  return `<div class="grid">
    <div><label>Nombre *</label><input name="nombre" required value="${esc(m.nombre)}"></div>
    <div><label>Apellido *</label><input name="apellido" required value="${esc(m.apellido)}"></div>
    <div><label>Centro de atención *</label><input name="centro_atencion" required value="${esc(m.centro_atencion)}" placeholder="Ej: Hospital Materno Infantil de Salta"></div>
    <div><label>Provincia de atención *</label><select name="provincia" required><option value="">Seleccionar…</option>${opciones(CAT.JURISDICCIONES, m.provincia)}</select></div>
    <div><label>Cobertura *</label><select name="cobertura" required><option value="">Seleccionar…</option>${opciones(COBERTURAS, m.cobertura)}</select></div>
    <div><label>Especialidad *</label><input name="especialidad" required value="${esc(m.especialidad)}" placeholder="Ej: Pediatría, Gastroenterología"></div>
    <div><label>Teléfono (WhatsApp) *</label><input name="telefono" required inputmode="tel" value="${esc(m.telefono)}" placeholder="Ej: 387 412 3456"></div>
    ${conEmail ? `<div><label>Mail *</label><input name="email" type="email" required autocomplete="username" value="${esc(m.email)}"></div>` : ''}
  </div><p class="muted">Teléfono con código de área, sin 0 ni 15. Para Paraguay empezá con +595.</p>`;
}
function leerPerfil(f) {
  const d = formData(f); d.wa = telWpp(d.telefono);
  if (!d.wa) throw new Error('Teléfono inválido: poné el código de área, sin 0 ni 15 (Paraguay: +595…)');
  return d;
}
async function vistaMedicos() {
  const ms = await api('GET', '/medicos');
  $('#app').innerHTML = `<div class="fila"><div><h1>Médicos de la red</h1><div class="muted">${ME.cargaMedicos ? 'Médicos a los que se les pueden pedir turnos.' : 'Médicos registrados y aprobados. Los registros nuevos se aprueban en “Usuarios”.'}</div></div>
    ${ME.cargaMedicos ? '<button class="btn" id="m-add">+ Agregar médico</button>' : ''}</div>
    <div class="card fila mt"><input id="m-q" class="flex1" placeholder="Buscar por nombre, centro, especialidad…">
      <select id="m-prov"><option value="">Todas las provincias</option>${opciones(CAT.JURISDICCIONES)}</select></div>
    <div id="m-lista"></div>`;
  const pintar = () => {
    const q = $('#m-q').value.toLowerCase(), pv = $('#m-prov').value;
    const xs = ms.filter(m => (!pv || m.provincia === pv) && [nombreMedico(m), m.centro_atencion, m.especialidad, m.telefono, m.email].join(' ').toLowerCase().includes(q));
    $('#m-lista').innerHTML = !xs.length ? '<div class="card muted">No hay médicos para mostrar.</div>' : `<div class="tabla-scroll"><table class="stack"><thead><tr><th>Médico/a</th><th>Especialidad</th><th>Centro</th><th>Provincia</th><th>Cobertura</th><th>Contacto</th><th></th></tr></thead><tbody>
      ${xs.map(m => `<tr><td><b>${esc(nombreMedico(m))}</b></td><td>${esc(m.especialidad || '')}</td><td>${esc(m.centro_atencion || '')}</td><td>${esc(m.provincia || '')}</td><td>${esc(m.cobertura || '')}</td>
        <td><span class="nw">${esc(m.telefono || '')}</span>${m.email ? '<br>' + esc(m.email) : ''}</td>
        <td><div class="acciones">${m.wa ? `<a class="btn chico verde" target="_blank" rel="noopener" href="https://wa.me/${esc(m.wa)}">WhatsApp</a>` : ''}
        ${ME.cargaMedicos ? `<button class="btn chico sec" data-editar="${esc(m.id)}">Editar</button><button class="btn chico peligro" data-borrar="${esc(m.id)}">Borrar</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`;
    document.querySelectorAll('[data-borrar]').forEach(b => b.onclick = async () => {
      const m = ms.find(x => x.id === b.dataset.borrar);
      if (!await confirmar(`¿Borrar a ${nombreMedico(m)}?`)) return;
      try { await api('DELETE', '/medicos/' + m.id); vistaMedicos(); } catch (e) { alert(e.message); }
    });
    document.querySelectorAll('[data-editar]').forEach(b => b.onclick = () => formMedico(ms.find(x => x.id === b.dataset.editar)));
  };
  const formMedico = m => {
    modal(`<h2>${m ? 'Editar médico' : 'Nuevo médico'}</h2><form id="fm">${camposPerfil(m, false)}
      <div class="mt"><label>Mail</label><input name="email" type="email" value="${esc(m && m.email)}"></div>
      <div class="acciones mt"><button class="btn" type="submit">Guardar</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
    $('#fm').onsubmit = async e => {
      e.preventDefault();
      try { const d = leerPerfil(e.target); await api(m ? 'PUT' : 'POST', '/medicos' + (m ? '/' + m.id : ''), d); cerrarModal(); toast('Guardado'); vistaMedicos(); }
      catch (err) { mostrarError(e.target, err); }
    };
  };
  $('#m-q').oninput = pintar; $('#m-prov').onchange = pintar; pintar();
  if ($('#m-add')) $('#m-add').onclick = () => formMedico(null);
}

// ============================================================ Registro y perfil
function vistaRegistro() {
  ME = null; renderNav(); document.body.classList.add('portada');
  $('#app').innerHTML = `<div class="portada-cab"><div class="logo-portada"><img src="logo-munecos.png" alt="Hospital Garrahan"></div><h1>Lazos - Trasplante hepático</h1><p class="lema">“Un trasplante a tiempo y para toda la vida”</p><p>Hospital Juan P. Garrahan</p></div><div class="login registro"><div class="card">
    <h2>Registrarme</h2>
    <p class="muted">Completá tu perfil. Lazos Garrahan revisa cada registro y te habilita para usar la app.</p>
    <form id="f">${camposPerfil({}, true)}
      <div class="grid mt"><div><label>Contraseña * (mín. 10 caracteres, letras y números)</label><input name="password" type="password" autocomplete="new-password" minlength="10" required></div>
      <div><label>Repetir contraseña *</label><input name="password2" type="password" autocomplete="new-password" required></div></div>
      <button class="btn mt" type="submit">Enviar registro</button>
    </form>
    <p class="mt"><a href="#/login">Ya tengo usuario: ingresar</a></p></div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try {
      const d = leerPerfil(e.target);
      if (d.password !== d.password2) throw new Error('Las contraseñas no coinciden');
      await api('POST', '/registro', d);
      $('#app').innerHTML = `<div class="login"><div class="card"><h1>¡Registro enviado!</h1>
        <div class="ok">Lazos Garrahan va a revisar tus datos. Cuando te habiliten, vas a poder ingresar con tu mail y contraseña.</div>
        <p class="mt"><a class="btn" href="#/login">Volver al ingreso</a></p></div></div>`;
    } catch (err) { mostrarError(e.target, err); }
  };
}
async function vistaPerfil() {
  const m = await api('GET', '/perfil');
  $('#app').innerHTML = `<div class="login registro"><div class="card"><h1>Mi perfil</h1>
    <form id="f">${ME.rol === 'admin' ? `<div><label>Nombre</label><input name="nombre" required value="${esc(m.nombre)}"></div>
      <div class="mt"><label>Teléfono (WhatsApp)</label><input name="telefono" inputmode="tel" value="${esc(m.telefono)}"></div>` : camposPerfil(m, false)}
      <p class="muted">Mail de ingreso: ${esc(m.email)}</p>
      <div class="acciones mt"><button class="btn" type="submit">Guardar</button><a class="btn sec" href="#/password">Cambiar contraseña</a></div></form></div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try { const d = ME.rol === 'admin' ? Object.assign(formData(e.target), { wa: telWpp(formData(e.target).telefono) }) : leerPerfil(e.target); await api('PUT', '/perfil', d); ME = await api('GET', '/me'); renderNav(); toast('Perfil guardado'); }
    catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Usuarios (solo Lazos Garrahan)
async function vistaUsuarios() {
  const us = await api('GET', '/usuarios');
  const pend = us.filter(u => u.rol !== 'admin' && !u.aprobado);
  $('#app').innerHTML = `<div class="fila"><div><h1>Usuarios</h1><div class="muted">Los médicos se registran solos desde la pantalla de ingreso. Acá los aprobás o los das de baja.</div></div></div>
    ${pend.length ? `<div class="aviso mt">${pend.length} registro(s) esperando aprobación.</div>` : ''}
    <div class="tabla-scroll mt"><table class="stack"><thead><tr><th>Médico/a</th><th>Centro / provincia</th><th>Especialidad / cobertura</th><th>Contacto</th><th>Estado</th><th></th></tr></thead><tbody>
    ${us.map(u => `<tr><td><b>${esc(nombreMedico(u))}</b>${u.rol === 'admin' ? '<br><span class="muted">Coordinación</span>' : ''}</td>
      <td>${esc(u.centro_atencion || '')}<br><span class="muted">${esc(u.provincia || u.centro || '')}</span></td>
      <td>${esc(u.especialidad || '')}<br><span class="muted">${esc(u.cobertura || '')}</span></td>
      <td>${esc(u.email)}<br><span class="muted nw">${esc(u.telefono || '')}</span></td>
      <td>${!u.activo ? badge('Inactivo') : (u.rol !== 'admin' && !u.aprobado ? '<span class="badge b-solicitado">Pendiente</span>' : badge('Activo'))}</td>
      <td><div class="acciones">
        ${u.rol !== 'admin' && !u.aprobado && u.activo ? `<button class="btn chico verde" data-aprobar="${u.id}">Aprobar</button>` : ''}
        ${u.rol !== 'admin' && u.aprobado ? `<button class="btn chico sec" data-reset="${u.id}">Restablecer contraseña</button>` : ''}
        ${u.id !== ME.id ? `<button class="btn chico ${u.activo ? 'peligro' : 'verde'}" data-act="${u.id}" data-v="${u.activo ? 0 : 1}">${u.activo ? (u.aprobado ? 'Dar de baja' : 'Rechazar') : 'Reactivar'}</button>` : ''}
      </div></td></tr>`).join('')}
    </tbody></table></div>`;
  const mostrarClave = (email, clave) => modal(`<h2>Contraseña temporal</h2><div class="ok">Comunique esta contraseña a <b>${esc(email)}</b> por un canal seguro. Se le pedirá cambiarla en el próximo ingreso. No volverá a mostrarse.</div>
    <p class="mt"><span class="clave">${esc(clave)}</span></p><div class="acciones mt"><button class="btn" data-cerrar>Listo</button></div>`);
  document.querySelectorAll('[data-aprobar]').forEach(b => b.onclick = async () => {
    try { await api('POST', `/usuarios/${b.dataset.aprobar}/aprobar`); toast('Usuario aprobado'); vistaUsuarios(); } catch (e) { alert(e.message); }
  });
  document.querySelectorAll('[data-reset]').forEach(b => b.onclick = async () => {
    const u = us.find(x => x.id == b.dataset.reset);
    if (!await confirmar(`¿Restablecer la contraseña de ${u.email}?`)) return;
    try { const r = await api('POST', `/usuarios/${u.id}/reset`); await vistaUsuarios(); mostrarClave(u.email, r.password_temporal); } catch (e) { alert(e.message); }
  });
  document.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    if (b.dataset.v === '0' && !await confirmar('¿Dar de baja / rechazar a este usuario? No va a poder ingresar.')) return;
    try { await api('POST', `/usuarios/${b.dataset.act}/activo`, { activo: b.dataset.v === '1' }); vistaUsuarios(); } catch (e) { alert(e.message); }
  });
}
async function vistaAuditoria() {
  const rs = await api('GET', '/auditoria');
  $('#app').innerHTML = `<h1>Auditoría</h1><p class="muted">Últimos 500 eventos (ingresos, accesos a fichas, cargas y modificaciones).</p>
    <div class="tabla-scroll"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>
    ${rs.map(r => `<tr><td>${fmt(r.fecha)}</td><td>${esc(r.nombre || '—')}<br><span class="muted">${esc(r.email || '')}</span></td><td>${esc(r.accion)}</td><td>${esc(r.detalle || '')}</td></tr>`).join('')}
    </tbody></table></div>`;
}
