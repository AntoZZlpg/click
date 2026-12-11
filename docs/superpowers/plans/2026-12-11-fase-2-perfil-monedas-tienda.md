# Fase 2: perfil, monedas en el servidor y tienda — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each account has a profile it can customise (name, original avatar, banner, showcase of 3 games, friend code). Coins are counted by the server, and they buy avatar pieces and banners in a shop.

**Architecture:**
- One new migration `0007` adds the profile columns, `shop_items` / `user_items` / `banned_words`, and five `security definer` functions. These functions are the only way to change a profile or coins, and the client loses its direct UPDATE grant on `profiles`.
- In the browser:
  - `js/avatar.js` holds the piece catalog and draws the avatar as SVG;
  - `js/names.js` checks names;
  - `js/wallet.js` owns the coin count, for guests and for accounts;
  - `js/profile.js` talks to Supabase;
  - `js/profile-ui.js` fills the «Tu cuenta» tabs.

**Tech Stack:** vanilla ES modules, no build; Supabase (Postgres 15, supabase-js 2.120.0 vendored); `node --test`; Playwright e2e with the fake Supabase.

**Spec:** `docs/superpowers/specs/2026-12-10-cuentas-perfil-amigos-chat-design.md` (section «Fase 2»)

## Global Constraints

- All UI copy in Spanish; code comments in Spanish (as the rest of the repo).
- Fan site: no Nintendo logos, characters or Mii look-alikes. Every drawing is original.
- No photo uploads (users are 14+).
- `display_name`: 3–20 chars: letters (with accents and ñ), digits, space, `_`, `-`. The server filters insults in Spanish and English after normalising: lowercase, no accents, 1→i 0→o 4→a 3→e 5→s @→a, no repeated letters. Names are not unique.
- `friend_code`: `CK-` + 8 random digits, unique, made by the server, never changes.
- `coins`: only server functions change it.
  - `earn_coins` caps at 1 coin per second since the last batch and 300 per day; the excess is ignored silently.
  - `claim_guest_coins(n)` moves at most 100, once per account.
  - Existing balances are capped at 500.
- Shop prices: 20–300. About 6 free options per slot; skin is always free; 4 free banners.
- Free tiers only. Never print secret values. The user's email is never sent anywhere.

## Review Focus

- **Two-step accounts.** A user with 2FA on and an aal1 session calls a definer function → refused. Definer functions bypass RLS, so each one must call `mfa_ok()`. Pinned in Task 1 checks.
- **Concurrent buys.** Two buys at once with coins for only one → exactly one succeeds. `select … for update` on the profile row. Pinned in Task 1 (sequential double-buy; the row lock is reviewed).
- **Taps that arrive faster than 1/s, or during a network error.** The shown count must never jump down, except when the daily cap is hit. Pending taps are kept and retried. Pinned in Task 4 tests.
- **Signing out and back in, or into another account, on the same device.** Guest coins are not claimed twice and the account's coins don't leak into the guest count. Pinned in Task 4 tests.
- **A saved avatar that holds a piece the client no longer knows** (an old id or a hand-edited row) → drawn with that slot's default, no crash. Pinned in Task 2 tests.

---

### Task 1: Migration 0007 — profile, shop, coins on the server

**Files:**
- Create: `supabase/migrations/0007_perfil_monedas_tienda.sql`
- Modify: `tests/db/checks.sql`. Its MFA checks at lines ~54–89 use `update profiles set coins`, which is no longer allowed; rewrite them to use the new functions and reads.

**Interfaces — Produces** (all `security definer set search_path = ''`, `revoke all from public, anon`, `grant execute to authenticated`). Each function starts with this guard:

```sql
if auth.uid() is null then raise exception 'sin_sesion'; end if;
if not public.mfa_ok() then raise exception 'aal2'; end if;
```

