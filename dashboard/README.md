This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Home pública

La home usa la configuración activa y las colecciones de conciertos, noticias,
vídeos y redes de MongoDB. Noticias y vídeos se administran en `/admin/news` y
`/admin/videos`. Sus campos de texto traducibles usan el selector de idioma de
Configuración y se guardan como objetos, por ejemplo `{"es":"Título","en":"Title"}`.
El título, subtítulo, texto y texto del botón de las noticias, y el título de
los vídeos, admiten traducciones. Los textos antiguos se muestran como español y
se convierten a este formato al editarlos. Si falta una traducción, la home usa
el texto disponible; actualmente la home utiliza el idioma español por defecto.
El botón de noticias usa el estilo de Spotify o YouTube según el tipo de enlace;
los enlaces generales son azules y las noticias de conciertos muestran su icono.

Las API `/api/news` y `/api/videos` aceptan estos campos en `multipart/form-data`
como objetos JSON, igual que los campos multilingües de Configuración. El estado
`published` y la fecha `publishAt` controlan la visibilidad: se necesita fecha
para publicar y una fecha futura programa la publicación. «Publicar ahora» guarda
todos los cambios del formulario con la fecha actual. Los vídeos se ordenan por
`ordering` y las noticias por fecha de publicación descendente.

El kit de prensa se selecciona entre los documentos de `/admin/documents` desde
Configuración; su botón muestra el tamaño actual del objeto en S3. Si no puede
consultarse, se muestra el botón sin tamaño y se registra el error. Los enlaces
antiguos externos tampoco muestran tamaño. `contactEmail` controla el contacto.
El gestor admite PDF y ZIP
y los guarda en S3 con el nombre original. Subir otra versión del mismo
documento con el mismo nombre reemplaza el objeto compartido; si otro documento
o archivo utiliza ese nombre, la subida se rechaza. Si el nombre cambia o se
elimina el documento, el objeto anterior no se borra automáticamente. Un
documento seleccionado en cualquier configuración no puede eliminarse. Las URL antiguas
siguen funcionando hasta que se selecciona un documento o «Ningún documento».
Cada documento nuevo obtiene un enlace corto; el identificador puede editarse
en Documentos y, si se deja vacío, se genera a partir del nombre. Cambiarlo
invalida la URL anterior, pero conserva las estadísticas. Al reemplazar el
archivo, el enlace sigue apuntando a la nueva versión. Eliminar el documento
elimina su enlace y estadísticas. El destino se gestiona desde Documentos,
no desde el editor del acortador; allí se pueden consultar las estadísticas.
Los documentos anteriores que aún no tengan enlace lo obtienen al guardarlos.
Las redes pueden mostrarse en cabecera, pie o ambos. La configuración predeterminada
es la base de todas las rutas. En Rutas se puede asociar una configuración específica;
sus campos vacíos heredan los valores de la predeterminada, también por idioma. Una
configuración específica con fecha `from` futura se activa al llegar esa fecha. Sin
asociación activa se usa únicamente la predeterminada. Se aplica primero la ruta exacta
y, después, el comodín de prefijo más específico: `/noticias/*` cubre `/noticias` y
sus descendientes, y `/*` cubre todas las rutas públicas. Los cambios se reflejan en la
siguiente petición. Las nuevas páginas que necesiten contenido de configuración deben
pasar su ruta a `getPublicConfig`; los metadatos se resuelven para la ruta actual.
En `/admin/social-networks`, el campo «Logo» permite subir una imagen a S3 para
las redes de cabecera y pie de página. La home muestra el logo y conserva el nombre como
texto accesible; si aún no hay imagen, muestra el nombre. Al sustituir o retirar
un logo no se elimina automáticamente el archivo de S3, que podría estar compartido.

Para inicializar únicamente **desarrollo** con los vídeos y enlaces de Angular,
sin sobrescribir los campos existentes ni subir archivos, ejecuta desde `dashboard`:

```bash
NODE_ENV=development node --env-file=.env.local scripts/migrate-home-dev.mjs
NODE_ENV=development node --env-file=.env.local scripts/migrate-home-dev.mjs --apply
```

