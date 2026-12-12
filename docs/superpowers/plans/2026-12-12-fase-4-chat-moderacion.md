# Fase 4: chat, denuncias y moderación — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Friends chat 1:1 in real time with text and game cards. Links, emails and phone numbers are refused and insults are masked. Anyone can report a message or a name. The owner moderates from a 2FA-only page and every decision is explained to the person affected (DSA). Rules page, privacy update and retention included.

**Architecture:**
- Two migrations:
  - `0009_chat.sql`: text messages, deleting, read marks, rules acceptance, suspensions enforced in the existing functions, and an RLS `select` policy on `messages` so Supabase Realtime can push rows.
  - `0010_moderacion.sql`: `reports`, `moderators`, `moderation_log`, `notices`, the `mod_*` functions, and `my_friends()` v2, which also returns notices and moderator status, so one poll serves the badge.
- Browser:
  - `js/chat.js`: API and pure rules; the same filter cases are checked in SQL;
  - `js/live.js`: a Realtime wrapper, injectable in tests;
  - `js/chat-ui.js`: the chat inside the friend window;
  - `friends-ui.js`: tabs in the friend window, notices, the moderator link;
  - `moderacion.html` + `js/moderacion.js`: a separate page, so moderator code never loads for anyone else;
  - `normas.html`.

**Tech Stack:** vanilla ES modules, Supabase (Postgres 15, Realtime `postgres_changes`, supabase-js 2.120.0 vendored), `node --test`, Playwright with the fake Supabase.

**Spec:** `docs/superpowers/specs/2026-12-10-cuentas-perfil-amigos-chat-design.md` («Fase 4»)

## Global Constraints

- All copy and comments are in Spanish. Users can be 14.
- Text messages:
  - Between friends with no block, from a sender who is not suspended and has accepted the rules.
  - 1–500 characters after trimming. Whitespace collapses to single spaces.
  - At most 20 per minute and 500 per day, counting game cards too.
- Refused, with the server as the authority and the browser checking the same rules first:
  - links and domains (`http`, `www.`, `algo.com` / `.es` / `.gg` …) → `enlace`;
  - emails → `correo`;
  - 7+ digits, even with spaces, dots, dashes or brackets between them → `telefono`.
- Insults are masked with `*` (same length) when the normalised word starts with a word from `banned_words`.
- Deleting your own message leaves «Mensaje borrado» for both, and the text is gone from the database.
- Messages are kept 12 months. Reports, logs and notices are kept 12 months after they are resolved or created.
- Suspensions:
  - Suspended (`suspended_until > now()`; `'infinity'` = permanent): cannot chat, recommend, ask or accept friendship, or change their name.
  - They can still sign in and see their lists.
- Moderators:
  - `is_moderator()` = listed in `moderators` **and** the JWT `aal` is `aal2`. A moderator with no 2FA cannot moderate.
- Reports:
  - Reasons: `acoso` (insultos o acoso), `sexual`, `datos` (pedir datos personales o quedar), `spam`, `otro`. Note ≤ 200 characters. At most 20 a day per user.
- Moderator actions: `descartar`, `borrar`, `renombrar` (name → «Jugador»), `avisar`, `suspender7`, `suspender`. Each needs a reason from the list and is written to `moderation_log`.
  - The target gets a notice with the decision and reason (except `descartar`).
  - The reporter gets «Revisamos tu denuncia».
- CSP `connect-src` adds `wss://vipfeptoammnbrvytrdu.supabase.co`.
- Free tiers only. Never print secrets. The owner's email is never sent anywhere: their moderator row is added by matching `md5(lower(email))`.

## Review Focus

