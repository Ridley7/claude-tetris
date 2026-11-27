'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

// Paleta de la skin activa (reasignada por applySkin). Indexada desde 1, alineada con PIECES.
let COLORS;

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // Tuerca (reto: hueco central)
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const themeToggle = document.getElementById('theme-toggle');
const THEME_KEY = 'tetris-theme';
const pauseMenu = document.getElementById('pause-menu');
const resumeBtn = document.getElementById('resume-btn');
const pauseRestartBtn = document.getElementById('pause-restart-btn');
const controlsBtn = document.getElementById('controls-btn');
const pauseControls = document.getElementById('pause-controls');
const startLevelSelect = document.getElementById('start-level');
const START_LEVEL_KEY = 'tetris-start-level';
const MAX_START_LEVEL = 10;
let gridColor = '#22222e';
let ghostAlpha = 0.2;
let startLevel = 1;
// Teclas pulsadas con el menú abierto: se ignoran hasta su keyup para que
// un autorepeat no mueva la pieza al reanudar.
const blockedKeys = new Set();

const nameForm = document.getElementById('name-form');
const nameInput = document.getElementById('name-input');
const newRankEl = document.getElementById('new-rank');
const recordsSection = document.getElementById('records');
const recordsList = document.getElementById('records-list');
const bestComboEl = document.getElementById('best-combo');
const maxLinesEl = document.getElementById('max-lines');
const statComboEl = document.getElementById('stat-combo');
const statLinesEl = document.getElementById('stat-lines');
const resetRecordsBtn = document.getElementById('reset-records');
const RECORDS_KEY = 'tetris-records';
const PLAYER_KEY = 'tetris-player';
const MAX_RECORDS = 5;

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;
let combo = 0, maxCombo = 0, started = false;
let pendingRank = -1; // puesto que ocupará la partida actual (pendiente de nombre)
let savedRank = -1;   // puesto ya guardado, para resaltarlo
let newBest = { combo: false, lines: false };

function speedFor(lvl) {
  return Math.max(100, 1000 - (lvl - 1) * 90);
}

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * (PIECES.length - 1)) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = startLevel + Math.floor(lines / 10);
    dropInterval = speedFor(level);
    updateHUD();
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  // combo = piezas consecutivas que eliminan al menos una línea
  combo = clearLines() ? combo + 1 : 0;
  maxCombo = Math.max(maxCombo, combo);
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  context.globalAlpha = alpha ?? 1;
  skin.drawBlock(context, x * size, y * size, size, COLORS[colorIndex]);
  context.globalAlpha = 1;
}

