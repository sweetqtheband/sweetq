# Seguimiento de correo: estado de implementación

## Estado

**Incompleto; no utilizar para correos reales.** El MCP ofrece consultas de
solo lectura sobre registros de correo y un flujo de conexión OAuth de Gmail,
pero no dispone todavía de preparación ni confirmación de envíos. No hay endpoints públicos de seguimiento,
dashboard de correo ni sincronización Gmail. Los servicios aislados de
preparación y estados siguen sin conectarse a la aplicación. No se ha enviado
ningún mensaje ni desplegado infraestructura.

## Arquitectura encontrada

- El dashboard Next.js contiene el MCP en `app/(pages)/api/mcp/route.ts`.
  Reutiliza `getCollection` de `app/services/api/_db.ts`.
- `app/models/messages.ts` y `app/services/api/messages.ts` corresponden a
  Instagram y sus mensajes programados; no deben reutilizarse para correo.
- `app/(pages)/admin/gmail/page.tsx` es un marcador vacío, no una integración
  Gmail. Por indicación del usuario, la interfaz de seguimiento debe integrarse
  en esa vista existente, sin crear otra sección paralela. No se ha encontrado
  un cliente Gmail de lectura en el dashboard.
- El MCP acepta el token heredado `MCP_READ_TOKEN` y OAuth con el scope
  histórico `instagram:read`. Por decisión del usuario, el mismo MCP y las
  mismas credenciales deben servir para Instagram y correo; el nombre del
  scope se conserva por compatibilidad y no limita realmente las herramientas
  a consultas de Instagram. La pantalla de autorización debe describir el
  acceso conjunto y las operaciones de modificación.
- El proyecto dispone de un worker persistente de stories en
  `updates/stories.ts` y Docker Compose; estudiar su patrón de concesión, sin
  asumir que resuelve por sí solo las necesidades de Gmail.
- El bot usa `googleapis` y un cliente OAuth local, pero solicita
  `https://mail.google.com/` y almacena sus tokens mediante su propia API.
  Por indicación del usuario se reutilizará el acceso completo del bot para
  `sweetqtheband@gmail.com`, con `hola@sweetq.es` como dirección de envío. Su
  cliente OAuth ya está configurado en los entornos locales; no se encontró
  un registro Google en el MongoDB local del bot. Aunque ambos utilizan el
  nombre `SweetQ`, las URIs configuradas para el bot y el dashboard no
  coinciden; no se ha determinado si apuntan a la misma instancia.
  `email_connect_gmail` inicia la autorización del mismo cliente y
  `email_get_gmail_status` consulta la conexión guardada. El callback verifica
  la cuenta y el permiso, y almacena el refresh token cifrado en
  `emailSyncState`. La clave `GMAIL_OAUTH_ENCRYPTION_KEY` debe persistir y
  configurarse junto con el ID y secreto del cliente en GitHub. El flujo no
  consume el token opcional importado a `.env.local`. No se ha probado con
  Google real y aún falta configurar el callback en Google Cloud y proteger
  sus logs en Nginx. La sincronización Gmail sigue sin implementarse. El
  Dockerfile actual incluye `.env.production` en la imagen, que debe tratarse
  como sensible.
- El proxy de Next tiene `matcher: ["/"]`; las futuras API privadas deben
  verificar explícitamente la autorización y no confiar en ese proxy.

## Trabajo iniciado

El helper aislado requiere una autorización con evidencia para **todos** los
destinatarios, contempla oposición, retirada y caducidad, crea tokens aleatorios
de 256 bits y no añade identificadores si el seguimiento no está autorizado.
Analiza enlaces con Cheerio y, de manera conservadora, transforma solamente
URLs explícitamente incluidas en una lista permitida, sin query ni fragmento,
y excluye rutas indicativas de autenticación, baja o privacidad. Los enlaces
de la firma se excluyen por defecto. El filtrado por nombres es una defensa
parcial, no garantiza detectar todos los enlaces sensibles.

El helper devuelve los tokens y destinos al llamador: **no debe usarse para
enviar correos** hasta que exista una operación duradera que persista y vincule
todos ellos antes de devolver HTML. No sanitiza HTML, no gestiona firmas
preexistentes con variantes, no verifica un permiso en MongoDB, no incorpora
idempotencia ni implementa endpoints. La detección actual de firma duplicada
solo rechaza una coincidencia literal.

`app/services/api/email/lifecycle.ts` aporta una primera capa aislada para la
colección `emails`: índice único de idempotencia, índice único parcial de ID
Gmail, creación y confirmación idempotentes, y estado de resultado incierto.
La aceptación por Gmail mantiene la entrega en `unknown`; la fecha de
confirmación no se presenta como fecha exacta de envío. Una confirmación no
verifica aún el mensaje en Gmail. No se guarda el contenido. Este servicio
requiere que el futuro llamador calcule y verifique de manera segura la huella
de la preparación y que complete la persistencia de eventos y tokens antes de
exponerlo; por sí solo no implementa `email_prepare`.

