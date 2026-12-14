# Seguimiento de correo: estado de implementación

## Estado

**Implementación lista para validación; no habilitar en producción todavía.**
Las pruebas locales de integración con MongoDB ya pasan. No se han enviado
correos ni se ha desplegado esta versión.

## Implementado

- `app/services/api/email/preparation.ts` sanitiza el HTML completo que aporta
  ChatGPT, incluida la firma. Las aperturas se registran por defecto y los
  enlaces solo se transforman si ChatGPT los selecciona expresamente en
  `tracking.links`. No se admiten URLs sensibles, con parámetros o fragmentos.
  El backend no añade otra firma.
- `app/services/api/email/workflow.ts` implementa `email_prepare`: exige
  autorización de envío, registro idempotente y tokens persistidos antes de
  devolver el HTML. ChatGPT incluye la firma en el HTML y, si proporciona texto
  plano, también en ese texto; si lo omite, se deriva del HTML. Una repetición
  con la misma clave no duplica el registro; nunca se reintenta automáticamente
  un envío confirmado, fallido o incierto.
- `app/services/api/email/lifecycle.ts` registra la preparación y enlaza el
  ID del mensaje y del hilo de Gmail al confirmar. `email_confirm_sent` y
  `email_report_send_failure` exponen los pasos posteriores del ciclo.
- `app/services/api/email/tracking.ts` y las rutas
  `/api/email/tracking/open/[token]` y `/api/email/tracking/click/[token]`
  registran aperturas/clics idempotentes en ventanas de cinco minutos. No
  guardan IP, user-agent ni cookies; los eventos tienen fiabilidad baja y no
  demuestran que una persona leyera el mensaje. La redirección sigue
  funcionando tras revocar el seguimiento.
- El MCP existente incluye las operaciones de preparación, confirmación,
  fallo de envío, sincronización Gmail y consultas de correos/eventos.
  ChatGPT sigue siendo responsable de pedir autorización al usuario, enviar
  exclusivamente el contenido preparado mediante Gmail y no reintentar un
  resultado incierto.
- `app/(pages)/admin/gmail` ofrece un panel de consulta de correos con
  seguimiento, estadísticas, enlaces y eventos. Está enlazado desde el menú
  admin e internacionalizado en español e inglés.
  La API del panel exige sesión de administrador.
- La sincronización Gmail usa History API y un worker Docker cada cinco
  minutos; registra respuestas, respuestas automáticas y rebotes, y solo
  reconcilia envíos sin confirmación si encuentra una coincidencia única.
  No envía ni modifica correos.

Los mensajes de correo se guardan en `emails`, separados de los mensajes de
Instagram. Los eventos se guardan en `emailEvents` y las credenciales/cursor de
Gmail en `emailSyncState`. Los tokens de seguimiento se almacenan en el documento de
`emails` para persistirlos antes de devolver el contenido preparado; no se
crea una colección `emailLinks` redundante.

## Configuración y controles previos

1. Comprobar que ChatGPT incluye la firma corporativa completa en el HTML de
   `email_prepare` y, si suministra texto plano, también en ese texto. El
   backend no la añade ni la descarga de Gmail. Las aperturas se activan por
   defecto; no desplegar hasta completar la revisión.
2. Comprobar la base de autorización y los requisitos de privacidad aplicables
   antes de realizar seguimiento. ChatGPT selecciona las URLs por correo; el
   servidor no verifica permisos individuales de destinatarios.
3. En GitHub **Settings → Environments → production → Variables**, configurar
   `EMAIL_TRACKING_BASE_URL` como `https://srv659934.hstgr.cloud` (sin ruta ni
   query). Los workflows lo copian a `.env.production`; si se deja vacío, el
   backend usa `NEXT_PUBLIC_URL`.
4. Configurar Nginx para que los logs de acceso no guarden las rutas
   `/api/email/tracking/`: los tokens están en la URL. Revisar también logs de
   proxy/CDN y aplicar límites de solicitudes en la capa de borde.
5. Probar cuidadosamente OAuth/sincronización Gmail en el entorno previsto.
   No usar datos de producción en tests ni enviar mensajes reales sin
   autorización.

Gmail continúa siendo el cliente y proveedor de correo. El MCP no envía
mensajes. Se reutilizan las credenciales OAuth Gmail ya configuradas; el
refresh token reside cifrado en MongoDB y no debe añadirse a `.env.production`
ni a GitHub.

## Verificación realizada

- `pnpm exec tsc --noEmit --incremental false`: correcto.
- `pnpm run build`: correcto; Next.js incluye `/admin/gmail` y las rutas del
  panel y tracking.
- `pnpm run lint`: correcto.
- Con MongoDB local aislado y las variables `EMAIL_TEST_MONGO_URI` y
  `OAUTH_TEST_MONGO_URI` apuntando únicamente a esa instancia, se ejecutaron
  lifecycle, preparación, workflow, tracking, sincronización Gmail, consultas
  MCP, autorización Gmail, configuración de workflows y flujo OAuth: **22
  pasaron, ninguna falló ni se omitió**. La instancia y sus datos temporales
  se eliminaron al terminar.

La integración con MongoDB se verificó únicamente en una instancia local
aislada; no sustituye la comprobación controlada en el entorno previsto. La
sincronización real con Gmail, la exposición pública de los endpoints y su
exclusión de los logs de Nginx aún no se han validado.

## Instrucciones para el flujo futuro

1. Obtener la autorización del usuario para enviar.
2. Invocar `email_prepare` con HTML/texto, destinatarios e idempotency key. Las
   aperturas están activadas por defecto; para clics usar `tracking.clicks: true`
   y `tracking.links` con las URLs exactas presentes en el HTML. Incluir la firma
   en el HTML y, si se envía, en el texto plano.
3. Enviar por Gmail exactamente el contenido devuelto y registrar en el MCP
   ambos IDs de Gmail mediante `email_confirm_sent`.
4. Si el resultado del envío es incierto, informar el estado y reconciliarlo;
   **no reenviar automáticamente**.
5. Consultar eventos y estadísticas mediante las herramientas MCP. Presentar
   aperturas/clics como solicitudes de recursos, no como lecturas humanas.