- `profiles` new columns:
  - `display_name text` (null until set);
  - `avatar jsonb not null default '{}'`;
  - `banner text not null default 'b-cielo' references shop_items`;
  - `showcase int[] not null default '{}'` with check `cardinality(showcase) <= 3`;
  - `friend_code text not null unique default public.new_friend_code()`;
  - `coins_day date`, `coins_today int not null default 0`;
  - `earn_from timestamptz`, the token-bucket origin;
  - `guest_claimed boolean not null default false`.
- `shop_items(id text pk, kind text check in ('avatar','banner'), slot text, name text not null, price int not null check (price = 0 or price between 20 and 300), sort int not null)`.
  - `slot` is one of `face skin eyes mouth hair hairColor extra bg`, or null when `kind='banner'`.
  - Grant select to anon and authenticated; RLS policy «todos leen» `using (true)`.
- `user_items(user_id uuid references auth.users on delete cascade, item_id text references shop_items, bought_at timestamptz default now(), primary key (user_id, item_id))`.
  - RLS: select own. Plus the restrictive «segundo paso» policy, the same as in 0006.
  - Only select is granted.
- `banned_words(word text primary key)`: RLS on, no policies, no grants. Seeded with ~60 Spanish and English insults, written already normalised.
- `public.norm_name(text) returns text` (immutable): the normalisation described above, also stripping spaces, `_` and `-`.
- `public.name_ok(text) returns boolean` (stable, definer): true when no normalised banned word is a substring of `norm_name(p)`.
- `public.owns(uid uuid, item text) returns boolean`: price 0, or a row in `user_items`.
- `update_profile(p_name text, p_avatar jsonb, p_banner text, p_showcase int[]) returns jsonb`. Returns the row as `my_profile()` does. It raises these errors (the message is the code):
  - `nombre` (format);
  - `palabra` (filter);
  - `pieza` (unknown slot, item of the wrong slot, or not owned);
  - `banner`;
  - `vitrina` (more than 3, repeated, or not in `public.games`).
  - The name is trimmed and inner spaces collapsed before the check. Format regex: `^[A-Za-zÀ-ÖØ-öø-ÿ0-9 _-]{3,20}$`.
- `my_profile() returns jsonb`: `{display_name, avatar, banner, showcase, friend_code, coins, coins_today, items: [owned paid item ids]}`.
- `buy_item(p_item text) returns jsonb`:
  - returns `{coins, items}`;
  - locks the profile row with `for update`;
  - errors: `no_existe`, `gratis` (price 0), `ya_es_tuyo`, `sin_monedas`.
- `earn_coins(p_taps int) returns jsonb` → `{coins, granted, left}`. It is a token bucket: 1 per second, holding at most 60.

  ```sql
  -- inside, after `select … into r from profiles where id = auth.uid() for update`:
  if r.coins_day is distinct from current_date then r.coins_today := 0; end if;
  bank    := least(60, floor(extract(epoch from now() - coalesce(r.earn_from, now() - interval '60 seconds'))))::int;
  granted := greatest(0, least(coalesce(p_taps, 0), bank, 300 - r.coins_today));
  update profiles set coins = coins + granted, coins_today = r.coins_today + granted, coins_day = current_date,
         earn_from = now() - make_interval(secs => bank - granted) where id = auth.uid();
  -- left = 300 - coins_today after the update
  ```

- `claim_guest_coins(p_n int) returns jsonb` → `{coins, claimed}`. When `guest_claimed` is set, claimed = 0. Otherwise it adds `least(greatest(p_n,0),100)` and sets the flag.
- Data changes for existing rows:
  - `update profiles set coins = least(coins, 500), guest_claimed = true`. Existing accounts already merged their device coins in phase 1.
  - `revoke update on public.profiles from authenticated`. This also covers the column grant from 0001.
- Seed `shop_items` with exactly the ids, prices and slots that Task 2's `PIECES` lists. Task 2's test compares the two.

