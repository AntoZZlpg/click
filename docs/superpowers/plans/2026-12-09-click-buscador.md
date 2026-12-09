# CLICK! Buscador de juegos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web de fans estática "CLICK!": buscador de ~60 juegos de Switch/Switch 2 con arranque animado, cursor de mano estilo Wii, portadas generadas y extras (favoritos, tengo/terminado, comparar, aleatorio, sonido).

**Architecture:** HTML + CSS + ES modules sin build. Lógica pura (búsqueda/filtros/orden, almacenamiento) en módulos testeados con `node --test`; UI (arranque, cursor, sonido, render) en módulos de DOM verificados con un smoke test de Playwright. Publicado como artefacto multi-archivo.

**Tech Stack:** HTML/CSS, JS (ES2022 modules), Web Audio API, localStorage, node:test, Playwright (preinstalado).

**Spec:** `docs/2026-12-09-click-design.md`

## Global Constraints
- Sin frameworks, sin dependencias npm, sin backend ni API externas.
- Paleta: rojo neón `#FF4554`, azul neón `#00C3E3`; superficie clara de consola + modo oscuro.
- Nada de logos/marca Nintendo; pie con "Web de fans. Sin relación con Nintendo. Los nombres de juegos pertenecen a sus dueños."
- Sin imágenes con derechos: portadas generadas con CSS/SVG.
- Textos de la interfaz en español.
- Tipografías: no Inter/Roboto/system por defecto; Google Fonts permitidas (display redondeada + mono para datos).
- `prefers-reduced-motion`: sin animación de arranque larga ni tilt del cursor.
- Táctil (`pointer: coarse`): cursor nativo.
- Teclado: `/` enfoca búsqueda, `Esc` cierra paneles, foco visible en todo control.
- Arranque completo sólo en la primera visita (`localStorage['click.booted']`); siempre saltable (clic/tecla).
- Skills de diseño a aplicar: emil-design-engineering, web-animation-design, make-interfaces-feel-better, anti-slop, frontend-design.

## Review Focus
1. Búsqueda con tildes/mayúsculas ("pokemon" encuentra "Pokémon") → `normalize` lo cubre; test en Task 1.
2. localStorage corrupto o bloqueado → la app arranca con estado vacío; test en Task 2.
3. Filtros que no devuelven nada → estado vacío con botón "Quitar filtros"; smoke en Task 5.
4. Comparar con 0/1/3 juegos → máximo 2, el tercero reemplaza al más antiguo; test en Task 2.
5. Audio bloqueado por el navegador antes del primer gesto → no hay errores en consola; smoke en Task 5.

---

### Task 1: Datos y lógica de búsqueda

**Files:**
- Create: `js/data.js`, `js/search.js`, `tests/search.test.mjs`, `package.json` (`{"type":"module"}`)

**Interfaces:**
- Produces: `export const GAMES: Game[]` donde `Game = {id, title, platform:'Switch'|'Switch 2', year, genres:string[], players:number, hours:number, score:number, color:string, accent:string, motif:string, blurb:string, dev:string}`.
- Produces: `normalize(s:string):string`, `filterGames(games, {q, platform, genre, players, sort}):Game[]`, `allGenres(games):string[]`.
  - `players`: mínimo de jugadores soportados (`g.players >= players`). `sort`: `'score'|'year'|'title'|'hours'` (score/year desc, title asc, hours asc).

- [ ] Step 1: Tests: `filterGames(GAMES,{q:'pokemon'})` no vacío y todos con "pok" en título normalizado; `platform:'Switch 2'` sólo Switch 2; `players:4` todos ≥4; `sort:'title'` ordenado con `localeCompare('es')`; ids únicos; ≥55 juegos; cada juego tiene todos los campos.
- [ ] Step 2: `node --test tests/` → FAIL.
- [ ] Step 3: Implementar. Datos reales y verificables (año, desarrollador). `motif` ∈ `circle|stripes|grid|star|wave|triangle|dots` para la portada.
- [ ] Step 4: `node --test tests/` → PASS.
- [ ] Step 5: Commit.