- **A message that is a link, email or phone in disguise.** Examples: «w w w . algo . com», «6 1 2 – 3 4 5 – 6 7 8», «nombre@correo.es». Refused by the server even when the browser check is skipped. Pinned by the shared cases in Tasks 1 and 3.
- **Realtime leaking rows.** A user subscribed to `messages` receives only rows where they are the sender or receiver and the pair are still friends without a block. Pinned by the RLS checks in Task 1, which do a direct `select` as a third user and after a block.
- **A moderator session without aal2.** Every `mod_*` function is refused, and `my_friends()->'mod'` says `needs_2fa`. Pinned in Task 2.
- **Deleting your own account.** Your messages, reports and notices go, and reports *about* you go too. The moderation log is kept only while the target exists. Pinned in Task 2.
- **A chat open while a message arrives.** It appears once, with no duplicate from the next poll, is marked read, and does not add to the badge. Pinned in the Task 4 e2e.

---

### Task 1: Migration 0009 — text chat, deleting, rules, suspensions, Realtime

**Files:**
- Create: `supabase/migrations/0009_chat.sql`, `tests/chat-cases.json`
- Modify: `tests/db/checks.sql` (a «Chat» section), `tests/db.test.mjs` (pass `-v chat_cases=<file contents>` to psql for checks.sql)

**Interfaces — Produces** (all definer functions use the same guard as before):

`profiles` columns:
- `rules_accepted_at timestamptz`;
- `suspended_until timestamptz`.

`messages`:
- the check becomes `deleted_at is not null or (kind='game' and game_id is not null) or (kind='text' and body is not null)`;
- `grant select on messages to authenticated`;
- policy «veo mis conversaciones» `using ((from_id = auth.uid() or to_id = auth.uid()) and public.chat_visible(from_id, to_id))`;
- the restrictive «segundo paso» policy `using (public.mfa_ok())`;
- added to publication `supabase_realtime` when it exists (a `do` block).

Helpers:
- `chat_visible(x uuid, y uuid) → boolean`: friends and no block. Definer; execute granted to `authenticated` (it only answers about pairs, and the policy needs it).
- `is_suspended(u uuid) → boolean` (internal).
- `chat_problem(t text) → text | null`: `vacio`, `largo`, `enlace`, `correo` or `telefono` (internal).
- `mask_words(t text) → text` (internal).

Functions:
- `accept_rules() → void`.
- `send_message(p_to uuid, p_body text) → jsonb`, returning the new row as `conversation` gives it. Checks, in order:
  1. `no_amigo`, `suspendido`, `normas`;
  2. clean the text: trim and collapse whitespace;
  3. `chat_problem`;
  4. the shared rate limit → `muchos_mensajes`;
  5. insert the masked text;
  6. delete messages older than 12 months.
- `delete_message(p_id bigint) → void`: only my own (`no_existe`). Sets `deleted_at = now(), body = null`.
- `mark_read(p_user uuid) → void`.
- `conversation(p_user uuid, p_before bigint default null) → jsonb`:
  - replaces the old one (drop the 1-argument version first);
  - the newest 50 before `p_before`, newest first;
  - deleted messages are included as `{id, mine, kind, deleted:true, at}` with no body and no game;
  - every item has `deleted`;
  - it marks theirs as read.
- `recommend_game`, `send_friend_request` and `answer_friend_request` (accept) gain the `suspendido` check. `send_friend_request` returns `{error:'suspendido'}`.
- `update_profile` raises `suspendido` when a suspended user changes their name.
- `my_profile()` adds `rules_accepted` (bool) and `suspended_until`.

`tests/chat-cases.json` is `[{text, problem}]`. It covers:
- `null` cases: «¿Jugamos al Mario Kart?», «nos vemos a las 5», «tengo 3 juegos y 2 consolas», «el 2024 fue bueno», «Puntuación 9.5»;
- `enlace`: «mira www.ejemplo.com», «entra en discord.gg/abc», «HTTP://x.y», «w w w . algo . com», «juego.es»;
- `correo`: «escríbeme a ana@correo.es», «ana @ gmail . com»;
- `telefono`: «612345678», «612 345 678», «6 1 2 – 3 4 5 – 6 7 8», «+34 (612) 34-56-78»;
- `vacio`: «   »;
- `largo`: 501 «a».

