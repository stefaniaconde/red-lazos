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
function cerrarModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }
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
  ['Peso y talla', [['peso', 'Peso', 'kg'], ['talla', 'Talla', 'cm']]],
  ['Hepatograma', [['bt', 'Bilirrubina total', 'mg/dL'], ['bd', 'Bilirrubina directa', 'mg/dL'], ['got', 'GOT / AST', 'U/L'], ['gpt', 'GPT / ALT', 'U/L'], ['fal', 'FAL', 'U/L'], ['ggt', 'GGT', 'U/L'], ['rin', 'RIN', '']]],
  ['Albúmina', [['albumina', 'Albúmina', 'g/dL']]],
  ['Hemograma', [['hb', 'Hemoglobina', 'g/dL'], ['hto', 'Hematocrito', '%'], ['gb', 'Glóbulos blancos', '/mm³'], ['neutrofilos', 'Neutrófilos', '/mm³'], ['linfocitos', 'Linfocitos', '/mm³'], ['plaquetas', 'Plaquetas', '/mm³']]],
  ['Función renal', [['urea', 'Urea', 'mg/dL'], ['creatinina', 'Creatinina', 'mg/dL']]],
  ['Medio interno', [['na', 'Sodio (Na)', 'mEq/L'], ['k', 'Potasio (K)', 'mEq/L'], ['cl', 'Cloro (Cl)', 'mEq/L'], ['ca', 'Calcio (Ca)', 'mg/dL'], ['mg', 'Magnesio (Mg)', 'mg/dL'], ['p', 'Fósforo (P)', 'mg/dL'], ['ph', 'pH', ''], ['hco3', 'Bicarbonato (HCO₃)', 'mEq/L']]],
  ['Dosaje de inmunosupresores', [['tacrolimus', 'Tacrolimus', 'ng/mL'], ['ciclosporina', 'Ciclosporina', 'ng/mL'], ['everolimus', 'Everolimus', 'ng/mL'], ['sirolimus', 'Sirolimus', 'ng/mL']]]
];
const ECO = [['arteria_hepatica', 'Arteria hepática'], ['vena_porta', 'Vena porta'], ['vsh', 'Venas suprahepáticas (VSH)'], ['via_biliar', 'Vía biliar'], ['liquido_libre', 'Líquido libre'], ['bazo', 'Bazo']];
const isTexto = lista => (lista || []).map(x => `${x.droga === 'Otro' && x.detalle ? x.detalle : x.droga}${x.dosis ? ' — ' + x.dosis : ''}`);

// ============================================================ Navegación
function renderNav() {
  const top = $('#topbar');
  if (!ME) { top.classList.add('hidden'); return; }
  top.classList.remove('hidden');
  const h = location.hash;
  const link = (href, txt) => `<a href="${href}" class="${h.startsWith(href) ? 'activo' : ''}">${txt}</a>`;
  $('#nav').innerHTML = link('#/pacientes', 'Pacientes') + link('#/turnos', 'Turnos') + link('#/agenda', 'Agenda') +
    (ME.rol === 'admin' ? link('#/usuarios', 'Usuarios') + link('#/auditoria', 'Auditoría') : '') +
    link('#/password', 'Mi contraseña') + `<button id="salir">Salir</button>` +
    `<span class="usuario">${esc(ME.nombre)} · ${esc(ME.centro)}</span>`;
  $('#salir').onclick = async () => { await api('POST', '/logout').catch(() => {}); ME = null; location.hash = '#/login'; };
}

