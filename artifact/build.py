import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
app = (root/'public/app.js').read_text()
css = (root/'public/styles.css').read_text()
store = (root/'artifact/store.js').read_text()

def rep(a, b):
    global app
    assert app.count(a) == 1, a[:70]
    app = app.replace(a, b)

app, n = re.subn(r"async function api\(method, url, body\) \{.*?\n\}\nfunction toast", lambda m: '''async function api(method, url, body) {
  try { return JSON.parse(JSON.stringify(await STORE.handle(method, url, body ? JSON.parse(JSON.stringify(body)) : {}))); }
  catch (e) { throw e instanceof Error ? e : new Error('Error'); }
}
function toast''', app, flags=re.S); assert n == 1
app = app.replace("location.hash", "R.hash").replace("history.replaceState(null, '', ", "R.replace(")
rep("window.addEventListener('hashchange', router);", "")
rep("    try { ME = await api('GET', '/me'); } catch (e) { return; }",
    "    try { ME = await api('GET', '/me'); } catch (e) { $('#app').innerHTML = `<div class=\"error\">${esc(e.message)}</div>`; return; }")
rep("¿Eliminar este control? Quedará registrado en la auditoría.", "¿Eliminar este control? No se puede deshacer.")

import base64
logo = 'data:image/png;base64,' + base64.b64encode((root/'public/logo-munecos.png').read_bytes()).decode()
app = app.replace('src="logo-munecos.png"', 'src="' + logo + '"')
html = f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Red Lazos</title>
<style>
{css}
#b-print {{ display: none; }}
.pie {{ max-width: 1200px; margin: 0 auto; padding: 0 1.2rem 1.5rem; font-size: .82rem; color: var(--gris); }}
</style>
</head>
<body>
<header id="topbar" class="topbar hidden">
  <div class="brand"><img class="logo-barra" src="{logo}" alt=""><div class="brand-txt"><b>Lazos - Trasplante hepático</b><span>Hospital Juan P. Garrahan</span></div></div>
  <nav id="nav"></nav>
</header>
<div id="banner"></div>
<main id="app"><p class="muted">Cargando…</p></main>
<p class="pie">Los datos se guardan en esta página de Claude y solo los ven las personas con quienes la compartas como colaboradoras.</p>
<div id="modal" class="modal hidden"><div class="modal-box"><div id="modal-body"></div></div></div>
<div id="toast" class="toast hidden"></div>
<script>
{store}
{app}
</script>
</body>
</html>
'''
(root/'artifact/index.html').write_text(html)
print('ok', len(html))