- [ ] **Step 1: Write the failing checks.** In checks.sql, loop over `:'chat_cases'` and assert `chat_problem(text)` equals the expected problem. Run it as the superuser, since it is internal. Then the scenarios:
  - A and B are friends (set up with the phase-3 functions).
  - A sends before accepting the rules → `normas`. After `accept_rules()`, «hola» works.
  - A sends «eres un gilipollas jaja» → the stored body is «eres un *********** jaja».
  - A sends «mi tel 612 345 678» → `telefono`, and nothing is stored.
  - C, not a friend, sends to A → `no_amigo`.
  - Direct `select` as C: 0 rows. As B: B's rows. After B blocks A: 0 rows for B. Unblock and re-friend afterwards.
  - Direct `update messages` / `insert` as A → `42501`.
  - B deletes A's message → `no_existe`. A deletes its own → B's `conversation(A)` shows `deleted: true` with no `body`; the table row has a null body.
  - `conversation` paging: 60 messages give 50, and then `p_before` gives the rest.
  - Suspended A (`update profiles set suspended_until = now() + interval '1 day'` as superuser):
    - `send_message` → `suspendido`; `recommend_game` → `suspendido`;
    - `send_friend_request(...)->>'error'` = `suspendido`;
    - `update_profile` with a new name → `suspendido`; with the same name and a new banner → works;
    - `my_profile()->>'suspended_until'` is not null.
    - Then lift it.
- [ ] **Step 2: Watch it fail.** Run `service postgresql start; node --test tests/db.test.mjs`. Expected: FAIL on the first missing function.
- [ ] **Step 3: Implement `0009_chat.sql`.**
  - Phones: strip spaces, dots, dashes, `–`, brackets and `+` that sit between digits (a lookbehind and lookahead `regexp_replace`), then test `\d{7,}`.
  - Links: lowercase, delete the spaces around dots, then match `(https?://|www\.|\m[a-z0-9-]{2,}\.(com|es|net|org|gg|io|me|tv|ly|co|xyz|app|link|info|eu|uk|de|fr|it|ru|be|ch|us|cat|gal|eus)\M)`.
  - Emails: `[^\s@]+\s*@\s*[^\s@]+\s*\.\s*[a-z]{2,}`.
  - Order: `vacio`, `largo`, `correo`, `enlace`, `telefono`.
- [ ] **Step 4: Watch it pass.** Run the same command. Expected: PASS.
- [ ] **Step 5: Commit.** Message: «Chat de texto en la base de datos: filtros, borrar, normas, suspensiones y tiempo real».

### Task 2: Migration 0010 — reports, moderation, notices

**Files:**
- Create: `supabase/migrations/0010_moderacion.sql`
- Modify: `tests/db/checks.sql` (a «Denuncias y moderación» section)

**Interfaces — Produces.** Tables, none granted to `anon` or `authenticated`:

| Table | Columns |
|---|---|
| `moderators` | `user_id pk references auth.users on delete cascade` |
| `reports` | `id`, `reporter` (cascade), `target` (cascade), `kind 'message'\|'name'`, `message_id bigint` (no FK: the snapshot is the record), `reason`, `note text ≤ 200`, `snapshot jsonb`, `status 'pending'\|'resolved'`, `action`, `decision_reason`, `created_at`, `resolved_at`, `resolved_by uuid` (`on delete set null`), unique `(reporter, message_id)` |
| `moderation_log` | `id`, `moderator uuid` (`on delete set null`), `target` (cascade), `report_id`, `action`, `reason`, `created_at` |
| `notices` | `id`, `user_id` (cascade), `kind 'decision'\|'report_done'`, `action`, `reason`, `until timestamptz`, `created_at`, `seen_at` |