El primer comando muestra los cambios; el segundo los aplica. El script exige
hosts distintos para desarrollo y producción, conserva `homeVideos` como copia
antigua y no sobrescribe estados, fechas ni contenido existentes. Los vídeos
importados reciben una identidad estable y no se vuelven a importar después de
completar la migración. Los registros antiguos visibles sin fecha reciben una
fecha anterior; los borradores y las publicaciones programadas no se alteran.
La home mantiene temporalmente los vídeos antiguos de Configuración en entornos
que todavía no se hayan migrado; deben migrarse antes de administrarlos como
registros individuales. Este script **solo permite desarrollo**: la migración de
producción requiere un procedimiento y autorización específicos.

Para importar los conciertos de Angular en desarrollo, revisa primero la
simulación y después aplícala:

```bash
NODE_ENV=development node --env-file=.env.local scripts/migrate-gigs-dev.mjs
NODE_ENV=development node --env-file=.env.local scripts/migrate-gigs-dev.mjs --apply
```

La importación conserva los conciertos y bandas existentes, añade los que faltan
y completa únicamente mapas vacíos de conciertos coincidentes. También añade al
catálogo las ciudades necesarias. La coincidencia se basa en fecha, título y sala;
si se cambian después, hay que revisar la simulación antes de repetirla. El campo
opcional «Ciudad mostrada en la web» permite conservar nombres con provincia.
Este script también está limitado a desarrollo.

La página pública `/links` se administra en «Links»: permite reordenar los botones
arrastrando las filas, publicar, traducir, elegir cualquiera de los iconos originales y seleccionar una URL
directa o un enlace corto existente. El enlace corto seleccionado tiene prioridad;
si se desactiva o elimina, el botón deja de mostrarse hasta corregirlo. El título,
subtítulo e imagen se editan en Configuración y pueden variar por ruta.

El arrastre está disponible en el orden predeterminado, sin búsqueda; «Restablecer
listado» elimina la búsqueda y la ordenación por columnas para volver a habilitarlo.

La importación de los enlaces originales y el alta de `/links` en Rutas solo para
desarrollo es:

```bash
NODE_ENV=development node --env-file=.env.local scripts/migrate-links-dev.mjs
NODE_ENV=development node --env-file=.env.local scripts/migrate-links-dev.mjs --apply
```

La primera ejecución simula los cambios; la segunda los aplica sin subir archivos a
S3 ni reemplazar contenidos existentes. La importación no vuelve a crear entradas
que se eliminen posteriormente.

Si un vídeo de YouTube no tiene portada personalizada, se obtiene automáticamente
su miniatura de YouTube. Los recursos nuevos que se suban
deben almacenarse en S3 con el cargador existente. En Vídeos puede indicarse una
URL de YouTube o subirse un MP4, igual que en Pistas; si se indican ambos, se
reproduce el archivo. Los MP4 de la home se guardan en `/video/home`. Al eliminar
o sustituir un archivo desde estos gestores no se borra automáticamente el objeto de S3, para
no afectar recursos compartidos. Las noticias antiguas con claves de traducción
que ya no existen se omiten en la home y requieren revisión.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

Run `pnpm lint` to check the dashboard with ESLint and Next.js Core Web Vitals.
ESLint 10 requires Node.js 22.13 or newer in the 22.x line, or Node.js 24+.
The lint command currently completes without errors or warnings.
Some Next.js ESLint plugins have not yet declared support for ESLint 10 in
their peer dependencies; check their compatibility when updating dependencies.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/basic-features/font-optimization) to automatically optimize and load Inter, a custom Google Font.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.

---

## 🎸 Instagram MCP Integration (NEW)

El servidor OAuth autohospedado utiliza la base MongoDB existente y requiere
la configuración siguiente. Sin ella OAuth permanece desactivado; el acceso
mediante `MCP_READ_TOKEN` sigue disponible.

### OAuth para ChatGPT

En GitHub, abre **Settings → Environments → production** y configura:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Variable | `MCP_OAUTH_ISSUER` | `https://srv659934.hstgr.cloud` |
| Secret | `MCP_OAUTH_COOKIE_KEY` | Clave aleatoria generada una vez |
| Secret | `MCP_OAUTH_JWKS` | JSON de clave privada generado una vez |

Para generar los dos secretos en tu ordenador, desde la raíz de este repositorio:

```bash
OAUTH_FILE=$(mktemp -t sweetq-oauth.XXXXXX)
node dashboard/scripts/create-mcp-oauth-config.mjs "$OAUTH_FILE" https://srv659934.hstgr.cloud
open -e "$OAUTH_FILE"
```

