# Fase 1 · Seguridad y correo — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que entrar en CLICK! sea difícil de abusar (antibots, códigos de 10 minutos, verificación en dos pasos, cerrar todas las sesiones) y que cualquiera pueda crear cuenta con correos en español enviados por Brevo.

**Architecture:** La web sigue estática. Turnstile se carga solo al abrir «Tu cuenta» y su token viaja en `signInWithOtp`. La verificación en dos pasos usa la API `auth.mfa` de supabase-js (TOTP). Una política restrictiva en la base de datos exige `aal2` a quien la tenga activada. La configuración de Auth (SMTP, plantillas, caducidad) se aplica con la API de gestión de Supabase desde un script versionado; el dueño pega las claves secretas en el panel.

**Tech Stack:** JS vanilla (módulos ES), supabase-js 2.120.0 (vendor), Postgres (Supabase), Cloudflare Turnstile, Brevo SMTP, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-cuentas-perfil-amigos-chat-design.md` (sección «Fase 1»)

## Global Constraints

- Todo el texto visible, en español. Los errores dicen qué pasó y qué hacer.
- Las claves secretas (SMTP de Brevo, secreto de Turnstile) las pega el dueño en el panel de Supabase; nunca se piden en el chat ni se escriben en el repositorio. La clave pública de Turnstile sí va en `js/config.js`.
- Con `TURNSTILE_SITE_KEY = ''` la web funciona igual que hoy (sin Turnstile): así se puede publicar antes de activarlo en Supabase.
- CSP de `vercel.json`: añadir `https://challenges.cloudflare.com` en `script-src` y `frame-src`; nada más.
- Código de acceso de **6 cifras**, válido **600 s**. Tope de correos de Auth: **30 por hora**.
- Web de fans: sin marcas de Nintendo en correos ni pantallas.
- Antes de cada commit: `npm test` y `npm run -s test:e2e` en verde.

## Review Focus

1. Turnstile no carga (bloqueador o sin red): el formulario no se queda colgado; mensaje en español y el botón vuelve a estar activo.
2. Token de Turnstile caducado o ya usado (la persona tarda o pide el correo dos veces): se pide uno nuevo en cada envío.
3. Sesión a medias: alguien con verificación en dos pasos entra con el correo y cierra la pestaña antes del código de la app. Al volver debe pedirse ese código, y la base de datos no debe dar sus listas con `aal1`.
4. Activación abandonada: queda un factor sin verificar y el siguiente intento de activar no debe fallar.
5. Perder el móvil con la verificación activa: antes de activarla se avisa de que, si se pierde, hay que escribir al correo de contacto.

---

### Task 1: La base de datos exige el segundo paso a quien lo tiene activado

**Files:**
- Create: `supabase/migrations/0006_exigir_aal2.sql`
- Modify: `tests/db/stub.sql` (tabla `auth.mfa_factors` mínima y `auth.jwt()`), `tests/db/checks.sql`

**Interfaces:**
- Produces: función `public.mfa_ok() returns boolean` (true si el usuario no tiene factores verificados o el token es `aal2`); políticas `as restrictive` en `profiles` y `user_games` para `authenticated` con `using (public.mfa_ok())` (y `with check` en escritura).

- [ ] **Step 1: Test.** En `stub.sql`: `auth.mfa_factors (id uuid, user_id uuid, status text)` y `auth.jwt()` que lee `request.jwt.claims` como jsonb. En `checks.sql`, tras los datos de A:
  - A sin factores y `aal1` lee su lista;
  - con un factor `verified` y `aal1`: `count(*) = 0` en `user_games` y el `update` de `profiles` no cambia nada;
  - con `aal2` lo lee y escribe;
  - un factor `unverified` no exige nada.
