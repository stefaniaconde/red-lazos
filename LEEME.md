# Red Lazos — Seguimiento de trasplante hepático pediátrico

Aplicación web para ordenar el seguimiento de los pacientes con trasplante hepático (TH) de la red federal Lazos:
Hospital Garrahan + provincias argentinas + Paraguay.

## Qué hace

**Acceso con contraseña** y dos perfiles:

| Perfil | Qué ve / puede hacer |
|---|---|
| **Lazos Garrahan** (un único usuario de coordinación) | Ve todos los pacientes, pide turnos a los médicos de la red, aprueba o da de baja usuarios y ve la auditoría |
| **Médico/a de la red** (provincias y Paraguay) | Se registra solo (nombre, apellido, centro de atención, provincia, cobertura pública/privada, especialidad, teléfono y mail). Entra recién cuando Lazos Garrahan lo aprueba. Ve los pacientes de su provincia y los que tienen turnos pedidos a él; carga pacientes y controles y confirma turnos |

**Paciente:** etapa (pre o post-trasplante), nombre, apellido, DNI, fecha de nacimiento (la edad se calcula sola), fecha del TH (se muestra el tiempo post-TH),
diagnóstico de base, provincia/país de seguimiento, médico referente, contacto e **inmunosupresión actual** (tacrolimus,
ciclosporina, micofenolato, everolimus, sirolimus, corticoides, otro; con la dosis de cada uno), medicación de base,
complicaciones y esquema de vacunas.

**Controles:** cada control queda marcado automáticamente como **Garrahan** o **Provincia** según quién lo carga.
- Laboratorio con valores: hepatograma (BT, BD, GOT, GPT, FAL, **GGT**, RIN), albúmina, hemograma, función renal,
  medio interno y dosaje de inmunosupresores.
- Ecografía abdominal: arteria hepática, vena porta, VSH, vía biliar, líquido libre y bazo como **Normal / Anormal /
  No evaluado**, tamaño del bazo en cm y un texto libre para describir lo anormal.
- Pestaña **Evolución**: tabla con todos los controles uno al lado del otro (Garrahan en azul, provincia en verde) e impresión.

**Aviso por WhatsApp:** al guardar un control de provincia aparece el botón "Avisar a Lazos por WhatsApp", que abre
WhatsApp con el mensaje listo para el número de la coordinación (se cambia en `WPP_LAZOS`, en `public/app.js`).

**Organización:** cada usuario entra a un **Inicio** con lo pendiente (resúmenes por subir, novedades, turnos sin confirmar,
turnos de la semana, pacientes sin control hace más de 6 meses y colonizados). La ficha del paciente muestra arriba lo esencial y
se organiza en **Línea de tiempo**, **Laboratorio y eco** (con gráficos de tendencia), **Turnos** y **Documentos**. En el celular el menú queda abajo.

**Turnos:** Lazos Garrahan elige provincia y médico registrado, indica si es de seguimiento o control por intercurrencia,
qué se le pide, observaciones y una fecha aproximada (por ejemplo, "primera quincena de enero 2027"). El médico lo ve en
su app y lo confirma con fecha, hora, lugar de encuentro e indicaciones. Ambos pasos ofrecen un botón para avisar por WhatsApp.

**Seguridad:** contraseñas cifradas (bcrypt); cambio obligatorio de la contraseña temporal en el primer ingreso; bloqueo de
la cuenta por 15 minutos después de 5 intentos fallidos; la sesión vence a las 8 h sin uso; protección contra CSRF y XSS;
y registro de auditoría de ingresos, fichas consultadas y cada carga o modificación.

## Cómo instalarla (gratis)

La app corre en **Render** (plan gratuito) y guarda los datos en **Neon** (PostgreSQL gratuito).
El archivo `render.yaml` ya trae la configuración. Al crear el Blueprint en Render, se completan estas variables:

| Variable | Uso |
|---|---|
| `DATABASE_URL` | Cadena de conexión de Neon (`postgresql://…`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Usuario "Lazos Garrahan"; solo se usan en el primer arranque |
| `SESSION_SECRET` | Render la genera sola |

El plan gratuito de Render "se duerme" tras 15 minutos sin uso: la primera visita después tarda alrededor de 1 minuto en abrir.

Para correrla en una computadora: `npm install`, y después `DATABASE_URL=postgresql://... npm start`.

## Antes de usarla con pacientes reales

Son datos de salud de menores (datos sensibles, Ley 25.326 de Protección de Datos Personales, y la ley de Paraguay):
- Publicarla **solo con HTTPS** en un servidor institucional (por ejemplo, el del hospital) o en un proveedor aprobado por la
  institución. Consultar con el área de sistemas y el comité de ética o docencia del hospital.
- Definir quién da de alta y de baja a los usuarios, y desactivar a quien deja la red.
- Revisar periódicamente las copias de seguridad de la base (Neon guarda historial de cambios).