// ---- Skins: cada una define su paleta y su función de dibujo de bloque ----
const shadeCache = new Map();
// Mezcla un color #rrggbb hacia blanco (amt > 0) o negro (amt < 0).
function shade(hex, amt) {
  const key = hex + amt;
  if (shadeCache.has(key)) return shadeCache.get(key);
  const n = parseInt(hex.slice(1), 16);
  const target = amt > 0 ? 255 : 0;
  const a = Math.abs(amt);
  const mix = v => Math.round(v + (target - v) * a);
  const out = `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
  shadeCache.set(key, out);
  return out;
}

function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawRetroBlock(c, px, py, s, color) {
  c.fillStyle = color;
  c.fillRect(px + 1, py + 1, s - 2, s - 2);
  c.fillStyle = 'rgba(255,255,255,0.12)'; // highlight
  c.fillRect(px + 1, py + 1, s - 2, 4);
}

function drawNeonBlock(c, px, py, s, color) {
  c.save();
  c.shadowColor = color;
  c.shadowBlur = s * 0.5;
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.strokeRect(px + 3, py + 3, s - 6, s - 6);
  c.globalAlpha *= 0.35;
  c.fillStyle = color;
  c.fillRect(px + 5, py + 5, s - 10, s - 10);
  c.restore();
}

function drawPastelBlock(c, px, py, s, color) {
  const r = s * 0.25;
  roundRectPath(c, px + 2, py + 2, s - 4, s - 4, r);
  c.fillStyle = color;
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = shade(color, -0.18);
  c.stroke();
  roundRectPath(c, px + 6, py + 5, s - 12, s * 0.22, r * 0.5); // brillo suave
  c.fillStyle = 'rgba(255,255,255,0.45)';
  c.fill();
}

function drawPixelBlock(c, px, py, s, color) {
  const n = 6;          // bloque = 6×6 "píxeles"
  const u = s / n;
  const light = shade(color, 0.4);
  const dark = shade(color, -0.4);
  const mid = shade(color, -0.15);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      let fill = color;
      if (i === 0 || j === 0) fill = light;                 // borde sup/izq
      else if (i === n - 1 || j === n - 1) fill = dark;     // borde inf/der
      else if (i === 1 && j === 1) fill = light;            // brillo
      else if ((i + j) % 2 === 0) fill = mid;               // trama
      c.fillStyle = fill;
      c.fillRect(Math.floor(px + j * u), Math.floor(py + i * u), Math.ceil(u), Math.ceil(u));
    }
  }
}

const SKINS = {
  retro: {
    colors: [null, '#4dd0e1', '#ffd54f', '#ba68c8', '#81c784', '#e57373', '#90caf9', '#ffb74d', '#90a4ae'],
    drawBlock: drawRetroBlock,
  },
  neon: {
    colors: [null, '#00f0ff', '#fff200', '#ff2bff', '#39ff14', '#ff073a', '#4d7cff', '#ff8c00', '#d0d0ff'],
    drawBlock: drawNeonBlock,
  },
  pastel: {
    colors: [null, '#a0e7e5', '#fff1a8', '#d5b8ff', '#b5ead7', '#ffb7b2', '#b5d0ff', '#ffd3a5', '#d3d6e4'],
    drawBlock: drawPastelBlock,
  },
  pixel: {
    colors: [null, '#29adff', '#ffec27', '#a35bd6', '#00e436', '#ff004d', '#3e5bd6', '#ffa300', '#8a8f99'],
    drawBlock: drawPixelBlock,
  },
};
const SKIN_KEY = 'tetris-skin';
let skin = SKINS.retro;
COLORS = skin.colors;

function drawGrid() {
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, ghostAlpha);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  draw(); // pinta el tablero final

  newBest = { combo: maxCombo > records.bestCombo, lines: lines > records.maxLines };
  if (newBest.combo) records.bestCombo = maxCombo;
  if (newBest.lines) records.maxLines = lines;
  if (newBest.combo || newBest.lines) saveRecords();
  savedRank = -1;
  pendingRank = rankFor(score);

  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()} · Líneas: ${lines} · Combo máx.: ${maxCombo}`;
  restartBtn.textContent = 'Reiniciar';
  if (pendingRank !== -1) nameInput.value = loadPlayerName();
  updateNameForm();
  renderRecords();
  recordsSection.classList.remove('hidden');
  overlay.classList.remove('hidden');
  if (pendingRank !== -1) { nameInput.focus(); nameInput.select(); }
}

// ---- Récords ----
function emptyRecords() {
  return { top: [], bestCombo: 0, maxLines: 0 };
}

function loadRecords() {
  try {
    const d = JSON.parse(localStorage.getItem(RECORDS_KEY));
    if (d && Array.isArray(d.top)) {
      return {
        top: d.top.filter(r => r && typeof r.score === 'number').slice(0, MAX_RECORDS),
        bestCombo: d.bestCombo | 0,
        maxLines: d.maxLines | 0,
      };
    }
  } catch {}
  return emptyRecords();
}

function saveRecords() {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(records)); } catch {}
}

function loadPlayerName() {
  try { return localStorage.getItem(PLAYER_KEY) || ''; } catch { return ''; }
}

let records = loadRecords();

// Devuelve el índice que ocuparía `s` en el top, o -1 si no entra.
function rankFor(s) {
  if (s <= 0) return -1;
  const i = records.top.findIndex(r => s > r.score);
  if (i !== -1) return i;
  return records.top.length < MAX_RECORDS ? records.top.length : -1;
}