- [ ] **Step 2:** `node --test tests/db.test.mjs` → FALLA (función o políticas inexistentes).
- [ ] **Step 3: Migración.** `mfa_ok()`: `language sql stable security definer set search_path = ''`, lee `auth.mfa_factors` y `auth.jwt()->>'aal'`. Políticas restrictivas `"segundo paso"` en `profiles` y `user_games`, `for all to authenticated`.
- [ ] **Step 4:** `node --test tests/db.test.mjs` → PASA; `npm test` en verde.
- [ ] **Step 5:** Aplicar en Supabase con la API de gestión (`POST /v1/projects/vipfeptoammnbrvytrdu/database/query`) y comprobar con `select public.mfa_ok()`.
- [ ] **Step 6:** Commit «Base de datos: exige el segundo paso a quien lo tiene activado».

### Task 2: Antibots con Cloudflare Turnstile al pedir el correo

**Files:**
- Create: `js/turnstile.js`
- Modify: `js/config.js` (`export const TURNSTILE_SITE_KEY = ''`), `js/account-ui.js`, `index.html` (contenedor `<div id="acctCaptcha" class="acct__captcha"></div>` en `#acctEmail`, antes del botón), `css/app.css`, `vercel.json` (CSP), `tests/serve.mjs`, `tests/smoke.e2e.mjs`

**Interfaces:**
- Produces: `createCaptcha({ siteKey, el, load })` → `{ token(): Promise<string|undefined>, reset() }`.
  - Sin `siteKey`: `token()` resuelve `undefined` sin cargar nada.
  - Con clave: carga `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` una vez y llama a `turnstile.render(el, { sitekey, language: 'es', appearance: 'interaction-only', callback, 'error-callback', 'expired-callback' })`.
  - `token()` espera el callback; rechaza con `Error('captcha')` si el script no carga o hay error.
  - `reset()` llama a `turnstile.reset(id)`.
- Consumes: `initAccount` recibe `captchaKey` desde `app.js`.

- [ ] **Step 1: Test e2e** «account: sends the anti-bot token with the email request».
  - `serve()` acepta `{ turnstile: 'ok' | 'fail' }`. Con `'ok'` sirve un script falso en `challenges.cloudflare.com/turnstile/v0/api.js*` que define `window.turnstile.render(el, o)` (llama a `o.callback('tok-' + n)`) y `reset`. Con `'fail'` aborta la petición.
  - La prueba arranca la app con `window.__CLICK_TURNSTILE__ = 'clave-prueba'` (ver Step 3), envía el formulario y comprueba que el cuerpo de `/auth/v1/otp` lleva `gotrue_meta_security.captcha_token` igual a `tok-1`. Al pedir otro correo («Usar otro correo» y enviar), el token es `tok-2`.
  - Segunda prueba con `'fail'`: el mensaje dice «No se pudo cargar la comprobación antibots. Desactiva el bloqueador de anuncios para esta web o prueba en otro navegador.» y el botón vuelve a estar activo.
  - Tercera: sin clave no se pide nada a `challenges.cloudflare.com`.
- [ ] **Step 2:** `npm run -s test:e2e` → las tres nuevas FALLAN.
- [ ] **Step 3: Implementar `js/turnstile.js` y el cableado.**
  - `app.js` pasa `captchaKey: window.__CLICK_TURNSTILE__ ?? TURNSTILE_SITE_KEY`. El override solo existe para pruebas; comentarlo así.
  - En el envío del correo: `const captchaToken = await captcha.token()`, y si hay token se añade a `options`.
  - Tras cada intento (bien o mal): `captcha.reset()`.
  - El error `captcha` se explica con el texto del Step 1; añadir `[/captcha/i, …]` a `AUTH_ERRORS` para errores del servidor de Turnstile («La comprobación antibots ha fallado. Vuelve a probar.»).
- [ ] **Step 4: CSP.** En `vercel.json`: `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com` y `frame-src https://challenges.cloudflare.com`.
- [ ] **Step 5:** `npm test` y `npm run -s test:e2e` → PASAN.
- [ ] **Step 6:** Commit «Cuenta: antibots de Cloudflare Turnstile (desactivado hasta poner la clave)».