const rutas = [
  [/^#\/login$/, vistaLogin],
  [/^#\/password$/, vistaPassword],
  [/^#\/pacientes$/, vistaPacientes],
  [/^#\/paciente\/nuevo$/, () => vistaFormPaciente(null)],
  [/^#\/paciente\/([\w-]+)\/editar$/, m => vistaFormPaciente(m[1])],
  [/^#\/paciente\/([\w-]+)\/control(?:\/([\w-]+))?$/, m => vistaFormControl(m[1], m[2])],
  [/^#\/paciente\/([\w-]+)(?:\/(\w+))?$/, m => vistaPaciente(m[1], m[2])],
  [/^#\/turnos$/, vistaTurnos],
  [/^#\/agenda$/, vistaAgenda],
  [/^#\/usuarios$/, vistaUsuarios],
  [/^#\/auditoria$/, vistaAuditoria]
];
async function router() {
  cerrarModal();
  if (!CAT) CAT = await api('GET', '/catalogos');
  if (!ME && location.hash !== '#/login') {
    try { ME = await api('GET', '/me'); } catch (e) { return; }
  }
  if (ME && ME.debe_cambiar && location.hash !== '#/password') { location.hash = '#/password'; return; }
  if (ME && (location.hash === '#/login' || !location.hash || location.hash === '#/')) { location.hash = '#/pacientes'; return; }
  renderNav();
  for (const [re, fn] of rutas) {
    const m = location.hash.match(re);
    if (m) {
      try { await fn(m); } catch (e) { $('#app').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = ME ? '#/pacientes' : '#/login';
}
window.addEventListener('hashchange', router);
router();

// ============================================================ Login y contraseña
function vistaLogin() {
  ME = null; renderNav();
  $('#app').innerHTML = `
  <div class="login"><div class="card">
    <h1><span class="logo">∞</span> Red Lazos</h1>
    <p class="muted">Seguimiento de pacientes con trasplante hepático pediátrico<br>Hospital Garrahan · Provincias · Paraguay</p>
    <form id="f">
      <div class="campo"><label>Email</label><input name="email" type="email" autocomplete="username" required autofocus></div>
      <div class="campo mt"><label>Contraseña</label><input name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn mt ancho" type="submit">Ingresar</button>
    </form>
    <p class="muted mt">Acceso exclusivo para profesionales autorizados. Si no tiene usuario, solicítelo a la coordinación de la red.</p>
  </div></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/login', formData(e.target)); ME = await api('GET', '/me'); location.hash = ME.debe_cambiar ? '#/password' : '#/pacientes'; }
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
    try { await api('POST', '/password', d); ME.debe_cambiar = 0; toast('Contraseña actualizada'); location.hash = '#/pacientes'; }
    catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Lista de pacientes
async function vistaPacientes() {
  $('#app').innerHTML = `
    <div class="fila"><div><h1>Pacientes trasplantados</h1>
      <div class="muted">${ME.esGarrahan ? 'Todos los pacientes de la red' : 'Pacientes con seguimiento en ' + esc(ME.centro)}</div></div>
      <a class="btn" href="#/paciente/nuevo">+ Cargar paciente</a></div>
    <div id="stats" class="stats mt"></div>
    <div class="card fila">
      <input id="q" placeholder="Buscar por apellido, nombre o DNI…" class="flex1">
    </div>
    <div id="lista"></div>`;
  const cargar = async () => {
    const qs = new URLSearchParams({ q: $('#q').value });
    const ps = await api('GET', '/pacientes?' + qs);
    const turnos = ps.reduce((s, p) => s + p.turnos_pendientes, 0);
    const sin6m = ps.filter(p => !p.ultimo_control || (Date.now() - new Date(p.ultimo_control)) > 182 * 864e5).length;
    $('#stats').innerHTML = `<div class="stat"><b>${ps.length}</b>Pacientes</div>
      <div class="stat"><b>${turnos}</b>Turnos pendientes</div>
      <div class="stat"><b>${sin6m}</b>Sin control en 6 meses</div>`;
    $('#lista').innerHTML = !ps.length ? '<div class="card muted">No hay pacientes cargados.</div>' : `
      <div class="tabla-scroll"><table><thead><tr><th>Paciente</th><th>DNI</th><th>Edad</th><th>Fecha TH</th><th>Tiempo post-TH</th><th>Seguimiento</th><th>Inmunosupresión</th><th>Último control</th><th>Turnos</th></tr></thead><tbody>
      ${ps.map(p => `<tr class="clic" data-id="${p.id}">
        <td><b>${esc(p.apellido)}</b>, ${esc(p.nombre)}</td><td>${esc(p.dni)}</td><td class="nw">${edad(p.fecha_nac)}</td>
        <td>${fmt(p.fecha_th)}</td><td class="nw">${edad(p.fecha_th)}</td><td>${esc(p.provincia)}</td>
        <td>${isTexto(p.inmunosupresion).map(esc).join('<br>')}</td>
        <td>${p.ultimo_control ? fmt(p.ultimo_control) : '<span class="muted">—</span>'}</td>
        <td>${p.turnos_pendientes ? `<span class="badge b-asignado">${p.turnos_pendientes} turno(s)</span>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;
    document.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => location.hash = '#/paciente/' + tr.dataset.id);
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(cargar, 250); };
  await cargar();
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
      </div></fieldset>
      <fieldset class="grupo"><legend>Trasplante y seguimiento</legend><div class="grid">
        <div><label>Fecha del trasplante hepático *</label><input name="fecha_th" type="date" required max="${hoy()}" value="${esc(p.fecha_th)}"></div>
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
      <div class="acciones"><button class="btn" type="submit">Guardar</button><a class="btn sec" href="${id ? '#/paciente/' + id : '#/pacientes'}">Cancelar</a></div>
    </form>`;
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
      const r = await api(id ? 'PUT' : 'POST', '/pacientes' + (id ? '/' + id : ''), d);
      toast('Paciente guardado'); location.hash = '#/paciente/' + (id || r.id);
    } catch (err) { mostrarError(e.target, err); }
  };
}

// ============================================================ Ficha del paciente
async function vistaPaciente(id, tab) {
  tab = tab || 'evolucion';
  const { paciente: p, controles, turnos } = await api('GET', '/pacientes/' + id);
  const pend = turnos.filter(t => ['Solicitado', 'Asignado'].includes(t.estado)).length;
  $('#app').innerHTML = `
    <div class="card">
      <div class="fila"><div><h1>${esc(p.apellido)}, ${esc(p.nombre)}</h1>
        <span class="muted">DNI ${esc(p.dni)} · ${edad(p.fecha_nac)} · Seguimiento: ${esc(p.provincia)}</span></div>
        <div class="acciones">
          <a class="btn" href="#/paciente/${id}/control">+ Nuevo control</a>
          <button class="btn sec" id="b-turno">Solicitar turno</button>
          <a class="btn sec" href="#/paciente/${id}/editar">Editar datos</a>
          <button class="btn sec" id="b-print">Imprimir</button>
        </div></div>
      <div class="datos">
        <div><span>Fecha de nacimiento</span>${fmt(p.fecha_nac)}</div>
        <div><span>Fecha de trasplante</span>${fmt(p.fecha_th)} (${edad(p.fecha_th)} post-TH; edad al TH ${edad(p.fecha_nac, p.fecha_th)})</div>
        <div><span>Diagnóstico de base</span>${esc(p.diagnostico) || '—'}</div>
        <div><span>Médico/a referente</span>${esc(p.medico_referente) || '—'}</div>
        <div><span>Contacto</span>${esc(p.contacto) || '—'}</div>
        <div><span>Inmunosupresión actual</span>${isTexto(p.inmunosupresion).map(esc).join('<br>') || '—'}</div>
      </div>
    </div>
    <div class="tabs">
      ${[['evolucion', 'Evolución'], ['controles', `Controles (${controles.length})`], ['turnos', `Turnos (${pend} pendientes)`]]
        .map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'activo' : ''}">${t}</button>`).join('')}
    </div>
    <div id="panel"></div>`;
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => history.replaceState(null, '', '#/paciente/' + id + '/' + b.dataset.tab) || vistaPaciente(id, b.dataset.tab));
  $('#b-print').onclick = () => window.print();
  $('#b-turno').onclick = () => modalTurno(p);

  const panel = $('#panel');
  if (tab === 'evolucion') panel.innerHTML = tablaEvolucion(controles);
  if (tab === 'controles') {
    panel.innerHTML = controles.length ? controles.map(c => `<div class="item">
      <div class="fila"><div><b>${fmt(c.fecha)}</b> ${badge(c.origen === 'Garrahan' ? 'Garrahan' : 'Provincia')} <span class="muted">${esc(c.centro)} · cargó ${esc(c.cargado_por_nombre)}</span></div>
      ${(c.cargado_por === ME.id || ME.rol === 'admin' || ME.editaTodo) ? `<div class="acciones noprint">${c.origen === 'Provincia' ? botonWpp(p, c, true) : ''}<a class="btn chico sec" href="#/paciente/${id}/control/${c.id}">Editar</a><button class="btn chico peligro" data-del="${c.id}">Eliminar</button></div>` : ''}</div>
      ${detalleControl(c)}</div>`).join('') : '<div class="card muted">Sin controles cargados.</div>';
    panel.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!await confirmar('¿Eliminar este control? Quedará registrado en la auditoría.')) return;
      try { await api('DELETE', `/pacientes/${id}/controles/${b.dataset.del}`); toast('Control eliminado'); vistaPaciente(id, 'controles'); } catch (e) { alert(e.message); }
    });
  }
  if (tab === 'turnos') panel.innerHTML = tablaTurnos(turnos, false);
  if (tab === 'turnos') enlazarTurnos(panel, () => vistaPaciente(id, 'turnos'), turnos, p);
  if (AVISO) {
    const c = AVISO; AVISO = null;
    modal(`<h2>Control guardado</h2><p>Avisale al equipo de Lazos que cargaste este control:</p>
      <div class="acciones mt">${botonWpp(p, c)}<button class="btn sec" data-cerrar>Ahora no</button></div>`);
  }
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

function tablaEvolucion(controles) {
  if (!controles.length) return '<div class="card muted">Todavía no hay controles. Use “+ Nuevo control” para cargar el primero.</div>';
  const cols = controles.slice(0, 30); // más recientes primero
  let filas = '';
  for (const [grupo, campos] of LAB) {
    const usados = campos.filter(([k]) => cols.some(c => c.lab[k] != null));
    if (!usados.length) continue;
    filas += `<tr class="sec"><td colspan="${cols.length + 1}">${grupo}</td></tr>`;
    filas += usados.map(([k, l, u]) => `<tr><td>${l} <span class="unidad">${u}</span></td>${cols.map(c => `<td>${c.lab[k] != null ? c.lab[k] : ''}</td>`).join('')}</tr>`).join('');
  }
  const ecoUsados = ECO.filter(([k]) => cols.some(c => c.eco[k]));
  if (ecoUsados.length || cols.some(c => c.eco.bazo_cm != null)) {
    filas += `<tr class="sec"><td colspan="${cols.length + 1}">Ecografía abdominal</td></tr>`;
    filas += ecoUsados.map(([k, l]) => `<tr><td>${l}</td>${cols.map(c => `<td>${c.eco[k] ? `<span class="badge ${claseBadge(c.eco[k])}">${c.eco[k]}</span>` : ''}</td>`).join('')}</tr>`).join('');
    if (cols.some(c => c.eco.bazo_cm != null)) filas += `<tr><td>Tamaño del bazo <span class="unidad">cm</span></td>${cols.map(c => `<td>${c.eco.bazo_cm != null ? c.eco.bazo_cm : ''}</td>`).join('')}</tr>`;
  }
  return `<div class="tabla-scroll"><table class="evol"><thead><tr><th>Parámetro</th>
    ${cols.map(c => `<th>${fmt(c.fecha)}<br><span class="badge ${claseBadge(c.origen)}">${c.origen === 'Garrahan' ? 'Garrahan' : esc(c.centro)}</span></th>`).join('')}
    </tr></thead><tbody>${filas}</tbody></table></div>
    <p class="muted">Columnas ordenadas de la más reciente a la más antigua. Azul = control Garrahan · Verde = control provincial.</p>`;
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
      <h2>Laboratorio</h2><p class="muted">Cargue solo los valores disponibles; los campos vacíos no se guardan.</p>
      ${LAB.map(([grupo, campos]) => `<fieldset class="grupo"><legend>${grupo}</legend><div class="grid chica">
        ${campos.map(([k, l, u]) => `<div><label>${l} <span class="unidad">${u}</span></label><input name="lab.${k}" inputmode="decimal" pattern="[0-9]*[.,]?[0-9]*"></div>`).join('')}
      </div></fieldset>`).join('')}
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

// ============================================================ Turnos
function modalTurno(p) {
  const id = p.id;
  modal(`<h2>Solicitar turno en Garrahan</h2><form id="fm">
    <div><label>Comentario (opcional)</label><textarea name="motivo" placeholder="Ej: control anual"></textarea></div>
    <div class="acciones mt"><button class="btn" type="submit">Enviar solicitud</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
  $('#fm').onsubmit = async e => {
    e.preventDefault();
    try {
      const d = formData(e.target);
      await api('POST', `/pacientes/${id}/turnos`, d);
      await vistaPaciente(id, 'turnos');
      modal(`<h2>Turno solicitado</h2><p>¿Querés avisarle al médico referente por WhatsApp?</p>
        <div class="acciones mt"><button class="btn verde" id="b-ref">Enviar a médico referente</button><button class="btn sec" data-cerrar>Ahora no</button></div>`);
      $('#b-ref').onclick = () => modalReferente(p, { estado: 'Solicitado', motivo: d.motivo });
    }
    catch (err) { mostrarError(e.target, err); }
  };
}

function tablaTurnos(turnos, conPaciente) {
  if (!turnos.length) return '<div class="card muted">No hay turnos.</div>';
  return `<div class="tabla-scroll"><table><thead><tr>${conPaciente ? '<th>Paciente</th><th>Provincia</th>' : ''}<th>Solicitado</th><th>Comentario</th><th>Estado</th><th>Turno asignado</th><th class="noprint"></th></tr></thead><tbody>
  ${turnos.map(t => `<tr>
    ${conPaciente ? `<td><a href="#/paciente/${t.patient_id}">${esc(t.apellido)}, ${esc(t.nombre)}</a><br><span class="muted">DNI ${esc(t.dni)}</span></td><td>${esc(t.provincia)}</td>` : ''}
    <td>${fmt(t.creado)}<br><span class="muted">${esc(t.solicitado_por_nombre)}${t.solicitado_por_centro ? ' (' + esc(t.solicitado_por_centro) + ')' : ''}</span></td>
    <td>${esc(t.motivo)}</td><td>${badge(t.estado)}</td>
    <td>${t.fecha_asignada ? '<b>' + fmt(t.fecha_asignada.replace('T', ' ')) + '</b>' : ''}${t.respuesta ? `<br><span class="muted">${esc(t.respuesta)}</span>` : ''}${t.gestionado_por_nombre ? `<br><span class="muted">por ${esc(t.gestionado_por_nombre)}</span>` : ''}</td>
    <td class="noprint">${['Solicitado', 'Asignado'].includes(t.estado) ? `<div class="acciones">
      ${ME.esGarrahan ? `<button class="btn chico" data-asignar="${t.id}">${t.estado === 'Asignado' ? 'Reprogramar' : 'Asignar'}</button>` : ''}
      ${ME.esGarrahan && t.estado === 'Asignado' ? `<button class="btn chico verde" data-estado="Realizado" data-id="${t.id}">Realizado</button>` : ''}
      <button class="btn chico verde" data-ref="${t.id}">Enviar a médico referente</button>
      <button class="btn chico sec" data-estado="Cancelado" data-id="${t.id}">Cancelar</button></div>` : ''}</td>
  </tr>`).join('')}</tbody></table></div>`;
}
function enlazarTurnos(cont, recargar, turnos, paciente) {
  cont.querySelectorAll('[data-ref]').forEach(b => b.onclick = async () => {
    const t = turnos.find(x => String(x.id) === b.dataset.ref);
    try { modalReferente(paciente || (await api('GET', '/pacientes/' + t.patient_id)).paciente, t); } catch (e) { alert(e.message); }
  });
  cont.querySelectorAll('[data-estado]').forEach(b => b.onclick = async () => {
    if (b.dataset.estado === 'Cancelado' && !await confirmar('¿Cancelar este turno?')) return;
    try { await api('PUT', '/turnos/' + b.dataset.id, { estado: b.dataset.estado }); toast('Turno actualizado'); recargar(); } catch (e) { alert(e.message); }
  });
  cont.querySelectorAll('[data-asignar]').forEach(b => b.onclick = () => {
    modal(`<h2>Asignar turno</h2><form id="fm">
      <div><label>Fecha y hora *</label><input type="datetime-local" name="fecha_asignada" required></div>
      <div class="mt"><label>Indicaciones para el equipo provincial / familia</label><textarea name="respuesta" placeholder="Lugar, ayuno, estudios a traer…"></textarea></div>
      <div class="acciones mt"><button class="btn" type="submit">Asignar</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
    $('#fm').onsubmit = async e => {
      e.preventDefault();
      try { await api('PUT', '/turnos/' + b.dataset.asignar, { estado: 'Asignado', ...formData(e.target) }); cerrarModal(); toast('Turno asignado'); recargar(); }
      catch (err) { mostrarError(e.target, err); }
    };
  });
}
async function vistaTurnos() {
  $('#app').innerHTML = `<div class="fila"><div><h1>Turnos</h1><div class="muted">${ME.esGarrahan ? 'Solicitudes de toda la red. Primero las pendientes de asignar.' : 'Solicitudes de pacientes de ' + esc(ME.centro)}</div></div>
    <select id="est" class="noprint"><option value="">Todos los estados</option>${opciones(CAT.ESTADOS_TURNO, 'Solicitado')}</select></div>
    <p class="muted">Para solicitar un turno nuevo, ingrese a la ficha del paciente → “Solicitar turno”.</p><div id="lista" class="mt"></div>`;
  const cargar = async () => {
    const ts = await api('GET', '/turnos?estado=' + encodeURIComponent($('#est').value));
    $('#lista').innerHTML = tablaTurnos(ts, true); enlazarTurnos($('#lista'), cargar, ts);
  };
  $('#est').onchange = cargar;
  await cargar();
}

// ============================================================ Envío al médico referente y agenda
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
function mensajeReferente(p, t) {
  const quien = `${p.apellido}, ${p.nombre}`;
  if (t.estado === 'Asignado' && t.fecha_asignada)
    return `Red Lazos: ${quien} tiene turno en el Hospital Garrahan el ${fmt(t.fecha_asignada.replace('T', ' '))}.` + (t.respuesta ? ` Indicaciones: ${t.respuesta}` : '');
  return `Red Lazos: se solicitó un turno en el Hospital Garrahan para ${quien}.` + (t.motivo ? ` Motivo: ${t.motivo}.` : '') + ' Te avisamos la fecha cuando esté asignado.';
}
async function modalReferente(p, t) {
  const agenda = await api('GET', '/agenda');
  const norm = x => String(x || '').trim().toLowerCase();
  const pre = agenda.find(a => p.referente_tel && a.wa === p.referente_tel) || agenda.find(a => p.medico_referente && norm(a.nombre) === norm(p.medico_referente));
  modal(`<h2>Enviar a médico referente</h2><p class="muted">${esc(p.apellido)}, ${esc(p.nombre)}</p><form id="fm">
    <div><label>Contacto</label><select id="ag-sel">
      <option value="">+ Nuevo número…</option>
      ${agenda.map(a => `<option value="${esc(a.id)}" ${pre && pre.id === a.id ? 'selected' : ''}>${esc(a.nombre)} · ${esc(a.telefono)}${a.provincia ? ' · ' + esc(a.provincia) : ''}</option>`).join('')}
    </select></div>
    <div id="ag-nuevo" class="mt">
      <div class="grid"><div><label>Nombre del médico/a</label><input name="nombre" value="${esc(p.medico_referente)}"></div>
      <div><label>Teléfono (WhatsApp)</label><input name="telefono" inputmode="tel" placeholder="Ej: 387 412 3456"></div></div>
      <p class="muted">Con código de área, sin 0 ni 15. Para Paraguay empezá con +595.</p>
      <label class="chk-linea"><input type="checkbox" id="ag-guardar" checked> Guardar en la agenda</label>
    </div>
    <div class="mt"><label>Mensaje</label><textarea id="ag-msg">${esc(mensajeReferente(p, t))}</textarea></div>
    <div class="acciones mt"><a class="btn verde" id="ag-ir" target="_blank" rel="noopener" href="#">Abrir WhatsApp</a><button type="button" class="btn sec" data-cerrar>Cancelar</button></div>
  </form>`);
  const f = $('#fm'), sel = $('#ag-sel'), ir = $('#ag-ir');
  const elegido = () => agenda.find(a => a.id === sel.value);
  const numero = () => elegido() ? elegido().wa : telWpp(f.elements.telefono.value);
  const actualizar = () => {
    $('#ag-nuevo').classList.toggle('hidden', !!elegido());
    const n = numero();
    ir.href = n ? 'https://wa.me/' + n + '?text=' + encodeURIComponent($('#ag-msg').value) : '#';
  };
  sel.onchange = actualizar; f.oninput = actualizar; actualizar();
  ir.onclick = e => {
    const n = numero();
    if (!n) { e.preventDefault(); mostrarError(f, new Error('Elegí un contacto o escribí un teléfono válido')); return; }
    const c = elegido();
    const guardarNuevo = !c && $('#ag-guardar').checked;
    setTimeout(async () => {
      try {
        if (guardarNuevo) await api('POST', '/agenda', { nombre: f.elements.nombre.value || 'Sin nombre', telefono: f.elements.telefono.value, wa: n, provincia: p.provincia || '' });
        if (p.id && p.referente_tel !== n) await api('POST', `/pacientes/${p.id}/referente`, { wa: n });
      } catch (err) { /* el envío ya se abrió; si falla el guardado no se interrumpe */ }
      cerrarModal(); toast(guardarNuevo ? 'Contacto guardado en la agenda' : 'Listo');
    }, 0);
  };
}
async function vistaAgenda() {
  const ag = await api('GET', '/agenda');
  $('#app').innerHTML = `<div class="fila"><div><h1>Agenda</h1><div class="muted">Médicos referentes. Se completa sola cada vez que enviás un turno a un número nuevo.</div></div>
    <button class="btn" id="ag-add">+ Agregar contacto</button></div>
    <div class="card fila mt"><input id="ag-q" class="flex1" placeholder="Buscar por nombre, teléfono o provincia…"></div>
    <div id="ag-lista"></div>`;
  const pintar = () => {
    const q = $('#ag-q').value.toLowerCase();
    const xs = ag.filter(a => (a.nombre + ' ' + a.telefono + ' ' + (a.provincia || '')).toLowerCase().includes(q));
    $('#ag-lista').innerHTML = !xs.length ? '<div class="card muted">Todavía no hay contactos.</div>' : `<div class="tabla-scroll"><table><thead><tr><th>Nombre</th><th>Teléfono</th><th>Provincia / país</th><th></th></tr></thead><tbody>
      ${xs.map(a => `<tr><td>${esc(a.nombre)}</td><td class="nw">${esc(a.telefono)}</td><td>${esc(a.provincia || '')}</td>
        <td><div class="acciones"><a class="btn chico verde" target="_blank" rel="noopener" href="https://wa.me/${esc(a.wa)}">WhatsApp</a>
        <button class="btn chico peligro" data-borrar="${esc(a.id)}">Borrar</button></div></td></tr>`).join('')}</tbody></table></div>`;
    document.querySelectorAll('[data-borrar]').forEach(b => b.onclick = async () => {
      const a = ag.find(x => x.id === b.dataset.borrar);
      if (!await confirmar(`¿Borrar a ${a.nombre} de la agenda?`)) return;
      try { await api('DELETE', '/agenda/' + a.id); vistaAgenda(); } catch (e) { alert(e.message); }
    });
  };
  $('#ag-q').oninput = pintar; pintar();
  $('#ag-add').onclick = () => {
    modal(`<h2>Nuevo contacto</h2><form id="fm">
      <div><label>Nombre *</label><input name="nombre" required></div>
      <div class="mt"><label>Teléfono (WhatsApp) *</label><input name="telefono" inputmode="tel" required placeholder="Ej: 387 412 3456"></div>
      <p class="muted">Con código de área, sin 0 ni 15. Para Paraguay empezá con +595.</p>
      <div class="mt"><label>Provincia / país</label><select name="provincia"><option value=""></option>${opciones(CAT.JURISDICCIONES)}</select></div>
      <div class="acciones mt"><button class="btn" type="submit">Guardar</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
    $('#fm').onsubmit = async e => {
      e.preventDefault(); const d = formData(e.target); d.wa = telWpp(d.telefono);
      if (!d.wa) return mostrarError(e.target, new Error('Teléfono inválido: poné el código de área, sin 0 ni 15'));
      try { await api('POST', '/agenda', d); cerrarModal(); toast('Contacto guardado'); vistaAgenda(); } catch (err) { mostrarError(e.target, err); }
    };
  };
}

// ============================================================ Usuarios (admin)
async function vistaUsuarios() {
  const us = await api('GET', '/usuarios');
  $('#app').innerHTML = `<div class="fila"><h1>Usuarios</h1><button class="btn" id="nuevo">+ Nuevo usuario</button></div>
    <div class="tabla-scroll mt"><table><thead><tr><th>Nombre</th><th>Email</th><th>Rol</th><th>Centro</th><th>Estado</th><th></th></tr></thead><tbody>
    ${us.map(u => `<tr><td>${esc(u.nombre)}</td><td>${esc(u.email)}</td><td>${esc({ admin: 'Administrador (Garrahan)', garrahan: 'Médico/a Garrahan', provincial: 'Médico/a provincial' }[u.rol])}</td>
      <td>${esc(u.centro)}</td><td>${u.activo ? (u.debe_cambiar ? badge('Pendiente 1er ingreso') : badge('Activo')) : badge('Inactivo')}</td>
      <td><div class="acciones"><button class="btn chico sec" data-reset="${u.id}">Restablecer contraseña</button>
      ${u.id !== ME.id ? `<button class="btn chico ${u.activo ? 'peligro' : 'verde'}" data-act="${u.id}" data-v="${u.activo ? 0 : 1}">${u.activo ? 'Desactivar' : 'Activar'}</button>` : ''}</div></td></tr>`).join('')}
    </tbody></table></div>`;
  const mostrarClave = (email, clave) => modal(`<h2>Contraseña temporal</h2><div class="ok">Comunique esta contraseña a <b>${esc(email)}</b> por un canal seguro. Se le pedirá cambiarla en el primer ingreso. No volverá a mostrarse.</div>
    <p class="mt"><span class="clave">${esc(clave)}</span></p><div class="acciones mt"><button class="btn" data-cerrar>Listo</button></div>`);
  $('#nuevo').onclick = () => {
    modal(`<h2>Nuevo usuario</h2><form id="fm">
      <div><label>Nombre y apellido *</label><input name="nombre" required></div>
      <div class="mt"><label>Email *</label><input type="email" name="email" required></div>
      <div class="mt"><label>Rol *</label><select name="rol" id="rol">
        <option value="provincial">Médico/a provincial</option><option value="garrahan">Médico/a Garrahan (TH)</option><option value="admin">Administrador (Garrahan)</option></select></div>
      <div class="mt" id="c-centro"><label>Provincia / país *</label><select name="centro"><option value="">Seleccionar…</option>${opciones(CAT.JURISDICCIONES)}</select></div>
      <div class="acciones mt"><button class="btn" type="submit">Crear</button><button type="button" class="btn sec" data-cerrar>Cancelar</button></div></form>`);
    $('#rol').onchange = () => $('#c-centro').classList.toggle('hidden', $('#rol').value !== 'provincial');
    $('#fm').onsubmit = async e => {
      e.preventDefault(); const d = formData(e.target);
      try { const r = await api('POST', '/usuarios', d); await vistaUsuarios(); mostrarClave(d.email, r.password_temporal); } catch (err) { mostrarError(e.target, err); }
    };
  };
  document.querySelectorAll('[data-reset]').forEach(b => b.onclick = async () => {
    const u = us.find(x => x.id == b.dataset.reset);
    if (!await confirmar(`¿Restablecer la contraseña de ${u.email}?`)) return;
    try { const r = await api('POST', `/usuarios/${u.id}/reset`); await vistaUsuarios(); mostrarClave(u.email, r.password_temporal); } catch (e) { alert(e.message); }
  });
  document.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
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