### Task 2: Almacenamiento (favoritos, tengo, terminado, comparar)

**Files:** Create `js/store.js`, `tests/store.test.mjs`

**Interfaces:**
- Produces: `createStore(storage = globalThis.localStorage)` → `{ has(list,id), toggle(list,id):boolean, list(list):string[], compare():string[], addCompare(id):string[], removeCompare(id), clearCompare(), get(key), set(key,val) }`, `list ∈ 'fav'|'own'|'done'`. Claves `click.*`.

- [ ] Step 1: Tests con storage falso: toggle alterna; persistencia entre dos stores sobre el mismo storage; JSON corrupto → lista vacía sin lanzar; storage que lanza en `setItem` → no lanza; `addCompare` x3 deja los 2 últimos; añadir duplicado no duplica.
- [ ] Step 2: FAIL. Step 3: implementar. Step 4: PASS. Step 5: Commit.

### Task 3: Shell, estilos, portadas y render

**Files:** Create `index.html`, `css/tokens.css`, `css/app.css`, `js/cover.js`, `js/app.js`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces: `coverHTML(game, size:'sm'|'lg'):string`; `app.js` exporta `startApp()`; elementos con `data-hover` para que el cursor reaccione.

- [ ] Step 1: Layout tipo menú de consola: barra superior (logo CLICK! propio, reloj, batería decorativa, botón sonido, tema), fila de buscador + chips de filtros, rejilla de tarjetas, panel lateral de ficha, bandeja de comparar, pestañas "Todos / Favoritos / Tengo / Terminados".
- [ ] Step 2: Ficha: portada grande, datos en mono, botones fav/tengo/terminado/comparar, "Similares" (mismo género principal).
- [ ] Step 3: Comparar: modal con 2 columnas y la mejor cifra resaltada.
- [ ] Step 4: "¿A qué juego?": animación de ruleta de ~1.2 s sobre los resultados filtrados, abre la ficha.
- [ ] Step 5: Estado vacío con "Quitar filtros". Atajos `/` y `Esc`.
- [ ] Step 6: Revisar con skills emil-design-engineering / make-interfaces-feel-better / anti-slop.
- [ ] Step 7: Commit.

### Task 4: Arranque, cursor y sonido

**Files:** Create `js/boot.js`, `js/cursor.js`, `js/sound.js`, `css/boot.css`

**Interfaces:**
- Produces: `runBoot():Promise<void>`; `initCursor()`; `sound = {play(name:'click'|'tick'|'open'|'close'|'pop'|'boot'), muted, toggle()}` (silencioso hasta el primer gesto; `localStorage['click.muted']`).

- [ ] Step 1: Arranque: pantalla negra → mandos rojo/azul entran por los lados con spring → choque con "click" y flash → aparece "CLICK!" → transición al menú. Primera visita: pulsar para empezar (desbloquea audio). Siguientes: versión corta (~600 ms). Saltable.
- [ ] Step 2: Cursor: SVG original de mano señalando con contorno y sombra; posición con `transform` en rAF, inclinación proporcional a velocidad horizontal (±12°), escala/rebote sobre `[data-hover]`, pulsación al clicar. Desactivado en táctil y oculto si el ratón sale de la ventana.
- [ ] Step 3: Sonidos sintetizados (osciladores cortos, envolvente rápida).
- [ ] Step 4: Commit.

### Task 5: Verificación y publicación

**Files:** Create `tests/smoke.mjs`

- [ ] Step 1: Smoke Playwright (servidor estático local): carga sin errores de consola; arranque saltable; buscar "zelda" muestra resultados; filtro imposible muestra estado vacío y "Quitar filtros" lo recupera; abrir ficha, marcar favorito, recargar → persiste; comparar 2 abre modal; `/` enfoca búsqueda; `Esc` cierra.
- [ ] Step 2: Capturas (escritorio y móvil) y revisión visual con anti-slop.
- [ ] Step 3: Publicar con `publish_files` (título "CLICK! — Buscador de juegos").
- [ ] Step 4: Commit.