### Task 3: Verificación en dos pasos y cerrar todas las sesiones

**Files:**
- Modify: `index.html` (panel nuevo `#acctMfa` con un formulario para el código de la app; dentro de `#acctIn` un bloque «Seguridad» con estado, botones «Activar verificación en dos pasos» / «Desactivar» y una zona de activación con QR `<img id="acctQr">`, clave en texto `#acctSecret`, campo de código y «Confirmar»; botón `#acctOutAll` «Cerrar sesión en todos los dispositivos»), `js/account-ui.js`, `css/app.css`, `tests/smoke.e2e.mjs`

**Interfaces:**
- Consumes: `client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'CLICK!' })` → `data.totp.qr_code` (data URL SVG), `data.totp.secret`, `data.id`; `mfa.challengeAndVerify({ factorId, code })`; `mfa.listFactors()` → `data.totp` (verificados), `data.all`; `mfa.unenroll({ factorId })`; `mfa.getAuthenticatorAssuranceLevel()` → `{ currentLevel, nextLevel }`; `auth.signOut({ scope: 'global' })`.
- Produces: en `initAccount`, `afterLogin(user)` decide si pasa a `signedIn(user)` o muestra el panel `mfa` (cuando `nextLevel === 'aal2' && currentLevel === 'aal1'`). Lo usan el código del correo, el enlace del correo y la sesión recuperada al cargar.

- [ ] **Step 1: Tests e2e.** Ampliar `fakeSupabase`:
  - el JWT lleva `aal` y `amr`;
  - el usuario lleva `factors`;
  - rutas `POST /auth/v1/factors` (devuelve `{ id: 'f1', type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf8,<svg xmlns=…/>', secret: 'ABCDEF', uri: 'otpauth://…' } }`), `POST /auth/v1/factors/f1/challenge`, `POST /auth/v1/factors/f1/verify` (código `654321` → sesión `aal2` y factor `verified`; otro → 422 `mfa_verification_failed`), `DELETE /auth/v1/factors/f1` y `GET /auth/v1/user`;
  - `/auth/v1/logout?scope=global` se apunta en `writes`.

  Pruebas:
  - «account: turn on two-step verification»: entrar, Activar, se ve el QR y la clave, código malo → «Ese código no vale. Mira la app y escribe el que sale ahora.», código bueno → estado «Activada».
  - «account: an account with two-step verification asks for the app code after the email code»: con factor verificado, tras el código del correo aparece `#acctMfa`; las listas no se sincronizan (no hay `GET user_games`) hasta meter `654321`.
  - «account: reload in the middle asks for the app code again»: sesión `aal1` guardada con factor → al abrir «Tu cuenta» sale `#acctMfa`.
  - «account: sign out everywhere»: el botón llama a `logout?scope=global` y vuelve al panel del correo con «Has cerrado sesión en todos tus dispositivos.».
  - «account: turning it off asks for confirmation and removes the factor».
- [ ] **Step 2:** `npm run -s test:e2e` → FALLAN.
- [ ] **Step 3: Implementar en `account-ui.js`.**
  - `afterLogin`; el panel `mfa` (envío: `challengeAndVerify` y luego `signedIn`).
  - Bloque Seguridad: al activar, primero `unenroll` de los factores `unverified` de `listFactors().data.all`, luego `enroll`, enseñar QR y clave y verificar.
  - Aviso antes de activar: «Si pierdes el móvil, no podrás entrar. Escríbenos desde la página de privacidad y te ayudamos.»
  - Desactivar pide `confirm`-like con un `<details>` como el de borrar cuenta.
  - Cerrar en todos.
  - Errores de `mfa` en `AUTH_ERRORS`.
