// Tilt Maze: roll a ball through a generated maze by tilting the phone.
// Each level is a perfect maze (recursive backtracker) built from a seed, so
// a level is the same every time you play it. The maze is generated in a
// portrait-shaped grid and turned 90 degrees in landscape, so rotating the
// phone shows the same maze and keeps the ball where it was.
// From level 4 there are trap holes in dead ends that send you back to start.

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const hudLevel = document.getElementById('lvl');
const hudBest = document.getElementById('best');
const hudTime = document.getElementById('time');
const startEl = document.getElementById('start');
const winEl = document.getElementById('win');

const HUD_H = 52;           // px reserved at the top for the HUD
const KEY = 'tilt-maze.';   // localStorage prefix (shared origin)

let W = 0, H = 0, DPR = 1;
let level = loadNum('level', 1);
let maze = null;            // { cols, rows, s, ox, oy, walls:[{x,y,w,h}], start, goal, traps:[] }
let ball = null;            // { x, y, vx, vy, r }
let state = 'intro';        // intro | play | falling | won
let fall = null;            // { x, y, t, kind }
let elapsed = 0, timing = false;
let gravity = { x: 0, y: 0 };
let hasTilt = false;

// ---------- Storage ----------

function loadNum(k, d) {
  try { const v = parseFloat(localStorage.getItem(KEY + k)); return isFinite(v) ? v : d; }
  catch (e) { return d; }
}
function saveNum(k, v) { try { localStorage.setItem(KEY + k, String(v)); } catch (e) {} }

// ---------- Maze generation ----------

function rng(seed) {   // small seeded PRNG
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function screenBox() {
  // Measure the window, not the canvas: after a rotation iOS can still
  // report the canvas at its old size.
  const vv = window.visualViewport;
  const w = Math.min(window.innerWidth, vv ? vv.width : Infinity);
  const h = Math.min(window.innerHeight,
                     document.documentElement.clientHeight || Infinity,
                     vv ? vv.height : Infinity);
  const cs = getComputedStyle(document.getElementById('safe-probe'));
  return {
    width: w, height: h,
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
}

// The maze for a level, in canonical (portrait) grid coordinates. It only
// depends on the level and the screen's overall proportions, never on which
// way the phone is held.
let canon = null;   // { lvl, cols, rows, cells, goal, traps: [cell] }

function canonicalMaze(lvl) {
  // One maze per level: once a level's grid is chosen it never changes, so
  // rotating (or iOS reporting slightly different sizes) can't alter it.
  if (canon && canon.lvl === lvl) return canon;
  // Shape from the phone's physical screen (screen.width/height don't change
  // with how the phone is held on iOS; take max/min elsewhere to be safe).
  const sw = screen.width || W, sh = screen.height || H;
  const L = Math.max(sw, sh), S = Math.min(sw, sh);
  // Short side grows with the level; long side follows the screen shape.
  // Capped so cells (and the ball) stay big enough to see on a phone.
  const cols = Math.min(4 + Math.round(lvl * 0.75), 10);
  const ratio = Math.min(2.4, Math.max(1, (L - HUD_H - 60) / Math.max(1, S - 20)));
  const rows = Math.max(cols, Math.round(cols * ratio));

  // Cell walls: bit 1 = north, 2 = east, 4 = south, 8 = west.
  const rand = rng(lvl * 7919 + cols * 131 + rows);
  const cells = new Array(cols * rows).fill(15);
  const seen = new Array(cols * rows).fill(false);
  const stack = [0];
  seen[0] = true;
  const dirs = [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]];
  while (stack.length) {
    const c = stack[stack.length - 1];
    const cx = c % cols, cy = (c / cols) | 0;
    const opts = [];
    for (const [dx, dy, bit, opp] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny * cols + nx]) opts.push([ny * cols + nx, bit, opp]);
    }
    if (!opts.length) { stack.pop(); continue; }
    const [n, bit, opp] = opts[(rand() * opts.length) | 0];
    cells[c] &= ~bit; cells[n] &= ~opp;
    seen[n] = true;
    stack.push(n);
  }

  // Distances from the start; the goal is the farthest cell.
  const dist = new Array(cols * rows).fill(-1);
  const prev = new Array(cols * rows).fill(-1);
  dist[0] = 0;
  const q = [0];
  while (q.length) {
    const c = q.shift();
    const cx = c % cols, cy = (c / cols) | 0;
    for (const [dx, dy, bit] of dirs) {
      if (cells[c] & bit) continue;
      const n = (cy + dy) * cols + cx + dx;
      if (dist[n] < 0) { dist[n] = dist[c] + 1; prev[n] = c; q.push(n); }
    }
  }
  let goal = 0;
  for (let i = 0; i < dist.length; i++) if (dist[i] > dist[goal]) goal = i;
  const onPath = new Set();
  for (let c = goal; c >= 0; c = prev[c]) onPath.add(c);

  // Traps: dead ends off the solution path.
  const traps = [];
  const want = lvl >= 4 ? Math.min(2 + Math.floor((lvl - 4) * 0.8), 10) : 0;
  if (want) {
    const ends = [];
    for (let i = 0; i < cells.length; i++) {
      const open = 4 - ((cells[i] & 1) + ((cells[i] >> 1) & 1) + ((cells[i] >> 2) & 1) + ((cells[i] >> 3) & 1));
      if (open === 1 && !onPath.has(i) && dist[i] > 2) ends.push(i);
    }
    for (let i = ends.length - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [ends[i], ends[j]] = [ends[j], ends[i]]; }
    traps.push(...ends.slice(0, want));
  }

  canon = { lvl, cols, rows, cells, goal, traps };
  return canon;
}

