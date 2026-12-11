# Fase 3: amigos, listas, comparar y recomendar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user adds friends with their friend code, answers requests, and removes or blocks friends. They see a friend's profile and three lists, and compare those lists with their own. From any game's sheet they can recommend the game to a friend; the recommendation shows as a game card in the friend's view.

**Architecture:**
- Migration `0008` adds five tables: `friend_requests`, `friendships`, `blocks`, `friend_code_tries` and `messages`.
  - `messages` already has the phase-4 shape, but this phase only writes `kind = 'game'`.
  - The tables get no grants. Everything goes through ten `security definer` functions that check friendship, blocks, limits and `mfa_ok()`.
- In the browser:
  - `js/friends.js`: the API wrapper and pure helpers (code cleaning, list comparison, error texts);
  - `js/friends-ui.js`, lazy-loaded with profile-ui on sign-in: the «Amigos» tab, the friend window (`#friendDlg`) and the recommend picker (`#recDlg`);
  - `js/account-ui.js`: owns the tabs and the badge;
  - `js/app.js`: adds the «Recomendar» button to the game sheet.

**Tech Stack:** vanilla ES modules, no build; Supabase (Postgres 15, supabase-js 2.120.0 vendored); `node --test`; Playwright e2e with the fake Supabase in `tests/smoke.e2e.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-10-cuentas-perfil-amigos-chat-design.md` (section «Fase 3», plus «Fase 4 · Mensajes» for the `messages` shape)

## Global Constraints

- All UI copy and code comments are in Spanish.
- Users can be 14. You can only reach someone with their friend code, and only once they accept.
  - Nobody sees the lists, coins, email or messages of someone who is not their friend.
  - A block cuts everything, both ways.
- Friend codes:
  - At most 10 code tries per hour per user. Every try counts, including failures, which is why `send_friend_request` returns errors instead of raising them.
  - At most 20 pending sent requests, and at most 200 friends.
- Recommendations are game cards with no free text. At most 20 per minute and 500 per day per sender. They are kept 12 months.
- Removing a friend hides the conversation. It comes back if you become friends again within those 12 months.
- Free tiers only. Never print secret values. The user's email is never sent anywhere.

## Review Focus

- **Someone guessing codes.** The 11th try within an hour is refused, even when the first 10 failed. A raised exception would roll back the try record, so the function returns `{error}`. Pinned in the Task 1 checks.
- **A blocked user re-adding by code.** They get `codigo`, exactly as for an unknown code, so the block is not revealed. `friend_profile`, `conversation` and `recommend_game` refuse them. Pinned in the Task 1 checks.
- **Two people sending each other a request.** The second request makes them friends at once, with a single `friendships` row and no requests left. Pinned in the Task 1 checks.
- **A friend with hundreds of games.** The catalog is fetched in chunks of at most 100 ids, so no request URL is huge. Pinned in the Task 4 e2e (a fake friend with 150 favourites).
- **Signing out with the friend window or the picker open.** Both close, and the next account never sees the last friend's data. Pinned in the Task 4 e2e.

---

### Task 1: Migration 0008 — friends, blocks and game recommendations

**Files:**
- Create: `supabase/migrations/0008_amigos.sql`
- Modify: `tests/db/checks.sql`. Add a «Amigos» section after «Monedas de invitado» and before «Búsqueda». It adds user `…0c` to `auth.users`.

**Interfaces — Produces.** Every function is `security definer set search_path = ''`, `revoke all … from public, anon`, `grant execute … to authenticated`, and starts with the phase-2 guard (`sin_sesion`, then `aal2` via `mfa_ok()`).

Tables (all `references auth.users on delete cascade`):

| Table | Columns and constraints |
|---|---|
| `friend_requests` | `id bigint identity pk, from_id, to_id, created_at default now(), unique (from_id, to_id), check (from_id <> to_id)` |
| `friendships` | `a, b, created_at, primary key (a, b), check (a < b)` |
| `blocks` | `blocker, blocked, created_at, primary key (blocker, blocked)` |
| `friend_code_tries` | `user_id, at timestamptz default now()`, index `(user_id, at)` |
| `messages` | see below |