- [ ] **Step 1: Write the failing checks** in `tests/db/checks.sql`, before the final `select 'todo bien'`. Use the users A and B already created, and add `insert into shop_items` only via the migration seed.
  - `pg_temp.ok((select friend_code ~ '^CK-[0-9]{8}$' from profiles where id = A), 'código de amigo con formato')` and `(select count(distinct friend_code) = count(*) from profiles)`.
  - As `authenticated`, with A's sub, both of these must raise `insufficient_privilege`, wrapped as in the existing `do $$ … exception` blocks:
    - `update profiles set coins = 999 where id = auth.uid()`;
    - `update profiles set friend_code = 'CK-00000000'`.
  - `update_profile('  Ana   la  Rápida ', '{"hair":"h-pincho"}', 'b-cielo', '{119388}')` → `display_name = 'Ana la Rápida'`.
  - Each of these raises with the given message. Assert it with a `do` block catching `others` and comparing `sqlerrm`:
    - `update_profile('ab', …)` → `nombre`;
    - `update_profile('P.u.t.a', …)` → `nombre` (format);
    - `update_profile('Put4 000', …)` → `palabra`;
    - avatar `{"hair":"h-corona-de-oro"}` (an id that does not exist) → `pieza`;
    - avatar with a paid piece not owned → `pieza`;
    - `{"nope":"x"}` → `pieza`;
    - showcase `{1,2,3,4}` → `vitrina`;
    - showcase `{999999}` → `vitrina`.
  - Coins:
    - With `earn_from` set by the test to `now() - interval '10 seconds'` (as service role), `earn_coins(50)` grants 10.
    - An immediate second `earn_coins(50)` grants 0.
    - `coins_today = 299` with a full bucket → `earn_coins(5)` grants 1, and `left = 0`.
    - `coins_day = current_date - 1` resets `coins_today`.
  - `claim_guest_coins(250)` on B → claimed 100; a second call → claimed 0.
  - Buying:
    - `buy_item` of a paid item with too few coins → `sin_monedas`, and coins unchanged;
    - with enough coins → coins go down by the price and the item appears in `my_profile()->'items'`;
    - buying it again → `ya_es_tuyo`;
    - after that, `update_profile` with that piece works.
  - The aal rule for definer functions. With A having a verified factor and claims `{"aal":"aal1"}`:
    - `earn_coins(1)`, `buy_item(…)` and `update_profile(…)` raise `aal2`;
    - `select count(*) from profiles` returns 0.
  - Rewrite the old checks at lines ~54–89 to read and assert through `my_profile()` and `claim_guest_coins` instead of `update profiles set coins`. Keep the same intent: A sees their own data; aal1 with a factor sees nothing; aal2 works; B can't touch A.
  - The one-off cap of existing balances (`least(coins, 500)`) runs in the migration before any test user exists, so it is checked remotely in Task 6 Step 2, not here.

- [ ] **Step 2: Run to verify it fails**

  ```bash
  service postgresql start
  node --test tests/db.test.mjs
  ```

  Expected: FAIL. The first error mentions `friend_code` does not exist.

- [ ] **Step 3: Write `supabase/migrations/0007_perfil_monedas_tienda.sql`** per the Interfaces above. The seed rows follow Task 2's catalog. Write Task 2's `PIECES` list first, in your head or a scratch file, and paste matching rows here.

- [ ] **Step 4: Run to verify it passes**

  ```bash
  node --test tests/db.test.mjs
  ```

  Expected: PASS and «todo bien».

- [ ] **Step 5: Commit** «Perfil, tienda y monedas contadas por el servidor (base de datos)».

### Task 2: `js/avatar.js` — original avatar and banners in SVG

**Files:**
- Create: `js/avatar.js`, `tests/avatar.test.mjs`