Copia cada valor al secret correspondiente, sin el nombre ni el signo `=`;
para el JSON elimina también las comillas simples exteriores. No compartas
estos valores ni los incluyas en Git. Una vez guardados en GitHub, cierra el
editor y elimina el archivo temporal con `rm "$OAUTH_FILE"`. No vuelvas a
generarlos en cada despliegue: cambiar las claves afecta a sesiones y tokens.

Al subir los cambios a `main`, GitHub Actions desplegará automáticamente la
configuración junto con la base existente y `MCP_READ_TOKEN`. Para aplicar un
cambio posterior de variables, ejecuta manualmente la acción **Actualizar .env
y reiniciar contenedores**; reconstruirá la imagen y reiniciará Next.js. Si
falta alguna de las tres variables OAuth, el flujo fallará antes de cambiar el
servidor; si faltan las tres, OAuth permanece desactivado.

El Dockerfile copia `.env.production` en la imagen: protege el acceso a la
imagen y al archivo del VPS.

### Conexión de Gmail desde el MCP

En **Settings → Environments → production → Secrets** se han de configurar
`GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET` y
`GMAIL_OAUTH_ENCRYPTION_KEY`. El ID y secreto corresponden al cliente OAuth
existente del bot; la clave debe ser aleatoria y persistente, de 32 bytes en
base64url. Las configuraciones locales ignoradas ya contienen una clave; copia
el valor al secreto de GitHub sin compartirlo en el chat y conserva una copia
segura. No generes una nueva en cada despliegue: al cambiarla no se podrá
descifrar el token existente. Los workflows rechazan reemplazar una clave
existente por otra diferente. `MCP_OAUTH_ISSUER` debe ser el origen HTTPS
público sin barra final.

En Google Cloud, habilita Gmail API y registra exactamente
`<MCP_OAUTH_ISSUER>/api/email/gmail/oauth/callback` como URI de redirección
autorizada del cliente OAuth del bot. Comprueba también la pantalla de
consentimiento y, si está en pruebas, los usuarios de prueba. Google puede
caducar los refresh tokens de aplicaciones externas en pruebas a los siete días.

Una vez configurado y desplegado con autorización:

1. Invoca `email_connect_gmail` mediante el MCP existente y abre en privado
   la URL devuelta. Caduca a los diez minutos y no debe compartirse.
2. Autoriza la cuenta `sweetqtheband@gmail.com`. El cliente solicita
   `https://mail.google.com/`: concede acceso completo, incluida modificación
   y eliminación, aunque la sincronización prevista sea de lectura.
3. La aplicación comprueba la cuenta y el permiso recibido y guarda el refresh
   token cifrado en `emailSyncState`. `email_get_gmail_status` informa si hay
   una conexión guardada; no comprueba si Google la ha revocado posteriormente.

El código de autorización y el estado aparecen temporalmente en la URL de
callback. Configura Nginx para no registrar esa URL ni sus parámetros en logs
de acceso; revisa también los logs del proxy y del proveedor. No incluyas
credenciales ni URLs de autorización en tickets o conversaciones.

Los workflows permiten dejar Gmail sin configurar. Si se configura uno solo
del par de credenciales, o se introducen caracteres incompatibles con el
formato de entorno, fallan antes de conectarse al servidor. Si el archivo de producción ya contiene
un valor de Gmail que falta en GitHub, los workflows se detienen antes de
sobrescribirlo. El refresh token se almacena cifrado en MongoDB y no debe
configurarse en GitHub ni en `.env.production`. Las credenciales no deben guardarse en Git ni
compartirse en logs. El Dockerfile actual incorpora
`.env.production` a la imagen, por lo que también incorpora estos secretos:
protege el acceso a la imagen, a su caché y al archivo en el VPS.

La sincronización Gmail lee cambios incrementales cada cinco minutos mediante
el worker Docker `gmail-worker`. También puedes invocar `email_sync` por MCP y
consultar el resultado con `email_get_sync_status`. La primera ejecución fija
el punto inicial; las siguientes detectan mensajes nuevos, replies,
auto-replies y rebotes atribuibles sin ambigüedad. La sincronización no envía
ni modifica mensajes. Si el historial de Gmail caduca, el sistema lo marca
para revisión en lugar de avanzar el cursor o inferir eventos perdidos.

### Preparación y seguimiento de correo

