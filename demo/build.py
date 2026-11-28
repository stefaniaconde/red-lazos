import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
app = (root/'public/app.js').read_text()
css = (root/'public/styles.css').read_text()
mock = (root/'demo/mock.js').read_text()

new_api = '''async function api(method, url, body) {
  try { return JSON.parse(JSON.stringify(DEMO.handle(method, url, body ? JSON.parse(JSON.stringify(body)) : {}))); }
  catch (e) { if (e.status === 401 && url !== '/login') { ME = null; R.hash = '#/login'; } throw e; }
}
function toast'''
app, n = re.subn(r"async function api\(method, url, body\) \{.*?\n\}\nfunction toast", lambda m: new_api, app, flags=re.S); assert n == 1
app = app.replace("location.hash", "R.hash").replace("history.replaceState(null, '', ", "R.replace(")
app = app.replace("window.addEventListener('hashchange', router);", "")
old = '<p class="muted mt">Acceso exclusivo para profesionales autorizados. Si no tiene usuario, solicítelo a la coordinación de la red.</p>'
assert old in app
app = app.replace(old, '''<div class="demo-users mt"><b>Probá entrar como:</b> (contraseña: <code>demo</code>)
      <button type="button" class="btn sec" data-demo="garrahan@demo">Coordinación Garrahan (administradora)</button>
      <button type="button" class="btn sec" data-demo="th@demo">Médico/a de TH Garrahan</button>
      <button type="button" class="btn sec" data-demo="salta@demo">Pediatra de Salta</button>
      <button type="button" class="btn sec" data-demo="paraguay@demo">Pediatra de Paraguay</button>
      <button type="button" class="btn sec" data-demo="misiones@demo">Pediatra de Misiones</button></div>''')
old = "  $('#f').onsubmit = async e => {\n    e.preventDefault();\n    try { await api('POST', '/login'"
assert old in app
app = app.replace(old, "  document.querySelectorAll('[data-demo]').forEach(b => b.onclick = () => { $('[name=email]').value = b.dataset.demo; $('[name=password]').value = 'demo'; $('#f').requestSubmit(); });\n" + old)

demo_css = '''
.demo-banner { background: #fff4d6; color: #6b4b00; text-align: center; padding: .45rem 1rem; font-size: .88rem; border-bottom: 1px solid #ecd9a0; }
.demo-users { display: grid; gap: .45rem; text-align: left; }
.demo-users .btn { width: 100%; text-align: left; }
#b-print { display: none; }
code { background: var(--azul-claro); padding: 0 .3rem; border-radius: 4px; }
'''
html = f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Red Lazos (demo)</title>
<style>
{css}
{demo_css}
</style>
</head>
<body>
<div class="demo-banner"><b>Demostración</b> · Todos los pacientes y médicos son ficticios · Lo que cargues se borra al recargar la página</div>
<header id="topbar" class="topbar hidden">
  <div class="brand"><span class="logo">∞</span> Red Lazos <small>Seguimiento de trasplante hepático pediátrico</small></div>
  <nav id="nav"></nav>
</header>
<main id="app"></main>
<div id="modal" class="modal hidden"><div class="modal-box"><div id="modal-body"></div></div></div>
<div id="toast" class="toast hidden"></div>
<script>
{mock}
{app}
</script>
</body>
</html>
'''
(root/'demo/index.html').write_text(html)
print('ok', len(html))