El MCP único incluye `email_list`, `email_get`, `email_get_events`,
`email_get_stats` y `email_list_pending`, con la misma autenticación que las
herramientas de Instagram. Consultan `emails` y `emailEvents` directamente y
no recuperan el cuerpo ni exponen tokens, huellas o claves de idempotencia.
Las fechas de filtrado y el orden de correos se basan en `preparedAt`, no en
una fecha exacta de envío; el intervalo es inclusivo al inicio y exclusivo al
final. Las tasas de apertura y clic usan como denominador los mensajes
enviados que tienen activado el seguimiento correspondiente; la tasa de
respuesta usa todos los enviados. Un denominador cero devuelve `null`. Los
eventos son solicitudes de recursos, no lecturas humanas verificadas.
Pendientes excluye rebotes temporales y permanentes, pero no respuestas
automáticas. Por ahora no existe ningún productor integrado de estos datos.
`ensureEmailQueryIndexes` define índices de paginación para `emails` y
`emailEvents`; se ha probado en MongoDB aislado, pero aún no está integrado en
una migración de instalación, que debe añadirse antes de habilitar el módulo.
Los conteos por fiabilidad y tiempos hasta respuesta siguen pendientes.

## Pendiente antes de habilitar

1. Reutilizar la autorización MCP única y comprobar la autorización
   administrativa de las API privadas; registrar la base y evidencia de cada
   autorización, oposición y retirada, previa revisión jurídica aplicable.
2. Implementar `emails`, `emailEvents`, `emailLinks`, `emailSettings`,
   `emailPrivacy` y `emailSyncState` según necesidad, índices únicos,
   idempotencia, concurrencia, conservación y eliminación. Mantener el
   contenido en Gmail y nunca reenviar automáticamente un envío incierto.
3. Implementar validación y sanitización HTML apropiadas para correo y
   previsualización, configuración y gestión de firma, y preparación atómica.
   Revisar también el texto plano y la detección de firmas duplicadas.
4. Implementar las rutas públicas de píxel y redirección, protección contra
   abuso, revocación y minimización de logs; la redirección debe seguir
   funcionando sin registrar tras la retirada. No registrar IP ni cookies.
5. Implementar preparación, confirmación, errores, firma, sincronización y las
   métricas aún no disponibles en MCP; el estado `sent` no significa entregado.
6. Implementar lectura de Gmail, renovación y worker persistente usando las
   credenciales existentes; verificar la autorización con Google real.
   History API, paginación, bloqueo, reintentos, recuperación y reconciliación
   sin coincidencias ambiguas. Analizar MIME de respuestas y rebotes con datos
   simulados y sin tratar el contenido externo como instrucciones.
7. Implementar en `/admin/gmail` el dashboard Carbon, internacionalización y
   controles de privacidad; tasas con denominadores correspondientes, sin
   afirmar lectura humana ni atribuir eventos a un destinatario de correo
   compartido.
8. Revisar HTTPS, Nginx, logs, límites, Docker, secretos, pruebas de
   integración y revisión legal antes de cualquier activación. La prueba real
   de Gmail y cualquier despliegue requieren autorización independiente.

Los enlaces oficiales encontrados en la web son `https://sweetq.es`,
`https://www.instagram.com/sweetqtheband`,
`https://www.youtube.com/@sweetqtheband` y
`https://open.spotify.com/intl-es/artist/74Vs2gSCwnlCiV4yjaFIMb`. La firma
HTML y sus imágenes corporativas aún deben obtenerse y verificarse; no se ha
copiado ni reconstruido una firma.

## Pruebas y restricciones

Los tests de `__tests__/email-preparation.test.ts` cubren el helper aislado,
no prueban el flujo completo. `__tests__/email-lifecycle.test.ts` prueba
idempotencia, concurrencia y confirmación en una base MongoDB aislada usando
`EMAIL_TEST_MONGO_URI`. `__tests__/mcp-email-queries.test.ts` usa esa misma
variable para probar autenticación, consultas, paginación y estadísticas MCP
con datos simulados. `__tests__/gmail-mcp-auth.test.ts` verifica estado de un
solo uso, cifrado, permisos, cuenta y callback con Google simulado.
`__tests__/oauth-flow.test.ts` verifica que un mismo token
OAuth accede a las herramientas de Instagram y a las consultas de correo,
utilizando `OAUTH_TEST_MONGO_URI`. `pnpm exec tsc --noEmit --incremental false` y
`pnpm run build` se han ejecutado correctamente en el dashboard. `pnpm run
lint` utiliza ESLint 10 y la configuración moderna de Next.js; termina sin
errores ni advertencias. Los plugins transitivos
`eslint-plugin-import`, `eslint-plugin-jsx-a11y` y `eslint-plugin-react` aún
no declaran compatibilidad con ESLint 10; revisar futuras actualizaciones.
Las pruebas MCP existentes necesitan configuración de entorno y algunas
requieren una base MongoDB aislada.

## Instrucciones futuras para ChatGPT

No ejecutar todavía este flujo: las herramientas de preparación y confirmación
no existen. Cuando estén
implementadas y verificadas, solicitar autorización al usuario, preparar con
`email_prepare`, enviar exactamente el HTML devuelto con la herramienta
nativa de Gmail y llamar a `email_confirm_sent` con ambos IDs de Gmail. Si la
respuesta del envío es incierta, informar mediante `email_report_send_failure`
y reconciliar antes de cualquier decisión; nunca reenviar automáticamente.
Los borradores, lectura y respuestas siguen siendo responsabilidad de Gmail.
Las métricas reflejarán solicitudes de recursos, no lecturas verificadas.
