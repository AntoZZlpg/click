# Cuentas seguras, perfil, amigos y chat — diseño

Fecha: 10 de diciembre de 2026 · Estado: pendiente de aprobación

## Por qué

CLICK! ya tiene cuentas (entrar con un código o un enlace por correo) que guardan las listas y las monedas. El dueño quiere que la web sea un sitio al que volver con amigos:

- un **perfil propio** (nombre, avatar, banner) que se pueda mejorar con las **monedas** que se ganan en la web;
- **amigos** con los que ver y comparar listas, **recomendarse juegos** y **chatear** para preguntarse qué jugar;
- **más seguridad** al entrar y al crear cuenta, porque ahora habrá datos de otras personas y mensajes.

Los usuarios pueden tener **14 años**. Eso marca todo el diseño: nada de fotos, solo se llega a alguien con su código de amigo, el chat bloquea enlaces y teléfonos, y hay denuncias que revisa el dueño desde una página de moderación.

## Objetivos

1. Entrar es más difícil de abusar: códigos que caducan antes, antibots, verificación en dos pasos opcional y obligatoria para el moderador, y correo propio para que cualquiera pueda crear cuenta.
2. Perfil con nombre visible, avatar creado con piezas, banner, escaparate de 3 juegos y código de amigo.
3. Monedas que lleva el servidor (nadie se las inventa) y una tienda para desbloquear piezas de avatar y banners.
4. Amigos por código: solicitud, aceptar, quitar y bloquear. Ver el perfil y las listas de un amigo y comparar juegos.
5. Recomendar un juego a un amigo desde su ficha.
6. Chat de uno a uno entre amigos, en tiempo real, con texto y tarjetas de juego.
7. Denunciar mensajes y nombres, y una página de moderación para el dueño.

## No objetivos

- Grupos de chat, fotos, audios, enlaces o archivos en el chat.
- Buscar usuarios por nombre, perfiles públicos o un feed social.
- Notificaciones por correo o push (solo avisos dentro de la web).
- Contraseñas: se sigue entrando con un código por correo.
- Comprar monedas con dinero. La web no gana dinero.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que un desconocido pueda escribir a alguien sin que este lo haya aceptado.
- Que se puedan pasar enlaces, teléfonos o correos por el chat.
- Que alguien vea las listas, el correo o los mensajes de quien no es su amigo.
- Que las monedas se puedan falsear desde el navegador.
- Que el avatar copie a los Mii o use dibujos, logotipos o nombres de Nintendo como propios.
- Que una denuncia se quede sin ver: el moderador tiene que enterarse al entrar.

## Restricciones

- Web estática en Vercel, sin servidor propio. Todo en Supabase (Postgres con permisos por fila, funciones del servidor, Realtime), con los datos en la UE.
- Plan gratuito de Supabase: unas 200 conexiones de Realtime a la vez y 2 millones de mensajes de Realtime al mes. Basta para una web de fans.
- Usuarios desde 14 años (la casilla que ya existe). Hay que actualizar la política de privacidad y publicar unas normas de uso. La DSA europea exige un sistema para denunciar, explicar las decisiones de moderación al afectado y un punto de contacto.
- Las claves secretas (Turnstile, SMTP) las pega el dueño en el panel de Supabase, nunca en el chat. La clave pública de Turnstile va en `js/config.js`.
- CSP de `vercel.json`: añadir `wss://vipfeptoammnbrvytrdu.supabase.co` (Realtime) y `https://challenges.cloudflare.com` (Turnstile, en `script-src` y `frame-src`).
- Estética y piezas de avatar dibujadas para CLICK!, en SVG. Aviso de web de fans visible.
- Todo el texto, en español.

## Enfoques considerados

1. **Todo en Supabase (elegido).** Tablas nuevas con permisos por fila. Las acciones delicadas (comprar, ganar monedas, solicitudes, enviar mensajes, moderar) van por funciones del servidor (`security definer`) que comprueban todo. El chat va en tiempo real con Realtime (`postgres_changes`, que respeta los permisos por fila). Es una sola pieza, en la UE y con las mismas pruebas que ya hay.
2. **Supabase y funciones en Vercel** para el chat y la moderación. Son más piezas y más secretos, sin ventaja.
3. **Un servicio de chat externo** (Stream, Sendbird). Traen moderación, pero los mensajes de menores quedarían en otra empresa, a menudo fuera de la UE, con límites gratuitos cambiantes. Descartado.