El panel de administración está en `/admin/gmail`. ChatGPT incluye la firma
corporativa en el HTML que entrega a `email_prepare`; si también envía texto
plano, debe incluirla ahí. El backend no la añade ni la obtiene de Gmail. Las
aperturas se registran por defecto; ChatGPT puede desactivarlas cuando no sean
apropiadas y debe garantizar el cumplimiento de los requisitos de privacidad
aplicables. Para medir clics, indica `tracking.clicks: true` y las URLs exactas
en `tracking.links`. Solo se transforman los enlaces seleccionados; no se
admiten URLs sensibles, con parámetros o fragmentos. El panel únicamente muestra
los correos con seguimiento y sus eventos y enlaces, sin configuración. Configura
la variable `EMAIL_TRACKING_BASE_URL` en **GitHub → Settings → Environments →
production → Variables** con el valor `https://srv659934.hstgr.cloud` (sin
ruta ni query). Los workflows la escriben en `.env.production`; si se deja
vacía, el backend usa `NEXT_PUBLIC_URL`. El valor debe corresponder al host
HTTPS público que Nginx envía a Next.js.

El flujo es: pedir autorización para enviar, llamar a `email_prepare`, enviar
por la integración nativa de Gmail exactamente el HTML/texto devuelto y llamar
a `email_confirm_sent` con el ID del mensaje y del hilo Gmail. Si el resultado
es incierto, no reenvíes: informa mediante `email_report_send_failure` y deja
que la sincronización reconcilie el envío cuando haya una coincidencia única.
El MCP no envía correos.

Para detener el seguimiento de un correo, ChatGPT puede invocar
`email_revoke_tracking` con su identificador. Los enlaces ya enviados siguen
redirigiendo, pero dejan de registrar clics.

### Enlaces cortos

En `/admin/short-links` se pueden crear, consultar, modificar, desactivar y eliminar
enlaces. Al crear un enlace se puede dejar que el sistema genere su identificador
o indicar uno personalizado de 1 a 64 letras ASCII, números, guiones o guiones
bajos; el formato de los identificadores automáticos está reservado. También se
puede cambiar después: la URL anterior dejará de funcionar, incluso si se incluyó
en un correo enviado, pero se conservarán las estadísticas. Eliminar un enlace
es irreversible y borra sus estadísticas del acortador; en correos conserva el
historial de seguimiento propio de Gmail. Por seguridad, los enlaces de correos
no confirmados como enviados no se pueden renombrar ni eliminar.
Las herramientas MCP equivalentes para crear, consultar y modificar son `short_link_create`,
`short_link_list`, `short_link_get` y `short_link_update`. `short_link_delete`
requiere confirmación explícita y rechaza enlaces utilizados en `/links`. Los enlaces usan
`EMAIL_TRACKING_BASE_URL` (o `NEXT_PUBLIC_URL`) como origen HTTPS y la ruta
pública `/s/[slug]`. Los enlaces seleccionados para seguimiento en nuevos
correos se acortan automáticamente; los enlaces de correos anteriores
continúan funcionando. Desactivar un enlace impide su redirección; revocar el
seguimiento de un correo deja de registrar sus clics sin romper el enlace.

### Contenido web desde el MCP

El mismo MCP y las mismas credenciales permiten consultar, crear, editar,
publicar y eliminar conciertos, noticias y botones de `/links`. Las herramientas
son `web_list`, `web_get`, `web_create_gig`, `web_update_gig`,
`web_create_news`, `web_update_news`, `web_create_link`, `web_update_link`,
`web_set_publication`, `web_delete` y `web_reorder_links`. Las listas utilizan
`limit` y `cursor`; la creación deja el contenido en borrador. Para conciertos,
las fechas son días de calendario `YYYY-MM-DD`; se pueden buscar bandas con
`web_list` o indicar nombres y crear las que falten. Los identificadores de
país, provincia y ciudad se consultan con `instagram_search_filter_options`.
Los botones pueden referirse al alias de un enlace corto existente.

Solo las noticias admiten programación: `publishAt` es una fecha ISO 8601 con
zona horaria y se proporciona a `web_set_publication` junto con `published: true`.
ChatGPT debe pedir confirmación explícita antes de publicar, despublicar,
eliminar, reordenar o modificar contenido público o programado; estas operaciones
requieren `confirmed: true`. En las actualizaciones, `null` elimina campos
opcionales, y los textos localizados actualizados por idioma conservan los
demás idiomas.