- [ ] **Step 4: Textos.** En `#acctCode`, «Dura una hora» pasa a «Dura 10 minutos»; `maxlength="6"`.
- [ ] **Step 5:** `npm test` y `npm run -s test:e2e` → PASAN. Captura del diálogo en claro, oscuro y móvil, y revisarla.
- [ ] **Step 6:** Commit «Cuenta: verificación en dos pasos con app y cerrar sesión en todos los dispositivos».

### Task 4: Correo propio con Brevo, plantillas en español y códigos de 10 minutos

**Files:**
- Create: `supabase/templates/acceso.html`, `supabase/templates/alta.html`, `tools/auth-config.mjs`
- Modify: `privacidad.html`

**Interfaces:**
- Produces: `node tools/auth-config.mjs` hace `PATCH /v1/projects/vipfeptoammnbrvytrdu/config/auth` con `mailer_otp_length: 6`, `mailer_otp_exp: 600`, `rate_limit_email_sent: 30`, asuntos en español y las dos plantillas, e imprime los valores leídos después con un `GET`, sin claves.

- [ ] **Step 1: Instrucciones al dueño** (en el chat, paso a paso y en español):
  - crear la cuenta de Brevo;
  - verificar su Gmail como remitente;
  - generar una clave SMTP;
  - en Supabase → Authentication → Emails → SMTP Settings: host `smtp-relay.brevo.com`, puerto `587`, su usuario SMTP de Brevo, la clave SMTP, remitente su Gmail, nombre «CLICK!».

  Esperar a que confirme.
- [ ] **Step 2: Comprobar.** `GET …/config/auth` → `smtp_host` es `smtp-relay.brevo.com`. Si no, no seguir.
- [ ] **Step 3: Plantillas.** HTML sencillo con estilos en línea:
  - título «Tu código para entrar en CLICK!»;
  - el código `{{ .Token }}` grande;
  - «Caduca en 10 minutos»;
  - botón «Entrar» con `{{ .ConfirmationURL }}`;
  - «Si no lo has pedido tú, ignora este correo.»;
  - pie «CLICK! es una web de fans; no tiene relación con Nintendo.».

  `alta.html` igual, con «Bienvenido a CLICK!». Script `tools/auth-config.mjs` con `fetch` y `NODE_USE_ENV_PROXY=1`; el token lo pone el proxy.
- [ ] **Step 4:** Ejecutar el script → el `GET` muestra 6, 600 y 30, y los asuntos en español. Pedir al dueño que pida un código con su correo y confirme que llega en español y con 6 cifras.
- [ ] **Step 5: Privacidad.** Nuevos apartados en «Quién más interviene»:
  - Brevo (Sendinblue SAS, Francia) envía los correos de acceso y recibe tu dirección de correo;
  - Cloudflare Turnstile comprueba que no eres un robot al pedir el correo y recibe datos técnicos de tu navegador.

  Fecha de actualización.
- [ ] **Step 6:** Commit «Correos de acceso en español con Brevo; privacidad actualizada».

### Task 5: Activar Turnstile en producción

**Files:**
- Modify: `js/config.js`

- [ ] **Step 1: Instrucciones al dueño:** en Cloudflare → Turnstile, crear un widget «Gestionado» para `click-psi-eight.vercel.app` y pasar en el chat **solo la clave del sitio** (es pública).
- [ ] **Step 2:** Poner la clave en `TURNSTILE_SITE_KEY`, `npm test` y e2e, commit «Activa Turnstile en la web», push y esperar a que el despliegue esté `READY`.
- [ ] **Step 3: Instrucciones al dueño:** en Supabase → Authentication → Attack Protection, activar CAPTCHA, proveedor Turnstile, y pegar ahí la **clave secreta**.
- [ ] **Step 4: Comprobar.** `GET …/config/auth` → `security_captcha_enabled: true` y `security_captcha_provider: "turnstile"`. Pedir al dueño que entre en la web y confirme que recibe el código.