## Orden de entrega

Cada fase se publica al terminarla. El chat de texto no se abre hasta que estén la moderación, las normas y la nueva política de privacidad.

1. Seguridad y correo.
2. Perfil, monedas en el servidor y tienda.
3. Amigos, listas, comparar y recomendar (tarjetas de juego, sin texto libre).
4. Chat de texto, denuncias, moderación, normas y privacidad.

---

## Fase 1 · Seguridad y correo

**Correo propio (lo hace el dueño, con instrucciones paso a paso).** Hay que elegir entre:
- **(a)** comprar un dominio (unos 10 €/año, sirve también como dirección de la web) y usar Resend;
- **(b)** usar Brevo enviando desde su Gmail, gratis pero con más riesgo de ir a spam.

Con el SMTP puesto, se configuran desde aquí:
- plantillas en español con el **código de 6 cifras** (`mailer_otp_length` 6);
- el código caduca en **10 minutos** (`mailer_otp_exp` 600);
- los límites de envío de Supabase pasan a los del proveedor; se fija un tope de unos 30 correos por hora para toda la web.

**Antibots: Cloudflare Turnstile.** El dueño crea el sitio en Cloudflare (gratis) y pega la clave secreta en Supabase (Authentication → Attack Protection). La web carga Turnstile solo al abrir «Tu cuenta», en modo invisible o gestionado, y pasa el `captchaToken` en `signInWithOtp` y `verifyOtp`. Si Turnstile no carga (bloqueador de anuncios), se explica en español cómo seguir.

**Verificación en dos pasos (TOTP).** En «Tu cuenta», un apartado «Verificación en dos pasos»:
- activar: se muestra el QR y la clave para la app, y se pide un código para confirmar;
- desactivar: pide un código;
- al entrar, si la cuenta la tiene, se pide el código de la app después del del correo (`aal2`).

Se recomienda a todos y es **obligatoria para el moderador**: las funciones de moderación exigen `aal2` en el token.

**Sesiones.** Un botón «Cerrar sesión en todos los dispositivos» (`signOut({ scope: 'global' })`).

**Sin cambios:** se sigue entrando con el código o el enlace del correo y con las casillas de 14 años y de privacidad.

## Fase 2 · Perfil, monedas y tienda

**Datos del perfil** (`profiles`, columnas nuevas):

| Campo | Regla |
|---|---|
| `display_name` | 3–20 caracteres (letras con tilde, números, espacio, `_`, `-`). Comprobado en el servidor contra una lista de insultos en español e inglés, normalizada (sin tildes, `1→i`, `0→o`, `4→a`, `3→e`, `5→s`, `@→a`, sin repeticiones). No es único: a la persona la identifica su código. Se puede denunciar. |
| `avatar` | JSON con una pieza por ranura (`face`, `skin`, `eyes`, `mouth`, `hair`, `hairColor`, `extra`, `bg`). El servidor comprueba que cada pieza existe y es tuya (gratis o comprada). |
| `banner` | id de un banner tuyo. |
| `showcase` | hasta 3 ids de juego del catálogo. |
| `friend_code` | se crea en el servidor al crear el perfil: `CK-` y 8 cifras al azar, único. No se puede cambiar. |
| `coins` | solo lo cambian las funciones del servidor. |

**Avatar.** Se dibuja en SVG por capas, en un módulo (`js/avatar.js`) que convierte el JSON en SVG. Lo usan el perfil, la lista de amigos, el chat y la tienda. Piezas propias, redondeadas, con el estilo de la web. Salen unas 6 opciones gratis por ranura y las demás en la tienda. Los colores de piel van en una paleta amplia gratuita: **la piel nunca se paga**.

**Banners.** Diseños propios (colores y motivos como los de las cajas: ondas, estrellas, puntos…). 4 gratis y el resto en la tienda.

**Tienda.** Tabla `shop_items` (id, tipo `avatar`/`banner`, ranura, nombre, precio, orden) y `user_items` (usuario, pieza). La pestaña «Tienda» de «Tu cuenta» enseña la pieza puesta en tu avatar antes de comprar. La compra (`buy_item(id)`) es atómica: comprueba el saldo, lo resta y apunta la pieza. Precios orientativos: de 20 a 300 monedas.