Para imágenes de noticias, ChatGPT puede pasar un archivo adjunto a
`web_upload_news_image`; se admiten JPEG, PNG, WebP y GIF de hasta 5 MB.
La imagen se convierte a WebP, se sube a S3 y se devuelve el nombre que debe
usarse en `image` al crear o editar la noticia. La entrega real de adjuntos
depende del cliente y debe comprobarse con ChatGPT tras el despliegue.

### Importar seguidores desde ChatGPT

Adjunta los archivos HTML de la exportación de Instagram usados en el panel:
todos los archivos `followers` y el archivo `following`. El MCP acepta hasta
20 archivos por grupo, de 10 MB por archivo y 50 MB en total. No se almacenan
los archivos; sus contenidos se procesan temporalmente en memoria.

`instagram_preview_import` muestra los cambios y devuelve un `preview_hash`.
Comprueba que se han incluido **todas** las partes de la exportación: el formato
no permite detectar con seguridad si falta el último archivo. Como en el panel,
la importación marca los seguidores ausentes y elimina de la base los seguidos
ausentes. Tras la confirmación explícita de estos efectos, ChatGPT invoca
`instagram_start_import` con los mismos archivos, el hash y `confirmed: true`.
Si las listas han cambiado desde la vista previa, debe repetirla.

La tarea diaria autorizada por el propietario usa `instagram_start_daily_import`
con los mismos archivos y `preview_hash`, pero sin `confirmed`. Esta vía está
desactivada por defecto. Para habilitarla en producción, configura la variable
`MCP_INSTAGRAM_DAILY_IMPORT_ENABLED=true` en el entorno de despliegue (variable
del entorno `production` de GitHub Actions) y vuelve a desplegar. La tarea debe
verificar un aviso de fin y que los archivos formen una única exportación completa
antes de previsualizar y ejecutar. Si falta alguna parte o no se puede acreditar
que el lote está completo, no debe iniciar la importación. La operación aplica
las mismas bajas y eliminaciones que el flujo manual.

`instagram_import_status` consulta el progreso y el resultado. El proceso y su
estado viven en la memoria del servidor, como la importación del panel: un
reinicio puede interrumpirlo o hacer que el estado deje de estar disponible.
Si falla o se pierde el estado, revisa los datos antes de volver a intentarlo,
ya que puede haber cambios parciales. La entrega de archivos por ChatGPT debe
verificarse con una conexión real tras el despliegue.

Cada solicitud registrada guarda la fecha, la categoría aproximada de
dispositivo y el hostname de procedencia, sin guardar IP ni URL completa de
procedencia. No hay caducidad automática. Las solicitudes automatizadas también
se cuentan y el total del acortador puede diferir del correo, que agrupa sus
eventos por enlace en intervalos de cinco minutos. Revisa los requisitos de
privacidad antes de usarlo. Configura los proxies para no registrar IP, agente
de usuario ni rutas `/s/`, aplica límites de solicitudes en el borde y verifica
que la ruta pública se dirige al dashboard antes de desplegar.

Las rutas públicas `/api/email/tracking/open/` y
`/api/email/tracking/click/` incluyen tokens en sus URLs. Configura Nginx y
cualquier proxy/CDN para excluir esas rutas de los logs de acceso antes de
habilitar el seguimiento; aplica también límites de solicitudes en la capa de
borde. El sistema no guarda IP, user-agent ni cookies. Las aperturas y clics
son solicitudes de recursos y no prueban que una persona haya leído el correo.
La implementación y el panel aún requieren validación con MongoDB aislado y
revisión de privacidad/operación antes de cualquier despliegue. Consulta
[EMAIL_IMPLEMENTATION_STATUS.md](./EMAIL_IMPLEMENTATION_STATUS.md) para el
estado y los pasos previos pendientes.

Nginx debe servir HTTPS y enviar `Authorization`, y las rutas
`/.well-known/`, `/api/oauth/`, `/jwks` y `/api/mcp` a Next.js. Retira
cualquier bloqueo temporal de `/api/oauth/authorize` o `/api/mcp`. Comprueba:

```bash
curl -i https://srv659934.hstgr.cloud/.well-known/oauth-protected-resource/api/mcp
curl -i https://srv659934.hstgr.cloud/.well-known/oauth-authorization-server
curl -i https://srv659934.hstgr.cloud/api/mcp
```