`messages` columns:
- `id bigint identity pk`, `from_id`, `to_id`;
- `kind text check (kind in ('text','game'))`, `body text check (char_length(body) <= 500)`;
- `game_id bigint references public.games on delete cascade`;
- `created_at default now()`, `read_at`, `deleted_at`;
- check `(kind = 'game' and game_id is not null) or (kind = 'text' and body is not null)`;
- indexes `(to_id, from_id, id)`, `(from_id, created_at)` and `(created_at)`.

Internal helpers, revoked from everyone:
- `public.are_friends(x uuid, y uuid) → boolean`;
- `public.blocked_between(x uuid, y uuid) → boolean` (either direction);
- `public.friend_count(u uuid) → int`.

Functions:
- `my_friends() → jsonb`:
  ```
  { friends:  [{ id, name, avatar, code, unread }] (ordered by name; unread = their unread, undeleted messages to me)
    incoming: [{ id (request id), user, name, avatar, code }] (newest first)
    outgoing: [{ id, code }] (no name or avatar until they accept)
    blocked:  [{ id, name, avatar }] }
  ```
- `send_friend_request(p_code text) → jsonb`. It returns `{status:'sent'}`, `{status:'friends', friend:<uuid>}` or `{error:<code>}`, and it never raises after the guard. It works in this order:
  1. Insert the try.
  2. If more than 10 tries in the last hour → `intentos`.
  3. If my `display_name` is null → `sin_nombre`.
  4. Normalise the code: drop non-alphanumerics, uppercase, accept `CK########` or `########` and turn it into `CK-########`. If no profile has it → `codigo`.
  5. If it is my own → `eres_tu`.
  6. If they blocked me → `codigo`; if I blocked them → `bloqueado`.
  7. Already friends → `ya_amigos`.
  8. If they already asked me: check `muchos_amigos` for both, insert the friendship, delete the requests both ways → `friends`.
  9. Already sent → `ya_enviada`; 20 pending sent → `muchas_pendientes`; I have 200 friends → `muchos_amigos`.
  10. Otherwise insert → `sent`.
- `answer_friend_request(p_id bigint, p_accept boolean) → void`. The request must be addressed to me (`no_existe`). Accepting needs my name (`sin_nombre`) and fewer than 200 friends on both sides (`muchos_amigos`). It inserts the friendship (`on conflict do nothing`) and deletes the requests both ways. Rejecting just deletes.
- `cancel_friend_request(p_id bigint) → void`. Only for requests I sent (`no_existe`).
- `remove_friend(p_user uuid) → void`. It does nothing if you were not friends.
- `block_user(p_user uuid) → void` (`eres_tu`, `no_existe` when there is no such profile). It inserts the block (`on conflict do nothing`) and deletes the friendship and the requests both ways.
- `unblock_user(p_user uuid) → void`.
- `friend_profile(p_user uuid) → jsonb` returns `{id, name, avatar, banner, showcase, code, lists: {fav:[ids], own:[ids], done:[ids]}}`.
  - Each list holds at most 500 ids, ordered by `updated_at desc`.
  - It raises `no_amigo` unless you are friends and there is no block.
- `recommend_game(p_user uuid, p_game bigint) → void`.
  - Errors: `no_amigo`; `juego` when the id is not in `public.games` or has a `parent_id`; `muchos_mensajes` at ≥ 20 from me in the last minute or ≥ 500 since `current_date`.
  - It inserts `kind='game'`, then deletes every message older than 12 months.
- `conversation(p_user uuid) → jsonb` returns `[{id, mine, kind, game_id, body, at}]`: the newest 100 undeleted messages between us, newest first. It marks theirs as read, so it is `volatile`. It raises `no_amigo`.