**Monedas en el servidor.**
- Ganar: cada toque llama a `earn_coin()` (en lotes, cada pocos segundos, con el número de toques). El servidor acepta como mucho **1 moneda por segundo** desde el último lote y **300 al día**; lo que pase de ahí se ignora sin error. El contador de la web muestra lo que confirma el servidor.
- Sin cuenta: las monedas siguen contándose en el navegador. Al entrar por primera vez, `claim_guest_coins(n)` traspasa **hasta 100**, una sola vez por cuenta.
- Cuentas que ya existen: se respeta el saldo actual hasta 500.
- Se quita el permiso de escribir `coins` desde el navegador. `js/account.js` deja de mezclar monedas con el máximo y pasa a leerlas del servidor.

**Pantalla de perfil.** «Tu cuenta» pasa a tener pestañas:
- Perfil: banner, avatar, nombre, código de amigo con botón de copiar y escaparate;
- Editar avatar;
- Tienda;
- Seguridad (correo, verificación en dos pasos, cerrar sesiones, borrar cuenta).

El avatar sustituye al círculo de la barra superior.

## Fase 3 · Amigos y recomendaciones

**Tablas:**
- `friend_requests` (de, para, fecha);
- `friendships` (a, b, fecha, con a < b);
- `blocks` (quien bloquea, bloqueado).

**Reglas** (todas en funciones del servidor):
- `send_friend_request(code)`: el código existe, no eres tú, no hay bloqueo en ningún sentido, no sois amigos ya. Máximo 20 solicitudes pendientes enviadas y **10 intentos de código por hora**, para que no se puedan probar códigos al azar. Si el otro ya te había pedido amistad, se hacen amigos directamente.
- `answer_friend_request(id, accept)`, `remove_friend(user)` y `block_user(user)`. Bloquear quita la amistad y las solicitudes, y oculta el chat. `unblock_user(user)` desde la lista de bloqueados.
- Máximo 200 amigos.

**Qué ve un amigo.** Una función `friend_profile(user)` devuelve el nombre, avatar, banner, escaparate, código y listas (fav, own, done), solo si sois amigos y no hay bloqueo. Nunca el correo ni las monedas. Los permisos por fila de `user_games` y `profiles` siguen igual (cada uno lo suyo). Lo de los amigos pasa solo por funciones.

**Pantallas:**
- «Amigos» en «Tu cuenta»: lista con avatar, nombre y un punto de mensajes sin leer, solicitudes recibidas con aceptar o rechazar, y «Añadir amigo» con el código.
- Perfil del amigo: banner, avatar, escaparate y sus tres listas como estanterías de cajas. Botón «Comparar»: los que tenéis los dos, solo él y solo tú, para cada lista.

**Recomendar.** En la ficha de cada juego, el botón «Recomendar a un amigo» abre la lista de amigos. Se envía un mensaje de tipo `game` (sin texto) a la conversación con ese amigo. En esta fase el chat solo enseña tarjetas de juego: al tocar una se abre la ficha. Como no hay texto libre, no hace falta moderar todavía.

## Fase 4 · Chat, denuncias y moderación

**Mensajes** (`messages`): id, de, para, tipo (`text`/`game`), `body` (≤ 500 caracteres), `game_id`, fecha, `deleted_at`.
- Se envían con `send_message(to, kind, body, game_id)`. Solo entre amigos sin bloqueo y si quien envía no está suspendido.
- Máximo **20 mensajes por minuto** y 500 al día.
- **Filtros del texto** (en el servidor):
  - se rechazan enlaces y dominios (`http`, `www.`, `algo.com`/`.es`/`.gg`…), correos y números de teléfono (7 o más cifras, aunque lleven espacios, puntos o guiones);
  - los insultos de la lista se tapan con asteriscos.
  - El aviso en español dice qué no se puede enviar.
- Lectura: permiso por fila para leer solo los mensajes donde eres emisor o receptor. Realtime con `postgres_changes` filtrado por `to = yo`. `read_at` para el punto de no leídos.
- Puedes borrar un mensaje tuyo: queda «Mensaje borrado» para los dos.
- **Conservación:** 12 meses. Un trabajo diario de `pg_cron` borra lo más viejo. Borrar la cuenta borra sus mensajes.