Functions:
- `is_moderator() → boolean`: listed and `auth.jwt()->>'aal' = 'aal2'`. Granted to `authenticated`.
- `report_message(p_message bigint, p_reason text, p_note text) → void`.
  - The message must be addressed to me and not deleted (`no_existe`).
  - Errors: `motivo` for a bad reason; `nota` for a note over 200; `ya_denunciado`; `muchas_denuncias` at 20 in 24 h.
  - Snapshot: `{message:{id,from,body,kind,game_id,at}, context:[the 5 before and 5 after in that pair, each {id, mine_reporter, body, kind, game_id, at}], target:{name, code}}`.
- `report_name(p_user uuid, p_reason text, p_note text) → void`.
  - Allowed when friends, when they have an incoming request to me, or when I blocked them (otherwise `no_existe`).
  - Snapshot `{target:{name, avatar, code}}`. Same limits.
- `mod_queue() → jsonb`. Pending reports, oldest first, each with:
  - `{id, kind, reason, note, snapshot, created_at, target:{id, name, code, avatar, suspended_until}, history:[moderation_log of the target, newest first], others}`, where `others` is the number of other pending reports on the same target.
  - Raises `no_moderador`.
- `mod_resolve(p_report bigint, p_action text, p_reason text) → void`. Validates `accion` / `motivo`; `no_existe` if the report is not pending. Effects:
  - `borrar`: deletes the reported message;
  - `renombrar`: `display_name = 'Jugador'`;
  - `suspender7`: `until = now() + 7 days`; `suspender`: `'infinity'`;
  - writes the log (except `descartar`) and a target notice (except `descartar`);
  - resolves this report and any other pending report on the same message or name with the same action;
  - gives every resolved report's reporter a `report_done` notice;
  - deletes resolved reports, logs and notices older than 12 months.
- `mod_lift(p_user uuid, p_reason text) → void`: ends a suspension, logs `levantar`, notifies the user.
- `seen_notice(p_id bigint) → void`: my own only.
- `my_friends()` v2 adds:
  - `notices: [{id, kind, action, reason, until, at}]`, unseen and newest first;
  - `mod: {moderator: bool, pending: int, needs_2fa: bool}`.
    - `pending` is set only when `is_moderator()`.
    - `needs_2fa` is true when listed but not aal2.

- [ ] **Step 1: Write the failing checks.**
  - B reports A's message («eres un ***…») with `acoso` → works; a second time → `ya_denunciado`; with reason `x` → `motivo`; C reports it → `no_existe` (not addressed to C).
  - The snapshot holds the body and ≤ 10 context items.
  - B reports A's name → works.
  - A is a moderator (insert as superuser):
    - with aal1 claims: `mod_queue()` → `no_moderador`, and `my_friends()->'mod'->>'needs_2fa'` = `true`;
    - with `{"aal":"aal2"}` and no factor: `pending` = 2.
  - Non-moderator B: `mod_queue` → `no_moderador`; `my_friends()->'mod'->>'moderator'` = `false`.
  - `mod_resolve(message report, 'borrar', 'acoso')`:
    - the message is deleted;
    - the log has 1 row;
    - A has a `decision` notice; B has a `report_done` notice;
    - resolving the same report again → `no_existe`.
  - `mod_resolve(name report, 'suspender7', 'acoso')` → A's name report is resolved and the target is suspended for about 7 days.
  - `mod_lift(target)` → `suspended_until` is null.
  - `seen_notice` hides it from `my_friends()->'notices'`; seeing someone else's notice → `no_existe`.
  - Bad action → `accion`.
  - 20 reports in a day → `muchas_denuncias` (insert 19 extra rows as superuser to save setup).
  - Deleting B's account removes B's reports and notices.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement `0010_moderacion.sql`.**
- [ ] **Step 4: Watch it pass.**
- [ ] **Step 5: Commit.** Message: «Denuncias, moderación con segundo paso y avisos al afectado».

### Task 3: `js/chat.js` and `js/live.js`

**Files:**
- Create: `js/chat.js`, `js/live.js`, `tests/chat.test.mjs`