// Lay the canonical maze out on the current screen: as-is in portrait,
// turned a quarter turn in landscape (the way the phone was turned, so the
// maze keeps its place relative to the phone).
function buildMaze(lvl) {
  const cm = canonicalMaze(lvl);
  const C = cm.cols, R = cm.rows;
  const box = screenBox();
  const pad = 10;
  const ax = box.left + pad, ay = box.top + HUD_H + 4;
  const aw = W - box.left - box.right - pad * 2;
  const ah = H - ay - box.bottom - pad;

  // turn: 0 = portrait, 1 = maze turned clockwise, -1 = counter-clockwise.
  let turn = 0;
  if (aw > ah) {
    const a = ((screenAngle() % 360) + 360) % 360;
    turn = a === 270 ? 1 : -1;
  }
  const cols = turn ? R : C, rows = turn ? C : R;
  const s = Math.floor(Math.min(aw / cols, ah / rows));
  const ox = Math.round(ax + (aw - s * cols) / 2);
  const oy = Math.round(ay + (ah - s * rows) / 2);

  // Canonical (u, v) in cell units <-> screen (X, Y) in cell units.
  const toScreen = (u, v) => (turn === 1 ? [R - v, u] : turn === -1 ? [v, C - u] : [u, v]);
  const toCanonUV = (X, Y) => (turn === 1 ? [Y, R - X] : turn === -1 ? [C - Y, X] : [X, Y]);
  const fromCanon = (u, v) => { const [X, Y] = toScreen(u, v); return { x: ox + X * s, y: oy + Y * s }; };
  const toCanon = (x, y) => toCanonUV((x - ox) / s, (y - oy) / s);
  // Velocity / direction vectors, in cell units.
  const vecToCanon = (dx, dy) => (turn === 1 ? [dy, -dx] : turn === -1 ? [-dy, dx] : [dx, dy]);
  const vecFromCanon = (du, dv) => (turn === 1 ? [-dv, du] : turn === -1 ? [dv, -du] : [du, dv]);
  const cellCenter = (c) => fromCanon((c % C) + 0.5, ((c / C) | 0) + 0.5);

  // Screen cells with their wall bits turned to match.
  const cells = new Array(cols * rows);
  for (let c = 0; c < C * R; c++) {
    const [X, Y] = toScreen((c % C) + 0.5, ((c / C) | 0) + 0.5);
    let b = cm.cells[c];
    if (turn === 1) b = ((b << 1) | (b >> 3)) & 15;        // N->E->S->W
    else if (turn === -1) b = ((b >> 1) | (b << 3)) & 15;  // N->W->S->E
    cells[Math.floor(Y) * cols + Math.floor(X)] = b;
  }

  // Wall rectangles. Each cell owns its north and west walls; the outer
  // south and east edges are added at the end.
  const t = Math.max(3, Math.round(s * 0.12));
  const walls = [];
  const hWall = (cx, cy) => walls.push({ x: ox + cx * s - t / 2, y: oy + cy * s - t / 2, w: s + t, h: t });
  const vWall = (cx, cy) => walls.push({ x: ox + cx * s - t / 2, y: oy + cy * s - t / 2, w: t, h: s + t });
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const c = cells[cy * cols + cx];
      if (c & 1) hWall(cx, cy);
      if (c & 8) vWall(cx, cy);
    }
  }
  for (let cx = 0; cx < cols; cx++) hWall(cx, rows);
  for (let cy = 0; cy < rows; cy++) vWall(cols, cy);

  return {
    cols, rows, s, t, ox, oy, walls, turn,
    start: cellCenter(0), goal: cellCenter(cm.goal), traps: cm.traps.map(cellCenter),
    fromCanon, toCanon, vecToCanon, vecFromCanon,
  };
}