Las primeras dos respuestas deben ser 200 con JSON; la última debe ser 401
con `WWW-Authenticate` que apunta a la metadata. Después crea la conexión
MCP en ChatGPT con `https://srv659934.hstgr.cloud/api/mcp` y selecciona
OAuth si se solicita. Inicia sesión con un usuario **administrador existente**
del dashboard y confirma el acceso. La disponibilidad de conectores
privados depende de la cuenta de ChatGPT.

El cliente ChatGPT se identifica con CIMD; solo se aceptan sus documentos
publicados en `chatgpt.com`. Se exige PKCE S256 y se comprueban expiración,
audiencia y scope de los tokens persistidos para el issuer configurado. No
hay una integración ChatGPT real verificada hasta probarla tras el despliegue.

Para probar el intercambio completo con el build de producción de Next.js,
utiliza una instancia MongoDB local aislada sin autenticación y ejecuta desde
`dashboard`:

```bash
npm run build
OAUTH_TEST_MONGO_URI=mongodb://127.0.0.1:37139 node --test __tests__/oauth-production.test.cjs
```

La prueba crea y elimina una base y un usuario de prueba: no apuntes
`OAUTH_TEST_MONGO_URI` a la base de producción. Simula los documentos y
claves del cliente ChatGPT; no sustituye la prueba con ChatGPT real.

### Duración de la autorización MCP

Las credenciales MCP son compartidas por las herramientas del servidor; no hay
credenciales independientes por canal. El nombre histórico del scope OAuth
`instagram:read` se mantiene por compatibilidad y no representa un permiso
limitado a lectura: el MCP ya incluye herramientas de modificación y podrá
incorporar seguimiento de correo.

Los nuevos tokens OAuth de acceso duran 31 días. Cuando el cliente admita
`refresh_token`, el servidor entrega un token de renovación que dura 90 días
y rota al utilizarse; la concesión tiene un límite de 180 días desde su
creación. Los nuevos tokens no dependen de la sesión del navegador y no se
revocan al cerrar dicha sesión. La renovación depende de que el cliente la
solicite; las consultas al MCP no prolongan por sí solas la vida del token.
Los tokens ya emitidos conservan su caducidad y vinculación a la sesión
originales, por lo que habrá que volver a autorizar para obtener los nuevos.
El bearer token `MCP_READ_TOKEN` no tiene caducidad automática: se revoca
cambiando o eliminando el secreto.

Estos plazos más largos aumentan el impacto de una filtración. Protege las
credenciales y revócalas si se comprometen; puede requerirse volver a
autorizar al caducar la concesión o si el cliente no renueva.

### ✨ What's New

La aplicación ahora incluye una integración completa con Instagram mediante un servidor MCP privado que permite a ChatGPT consultar publicaciones, analizar estadísticas y ayudar a planificar la estrategia de redes sociales.

### 🚀 Quick Start

```bash
# 1. Generar tokens
MCP_READ_TOKEN=$(openssl rand -base64 32)
INSTAGRAM_SYNC_ADMIN_TOKEN=$(openssl rand -base64 32)

# 2. Agregar a .env.local
echo "MCP_READ_TOKEN=$MCP_READ_TOKEN" >> .env.local
echo "INSTAGRAM_SYNC_ADMIN_TOKEN=$INSTAGRAM_SYNC_ADMIN_TOKEN" >> .env.local

# 3. Compilar
pnpm build

# 4. Probar
./scripts/test-instagram-mcp.sh $MCP_READ_TOKEN
```

### 📚 Documentación

- **[INSTAGRAM_MCP_SETUP.md](./INSTAGRAM_MCP_SETUP.md)** — Setup en 5 minutos
- **[INSTAGRAM_MCP.md](./INSTAGRAM_MCP.md)** — Guía completa
- **[DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)** — Producción

### 🔧 Herramientas MCP Disponibles

Los seguidores y seguidos con `extracted: true` y `deleted: true` se excluyen
de las consultas MCP y de las listas, métricas e importaciones del dashboard.
Los demás registros siguen siendo visibles según los filtros aplicados.

1. `instagram_list_posts` — Listar publicaciones
2. `instagram_get_post` — Detalles de un post
3. `instagram_get_insights` — Métricas de post
   (por defecto `reach`, `views`, `total_interactions` y `shares`). Es posible
   indicar `metrics`; las métricas disponibles dependen del tipo de publicación.
   Requiere el permiso `instagram_business_manage_insights`. Meta puede devolver
   datos vacíos si aún no están disponibles y las métricas de los elementos
   individuales de un carrusel no están disponibles.
   También acepta IDs de stories: para stories detectadas solicita `reach`,
   `views`, `replies`, `shares`, `total_interactions` y `navigation`. Este último
   incluye el desglose `story_navigation_action_type` devuelto por Meta. Las
   métricas no disponibles aparecen en `unavailable`; si falla la detección de
   stories se informa mediante `warning` al consultar como publicación.