**Interfaces — Produces:**
- `SLOTS = ['bg','face','skin','hair','hairColor','eyes','mouth','extra']`. This is the drawing order, except `hair` is drawn after `face` and `skin`.
- `PIECES`: an array of `{ id, kind: 'avatar'|'banner', slot|null, name, price }`. The ids are kebab-case with a prefix per slot: `f-` face, `s-` skin, `e-` eyes, `m-` mouth, `h-` hair, `c-` hairColor, `x-` extra, `g-` bg, `b-` banner. Each slot has ≥5 free pieces; skin has 10, all free; there are 4 free banners and ≥6 paid ones; prices are 20–300.
- `DEFAULT_AVATAR`: an object with one free id per slot. `x-nada` is the free "no extra" piece.
- `normalizeAvatar(obj) → object`: keeps only known slots whose value is an id of that slot; missing or unknown → default.
- `avatarSvg(obj, { size = 64, title = '' } = {}) → string`: a complete `<svg viewBox="0 0 100 100">`. Its look is a round sticker character: a thick dark outline and flat colours, not a Mii (no Mii-style face templates).
- `bannerSvg(id) → string`: a wide `<svg viewBox="0 0 300 100" preserveAspectRatio="xMidYMid slice">`. An unknown id → the `b-cielo` drawing.
- `piece(id) → entry | undefined`, `isFree(id) → boolean`.

- [ ] **Step 1: Write failing tests** in `tests/avatar.test.mjs`:
  - `normalizeAvatar({ hair: 'h-nope', eyes: 'm-sonrisa', zzz: 1 })` deep-equals `DEFAULT_AVATAR` (the wrong-slot id is dropped too).
  - `avatarSvg({ hair: 'h-nope' })` equals `avatarSvg(DEFAULT_AVATAR)` and starts with `<svg`.
  - Every slot has ≥5 `price === 0` pieces; every `s-` piece is free; banners have exactly 4 free; every paid price is between 20 and 300; ids are unique.
  - Every piece renders. For each piece, `avatarSvg({ ...DEFAULT_AVATAR, [slot]: id })` differs from the default unless id is the default; for banners, `bannerSvg(id)` contains `<svg` and differs per id.
  - The seed matches the database. Read `supabase/migrations/0007_perfil_monedas_tienda.sql` and match `/\('([a-z]-[a-z0-9-]+)',\s*'(avatar|banner)',\s*(?:'(\w+)'|null),\s*'([^']+)',\s*(\d+)/g`. The set of `[id, kind, slot, price]` must deep-equal the one from `PIECES`.
  - Run `avatarSvg` with `title: '<b>'` and assert it is escaped.

- [ ] **Step 2: Run** `node --test tests/avatar.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `js/avatar.js`.** The pieces are small SVG fragments keyed by id; colours for skin, hairColor and bg come from the piece entry (`color`). Then make Task 1's seed match it.
- [ ] **Step 4: Run** `node --test tests/avatar.test.mjs tests/db.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** «Avatar y fondos de perfil dibujados en SVG».

### Task 3: `js/names.js` — name rules on the client

**Files:**
- Create: `js/names.js`, `tests/names.test.mjs`

**Interfaces — Produces:**
- `cleanName(s) → string`: trim and collapse inner spaces.
- `normName(s) → string`: the same algorithm as SQL `norm_name`.
- `nameProblem(s) → null | 'nombre' | 'palabra'`: the same codes as the server.
- `BANNED`: an array of normalised words.

The server remains the authority; this file only gives instant feedback.

- [ ] **Step 1: Failing tests:**
  - `cleanName('  Ana   la  Rápida ') === 'Ana la Rápida'`;
  - `normName('Péééla_d0') === 'pelado'`;
  - `nameProblem('ab') === 'nombre'`;
  - `nameProblem('Ana!') === 'nombre'`;
  - `nameProblem('Ñandú 99') === null`;
  - `nameProblem('Put4 000') === 'palabra'`;
  - `nameProblem('Calcetín') === null` (no false positive on common words);
  - `BANNED` deep-equals the words parsed from the `insert into public.banned_words` statement in 0007, matched as `/'([a-z]+)'/g` inside it.