// ---------- Level flow ----------

function resetBall() {
  ball = { x: maze.start.x, y: maze.start.y, vx: 0, vy: 0, r: maze.s * 0.27 };
}

function startLevel() {
  maze = buildMaze(level);
  resetBall();
  elapsed = 0; timing = false;
  fall = null;
  hudLevel.textContent = 'Level ' + level;
  const best = loadNum('best.' + level, 0);
  hudBest.textContent = best ? '· best ' + best.toFixed(1) + 's' : '';
  hudTime.textContent = '0.0s';
}

function win() {
  state = 'won';
  const key = 'best.' + level;
  const prevBest = loadNum(key, 0);
  const isBest = !prevBest || elapsed < prevBest;
  if (isBest) saveNum(key, elapsed);
  document.getElementById('win-title').textContent = 'Level ' + level + ' done!';
  document.getElementById('win-time').textContent = elapsed.toFixed(1) + ' seconds';
  document.getElementById('win-best').textContent =
    isBest ? (prevBest ? 'New best! (was ' + prevBest.toFixed(1) + 's)' : 'First clear!')
           : 'Best: ' + prevBest.toFixed(1) + 's';
  level += 1;
  saveNum('level', level);
  winEl.classList.remove('hidden');
}

winEl.addEventListener('click', () => {
  winEl.classList.add('hidden');
  startLevel();
  state = 'play';
});

document.getElementById('restart').addEventListener('click', () => {
  if (state !== 'play' && state !== 'falling') return;
  startLevel();
  state = 'play';
});

// ---------- Physics ----------

function collideRect(b, r) {
  const cx = Math.max(r.x, Math.min(b.x, r.x + r.w));
  const cy = Math.max(r.y, Math.min(b.y, r.y + r.h));
  let dx = b.x - cx, dy = b.y - cy;
  let d2 = dx * dx + dy * dy;
  if (d2 >= b.r * b.r) return;
  let nx, ny, pen;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    nx = dx / d; ny = dy / d; pen = b.r - d;
  } else {
    // Centre is inside the wall: push out along the shallowest axis.
    const l = b.x - r.x, rr = r.x + r.w - b.x, t = b.y - r.y, bb = r.y + r.h - b.y;
    const m = Math.min(l, rr, t, bb);
    if (m === l) { nx = -1; ny = 0; } else if (m === rr) { nx = 1; ny = 0; }
    else if (m === t) { nx = 0; ny = -1; } else { nx = 0; ny = 1; }
    pen = m + b.r;
  }
  b.x += nx * pen; b.y += ny * pen;
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    const bounce = 0.35;
    b.vx -= (1 + bounce) * vn * nx;
    b.vy -= (1 + bounce) * vn * ny;
    // A little friction along the wall.
    const tx = -ny, ty = nx;
    const vt = b.vx * tx + b.vy * ty;
    b.vx -= vt * 0.04 * tx; b.vy -= vt * 0.04 * ty;
  }
}