4. `instagram_get_account_insights` — Estadísticas de cuenta
5. `instagram_search_posts` — Buscar en MongoDB
6. `instagram_get_pending_update_users` — Devuelve `{ followers, followings }` con los
   documentos de ambas colecciones que tienen `extracted: false`, independientemente
   de `short_name`. No requiere parámetros ni token de Instagram; sí requiere
   autenticación MCP.
7. `instagram_update_pending_users` — Recibe ese mismo objeto `{ followers, followings }`,
   consulta los perfiles actuales en Instagram con Puppeteer y ejecuta la actualización
   de perfil e imagen existente. Los documentos se identifican por `_id` y se
   vuelven a comprobar en MongoDB; los que ya no están pendientes se omiten.
   Devuelve el estado `updated`, `skipped` o `error` por usuario y marca la
   respuesta MCP como error si falla alguno. Marca `extracted: true` tras una
   actualización correcta, pero no genera ni actualiza `short_name`.
   La operación es secuencial y puede tardar según el número de usuarios.
8. `instagram_get_unnamed_users` — Devuelve `{ followers, followings }` con los
   documentos cuyo `username` y `full_name` son cadenas no vacías (con algún
   carácter distinto de espacio), `extracted: true` y `short_name` `null`, vacío
   o inexistente. No requiere parámetros ni token de Instagram; sí requiere
   autenticación MCP.
9. `instagram_update_users` — Recibe `{ followers?, followings? }`, con uno o ambos
   arrays de objetos. Cada usuario debe incluir `_id` y al menos un campo para
   actualizar. Escribe los campos recibidos sin reemplazar los demás, acepta valores
   `null` y no crea usuarios. Devuelve por colección el estado `updated`,
   `not_found` o `error`; cualquier usuario no actualizado marca la respuesta MCP
   como error. Los `_id` duplicados en una misma colección y los nombres de campo
   con `.` o prefijo `$` se rechazan antes de escribir.
10. `instagram_get_filter_definitions` — Describe los filtros compartidos con el
    dashboard y sus valores fijos. `instagram_search_filter_options` busca IDs
    en los catálogos: `type` es `country`, `state`, `city` o `tag`; acepta
    `query` y, respectivamente para provincias o ciudades, `country_id` o
    `state_id`. Busca nombres en español e inglés. Ante varias coincidencias,
    comprueba el país o provincia antes de elegir.
11. `instagram_get_followers` y `instagram_get_followings` — Aceptan `filters`
    con `country`, `state`, `city`, `tags`, `withoutTags`, `treatment` y `show`,
    y opcionalmente `query` (texto literal en nombre o usuario). Los filtros se
    combinan con AND; las etiquetas incluidas o excluidas coinciden con cualquiera
    de las indicadas. `show` es `"0"` (activos, predeterminado), `"1"`
    (unfollow) o `"2"` (todos). `treatment` admite `1` (persona) y `2`
    (colectivo). Usa los IDs obtenidos de los catálogos, no sus nombres.

Las búsquedas de opciones y usuarios devuelven `{ items, has_more, next_cursor }`;
aceptan `limit` (1–100, predeterminado 50) y `cursor`. Repite la llamada con los
mismos filtros y el `next_cursor` hasta que `has_more` sea `false`. Las páginas
se ordenan por `_id`; no son una instantánea si los datos cambian durante el
recorrido. Los usuarios se devuelven como documentos de MongoDB, sin las
relaciones ni los mensajes calculados del dashboard.

Por ejemplo, busca `type: "country", query: "España"`; usa el `id` devuelto en
`type: "state", query: "Madrid", country_id: "<id>"`; después consulta los
seguidores con `filters: { country: "<id país>", state: "<id provincia>" }`.