- [ ] **Step 1: Write the failing checks.** Add the «Amigos» section to `tests/db/checks.sql`. Put user A on aal2-free claims; give A and B names with `update_profile`; C has no name. Use `ok(cond, what)` and `fails(q, code, what)`, and read errors out of `send_friend_request(...)->>'error'`. One line per rule:
  - A direct `insert into friendships` / `messages` / `friend_requests` / `blocks` → `42501`.
  - C sends A's code → `sin_nombre`.
  - A sends `'ck 1234 5678'`-style B's code with spaces and lowercase → `sent`. A sends again → `ya_enviada`. A sends its own code → `eres_tu`.
  - B → `my_friends()->'incoming'` has one entry, with A's name. A's `outgoing` has B's code and no name key.
  - B sends A's code back → `friends`, with exactly one `friendships` row and 0 requests.
  - A `friend_profile(B)` holds B's name and `lists.fav` as a jsonb array. C `friend_profile(A)` → `no_amigo`.
  - A `recommend_game(B, 119388)` works. `recommend_game(B, 300000)` (an edition) → `juego`. C `recommend_game(A, 119388)` → `no_amigo`.
  - B `my_friends()` shows A with `unread = 1`. After B `conversation(A)`, the length is 1, `mine` is false and `unread = 0`.
  - 20 recommendations in a row → the 21st is `muchos_mensajes`.
  - A `remove_friend(B)` → B's `conversation(A)` is `no_amigo`. Become friends again → the old message is back.
  - B `block_user(A)` → the friendship is gone. A sending B's code → `codigo`. B sending A's code → `bloqueado`. B `my_friends()->'blocked'` has A. After `unblock_user`, A's send gives `sent`.
  - C (named first) sends 10 bad codes → all `codigo`; the 11th, even a good code, → `intentos`.
  - With a verified factor and aal1: `my_friends()` → `aal2`, and `send_friend_request` → `aal2`. It raises, as the guard runs before the try is recorded.
  - Deleting C's account removes C's tries and requests.
- [ ] **Step 2: Run it and watch it fail.** Run `service postgresql start; node --test tests/db.test.mjs`. Expected: FAIL with `function my_friends() does not exist` (or the first missing relation).
- [ ] **Step 3: Write `0008_amigos.sql`** as specified above. Use `select … for update` on my profile row in `send_friend_request` and `answer_friend_request`, so that limit checks and inserts don't race.
- [ ] **Step 4: Run it and watch it pass.** Run `node --test tests/db.test.mjs`. Expected: PASS («todo bien»).
- [ ] **Step 5: Commit.** Run `git add supabase/migrations/0008_amigos.sql tests/db/checks.sql && git commit -m "Amigos, bloqueos y recomendaciones en la base de datos"`.

### Task 2: `js/friends.js` — API wrapper and pure helpers

**Files:**
- Create: `js/friends.js`, `tests/friends.test.mjs`

**Interfaces — Produces:**
- `friendsApi(client)` → `{ list(), add(code), answer(id, accept), cancel(id), remove(user), block(user), unblock(user), profile(user), recommend(user, game), conversation(user) }`.
  - These map onto the Task 1 functions with the args `p_code`, `p_id`, `p_accept`, `p_user`, `p_game` (as a `Number`).
  - `add` throws `Error(data.error)` when the reply has `error`.
- `cleanCode(s) → 'CK-12345678' | null`. It accepts `ck-1234 5678`, `CK12345678` and `12345678`, and rejects any other digit count or letters.
- `compareLists(mine, theirs) → { both, onlyThem, onlyMe }`. Ids are strings, deduplicated. `both` and `onlyThem` keep `theirs` order; `onlyMe` keeps `mine` order.
- `FRIEND_ERRORS`, the Spanish text for each code:
  - `codigo`, `eres_tu`, `intentos`, `ya_amigos`, `ya_enviada`, `muchas_pendientes`, `muchos_amigos`;
  - `sin_nombre`, `bloqueado`, `no_amigo`, `no_existe`, `juego`, `muchos_mensajes`.
- `explainFriend(err)`: `FRIEND_ERRORS[err.message]`, else `explainProfile(err)`.
- `nameOf(p) → p.name || 'Jugador'`.

- [ ] **Step 1: Write the failing tests** in `tests/friends.test.mjs`:
  - `cleanCode`: each accepted form → `'CK-12345678'`; `'CK-1234567'`, `'AB-12345678'` and `''` → `null`.
  - `compareLists(['1','2','3'], ['3','4','1','4'])` → `{both:['3','1'], onlyThem:['4'], onlyMe:['2']}`.
  - `friendsApi` with a fake client records `rpc` calls: `add('CK-1')` → `('send_friend_request', {p_code:'CK-1'})`; `recommend('u', '5000')` → `p_game: 5000`.
  - `add` rejects with message `'codigo'` when the reply is `{error:'codigo'}`. An `rpc` error is rethrown.
  - `explainFriend({message:'intentos'})` matches `/una hora/`, and `explainFriend({message:'aal2'})` equals `PROFILE_ERRORS.aal2`.