- [ ] **Step 2: Run** `node --test tests/names.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use the same regex as the SQL format check.
- [ ] **Step 4: Run** `npm test` (with postgres running). Expected: all PASS.
- [ ] **Step 5: Commit** «Comprobar nombres de perfil también en la web».

### Task 4: `js/wallet.js` — coins for guests and accounts

**Files:**
- Create: `js/wallet.js`, `tests/wallet.test.mjs`
- Modify:
  - `js/account.js`: remove everything about coins: `coins`, `saveCoins`, `loadCoins`, the max-merge.
  - `tests/account.test.mjs`: drop the coin tests at lines ~36–39, 43–50 that touch coins, 67–70 and 78–83; keep the list tests.
  - `js/backdrop.js:65-86`: `pop` no longer writes the store; it calls `onCoin()` and uses its return value as the count.
  - `js/app.js:716-757`: the wallet drives `showCoins`.

**Interfaces — Produces:**

`createWallet({ store, every = 4000, setTimer = setTimeout, clearTimer = clearTimeout })` returns:
- `value() → number`: the guest count `store.get('coins')`, or, when signed in, `server + pending`.
- `tap() → number`:
  - as a guest, it increments `store 'coins'`;
  - signed in, it does `pending++`, schedules `flush` after `every`, and returns `value()`.
- `async signIn(api)`. `api` has the shape `{ earn(n) → {coins, granted, left}, claim(n) → {coins, claimed}, mine() → {coins} }`.
  - It calls `claim(guest)` when guest > 0, otherwise `mine()`.
  - If `claimed > 0`, it sets `store 'coins'` to `guest - claimed`. Guest coins over 100 stay on the device.
  - It sets `server = coins`.
- `async flush()`:
  - sends `earn(pending)`;
  - then `server = coins` and `pending = left === 0 ? 0 : min(pending - granted, 60)`;
  - if more are pending, it reschedules;
  - on error it keeps `pending` and reschedules.
- `set(coins)`: used after a buy.
- `signOut()`: drops pending, clears the timer and goes back to guest. The guest count is the stored one, never the account's.
- `onChange(fn)`: called with `value()` after every change.

- [ ] **Step 1: Failing tests** in `tests/wallet.test.mjs`, with a memory store and a manual timer:
  - A guest tap increments `click.coins` and `value()`.
  - Sign in with guest 30 and server 5 → `claim(30)` is called, then `value() === 35` and `store.get('coins') === 0`.
  - Sign in with guest 150 → claim returns claimed 100 → the store keeps 50 and `value()` is the server coins.
  - Sign in when the account has already claimed (claimed 0) → the store keeps the guest coins, and `value()` is the server coins.
  - Taps while signed in are not written to the store.
  - Three taps then a flush that grants 2 (left 100) → `value()` stays 1 above the server count and another flush is scheduled.
  - A flush that returns `left: 0` → `pending` is 0 and `value()` equals the server count.
  - A flush that throws → `value()` is unchanged and a flush is rescheduled.
  - `signOut()` → `value()` is the stored guest count again.
  - In `tests/account.test.mjs`, the list tests still pass, and `createSync` with a store change to `coins` writes nothing.
- [ ] **Step 2: Run** `node --test tests/wallet.test.mjs tests/account.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the wallet.** Remove coins from `account.js`. Change `backdrop.js`: `const coins = onCoin();`, with the animation unchanged. In `app.js`, create the wallet before `initBackdrop`: `onCoin: () => { const n = wallet.tap(); …existing animation with n…; return n; }` and `wallet.onChange(showCoins)`. Pass `wallet` into `initAccount`: in `signedIn`, after `sync.start()`, call `await wallet.signIn(profileApi(client))`; in `signedOut`, call `wallet.signOut()`.
- [ ] **Step 4: Run** `npm test` and `npm run -s test:e2e` (timeout ≥900000). Expected: all PASS. The guest coin e2e (smoke lines ~426–479) is unchanged. In the account e2e line ~737 (`#coinsN` = 7), the fake must now answer `rpc/claim_guest_coins` / `rpc/my_profile` with coins 7; extend `fakeSupabase` here (see Task 5's fake rules).
- [ ] **Step 5: Commit** «Las monedas de las cuentas las cuenta el servidor».

### Task 5: Profile API, «Tu cuenta» tabs, shop, avatar in the top bar

**Files:**
- Create: `js/profile-ui.js` (the tabs)
- Modify: `js/profile.js` (add `save`, `buy` and `PROFILE_ERRORS`)
- Modify:
  - `index.html` `#acctIn` (lines ~296–333): a tab bar and four panels. The existing 2FA, sessions and delete markup moves into the «Seguridad» panel unchanged.
  - `js/account-ui.js` `signedIn` / `signedOut`.
  - `css/app.css`: tabs, banner header, avatar grid, shop cards.
  - `tests/smoke.e2e.mjs`: extend `fakeSupabase` and add tests.
  - `privacidad.html`: add the name, avatar, banner, showcase, friend code and coin purchases to «qué guardamos».

**Interfaces:**
- Consumes:
  - `avatarSvg`, `bannerSvg`, `PIECES`, `normalizeAvatar`, `DEFAULT_AVATAR` (Task 2);
  - `cleanName`, `nameProblem` (Task 3);
  - `wallet.signIn/set/value` (Task 4);
  - the RPCs from Task 1.
- Produces:
  - `profileApi(client) → { mine(), save({name, avatar, banner, showcase}), buy(id), earn(n), claim(n) }`. Each calls `client.rpc(...)` and throws on `error`. It is also the `api` that `wallet.signIn` takes.
  - `PROFILE_ERRORS`, mapping each code to Spanish:
    - `nombre` → «El nombre necesita de 3 a 20 letras o números (también espacios, _ y -).»
    - `palabra` → «Ese nombre no está permitido. Prueba con otro.»
    - `pieza` → «Esa pieza no es tuya todavía.»
    - `banner` → «Ese fondo no es tuyo todavía.»
    - `vitrina` → «Puedes enseñar hasta 3 juegos del catálogo.»
    - `sin_monedas` → «Te faltan monedas. Toca los iconos del fondo para ganar más.»
    - `ya_es_tuyo` → «Ya lo tienes.»
    - `aal2` → reuse the account-ui message.
  - `initProfile({ api, wallet, catalog, store, sound, root, onAvatar }) → { load(), reset() }`. `onAvatar(svgString|null)` updates `#userBtn`.

**UI (Spanish copy fixed here):**
- The tabs are «Perfil», «Avatar», «Tienda» and «Seguridad». The tablist is `role="tablist"`, with arrow keys moving between tabs and `aria-selected`.
- «Perfil»:
  - banner (`bannerSvg`) with the avatar over its lower left;
  - input «Tu nombre» (maxlength 20) with live `nameProblem` feedback;
  - «Tu código de amigo» `CK-…` with a «Copiar» button (clipboard, then «Copiado»);
  - «Tus 3 juegos». Three slots, each a select filled from the user's `fav` + `own` + `done` games, catalog ids only, with titles from `catalog.many`; empty is «Ninguno»;
  - the banner chooser lists the owned banners;
  - a «Guardar» button.
- «Avatar»:
  - a big preview and a row of slot chips («Cara», «Piel», «Ojos», «Boca», «Pelo», «Color de pelo», «Complemento», «Fondo»);
  - a grid of buttons, each a mini `avatarSvg` with that piece;
  - locked pieces show the price with a padlock and go to «Tienda» with that item previewed;
  - «Guardar avatar».
- «Tienda»:
  - the coin balance;
  - filter chips «Avatar» / «Fondos»;
  - cards of the not-owned paid items, cheapest first, each with a «Probar» button (preview on your avatar or banner) and «Comprar por N monedas»;
  - Comprar asks for confirmation inline («¿Seguro? Te quedarán N monedas.» Sí / No), then calls `buy`, `wallet.set(coins)` and plays `sound.play('fanfare')`. After the purchase the piece is equipped in the preview, not saved.
- Top bar: when signed in, `#userBtn` shows the avatar SVG; when signed out, the existing circle.

**Fake Supabase rules** (in `fakeSupabase`). The account gains `profile`: `{ display_name: null, avatar: {}, banner: 'b-cielo', showcase: [], friend_code: 'CK-12345678', coins: 7, items: [] }`. It answers these RPCs:
- `my_profile` → the profile;
- `claim_guest_coins` → `{coins, claimed: 0}`;
- `earn_coins` → adds `min(n, 300)`, returns `{coins, granted, left}`;
- `update_profile`:
  - returns 400 `{ code: 'P0001', message: 'palabra' }` when the name contains «put4»;
  - otherwise stores and returns the profile;
- `buy_item`: `sin_monedas` when coins < price, using the price from a small map the test passes, or the fake reads `js/avatar.js` via import. Otherwise it deducts and adds the item.

- [ ] **Step 1: Failing e2e tests:**
  - `profile: shows the friend code and saves a clean name`. Sign in (reuse the existing sign-in steps), then:
    - the «Perfil» tab is selected;
    - `#profCode` has the text `CK-12345678`;
    - fill `#profName` with `'  Ana   Pro '`, click «Guardar», and the `update_profile` write body has `p_name: 'Ana Pro'`;
    - `#userBtn svg` exists.
  - `profile: a forbidden name shows the server message`. Name `Put4 000` → the status text is «Ese nombre no está permitido. Prueba con otro.»
  - `shop: buying needs enough coins; a bought piece can be used`. With coins 7:
    - the card of a 20-coin piece → Comprar → Sí → «Te faltan monedas…»;
    - set the fake's coins to 500 and reopen → buy → `#coinsN` shows 500 minus the price;
    - in «Avatar» that piece is no longer locked → Guardar avatar → the `update_profile` body's `p_avatar` contains it.
  - `account: signed-in taps go to the server in batches`. Click a sky icon twice (reuse the guest coin test's way of finding a sky item), wait for the `rpc/earn_coins` write with `p_taps: 2`, and `click.coins` in localStorage is unchanged.
  - The tabs work with the keyboard: ArrowRight moves to «Avatar».
  - No console errors in any of these.
- [ ] **Step 2: Run** `npm run -s test:e2e` (timeout ≥900000). Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `profile.js`, `profile-ui.js`, the markup, the CSS and the privacy text. In `account-ui.js` `signedIn`, after `wallet.signIn` (wired in Task 4), call `profileUi.load()`. `signedOut` also calls `profileUi.reset()` and `onAvatar(null)`. Load `profile-ui.js` with a dynamic `import()` inside `signedIn`, so visitors without an account don't download it.
- [ ] **Step 4: Run** `npm test` and `npm run -s test:e2e`. Expected: all PASS.
- [ ] **Step 5: Take light and dark screenshots of each tab at 1280 and 375 wide and review them** (layout, contrast, nothing cut off). Fix what's wrong, then re-run e2e.
- [ ] **Step 6: Commit** «Perfil personalizable, avatar, tienda y pestañas en Tu cuenta».

### Task 6: Publish and verify live

- [ ] **Step 1: Apply 0007 to the remote project** with the Management API query endpoint (the `$SQL` from the migration file). Expected: no error.
- [ ] **Step 2: Check the result remotely.** Run:

  ```sql
  select count(*) from shop_items;
  select friend_code ~ '^CK-[0-9]{8}$', coins <= 500, guest_claimed from profiles;
  select has_column_privilege('authenticated','public.profiles','coins','UPDATE');
  ```

  Expected: the seed count, `t t t` and `f`.
- [ ] **Step 3: Push.** `git -c push.negotiate=true push -q origin click-web:main`. Wait for the Vercel deployment to be READY, then use `web_fetch_vercel_url` to confirm `js/profile-ui.js` and `js/avatar.js` are served.
- [ ] **Step 4: Live smoke** with Playwright through the proxy against the local copy pointing at the real Supabase (as `tools/perf.mjs` does). Check:
  - the page loads with no console errors;
  - a guest tap still counts;
  - `rpc/my_profile` without a session answers `sin_sesion`, not a crash.