function updateNameForm() {
  const show = gameOver && pendingRank !== -1;
  nameForm.classList.toggle('hidden', !show);
  if (show) newRankEl.textContent = pendingRank + 1;
}

function renderRecords() {
  let list = records.top;
  let highlight = savedRank;
  if (gameOver && pendingRank !== -1) {
    // vista previa: la partida actual insertada en su puesto
    list = [...records.top];
    list.splice(pendingRank, 0, { name: nameInput.value.trim() || '???', score, lines });
    list = list.slice(0, MAX_RECORDS);
    highlight = pendingRank;
  }

  recordsList.replaceChildren();
  if (!list.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
    td.className = 'empty';
    td.textContent = 'Sin récords todavía';
    tr.appendChild(td);
    recordsList.appendChild(tr);
  }
  list.forEach((r, i) => {
    const tr = document.createElement('tr');
    if (i === highlight) tr.className = 'highlight';
    const cells = [
      [`${i + 1}.`, 'rank'],
      [r.name, ''],
      [r.score.toLocaleString(), 'num'],
      [`${r.lines ?? 0} L`, 'num'],
    ];
    for (const [text, cls] of cells) {
      const td = document.createElement('td');
      td.textContent = text; // textContent: el nombre no se interpreta como HTML
      if (cls) td.className = cls;
      tr.appendChild(td);
    }
    recordsList.appendChild(tr);
  });

  bestComboEl.textContent = records.bestCombo;
  maxLinesEl.textContent = records.maxLines;
  statComboEl.classList.toggle('highlight', gameOver && newBest.combo);
  statLinesEl.classList.toggle('highlight', gameOver && newBest.lines);
}

function commitPending() {
  if (pendingRank === -1) return;
  const name = nameInput.value.trim().slice(0, 12) || 'Jugador';
  try { localStorage.setItem(PLAYER_KEY, name); } catch {}
  records.top.splice(pendingRank, 0, { name, score, lines, level });
  records.top = records.top.slice(0, MAX_RECORDS);
  saveRecords();
  savedRank = pendingRank;
  pendingRank = -1;
  updateNameForm();
  renderRecords();
}

function showStart() {
  started = false;
  overlayTitle.textContent = 'TETRIS';
  overlayScore.textContent = 'Top 5 local';
  restartBtn.textContent = 'Jugar';
  updateNameForm();
  renderRecords();
  recordsSection.classList.remove('hidden');
  overlay.classList.remove('hidden');
}

function setControlsVisible(visible) {
  pauseControls.classList.toggle('hidden', !visible);
  controlsBtn.setAttribute('aria-expanded', String(visible));
  controlsBtn.textContent = visible ? 'Ocultar controles' : 'Ver controles';
}

function openPauseMenu() {
  paused = true;
  cancelAnimationFrame(animId);
  setControlsVisible(false);
  startLevelSelect.value = String(startLevel);
  pauseMenu.classList.remove('hidden');
  resumeBtn.focus();
}

function closePauseMenu() {
  pauseMenu.classList.add('hidden');
  if (document.activeElement) document.activeElement.blur(); // Espacio no debe pulsar botones
}