- [ ] **Step 2: Watch it fail.** Run `node --test tests/friends.test.mjs`. Expected: FAIL (cannot find module).
- [ ] **Step 3: Implement `js/friends.js`.**
- [ ] **Step 4: Watch it pass.** Run `npm test`. Expected: all pass.
- [ ] **Step 5: Commit.** Run `git commit -m "Módulo de amigos: códigos, comparar listas y textos de error"`.

### Task 3: «Amigos» tab, badge and requests

**Files:**
- Create: `js/friends-ui.js`
- Modify:
  - `js/account-ui.js`: `TABS = ['Perfil','Amigos','Avatar','Tienda','Seguridad']`; a badge; lazy init and reset of friends-ui;
  - `index.html`: the `#tabAmigos` / `#panAmigos` markup and the badge spans;
  - `css/app.css`;
  - `tests/smoke.e2e.mjs`: fake RPCs and tests.

**Interfaces:**
- Consumes `friendsApi`, `cleanCode`, `explainFriend`, `nameOf` (Task 2), `avatarSvg` (`js/avatar.js`), and `tabs` from account-ui.
- Produces `initFriends({ api, catalog, store, sound, tabs, openGame, onBadge, openDlg, closeDlg, every = 120000 }) → { load(), refresh(), reset(), recommend(game) }`. `recommend` is a stub until Task 5.
  - `refresh()` calls `my_friends`, re-renders, and calls `onBadge(incoming.length + Σ unread)`.
  - It refreshes on load, every `every` ms while `document.visibilityState === 'visible'`, on `#userBtn` click, and when the Amigos tab is shown. `reset()` stops the timer.

Markup inside `#panAmigos`:
- `form#frAdd` with `input#frCode` (`autocomplete="off"`, `spellcheck=false`, `placeholder="CK-12345678"`) and the submit «Enviar solicitud»;
- a note: «Comparte tu código solo con gente que conozcas.»;
- `section` «Solicitudes» holding `ul#frIn`, hidden when empty. Each `li` has avatar, name, code and the buttons `[data-accept]` «Aceptar», `[data-reject]` «Rechazar» and `[data-block]` «Bloquear»;
- `section` «Tus amigos» holding `ul#frList`. Each `li` is a `button[data-friend=<id>]` with avatar, name and a `.fr__new` badge «N nuevas» when `unread > 0`;
- the empty state: «Todavía no tienes amigos. Pásale tu código a alguien que conozcas y pídele el suyo.»;
- `section` «Enviadas» holding `ul#frOut`: «Esperando a CK-…» plus `[data-cancel]` «Cancelar»;
- `details#frBlockedBox` «Bloqueados» holding `ul#frBlocked` with `[data-unblock]` «Desbloquear»;
- the closing `p.acct__msg[role=status]`.

Badges:
- `#userBtn` gets a child `span.avatar__badge#userBadge` (hidden when 0).
- `setFace` replaces only the `svg`, never the badge.
- The aria-label becomes `Tu cuenta: <email>, N avisos` when N > 0.
- `#tabAmigos` gets `span.ptab__badge`.
- At 375 px the five tabs must fit. If they don't, `.ptabs` scrolls sideways (`overflow-x:auto`, no visible scrollbar).

- [ ] **Step 1: Write the failing e2e tests.** Extend `fakeSupabase`:
  - `account.friends = { friends:[], incoming:[], outgoing:[], blocked:[] }`;
  - `account.friendProfiles = {}` and `account.messages = []`;
  - handlers for all ten RPCs. The fake `send_friend_request` returns `{error:'codigo'}` for `CK-00000000` and `{status:'sent'}` otherwise, pushing `{id, code}` onto `outgoing`.

  Tests:
  - `friends: send a request by code and cancel it`. Type `'ck 8765 4321'` → the RPC body is `p_code:'CK-87654321'`, and «Esperando a CK-87654321» shows. Cancel → the list is empty.
  - `friends: an unknown code explains what went wrong` → the status matches `/No hay nadie con ese código/`.
  - `friends: accept an incoming request; the badge counts it`. One incoming request → `#userBadge` shows `1` and the user button's aria-label ends in `1 aviso`. Accept → `answer_friend_request` gets `{p_id, p_accept:true}`, the friend is in `#frList` and the badge is hidden.
  - `friends: unblock from the blocked list`.