function step(dt) {
  if (state !== 'play') return;
  const scale = Math.min(W, H) / 400;
  const G = 2600 * scale;
  let gx = gravity.x, gy = gravity.y;
  const gl = Math.hypot(gx, gy);
  if (gl < 0.03) { gx = 0; gy = 0; }           // small dead zone so the ball can rest
  else if (gl > 1) { gx /= gl; gy /= gl; }

  const speed = Math.hypot(ball.vx, ball.vy) + G * dt * 0.5;
  const n = Math.min(30, Math.max(1, Math.ceil((speed * dt) / (ball.r * 0.3))));
  const h = dt / n;
  const maxV = 1400 * scale;
  for (let i = 0; i < n; i++) {
    ball.vx += gx * G * h;
    ball.vy += gy * G * h;
    const drag = 1 - 0.9 * h;                   // rolling resistance
    ball.vx *= drag; ball.vy *= drag;
    const v = Math.hypot(ball.vx, ball.vy);
    if (v > maxV) { ball.vx *= maxV / v; ball.vy *= maxV / v; }
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    for (const w of maze.walls) {
      if (ball.x + ball.r < w.x || ball.x - ball.r > w.x + w.w ||
          ball.y + ball.r < w.y || ball.y - ball.r > w.y + w.h) continue;
      collideRect(ball, w);
    }
  }

  if (!timing && Math.hypot(ball.x - maze.start.x, ball.y - maze.start.y) > maze.s * 0.15) timing = true;
  if (timing) elapsed += dt;

  const holeR = maze.s * 0.33;
  if (Math.hypot(ball.x - maze.goal.x, ball.y - maze.goal.y) < holeR - ball.r * 0.25) {
    state = 'falling';
    fall = { x: maze.goal.x, y: maze.goal.y, t: 0, kind: 'goal' };
    return;
  }
  for (const tp of maze.traps) {
    if (Math.hypot(ball.x - tp.x, ball.y - tp.y) < holeR - ball.r * 0.35) {
      state = 'falling';
      fall = { x: tp.x, y: tp.y, t: 0, kind: 'trap' };
      buzz(60);
      return;
    }
  }
}

function updateFall(dt) {
  if (state !== 'falling') return;
  fall.t += dt;
  ball.x += (fall.x - ball.x) * Math.min(1, dt * 14);
  ball.y += (fall.y - ball.y) * Math.min(1, dt * 14);
  if (fall.t > 0.45) {
    if (fall.kind === 'goal') { buzz([30, 40, 30]); win(); }
    else { resetBall(); state = 'play'; }
    fall = null;
  }
}

function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

// ---------- Drawing ----------

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawHole(p, r, goal, time) {
  if (goal) {
    const pulse = 1 + Math.sin(time * 3) * 0.06;
    const glow = ctx.createRadialGradient(p.x, p.y, r * 0.5, p.x, p.y, r * 1.7 * pulse);
    glow.addColorStop(0, 'rgba(255, 209, 102, 0.45)');
    glow.addColorStop(1, 'rgba(255, 209, 102, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.7 * pulse, 0, Math.PI * 2); ctx.fill();
  }
  const g = ctx.createRadialGradient(p.x, p.y - r * 0.2, r * 0.1, p.x, p.y, r);
  g.addColorStop(0, '#000');
  g.addColorStop(0.75, goal ? '#2b2108' : '#050608');
  g.addColorStop(1, goal ? '#7a5c12' : '#2a2f38');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.strokeStyle = goal ? '#ffd166' : '#3b414c';
  ctx.stroke();
}

function draw(time) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#111418';
  ctx.fillRect(0, 0, W, H);
  if (!maze) return;
  const { s, t, ox, oy, cols, rows } = maze;

  // Board floor.
  ctx.fillStyle = '#1c222b';
  roundRect(ox - t, oy - t, cols * s + t * 2, rows * s + t * 2, t);
  ctx.fill();

  // Faint start marker.
  ctx.fillStyle = 'rgba(120, 200, 255, 0.10)';
  ctx.beginPath(); ctx.arc(maze.start.x, maze.start.y, s * 0.36, 0, Math.PI * 2); ctx.fill();

  const holeR = s * 0.33;
  for (const tp of maze.traps) drawHole(tp, holeR, false, time);
  drawHole(maze.goal, holeR, true, time);

  // Walls.
  ctx.fillStyle = '#6f8fd8';
  for (const w of maze.walls) { roundRect(w.x, w.y, w.w, w.h, t / 2); ctx.fill(); }

  // Ball (shrinks when it drops into a hole).
  let r = ball.r;
  if (fall) r *= Math.max(0.05, 1 - fall.t / 0.45);
  const gl = Math.hypot(gravity.x, gravity.y);
  const shx = gl > 0.01 ? (gravity.x / Math.max(1, gl)) * r * 0.35 : 0;
  const shy = gl > 0.01 ? (gravity.y / Math.max(1, gl)) * r * 0.35 : r * 0.15;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath(); ctx.arc(ball.x + shx, ball.y + shy, r * 1.02, 0, Math.PI * 2); ctx.fill();
  const bg = ctx.createRadialGradient(ball.x - r * 0.35, ball.y - r * 0.4, r * 0.08, ball.x, ball.y, r);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.35, '#d7dde6');
  bg.addColorStop(1, '#7c8594');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill();
}

// ---------- Tilt ----------

function screenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  return window.orientation || 0;
}