**Pantalla de chat.**
- Conversación con un amigo: burbujas, tarjetas de juego, campo de texto con contador y botón «Recomendar juego».
- Menú en cada mensaje ajeno: «Denunciar». Menú del amigo: quitar, bloquear o denunciar su nombre.

**Denuncias** (`reports`): quien denuncia, qué (mensaje o nombre de perfil), motivo (insultos o acoso, contenido sexual, pedir datos personales o quedar, spam, otro), nota opcional (200 caracteres), copia del mensaje y de los 5 mensajes anteriores y posteriores de esa conversación, estado y resolución. Máximo 20 denuncias al día por usuario. Quien denuncia ve «Denuncia enviada» y, cuando se resuelva, un aviso «Revisamos tu denuncia».

**Moderador.**
- Tabla `moderators` (user_id). El dueño se añade con una sentencia SQL al desplegar.
- `is_moderator()` exige estar en la tabla **y** `aal2`.
- Página `#moderacion`, solo visible para moderadores, con la cola de denuncias pendientes (lo más viejo primero) y para cada una: el contexto, el perfil denunciado y su historial de sanciones.
- Acciones:
  - descartar;
  - borrar el mensaje;
  - cambiar el nombre a «Jugador» y el código de nombre;
  - avisar;
  - suspender 7 días;
  - suspender para siempre.
- Cada acción pide un motivo de una lista y se apunta en `moderation_log`.
- El afectado ve un aviso con la decisión y el motivo (DSA). Una cuenta suspendida puede entrar y ver sus listas, pero no chatear, pedir amistad ni cambiar su nombre.
- Al entrar, el moderador ve en la barra un aviso con el número de denuncias pendientes.

**Normas y privacidad.**
- Página `normas.html` (cómo se habla, qué no se permite, cómo se denuncia, qué pasa si se incumple y cómo reclamar escribiendo al correo de contacto).
- `privacidad.html` ampliada: perfil, avatar, código de amigo, amigos, mensajes y su conservación, denuncias y moderación, Turnstile (Cloudflare) y el proveedor de correo.
- Para chatear, cada usuario acepta las normas una vez.

---

## Pruebas

- **Base de datos** (`tests/db/checks.sql`, Postgres local):
  - un no-amigo no ve perfil, listas ni mensajes;
  - el bloqueo corta todo;
  - los límites de monedas, solicitudes y mensajes;
  - los filtros de enlaces y teléfonos;
  - comprar sin saldo falla;
  - nadie escribe `coins` directamente;
  - las funciones de moderación fallan sin `aal2` o sin ser moderador.
- **Unitarias:** el avatar se dibuja con piezas válidas e ignora las desconocidas; el filtro de nombres; la lógica de comparar listas.
- **Navegador** (Playwright con el Supabase falso de `tests/smoke.e2e.mjs`): perfil, tienda, añadir amigo, ver y comparar, recomendar, chat (con un canal en tiempo real falso inyectable), denunciar y moderar.

## Lo que decide quien construya

- El dibujo concreto de cada pieza de avatar y de cada banner, y sus precios dentro del rango.
- La lista exacta de palabras del filtro.
- La maquetación de cada pantalla, siguiendo el estilo actual de la web.
- Cómo agrupar los toques de moneda en lotes.

## Decisiones tomadas por el diseño (para que el dueño las revise)

- Los amigos ven siempre las listas del otro; no hay interruptor para ocultarlas.
- El nombre visible no es único.
- Se pueden borrar los mensajes propios; los mensajes se guardan 12 meses.
- Al quitar a un amigo se deja de ver la conversación; vuelve si os hacéis amigos otra vez, dentro de esos 12 meses.
- Las monedas de invitado se traspasan hasta 100, y las cuentas existentes conservan hasta 500.
- El color de piel es siempre gratis.
- Sin biografía de texto libre en el perfil.

## Riesgo aceptado

Aun con estas medidas, un adulto que consiga el código de amigo de un menor puede hablar con él. Lo mitigan:
- que solo se llega a alguien con su código y su aceptación;
- los filtros de enlaces, teléfonos y correos;
- poder bloquear y denunciar;
- que el moderador ve el contexto y puede suspender.

Las normas recomendarán no dar el código a desconocidos.
