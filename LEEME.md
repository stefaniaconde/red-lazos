# Red Lazos — Seguimiento de trasplante hepático pediátrico

Aplicación web para ordenar el seguimiento de los pacientes con trasplante hepático (TH) de la red federal Lazos:
Hospital Garrahan + provincias argentinas + Paraguay.

## Qué hace

**Acceso con contraseña** y tres perfiles:

| Perfil | Centro | Qué ve / puede hacer |
|---|---|---|
| Administrador | Hospital Garrahan | Todo, y además crea usuarios, restablece contraseñas y ve la auditoría |
| Médico/a Garrahan | Hospital Garrahan | Todos los pacientes de la red. Asigna, reprograma y cierra turnos |
| Médico/a provincial | Una provincia o Paraguay | **Solo los pacientes de su jurisdicción.** Carga pacientes, controles e intercurrencias; solicita y cancela turnos |

**Paciente:** nombre, apellido, DNI, fecha de nacimiento (la edad se calcula sola), fecha del TH (se muestra el tiempo post-TH),
diagnóstico de base, provincia/país de seguimiento, médico referente, contacto e **inmunosupresión actual** (tacrolimus,
ciclosporina, micofenolato, everolimus, sirolimus, corticoides, otro; con la dosis de cada uno).

**Controles:** cada control queda marcado automáticamente como **Garrahan** o **Provincia** según quién lo carga.
- Laboratorio con valores: hepatograma (BT, BD, GOT, GPT, FAL, **GGT**, RIN), albúmina, hemograma, función renal,
  medio interno y dosaje de inmunosupresores.
- Ecografía abdominal: arteria hepática, vena porta, VSH, vía biliar, líquido libre y bazo como **Normal / Anormal /
  No evaluado**, tamaño del bazo en cm y un texto libre para describir lo anormal.
- Pestaña **Evolución**: tabla con todos los controles uno al lado del otro (Garrahan en azul, provincia en verde) e impresión.

**Intercurrencias:** tipo, descripción y conducta. Pueden seguir abiertas y se van agregando evoluciones, que quedan firmadas
con nombre y centro, hasta que se marcan como resueltas.

**Turnos:** el médico provincial solicita un turno (motivo, prioridad Programado/Preferente/Urgente, fecha preferida) y el
equipo Garrahan lo asigna con fecha, hora e indicaciones. El provincial ve la respuesta en la ficha del paciente.

**Seguridad:** contraseñas cifradas (bcrypt); cambio obligatorio de la contraseña temporal en el primer ingreso; bloqueo de
la cuenta por 15 minutos después de 5 intentos fallidos; la sesión vence a las 8 h sin uso; protección contra CSRF y XSS;
y registro de auditoría de ingresos, fichas consultadas y cada carga o modificación.

## Cómo instalarla

Requiere **Node.js 22.13 o superior**.

```bash
npm install
ADMIN_EMAIL=coordinacion@ejemplo.org npm start
```

En el primer arranque la consola muestra la contraseña inicial del administrador. Ingresar en `http://localhost:3000`,
cambiar la contraseña y crear los usuarios desde **Usuarios**. Al crear cada usuario el sistema genera una contraseña
temporal: hay que enviársela por un canal seguro.

Los datos se guardan en `data/lazos.db` (SQLite). **Hacer copias de seguridad de esa carpeta.**

### Variables de configuración

| Variable | Uso |
|---|---|
| `PORT` | Puerto (por defecto 3000) |
| `DATA_DIR` | Carpeta de la base de datos (por defecto `./data`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Administrador inicial, solo para el primer arranque |
| `COOKIE_SECURE=1` | **Obligatoria en producción con HTTPS** |
| `TRUST_PROXY=1` | Si la app corre detrás de nginx o de un balanceador |
| `SESSION_SECRET` | Opcional: si no se define, se genera solo y se guarda en `data/` |

## Antes de usarla con pacientes reales

Son datos de salud de menores (datos sensibles, Ley 25.326 de Protección de Datos Personales, y la ley de Paraguay):
- Publicarla **solo con HTTPS** en un servidor institucional (por ejemplo, el del hospital) o en un proveedor aprobado por la
  institución. Consultar con el área de sistemas y el comité de ética o docencia del hospital.
- Definir quién da de alta y de baja a los usuarios, y desactivar a quien deja la red.
- Programar copias de seguridad automáticas de `data/`, cifradas.
