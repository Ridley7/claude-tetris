# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Proyecto

Tetris en JavaScript vanilla + HTML5 Canvas. Sin dependencias, sin `package.json`, sin build, sin tests, sin linter. UI y textos en español.

## Ejecutar

```bash
python3 -m http.server 8000   # luego abrir http://localhost:8000
# o simplemente: start index.html (Windows)
```

No hay suite de tests; verificar cambios jugando en el navegador.

## Arquitectura

Tres archivos: `index.html` (DOM: `#board` canvas, panel HUD, `#next-canvas`, `#overlay`), `style.css`, `game.js` (toda la lógica).

`game.js` es un script clásico (no módulo) con estado global mutable en variables `let` a nivel de archivo (`board`, `current`, `next`, `score`, `lines`, `level`, `paused`, `gameOver`, `dropAccum`, `dropInterval`, `animId`). `init()` resetea todo y también es el handler del botón reiniciar.

- **Modelo**: `board` es matriz `ROWS × COLS`; cada celda `0` o índice de color 1–8 (8 = "tuerca", pieza reto 3×3 con hueco central). `randomPiece` elige uniforme entre `PIECES.length - 1` tipos. Las piezas en `PIECES` son matrices cuadradas cuyas celdas ya contienen su índice de tipo, por lo que `merge()` copia el valor directamente y `COLORS[i]` da el color. `PIECES`/`COLORS` están indexados desde 1 (`[0]` es `null`) — mantener alineados.
- **Piezas**: `{ type, shape, x, y }`. Rotación = `rotateCW` + wall kicks `[0,-1,1,-2,2]` en `tryRotate`. Solo rotación horaria; no es SRS.
- **Colisión**: `collide(shape, ox, oy)` permite `ny < 0` (celdas sobre el tablero).
- **Loop**: `requestAnimationFrame` acumula `dt` en `dropAccum`; al superar `dropInterval` baja una fila o llama `lockPiece()` → `merge()` → `clearLines()` → `spawn()`. `spawn()` dispara `endGame()` si la pieza nueva colisiona.
- **Pausa**: `P`/`Escape` → `togglePause()` abre `#pause-menu` (overlay propio: Reanudar, Reiniciar, Ver controles, selector Nivel inicial) vía `openPauseMenu()`/`resumeGame()`. Con `paused` el keydown no llega al juego; las teclas pulsadas con el menú abierto van a `blockedKeys` y se ignoran hasta su `keyup` (evita autorepeat al reanudar). Al cerrar se hace `blur()` del foco para que Espacio no pulse botones.
- **Game Over**: cancela `animId` y muestra `#overlay` (independiente del menú de pausa).
- **Puntuación/nivel**: `LINE_SCORES[cleared] * level`; hard drop +2/celda, soft drop +1/fila; nivel = `startLevel + floor(lines/10)`; `dropInterval = speedFor(level)` = `max(100, 1000 - (level-1)*90)`. `startLevel` (1–`MAX_START_LEVEL`) se elige en el menú de pausa, persiste en `localStorage` (`tetris-start-level`) y se aplica en `init()`.
- **Render**: `draw()` redibuja todo cada frame (grid → board → ghost con alpha 0.2 → pieza actual). `drawBlock` sirve para ambos canvas vía parámetro `context`/`size`.

- **Temas**: colores en variables CSS (`:root` = oscuro por defecto, `[data-theme="light"]` = claro) en `style.css`. `applyTheme()` en `game.js` fija `document.documentElement.dataset.theme`, lee `--grid` y `--ghost-alpha` en las variables JS `gridColor`/`ghostAlpha` (usadas por `drawGrid`/ghost) y persiste en `localStorage` (`tetris-theme`). El botón `#theme-toggle` hace `blur()` tras el click para que Espacio siga siendo hard drop. Nuevos colores de UI deben ir como variables, no hardcodeados.
- **Skins**: `SKINS` en `game.js` (`retro`, `neon`, `pastel`, `pixel`), cada una `{ colors, drawBlock }`. `COLORS` es `let` y apunta a `skin.colors` (todas las paletas deben seguir alineadas con `PIECES`). `drawBlock` global aplica alpha y delega en `skin.drawBlock(ctx, px, py, size, color)`. `applySkin()` fija `data-skin` en `<html>`, relee variables CSS (`readCanvasVars`) y repinta; persiste en `localStorage` (`tetris-skin`). `[data-skin="neon"]` en `style.css` sobrescribe `--canvas-bg`/`--grid` (fondo negro) y debe ir tras los temas. `#skin-select` hace `blur()` tras cambiar.

- **Récords**: objeto `records = { top, bestCombo, maxLines }` persistido en `localStorage` (`tetris-records`); `top` = máx. `MAX_RECORDS` (5) entradas `{ name, score, lines, level }` ordenadas desc. Último nombre usado en `tetris-player`. Al cargar, `showStart()` muestra el overlay de inicio (records + botón "Jugar"); `started=false` bloquea teclado/pausa hasta `init()`. `endGame()` actualiza `bestCombo`/`maxLines`, calcula `pendingRank = rankFor(score)` y, si entra, muestra `#name-form`; `renderRecords()` pinta una vista previa con la partida insertada y resaltada. `commitPending()` guarda (también al pulsar Reiniciar sin Guardar, con nombre por defecto "Jugador"). Nombres se renderizan con `textContent`. Combo = piezas consecutivas que eliminan líneas (`combo`/`maxCombo`, calculado en `lockPiece`). El keydown global ignora eventos de `<input>`.

## Restricciones

- Si cambian `COLS`, `ROWS` o `BLOCK`, ajustar `width`/`height` de `<canvas id="board">` en `index.html` (`COLS*BLOCK` × `ROWS*BLOCK`).
- `drawNext` asume un canvas de 4×4 celdas de 30px (`#next-canvas` 120×120).