function resumeGame() {
  if (!paused || gameOver) return;
  closePauseMenu();
  paused = false;
  lastTime = performance.now();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

function togglePause() {
  if (!started || gameOver) return;
  if (paused) resumeGame();
  else openPauseMenu();
}

function loadStartLevel() {
  try {
    const v = parseInt(localStorage.getItem(START_LEVEL_KEY), 10);
    return v >= 1 && v <= MAX_START_LEVEL ? v : 1;
  } catch { return 1; }
}

nameForm.addEventListener('submit', e => {
  e.preventDefault();
  commitPending();
  restartBtn.focus();
});

nameInput.addEventListener('input', renderRecords);

resetRecordsBtn.addEventListener('click', () => {
  resetRecordsBtn.blur();
  if (!confirm('¿Borrar todos los récords?')) return;
  records = emptyRecords();
  saveRecords();
  savedRank = -1;
  newBest = { combo: false, lines: false };
  if (gameOver) pendingRank = rankFor(score);
  updateNameForm();
  renderRecords();
});

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  if (gameOver) return; // endGame() ya canceló el frame; no reprogramar
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = startLevel;
  combo = 0;
  maxCombo = 0;
  pendingRank = -1;
  savedRank = -1;
  newBest = { combo: false, lines: false };
  started = true;
  paused = false;
  gameOver = false;
  dropInterval = speedFor(level);
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  closePauseMenu();
  nameForm.classList.add('hidden');
  recordsSection.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return; // escribiendo el nombre
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (!e.repeat) togglePause();
    e.preventDefault();
    return;
  }
  if (paused) {
    // Menú abierto: el juego no recibe input; Tab/Enter/Espacio/flechas
    // solo navegan los controles del menú.
    blockedKeys.add(e.code);
    return;
  }
  if (!started || gameOver) return;
  if (blockedKeys.has(e.code)) {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    return;
  }
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

document.addEventListener('keyup', e => blockedKeys.delete(e.code));
window.addEventListener('blur', () => blockedKeys.clear());

restartBtn.addEventListener('click', () => {
  commitPending(); // si no pulsó Guardar, se guarda con el nombre escrito (o "Jugador")
  restartBtn.blur(); // evita que Espacio reactive el botón
  init();
});

// ---- Menú de pausa ----
resumeBtn.addEventListener('click', resumeGame);
pauseRestartBtn.addEventListener('click', init);
controlsBtn.addEventListener('click', () => {
  setControlsVisible(pauseControls.classList.contains('hidden'));
});

for (let i = 1; i <= MAX_START_LEVEL; i++) {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = String(i);
  startLevelSelect.appendChild(opt);
}
startLevel = loadStartLevel();
startLevelSelect.value = String(startLevel);
startLevelSelect.addEventListener('change', () => {
  startLevel = parseInt(startLevelSelect.value, 10) || 1;
  try { localStorage.setItem(START_LEVEL_KEY, String(startLevel)); } catch {}
});

// ---- Tema claro/oscuro ----
// Lee las variables CSS que usa el canvas (dependen de tema y skin).
function readCanvasVars() {
  const style = getComputedStyle(document.documentElement);
  gridColor = style.getPropertyValue('--grid').trim();
  ghostAlpha = parseFloat(style.getPropertyValue('--ghost-alpha')) || 0.2;
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  readCanvasVars();
  const isLight = theme === 'light';
  themeToggle.setAttribute('aria-pressed', String(isLight));
  themeToggle.setAttribute('aria-label', isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
  themeToggle.textContent = isLight ? '☾ Modo oscuro' : '☀ Modo claro';
  if (current) draw(); // repinta también en pausa/game over
}

function loadTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; }
  catch { return 'dark'; }
}

themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem(THEME_KEY, theme); } catch {}
  applyTheme(theme);
  themeToggle.blur(); // evita que Espacio reactive el botón
});

applyTheme(loadTheme());

// ---- Skins ----
const skinSelect = document.getElementById('skin-select');

function applySkin(name) {
  if (!SKINS[name]) name = 'retro';
  skin = SKINS[name];
  COLORS = skin.colors;
  document.documentElement.dataset.skin = name;
  skinSelect.value = name;
  readCanvasVars();
  if (current) { draw(); drawNext(); } // repinta también en pausa/game over
}

function loadSkin() {
  try { return localStorage.getItem(SKIN_KEY) || 'retro'; }
  catch { return 'retro'; }
}

skinSelect.addEventListener('change', () => {
  try { localStorage.setItem(SKIN_KEY, skinSelect.value); } catch {}
  applySkin(skinSelect.value);
  skinSelect.blur(); // evita que las flechas cambien la skin en vez de mover la pieza
});

applySkin(loadSkin());

showStart();