function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  hasTilt = true;
  const b = (e.beta * Math.PI) / 180, g = (e.gamma * Math.PI) / 180;
  // Gravity projected onto the screen in device-portrait coordinates (y down).
  const sx = Math.sin(g) * Math.cos(b);
  const sy = Math.sin(b);
  const a = (screenAngle() * Math.PI) / 180;
  const tx = sx * Math.cos(a) + sy * Math.sin(a);
  const ty = -sx * Math.sin(a) + sy * Math.cos(a);
  // Boost small tilts so you don't have to hold the phone flat-then-steep.
  const k = 2.2;
  gravity.x = gravity.x * 0.6 + tx * k * 0.4;
  gravity.y = gravity.y * 0.6 + ty * k * 0.4;
}

async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') return;
    }
    window.addEventListener('deviceorientation', onOrientation);
  } catch (err) { /* no tilt: drag and arrow keys still work */ }
}

// Fallbacks without tilt: drag a finger (like a joystick) or hold arrow keys.
let joy = null;
canvas.addEventListener('pointerdown', e => {
  if (hasTilt) return;
  joy = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', e => {
  if (!joy || e.pointerId !== joy.id || hasTilt) return;
  gravity.x = Math.max(-1, Math.min(1, (e.clientX - joy.x) / 70));
  gravity.y = Math.max(-1, Math.min(1, (e.clientY - joy.y) / 70));
});
const endJoy = e => { if (joy && e.pointerId === joy.id) { joy = null; if (!hasTilt) gravity.x = gravity.y = 0; } };
canvas.addEventListener('pointerup', endJoy);
canvas.addEventListener('pointercancel', endJoy);

const keys = new Set();
window.addEventListener('keydown', e => { if (e.key.startsWith('Arrow')) { keys.add(e.key); e.preventDefault(); } });
window.addEventListener('keyup', e => keys.delete(e.key));
function applyKeys() {
  if (hasTilt || joy || !keys.size) { if (!hasTilt && !joy) gravity.x = gravity.y = 0; return; }
  gravity.x = (keys.has('ArrowRight') ? 0.6 : 0) - (keys.has('ArrowLeft') ? 0.6 : 0);
  gravity.y = (keys.has('ArrowDown') ? 0.6 : 0) - (keys.has('ArrowUp') ? 0.6 : 0);
}

document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

// ---------- Setup and main loop ----------

function resize() {
  DPR = window.devicePixelRatio || 1;
  const box = screenBox();
  const nw = box.width, nh = box.height;
  if (!(nw > 0 && nh > 0)) return;
  if (nw === W && nh === H && maze) return;
  W = nw; H = nh;
  // Size the canvas from the window measurement so its buffer and its
  // on-screen size always agree.
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  if (!maze) { startLevel(); return; }

  // Same level, new layout: carry the ball (and any fall) across.
  const old = maze;
  const [bu, bv] = old.toCanon(ball.x, ball.y);
  const [vu, vv] = old.vecToCanon(ball.vx / old.s, ball.vy / old.s);
  const f = fall ? old.toCanon(fall.x, fall.y) : null;
  maze = buildMaze(level);
  const p = maze.fromCanon(bu, bv);
  const [vx, vy] = maze.vecFromCanon(vu, vv);
  ball = { x: p.x, y: p.y, vx: vx * maze.s, vy: vy * maze.s, r: maze.s * 0.27 };
  if (fall) { const fp = maze.fromCanon(f[0], f[1]); fall.x = fp.x; fall.y = fp.y; }
}

// Rotation: iOS settles on the new size a little after the event fires,
// so measure again a few times.
function resizeSoon() {
  resize();
  for (const ms of [100, 300, 700]) setTimeout(resize, ms);
}

let last = 0;
function frame(t) {
  const dt = Math.min(1 / 30, (t - last) / 1000 || 1 / 60);
  last = t;
  applyKeys();
  step(dt);
  updateFall(dt);
  if (state === 'play' || state === 'falling') hudTime.textContent = elapsed.toFixed(1) + 's';
  draw(t / 1000);
  requestAnimationFrame(frame);
}

if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeSoon);
window.addEventListener('resize', resizeSoon);
window.addEventListener('orientationchange', resizeSoon);
resize();
requestAnimationFrame(frame);
if (level > 1) document.getElementById('go').textContent = 'Continue · Level ' + level;

startEl.addEventListener('click', async () => {
  startEl.classList.add('hidden');
  state = 'play';
  await enableTilt();
}, { once: true });