12. `instagram_get_users_to_catalog` — Prepara el análisis por ChatGPT sin usar
    Gemini ni modificar usuarios. Con `action: "list"` y `origin: "followers"`
    o `"followings"` devuelve candidatos paginados (`limit` 1–25, por defecto 5,
    y `cursor`): tienen conversación, etiqueta `Responde`, no tienen `catalogued`
    y su provincia no existe o es `NaN`. Con `action: "messages"`, `origin` y
    `user_id` devuelve los mensajes de texto enviados por ese usuario, en orden
    cronológico, tras comprobar que sigue siendo candidato. Se consultan los
    mensajes existentes mediante el servicio de Instagram, incluida su caché;
    no se envían mensajes ni se registra el análisis automáticamente.
    ChatGPT puede buscar los IDs en los catálogos y proponer los cambios para
    `instagram_update_users`, incluido `catalogued: 1` cuando corresponda.
    `country`, `state` y `city` se guardan como números y las etiquetas como
    arrays de IDs de texto. Conservar las etiquetas previas al añadir `fan` o
    `superfan`; no asignar ninguna si no se ha determinado provincia o ciudad.
    No deducir residencia por una visita o un festival. Revisar y confirmar
    antes de guardar; no marcar como catalogado si falló la consulta o falta
    información suficiente para analizar. Esos mensajes pueden incluir
    información privada y no están paginados.

13. `instagram_list_stories` — Lista stories activas de Instagram con `limit` y
    `cursor`; devuelve `stories` y `paging`, fecha de expiración y segundos
    restantes. Meta puede omitir URLs y no devuelve reshares ni vídeos en directo.
14. `instagram_list_story_history` — Consulta MongoDB sin requerir el token de
    Instagram. Admite `start_date` y `end_date` ISO 8601, `media_type` (`IMAGE`
    o `VIDEO`), `status` (`active` o `expired`), `limit` (1–100) y `cursor`.
    Devuelve metadatos y últimas métricas con `paging.next_cursor`.
15. `instagram_get_story_history` — Con `story_id`, devuelve la story almacenada
    y todos los snapshots de métricas con su fecha de captura.

#### Sincronización de stories

Docker Compose incluye `stories-worker`: tras reconstruir y desplegar los
servicios, consulta las stories activas aproximadamente cada hora, captura
métricas y vuelve a intentarlo en los últimos diez minutos. Una concesión en
MongoDB evita que dos trabajadores sincronicen simultáneamente; tras errores
de permisos o límites de Meta espera una hora. Los datos se guardan en
`instagram_stories` sin borrado automático. Solo se conserva lo que el
trabajador haya podido observar: no recupera stories anteriores al despliegue.
La captura final es de mejor esfuerzo; caídas, límites o retrasos de Meta pueden
impedirla. Las métricas de stories solo están disponibles durante 24 horas;
Meta puede devolver datos vacíos o un error si hay menos de cinco espectadores.
En Europa `replies` puede ser cero.

La aplicación usa Instagram Login y `GRAPH_INSTAGRAM` no fija una versión en la
URL; el operador indicó v27.0 para la aplicación de Meta. La documentación de
Meta confirma insights de stories con Instagram Login, pero el endpoint de
[stories](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/stories)
documenta Facebook Login: su funcionamiento con el token actual queda pendiente
de comprobación en la cuenta. Se necesitan `instagram_business_basic` e
`instagram_business_manage_insights`. La detección usa las stories activas y
las ya almacenadas; una story expirada no registrada no se puede identificar de
forma fiable. Para listar stories se obtiene el ID de la cuenta profesional
mediante `/me?fields=user_id`, que no debe confundirse con el ID de aplicación
obtenido en OAuth. El error `object_not_found_or_inaccessible` indica que Meta no pudo
acceder al objeto o a la operación; no significa que la story haya expirado.
Véase la documentación de
[métricas de Meta](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights).

### 🔐 Seguridad

✅ Bearer token authentication
⚠️ El MCP puede modificar datos mediante `instagram_update_pending_users` e
`instagram_update_users`.
Por decisión de configuración, tanto `MCP_READ_TOKEN` como los tokens OAuth actuales
con scope `instagram:read` pueden invocar esta operación de escritura; protege y
revoca esas credenciales en consecuencia. No se publican contenidos.
⚠️ Esas mismas credenciales permiten consultar mensajes privados mediante
`instagram_get_users_to_catalog`; ChatGPT recibirá los textos solicitados.
✅ Validación con Zod
✅ Rate limiting
✅ Logs sin credenciales

La conexión real con ChatGPT debe comprobarse después del despliegue y de
verificar la configuración de Nginx y las variables de producción.