- [ ] **Step 2: Watch them fail.** Run `node --test --test-name-pattern='^friends:' tests/smoke.e2e.mjs`. Expected: FAIL (`#tabAmigos` missing).
- [ ] **Step 3: Implement** the markup, CSS, `friends-ui.js` (the list part) and the account-ui wiring. `signedIn` imports `friends-ui.js` next to profile-ui and runs `load()`. `signedOut` calls `reset()` and `onBadge(0)`.
- [ ] **Step 4: Watch them pass.** Run the same pattern, then the whole e2e suite (`npm run -s test:e2e`). Expected: all pass. The tab keyboard test now walks 5 tabs; update it.
- [ ] **Step 5: Commit.** Run `git commit -m "Pestaña Amigos: añadir por código, solicitudes, bloqueados y avisos"`.

### Task 4: Friend window — profile, lists, compare, recommendations, remove, block

**Files:**
- Modify: `index.html` (`dialog#friendDlg.compare.friend` with `h2#friendTitle`, a close button and `#friendBody`), `js/friends-ui.js`, `css/app.css`, `tests/smoke.e2e.mjs`.

**Interfaces:**
- Consumes `api.profile`, `api.conversation`, `compareLists`, `caseHTML` / `coverHTML` / `esc` (`js/cover.js`), `bannerSvg`, `catalog.many`, `store.list`, and `openGame(id)` (passed `app.js → initAccount → initFriends`; it calls `openDetail(id)`).
- Fetching games: `catalog.many` is called in chunks of ≤ 100 ids (helper `manyChunked(ids)`).

What the window shows (`#friendBody`):
- the card: banner, avatar, name and code;
- «Sus 3 juegos»: the showcase as cases;
- «Sus juegos»: list chips `[data-list=fav|own|done]` (Favoritos / Los tiene / Terminados) and mode chips `[data-mode=ver|comparar]`.
  - In «ver» mode, `#frShelf` is a grid of `button[data-open=id]` cases.
  - In «comparar» mode there are three groups with counts: «Los dos», «Solo <nombre>», «Solo tú». The last one uses `store.list(list)`.
  - Empty groups say «Ninguno».
- «Recomendaciones»: `ul#frRecs` from `conversation`. Each card is `button[data-open]` with the cover, the title and «Te lo recomienda» / «Se lo recomendaste». The empty state reads «Todavía no os habéis recomendado nada. Abre un juego y pulsa «Recomendar».»
- `details` «Quitar de amigos» with `[data-remove]`, and `details` «Bloquear» with `[data-block-friend]`, each with one sentence on what happens.
  - On success the window closes, a status shows in `#panAmigos`, and the lists refresh.
- Opening and closing go through the `openDlg` / `closeDlg` given to initAccount. Closing calls `refresh()`, because reading the conversation clears unread.
- `reset()` closes `#friendDlg` and `#recDlg` and clears `#friendBody`.

- [ ] **Step 1: Write the failing e2e tests.** The fake friend `u2` «Leo» has `fav: 5000..5149` (150 ids) and `own: ['5001']`. The signed-in user's local `fav` is `['5001','5002']`.
  - `friends: open a friend, see their shelf and compare lists`:
    - `#friendTitle` is `Leo`;
    - the shelf fills;
    - no `catalog?…id=in.(` request carries more than 100 ids;
    - in comparar mode, «Los dos» has 2 and «Solo tú» has 0. On the own list, «Los dos» has 0, «Solo Leo» has 1 and «Solo tú» has 1 (the local own list is `['5003']`).
  - `friends: a recommendation card opens the game sheet` (one message from u2 with `game_id 5000`) → clicking it opens `#sheet` with title `Juego de prueba 0`. Closing the sheet leaves `#friendDlg` open.
  - `friends: remove and block from the friend window` → the RPC bodies are `{p_user:'u2'}`, the window closes, and the friend is gone from `#frList`.
  - `friends: signing out forgets the friend`. Open Leo, close the window with Escape (its body stays filled), then sign out from `Seguridad` → `#friendDlg` is not open and `#friendBody` is empty. (A sign-out from another tab while the window is open goes through the same `reset()`, which also closes both dialogs.)
