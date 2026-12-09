# CLICK! — Buscador de juegos (web de fans) — Diseño

Fecha: 2026-12-09 · Estado: aprobado ("la 1, adelante")

## Intención
Una web de fans para buscar juegos de consola híbrida (Switch / Switch 2), muy llamativa,
con estética de consola real y colores tipo Joy-Con. Que NO parezca "diseño típico de IA":
detalles físicos, sonido, un cursor de mano estilo puntero Wii, un arranque memorable.

## Objetivos
- Buscador instantáneo + filtros (consola, género, jugadores, año, orden).
- Ficha de cada juego.
- Extras: favoritos, comparar 2 juegos, marcar "lo tengo" / "terminado",
  "¿A qué juego?" (aleatorio), sonidos de menú con botón de silencio.
- Arranque especial: dos mandos (rojo y azul) entran y encajan con un *click* sintetizado,
  luego aparece el menú tipo consola.
- Cursor: mano que señala, dibujo original al estilo Wii, inclinación al moverse,
  rebote sobre elementos interactivos.

## No-objetivos
- API externa, cuentas, backend. Los datos persistentes van en localStorage.
- Portadas oficiales / imágenes con derechos.

## Anti-objetivos (fracaso aunque funcione)
- Aspecto genérico de IA: gradientes violetas, tarjetas glassmorphism genéricas, emojis como iconos,
  tipografía Inter por defecto, todo centrado y sin carácter.
- Usar el logo o nombre de Nintendo como marca propia, o que parezca la web oficial.
- Animaciones que estorban: el arranque se puede saltar y sólo se muestra completo la primera vez;
  se respeta `prefers-reduced-motion`.
- Cursor personalizado que rompe usabilidad: en táctil se usa el cursor normal.

## Restricciones
- HTML/CSS/JS sin framework ni build; publicado como artefacto privado (claude.ai).
- Accesible con teclado (foco visible, Esc cierra paneles, `/` enfoca buscador).
- Aviso visible: web de fans, sin relación con Nintendo.

## Enfoques considerados
1. **Catálogo propio curado (~60 juegos) con portadas generadas** — ELEGIDO. Instantáneo, sin claves,
   sin derechos, estética uniforme. Catálogo limitado pero ampliable.
2. API externa (RAWG/IGDB) — miles de juegos, pero claves, límites y portadas con derechos.
3. Híbrido con imágenes subidas por el usuario — más trabajo, no necesario ahora.

## Decisiones (mías, propuestas en conversación y aceptadas)
- Nombre: CLICK!
- Paleta: rojo neón (#FF4554) y azul neón (#00C3E3) estilo Joy-Con, sobre fondo claro/oscuro de consola.
- Portadas: composición tipográfica + forma por juego con su color propio.
- Skills de diseño usadas: emil-design-engineering, web-animation-design, make-interfaces-feel-better,
  anti-slop, frontend-design.

## Queda al constructor
- Selección exacta de juegos y sus datos (precisos, verificables).
- Tipografías, layout final, microinteracciones concretas.