**Interfaces — Produces:**
- `chatApi(client)` → `{ send(user, body), remove(id), read(user), page(user, before), acceptRules(), reportMessage(id, reason, note), reportName(user, reason, note), seen(id) }`, mapping onto the Task 1–2 functions.
- `cleanText(s)`: trim and collapse whitespace.
- `chatProblem(s) → null | 'vacio' | 'largo' | 'enlace' | 'correo' | 'telefono'`: the same rules as SQL, over `cleanText`.
- `CHAT_ERRORS`: Spanish text per code — `normas`, `suspendido`, `no_existe`, `motivo`, `nota`, `ya_denunciado`, `muchas_denuncias`, `no_moderador`, `accion`, plus the five problems. `explainChat(err)` falls back to `explainFriend`.
- `REPORT_REASONS = [['acoso','Insultos o acoso'], ['sexual','Contenido sexual'], ['datos','Pide datos personales o quedar'], ['spam','Spam'], ['otro','Otra cosa']]`.
- `noticeText(n) → string`. Examples:
  - `{kind:'decision', action:'suspender7', reason:'acoso', until}` → «Tu cuenta está suspendida hasta el 19 dic por insultos o acoso. Mientras tanto no puedes chatear, pedir amistad ni cambiar tu nombre. Si crees que es un error, escríbenos (normas.html#reclamar).»
  - `report_done` → «Revisamos tu denuncia. Gracias por avisar.»
- `realtimeLive(client, uid) → { start({ onInsert, onUpdate }), stop() }`, using `client.channel('chat-' + uid).on('postgres_changes', {event:'INSERT'|'UPDATE', schema:'public', table:'messages', filter:'to_id=eq.'+uid}, …)`. Echoes of your own sends come back from `send`, not from live.

- [ ] **Step 1: Write the failing tests.**
  - Every case in `tests/chat-cases.json` → `chatProblem`.
  - `cleanText('  a \n  b ')` = `'a b'`.
  - `chatApi` maps names and args: `send` → `('send_message', {p_to, p_body})`; `page('u', 9)` → `('conversation', {p_user:'u', p_before:9})`; `reportMessage` → `('report_message', {p_message, p_reason, p_note})`.
  - `noticeText` for each action, including `suspender` («para siempre»), and `report_done`.
  - `realtimeLive` with a fake client: `start` subscribes two `postgres_changes` with the `to_id` filter; `stop` calls `removeChannel`.
- [ ] **Step 2: Watch it fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch it pass.** Run `npm test`, which includes the DB parity from Task 1.
- [ ] **Step 5: Commit.**

### Task 4: Chat in the friend window

**Files:**
- Create: `js/chat-ui.js`
- Modify:
  - `js/friends-ui.js`: friend-window tabs «Chat» and «Perfil» (default «Chat»); live wiring; the unread logic;
  - `js/account-ui.js`: creates `live`, using `window.__CLICK_LIVE__` when tests inject it, and passes `chatApi`;
  - `index.html`, `css/app.css`, `vercel.json` (CSP `wss://`);
  - `tests/smoke.e2e.mjs`: fake RPCs and an injectable fake live.

**Interfaces:**
- Consumes `chatApi`, `chatProblem`, `explainChat`, `realtimeLive` (Task 3), and the friend-window state in friends-ui (`fp`, `games`, `need`, `openGame`).
- Produces `initChat({ api, chat, catalog, store, sound, openGame, need, games, say }) → { open(friend, el), close(), incoming(row) → boolean (true if shown), changed(row) }`.

Behaviour:
- **Bubbles:** mine on the right, theirs on the left.
- **Game cards:** a `button[data-open]` with cover and title.
- **Deleted messages** show «Mensaje borrado».
- **Day separators** («Hoy», «Ayer», «12 dic»).
- **«Ver mensajes anteriores»** when 50 are shown.
- **Composer** `form#chatForm`:
  - `textarea#chatText` with `maxlength=500` and a counter `#chatCount` («0/500»);
  - Enter sends, Shift+Enter is a new line (which `cleanText` turns into a space);
  - a send button;
  - «Recomendar juego» opens a strip of my fav/own/done games; picking one calls `recommend_game` and appends the card.
- **Before sending:**
  - `chatProblem` → an inline error under the composer, with nothing sent;
  - with `rules_accepted` false, the composer is replaced by a short rules box: three bullet lines, a link to `normas.html` and «Acepto las normas» → `accept_rules`.
- **Message menu** (a `button.msg__more` «Opciones», opening a small menu):
  - on mine: «Borrar» → `delete_message`;
  - on theirs: «Denunciar», which arrives in Task 5 and is a stub here.
- **Live:**
  - `onInsert(row)`: if the chat with `row.from_id` is open, append (dedupe by id) and `mark_read`; otherwise `refresh()` the badge.
  - `onUpdate(row)` with `deleted_at`: re-render that bubble as deleted.
  - While a chat is open, poll the page every 30 s as a fallback, deduping by id.
- **Suspended:** the composer shows «Tu cuenta está suspendida hasta …» instead of the form. This needs `my_profile`'s `suspended_until`, which account-ui passes as `profileState()`.

- [ ] **Step 1: Write the failing e2e tests.**
  - The fake gets `send_message`, `delete_message`, `mark_read`, `accept_rules`, paging in `conversation`, and `my_profile.rules_accepted` / `suspended_until`.
  - The fake live: an init script sets `window.__CLICK_LIVE__ = { start(h){ window.__live = h }, stop(){} }`.
  - Tests:
    - `chat: accept the rules, send a message, see it as mine` → the `send_message` body is `{p_to:'u2', p_body:'hola Leo'}` and the bubble `.msg--mine` contains «hola Leo». Enter sends.
    - `chat: a phone number is stopped before sending` → no RPC, and the error matches `/teléfono/`.
    - `chat: a live message from the open friend appears once and is read` → `window.__live.onInsert(row)` → one `.msg--theirs`; `mark_read` was called; the badge stays hidden.
    - `chat: a live message from someone else lights the badge`.
    - `chat: delete my message` → «Mensaje borrado».
    - `chat: recommend a game from the chat` → `recommend_game` and a card appear.
    - `chat: suspended account sees why it cannot write`.
- [ ] **Step 2: Watch them fail.**
- [ ] **Step 3: Implement.** The friend-window Perfil tab holds what phase 3 built. Recommendations now live in the chat, so the separate «Recomendaciones» section goes. Update the phase-3 e2e tests that read `#frRecs`: they now read the chat.
- [ ] **Step 4: Watch them pass, then run the full e2e suite.**
- [ ] **Step 5: Commit.**

### Task 5: Reports, notices and the moderator link

**Files:**
- Modify: `js/chat-ui.js` («Denunciar» on messages), `js/friends-ui.js` («Denunciar su nombre» in the Perfil tab; notices; moderator link; badge), `index.html` (`dialog#reportDlg`, `#acctNotices` above the tabs, `a#modLink` in the top bar), `css/app.css`, `tests/smoke.e2e.mjs`.

**Interfaces:**
- `#reportDlg`: a `fieldset` of radio buttons from `REPORT_REASONS` (`name="reason"`), `textarea#reportNote` (`maxlength=200`, with a counter), and «Enviar denuncia».
  - On success it closes and says «Denuncia enviada. La revisaremos pronto.»
  - Errors go through `explainChat`.
- `#acctNotices`: one `li` per unseen notice with `noticeText(n)` and «Entendido» → `seen_notice`.
- Badge: `incoming + unread + notices`.
- `#modLink`: shown when `mod.moderator`, with text «N denuncias» (or «Moderación» when 0) and `href="moderacion.html"`.
  - With `needs_2fa`, the link shows «Moderación» and the page explains the 2FA requirement.

- [ ] **Step 1: Write the failing e2e tests.**
  - `report: a message, with a reason and a note` → the `report_message` body is `{p_message, p_reason:'acoso', p_note:'…'}`, plus the status text.
  - `report: a friend's name`.
  - `notices: a decision shows in Tu cuenta and counts in the badge; «Entendido» clears it`.
  - `moderation link: shown with the pending count only for moderators`.
- [ ] **Step 2: Watch them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass, then run the full e2e suite.**
- [ ] **Step 5: Commit.**

### Task 6: Moderation page

**Files:**
- Create: `moderacion.html`, `js/moderacion.js`
- Modify: `tests/smoke.e2e.mjs`, `css/app.css` (if the page shares styles)

**Interfaces:**
- The page:
  - loads `vendor/supabase-…js` and builds the client with the same `storageKey`;
  - `getSession()`, then `my_friends()->'mod'`.
- States, each with its own text:
  - not signed in → «Entra en tu cuenta en la página principal»;
  - not a moderator → «Esta página es solo para moderación»;
  - `needs_2fa` → «Activa la verificación en dos pasos en Tu cuenta → Seguridad y vuelve a entrar con el código de la app»;
  - otherwise the queue.
- The queue (`#modQueue`), one `article[data-report]` per report:
  - reason, date, note;
  - the target's avatar, name, code and suspension;
  - the reported message highlighted inside its context;
  - the history list;
  - «N denuncias más de esta persona».
- Each report has a decision form:
  - `select[name=action]` with Spanish labels;
  - `select[name=reason]` with `REPORT_REASONS` plus `nombre` «Nombre inapropiado»;
  - «Aplicar».
  - On success the article goes and the count updates.
  - `descartar` needs no confirmation; `suspender` asks «¿Seguro?» inline.
- «Levantar suspensión» shows on targets that are suspended now.
- The page uses the site CSS, theme included, and links back to the site.

- [ ] **Step 1: Write the failing e2e tests.**
  - `moderation: a guest is told to sign in`.
  - `moderation: a moderator without aal2 is told to turn on 2FA`.
  - `moderation: the queue shows context; resolving one sends mod_resolve and removes it`.
  - `moderation: lift a suspension`.
  - These need a signed-in session in localStorage: reuse the account flow on `/`, then `goto('/moderacion.html')`.
- [ ] **Step 2: Watch them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass, then run the full e2e suite.**
- [ ] **Step 5: Commit.**

### Task 7: Rules, privacy, publish

**Files:**
- Create: `normas.html`
- Modify: `privacidad.html`, `index.html` (footer / rules link if there is a footer; the chat rules box links it)

`normas.html` covers:
- how we talk;
- what is not allowed: insults and harassment, sexual content, asking for or giving personal data, arranging to meet, spam, impersonation;
- that links, emails and phones are blocked;
- how to report and block;
- what happens if the rules are broken (notice, deleted message, name reset, 7-day or permanent suspension);
- how to complain (`#reclamar`), by writing to the contact on privacidad.html;
- the advice not to give your code to strangers.

`privacidad.html` adds:
- messages (content, 12 months, deleted on delete);
- reports and moderation (what is stored, who sees it — only the moderator — and 12 months);
- notices.

The date becomes 12 de diciembre de 2026.

- [ ] **Step 1: Write the pages.**
- [ ] **Step 2: Take screenshots** of the chat, rules box, report dialog, notices and moderation page at 1280 light, 1280 dark and 375. Fix what looks wrong.
- [ ] **Step 3: Run `npm test` and the full e2e suite.**
- [ ] **Step 4: Apply 0009 and 0010 remotely.**
  - Verify:
    - `messages` is in publication `supabase_realtime`;
    - anon cannot select `messages`;
    - authenticated cannot execute `chat_problem` or `mask_words`;
    - the `mod_*` functions are not executable by anon.
  - Add the owner to `moderators` by matching `md5(lower(email))`; the hash is computed locally.
- [ ] **Step 5: Commit, push, check the deploy READY, fetch `js/chat-ui.js` live, run the live smoke.**