- [ ] **Step 2: Watch them fail.** Run `node --test --test-name-pattern='^friends:' tests/smoke.e2e.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass, then run the full e2e suite.** Expected: all pass.
- [ ] **Step 5: Commit.** Run `git commit -m "Ventana del amigo: sus listas, comparar, recomendaciones, quitar y bloquear"`.

### Task 5: «Recomendar» from the game sheet

**Files:**
- Modify:
  - `js/app.js`: `const acct = initAccount(...)`; `detailHTML` adds the `data-rec` button when `acct?.signedIn()`; a click handler; `openGame` passed to initAccount;
  - `js/account-ui.js`: return `{ signedIn: () => !!sync, recommend: game => friendsUi?.recommend(game) }`, and pass `openGame` through;
  - `js/friends-ui.js`: the real `recommend(game)`;
  - `index.html`: `dialog#recDlg.compare.acct` with `h2#recTitle`, `ul#recList` and `p[role=status]`;
  - `css/app.css`, `tests/smoke.e2e.mjs`.

**Interfaces:**
- Consumes `api.recommend` and `api.list` (Task 2), and `refresh` data (the last `my_friends`).
- Behaviour:
  - The sheet button `button.act[data-rec]` has a paper-plane icon and the label «Recomendar».
  - Clicking it opens `#recDlg`, titled «Recomendar <título>», with one `button[data-to=<id>]` per friend (avatar and name).
  - Picking a friend sends `recommend_game`, marks that row «Enviado», and says «Se lo has recomendado a <nombre>.».
  - Errors go through `explainFriend`.
  - With no friends it says «Todavía no tienes amigos…» and shows a button «Añadir amigos». That button closes `#recDlg` and the sheet, then opens «Tu cuenta» on the Amigos tab.

- [ ] **Step 1: Write the failing e2e tests.**
  - `recommend: the sheet button sends the game to a friend`. Sign in with friend `u2` Leo, open game 5000, click `[data-rec]`, then Leo → the `recommend_game` body is `{p_user:'u2', p_game:5000}` and the status matches `/Leo/`.
  - `recommend: hidden when signed out` → a guest's sheet has no `[data-rec]`.
  - `recommend: with no friends, offers to add some` → the button leads to `#tabAmigos[aria-selected=true]`.
- [ ] **Step 2: Watch them fail.** Run `node --test --test-name-pattern='^recommend:' tests/smoke.e2e.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Watch them pass, then run `npm test` and the full e2e suite.** Expected: all pass.
- [ ] **Step 5: Commit.** Run `git commit -m "Recomendar un juego a un amigo desde su ficha"`.

### Task 6: Privacy page, screenshots and publish

**Files:**
- Modify: `privacidad.html`:
  - a line on friends: who sees what (name, avatar, banner, showcase and lists, only for accepted friends; never your email or coins);
  - requests and blocks;
  - recommendations, kept 12 months and deleted with the account;
  - the 10-tries-per-hour limit;
  - the date stays 11 de diciembre de 2026.

- [ ] **Step 1: Update privacy**, then take screenshots of the Amigos tab, the friend window (in compare mode) and the picker, at 1280 light, 1280 dark and 375. Fix what looks wrong; check that the five tabs fit at 375.
- [ ] **Step 2: Run the whole suite.** Run `service postgresql start; npm test` and `npm run -s test:e2e`. Expected: all pass.
- [ ] **Step 3: Apply `0008` to the remote project** through the Management API. Then verify remotely:
  - the 5 tables exist with RLS on;
  - `authenticated` has no table privileges on them;
  - `anon` cannot execute `my_friends`;
  - the helpers are not executable by `authenticated`.
- [ ] **Step 4: Commit and push.** Run `git commit`, then `git -c push.negotiate=true push -q origin click-web:main`.
- [ ] **Step 5: Check the deployment.** Wait for the Vercel deployment to be READY. Fetch `js/friends-ui.js` from the live URL. Run the live smoke against the real Supabase: the page loads with no console errors besides the blocked Turnstile, and a guest tap still counts.
