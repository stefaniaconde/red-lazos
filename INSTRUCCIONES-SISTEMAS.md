# Red Lazos: cómo publicarla (gratis)

Es una aplicación web (Node.js + PostgreSQL) para el seguimiento de pacientes con trasplante hepático pediátrico
de la Red Lazos. El código está listo en el repositorio privado de GitHub **stefaniaconde/red-lazos**.
Se publica gratis con **Neon** (base de datos) y **Render** (servidor web). Lleva unos 15 minutos.

> Render tiene que poder leer el repositorio, que está en la cuenta de GitHub de la Dra. Conde.
> Lo más simple es hacer el paso 2 junto con ella, para que ella inicie sesión en GitHub cuando Render lo pida.

## 1. Base de datos en Neon (gratis)
1. Entrar a https://console.neon.tech/signup y crear una cuenta (puede ser con GitHub o con un mail institucional).
2. **Create project**: nombre `red-lazos`, la región que venga por defecto, PostgreSQL 16 o superior.
3. Copiar la **connection string** (empieza con `postgresql://…` y termina con `?sslmode=require`).
   Es secreta: no mandarla por mail ni por chat.

## 2. Servidor en Render (plan Free)
1. Entrar a https://dashboard.render.com/register con la cuenta de GitHub que tiene acceso a `stefaniaconde/red-lazos`.
2. Ir a https://dashboard.render.com/blueprint/new, elegir el repositorio `red-lazos` y tocar **Connect**.
   Render lee el archivo `render.yaml`, que ya pide el plan **Free**.
3. Completar las variables que pide:
   | Variable | Valor |
   |---|---|
   | `DATABASE_URL` | La connection string de Neon |
   | `ADMIN_EMAIL` | El mail con el que va a entrar la coordinación ("Lazos Garrahan") |
   | `ADMIN_PASSWORD` | Una contraseña inicial (la app pide cambiarla en el primer ingreso) |
   `SESSION_SECRET`, `COOKIE_SECURE` y `TRUST_PROXY` se configuran solas.
4. **Deploy Blueprint**. Al terminar, Render muestra la dirección, del estilo `https://red-lazos-xxxx.onrender.com`.
5. Abrir esa dirección y entrar con `ADMIN_EMAIL` / `ADMIN_PASSWORD`. La app crea sola las tablas en Neon.

## 3. Cómo la usan los médicos
- Entran a la dirección, tocan **"Registrate acá"** y completan su perfil.
- La coordinación los aprueba en **Usuarios**.
- En el celular: Safari → Compartir → **Agregar a pantalla de inicio** (iPhone), o Chrome → ⋮ → **Instalar app** (Android).

## A tener en cuenta
- **Plan gratuito de Render:** el servidor "se duerme" después de 15 minutos sin uso; la primera visita después tarda alrededor
  de 1 minuto en abrir. Después funciona normal. Si molesta, el plan Starter de Render lo evita (es pago).
- **Neon gratuito:** el espacio alcanza de sobra para esta app (son solo textos). Los límites de los planes gratuitos pueden cambiar:
  conviene revisarlos de vez en cuando.
- **Copias de seguridad:** se recomienda un respaldo periódico de la base (por ejemplo, `pg_dump` con la connection string de Neon), guardado de forma segura.
- **Datos sensibles:** son datos de salud de menores (Ley 25.326). La app usa HTTPS, contraseñas cifradas, aprobación de cada usuario,
  separación por provincia y registro de auditoría. Revisar con el área que corresponda si hace falta alguna autorización institucional.

## Cambios y mantenimiento
Los cambios se piden a Claude en una sesión de Claude Code con este repositorio. Claude modifica el código y lo sube a GitHub;
**Render vuelve a publicar la app sola en unos minutos**, sin tocar nada. Los datos quedan en Neon y no se pierden con las actualizaciones.
