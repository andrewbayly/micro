// tiles.js: draws the tiling and handles dragging, flinging and pinching.

(function () {
  'use strict';
  const C = window.TilesCore;
  const { app, mul, det, LEAF } = C;

  const COLORS = {
    H: '#2f9e5c',    // T0: heptagon
    Hb: '#8fdb9e',   // T0 mirror image
    P: '#2f6cc9',    // T1: pentagon
    Pb: '#93bdf2',   // T1 mirror image
  };
  const LEVELS = 18;   // root patch is millions of tiles across

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  let root;
  try {
    root = C.build(LEVELS);
  } catch (e) {
    const err = document.getElementById('err');
    err.style.display = 'flex';
    err.textContent = 'Could not build the tiling: ' + e.message;
    throw e;
  }

  // Tile(299,240) is about 1100 units across.
  const TILE = 1100;

  // Start near the middle of the root patch, so every direction goes far.
  const start = (function () {
    let node = root, M = [1, 0, 0, 0, 1, 0];
    while (node.children) {
      const c = app(M, node._tc.c);
      let best = 0, bd = Infinity;
      node.children.forEach((ch, i) => {
        const p = app(mul(M, node._tt[i]), ch.geom._tc.c);
        const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
        if (d < bd) { bd = d; best = i; }
      });
      M = mul(M, node._tt[best]);
      node = node.children[best].geom;
    }
    return app(M, LEAF.outline[0]);
  })();

  const cam = { x: start[0], y: start[1], z: 1 };
  let showParents = false;

  function zoomLimits() {
    const span = Math.max(W, H);
    return { min: span / (TILE * 22), max: span / (TILE * 0.8) };
  }

  function resize() {
    DPR = window.devicePixelRatio || 1;
    // Measure the window, not the canvas: after a rotation iOS can still
    // report the canvas at its old size. Then size the canvas to match
    // exactly, so the drawing buffer and the on-screen size always agree.
    const vv = window.visualViewport;
    const w = Math.min(window.innerWidth, vv ? vv.width : Infinity);
    const h = Math.min(window.innerHeight, document.documentElement.clientHeight || Infinity,
                       vv ? vv.height : Infinity);
    if (!(w > 0 && h > 0)) return;
    W = w; H = h;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    if (cam.z === 1) cam.z = Math.min(W, H) / (TILE * 4.5);
    const lim = zoomLimits();
    cam.z = Math.max(lim.min, Math.min(lim.max, cam.z));
    dirty = true;
  }

  // Rotation: iOS settles on the new size a little after the event fires,
  // so measure again a few times.
  function resizeSoon() {
    resize();
    for (const ms of [100, 300, 700]) setTimeout(resize, ms);
  }

  // ---------- drawing ----------
  let dirty = true;

  function draw() {
    const z = cam.z;
    // Tile space (y up) to screen (CSS px, y down). Large translations are
    // folded into this matrix once, so drawing stays precise far from home.
    const M0 = [z, 0, W / 2 - z * cam.x, 0, -z, H / 2 + z * cam.y];
    const paths = { H: new Path2D(), Hb: new Path2D(), P: new Path2D(), Pb: new Path2D() };
    const parents = showParents ? new Path2D() : null;
    const pad = 4;
    C.visit(root, M0, [-pad, -pad, W + pad, H + pad], (M) => {
      // M includes the screen's y-flip (det < 0), so a tile-space proper
      // motion shows up here as det(M) < 0.
      const refl = (det(M) > 0) !== LEAF.refl;
      for (const pc of LEAF.pieces) {
        const mirrored = pc.kind === 'Pb' ? !refl : refl;
        const key = pc.kind === 'H' ? (mirrored ? 'Hb' : 'H') : (mirrored ? 'Pb' : 'P');
        const pts = pc.pts;
        const path = paths[key];
        let p = app(M, pts[0]);
        path.moveTo(p[0], p[1]);
        for (let i = 1; i < pts.length; i++) { p = app(M, pts[i]); path.lineTo(p[0], p[1]); }
        path.closePath();
      }
      if (parents) {
        const o = LEAF.outline;
        let p = app(M, o[0]);
        parents.moveTo(p[0], p[1]);
        for (let i = 1; i < o.length; i++) { p = app(M, o[i]); parents.lineTo(p[0], p[1]); }
        parents.closePath();
      }
    });

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, W, H);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.5, Math.min(1.5, z * 900));
    ctx.strokeStyle = '#0d1a14';
    for (const key of ['H', 'Hb', 'P', 'Pb']) {
      ctx.fillStyle = COLORS[key];
      ctx.fill(paths[key]);
      ctx.stroke(paths[key]);
    }
    if (parents) {
      ctx.lineWidth = Math.max(1.5, Math.min(3.5, z * 2400));
      ctx.strokeStyle = '#0b0d10';
      ctx.stroke(parents);
    }
  }

  // ---------- interaction ----------
  const pointers = new Map();
  let vel = { x: 0, y: 0 }, lastMove = 0;
  let tapStart = null;
  let pinch = null;

  function screenToTile(sx, sy) {
    return [cam.x + (sx - W / 2) / cam.z, cam.y - (sy - H / 2) / cam.z];
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    vel = { x: 0, y: 0 };
    hideHint();
    if (pointers.size === 1) {
      tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
    } else {
      tapStart = null;
      startPinch();
    }
  });

  function startPinch() {
    const [a, b] = [...pointers.values()];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: cam.z, anchor: screenToTile(mx, my) };
  }

  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const nx = e.clientX, ny = e.clientY;
    if (pointers.size === 1) {
      const dx = nx - p.x, dy = ny - p.y;
      cam.x -= dx / cam.z;
      cam.y += dy / cam.z;
      const now = performance.now();
      const dt = Math.max(1, now - lastMove);
      vel = { x: 0.8 * (dx / dt) + 0.2 * vel.x, y: 0.8 * (dy / dt) + 0.2 * vel.y };
      lastMove = now;
      if (tapStart && Math.hypot(nx - tapStart.x, ny - tapStart.y) > 8) tapStart = null;
    }
    p.x = nx; p.y = ny;
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const lim = zoomLimits();
      cam.z = Math.max(lim.min, Math.min(lim.max, pinch.z * (d / pinch.d)));
      // keep the tile point under the fingers' midpoint fixed
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      cam.x = pinch.anchor[0] - (mx - W / 2) / cam.z;
      cam.y = pinch.anchor[1] + (my - H / 2) / cam.z;
    }
    dirty = true;
  });

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size === 1) {
      // went from pinch back to drag: no fling, no tap
      pinch = null;
      vel = { x: 0, y: 0 };
      return;
    }
    if (pointers.size === 0) {
      pinch = null;
      if (tapStart && performance.now() - tapStart.t < 300) {
        showParents = !showParents;
        vel = { x: 0, y: 0 };
        dirty = true;
      } else if (performance.now() - lastMove > 80) {
        vel = { x: 0, y: 0 };   // finger rested before lifting
      }
      tapStart = null;
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // Desktop: mouse wheel zooms, arrow keys pan.
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const anchor = screenToTile(e.clientX, e.clientY);
    const lim = zoomLimits();
    cam.z = Math.max(lim.min, Math.min(lim.max, cam.z * Math.exp(-e.deltaY * 0.0015)));
    cam.x = anchor[0] - (e.clientX - W / 2) / cam.z;
    cam.y = anchor[1] + (e.clientY - H / 2) / cam.z;
    dirty = true;
  }, { passive: false });
  window.addEventListener('keydown', (e) => {
    const step = 120 / cam.z;
    if (e.key === 'ArrowLeft') cam.x -= step;
    else if (e.key === 'ArrowRight') cam.x += step;
    else if (e.key === 'ArrowUp') cam.y += step;
    else if (e.key === 'ArrowDown') cam.y -= step;
    else return;
    dirty = true;
  });

  // ---------- hint ----------
  const hint = document.getElementById('hint');
  let hintTimer = setTimeout(hideHint, 6000);
  function hideHint() {
    clearTimeout(hintTimer);
    hint.style.opacity = '0';
  }

  // ---------- loop ----------
  let last = performance.now();
  function frame(t) {
    const dt = Math.min(50, t - last);
    last = t;
    if (pointers.size === 0 && (Math.abs(vel.x) > 0.01 || Math.abs(vel.y) > 0.01)) {
      cam.x -= (vel.x * dt) / cam.z;
      cam.y += (vel.y * dt) / cam.z;
      const decay = Math.pow(0.995, dt);
      vel.x *= decay; vel.y *= decay;
      dirty = true;
    }
    if (dirty) { dirty = false; draw(); }
    requestAnimationFrame(frame);
  }

  resize();
  window.addEventListener('resize', resizeSoon);
  window.addEventListener('orientationchange', resizeSoon);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resizeSoon);
  requestAnimationFrame(frame);

  // For testing: expose the camera.
  window.__tiles = { cam, root, setParents: (v) => { showParents = v; dirty = true; } };
})();
