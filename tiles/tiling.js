// tiling.js: Andrew Bayly's aperiodic pair of convex polygons, built lazily.
//
// 1. hatviz (hatviz.js) builds the hat substitution hierarchy as a DAG of
//    metatiles. Level L has only four nodes (H, T, P, F), so even a very deep
//    hierarchy (and hence a very large patch) costs almost nothing to build.
// 2. Every hat edge is an "a" edge (length 1) or a "b" edge (length sqrt 3).
//    Splitting every position into its a-part and b-part (the grading used in
//    tests/real_tilings.js) and rescaling the parts turns the hat tiling into
//    the combinatorially equivalent tiling by Tile(299,240). Here the grading
//    is attached to each parent-to-child step of the DAG, so it stays local.
// 3. Each Tile(299,240) is cut into the pieces A, B, C, D (pentagons) and H
//    (heptagon) with d = 208, as in the paper.

(function (global) {
  'use strict';

  const PA = 299, PB = 240, PD = 208;   // (a, b, d)
  const S3 = Math.sqrt(3);
  // hatviz hats have a-edges of length 1 and b-edges of sqrt 3 before the
  // 0.5 scale in their placement. After scaling we want a = 299, b = 240.
  const ALPHA = 2 * PA, BETA = (2 * PB) / S3;

  // ---------- small affine helpers (hatviz layout [a b c; d e f]) ----------
  const app = (T, p) => [T[0] * p[0] + T[1] * p[1] + T[2], T[3] * p[0] + T[4] * p[1] + T[5]];
  const lin = (T, p) => [T[0] * p[0] + T[1] * p[1], T[3] * p[0] + T[4] * p[1]];
  const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const det = (T) => T[0] * T[4] - T[1] * T[3];
  const scaleOf = (T) => Math.sqrt(Math.abs(det(T)));
  const mulT = (A, B) => mul(A, B);   // hatviz mul
  const isHat = (g) => g instanceof HatTile;

  // ---------- the hat, graded ----------
  const HAT = hat_outline.map((p) => [p.x, p.y]);
  const HA = [], HB = [];   // a-part and b-part of each hat vertex (vertex 0 = origin)
  (function () {
    let a = [0, 0], b = [0, 0];
    for (let i = 0; i < HAT.length; i++) {
      HA.push(a); HB.push(b);
      const e = sub(HAT[(i + 1) % HAT.length], HAT[i]);
      const L = Math.hypot(e[0], e[1]);
      if (Math.abs(L - S3) < 1e-9) b = add(b, e);
      else if (Math.abs(L - 1) < 1e-9 || Math.abs(L - 2) < 1e-9) a = add(a, e);
      else throw new Error('unexpected hat edge length ' + L);
    }
    if (Math.hypot(...a) > 1e-9 || Math.hypot(...b) > 1e-9) throw new Error('hat a/b parts do not close');
  })();
  // The hat's own outline, deformed to Tile(299,240), before the 0.5 scale.
  const W = HA.map((a, i) => [ALPHA * a[0] + BETA * HB[i][0], ALPHA * a[1] + BETA * HB[i][1]]);

  // ---------- Tile(299,240) and its dissection, from the paper ----------
  function paperTile() {
    const ang = [90, 240, 90, 240, 90, 120, 180, 120, 270, 120, 90, 120, 270, 120];
    const len = [PA, PA, PB, PB, PA, PA, PA, PA, PB, PB, PA, PA, PB, PB];
    const V = [[0, 0]];
    let h = 0;
    for (let i = 0; i < 13; i++) {
      V.push(add(V[i], [len[i] * Math.cos(h), len[i] * Math.sin(h)]));
      h += ((180 - ang[i + 1]) * Math.PI) / 180;
    }
    const unit = (p) => { const L = Math.hypot(p[0], p[1]); return [p[0] / L, p[1] / L]; };
    const rot = (p, t) => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
    const reflect = (p, a, b) => {   // reflect p in the line a-b
      const u = unit(sub(b, a)), v = sub(p, a), k = v[0] * u[0] + v[1] * u[1];
      return [a[0] + 2 * k * u[0] - v[0], a[1] + 2 * k * u[1] - v[1]];
    };
    const P = add(V[11], rotScale(unit(sub(V[12], V[11])), PD));
    const Q = add(V[1], rotScale(rot(unit(sub(V[2], V[1])), (ang[1] / 2) * Math.PI / 180), PD));
    const R = reflect(V[12], V[1], Q);
    const S = reflect(Q, V[3], R);
    function rotScale(u, s) { return [u[0] * s, u[1] * s]; }
    const pieces = {
      A: [V[0], V[1], Q, V[12], V[13]],
      B: [V[1], V[2], V[3], R, Q],
      C: [V[3], V[4], V[5], S, R],
      D: [V[8], V[9], V[10], V[11], P],
      H: [V[7], V[8], P, V[12], Q, R, S],
    };
    return { V, P, Q, R, S, pieces };
  }
  const PAPER = paperTile();

  // Find the rigid motion (maybe a reflection) taking the paper's tile onto W.
  const CORNERS = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13];   // vertex 6 is straight
  const LEAF = (function () {
    const n = W.length;
    const tol = 1e-6 * PA * 2;
    for (const refl of [false, true]) for (let s = 0; s < n; s++) for (const dir of [1, -1]) {
      const map = CORNERS.map((_, j) => W[(((s + dir * j) % n) + n) % n]);
      const p0 = PAPER.V[0], p1 = PAPER.V[1];
      const fix = (p) => (refl ? [p[0], -p[1]] : p);
      const a0 = fix(p0), a1 = fix(p1);
      const t = Math.atan2(map[1][1] - map[0][1], map[1][0] - map[0][0]) - Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
      const c = Math.cos(t), sn = Math.sin(t);
      // W is before hatviz's 0.5 placement scale, so the paper tile is scaled by 2.
      const M = (p) => { const q0 = sub(fix(p), a0), q = [2 * q0[0], 2 * q0[1]]; return [map[0][0] + c * q[0] - sn * q[1], map[0][1] + sn * q[0] + c * q[1]]; };
      if (CORNERS.every((v, j) => dist(M(PAPER.V[v]), map[j]) < tol)) {
        const kinds = { A: 'P', B: 'Pb', C: 'P', D: 'P', H: 'H' };
        return {
          refl,
          pieces: Object.keys(PAPER.pieces).map((k) => ({ name: k, kind: kinds[k], pts: PAPER.pieces[k].map(M) })),
          outline: CORNERS.map((v) => M(PAPER.V[v])),
        };
      }
    }
    throw new Error('hat does not match Tile(299,240)');
  })();

  // ---------- bounding circles ----------
  function circleOfPoints(pts) {
    let c = [0, 0];
    for (const p of pts) c = add(c, p);
    c = [c[0] / pts.length, c[1] / pts.length];
    let r = 0;
    for (const p of pts) r = Math.max(r, dist(p, c));
    return { c, r };
  }
  function circleOfChildren(kids, key) {
    const cs = kids.map((k) => ({ c: app(k.T, k.geom[key].c), r: k.geom[key].r * scaleOf(k.T) }));
    let c = [0, 0];
    for (const k of cs) c = add(c, k.c);
    c = [c[0] / cs.length, c[1] / cs.length];
    let r = 0;
    for (const k of cs) r = Math.max(r, dist(k.c, c) + k.r);
    return { c, r };
  }
  const HAT_CIRCLE = circleOfPoints(HAT);
  const LEAF_CIRCLE = circleOfPoints(LEAF.outline);

  // ---------- grading ----------
  // Collect hat vertices of geom near point q (all in the frame given by M),
  // with their a- and b-parts. gA/gB: graded translation of that frame.
  function collect(geom, M, gA, gB, q, rho, out) {
    if (isHat(geom)) {
      for (let v = 0; v < HAT.length; v++) {
        const p = app(M, HAT[v]);
        if (dist(p, q) < rho) out.push({ p, A: add(lin(M, HA[v]), gA), B: add(lin(M, HB[v]), gB) });
      }
      return;
    }
    geom.children.forEach((ch, k) => {
      const Mk = mulT(M, ch.T);
      const hc = ch.geom._hc;
      if (dist(app(Mk, hc.c), q) > hc.r * scaleOf(Mk) + rho) return;
      const g = geom._g[k];
      collect(ch.geom, Mk, add(lin(M, g.A), gA), add(lin(M, g.B), gB), q, rho, out);
    });
  }


  // Find one hat vertex shared by a hat of subtree X and a hat of subtree Y
  // (both placed in the same frame by Mx / My, with graded translations).
  // Dual-tree search: only pairs of subtrees whose circles touch are opened,
  // nearest pairs first, so it reaches the common boundary quickly.
  function findShared(X, Mx, Ax, Bx, Y, My, Ay, By, budget) {
    if (--budget.n < 0) return null;
    const cx = app(Mx, X._hc.c), rx = X._hc.r * scaleOf(Mx);
    const cy = app(My, Y._hc.c), ry = Y._hc.r * scaleOf(My);
    if (dist(cx, cy) > rx + ry + 1e-6) return null;
    if (isHat(X) && isHat(Y)) {
      for (let u = 0; u < HAT.length; u++) {
        const pu = app(Mx, HAT[u]);
        for (let v = 0; v < HAT.length; v++) {
          const pv = app(My, HAT[v]);
          if (dist(pu, pv) < tolFor(pu)) {
            return {
              x: { p: pu, A: add(lin(Mx, HA[u]), Ax), B: add(lin(Mx, HB[u]), Bx) },
              y: { p: pv, A: add(lin(My, HA[v]), Ay), B: add(lin(My, HB[v]), By) },
            };
          }
        }
      }
      return null;
    }
    // Open the larger subtree (a hat can't be opened).
    const openX = !isHat(X) && (isHat(Y) || rx >= ry);
    const N = openX ? X : Y, M = openX ? Mx : My, A0 = openX ? Ax : Ay, B0 = openX ? Bx : By;
    const other = openX ? cy : cx;
    const kids = N.children.map((ch, k) => {
      const Mk = mulT(M, ch.T);
      return { k, geom: ch.geom, M: Mk, d: dist(app(Mk, ch.geom._hc.c), other),
               A: add(lin(M, N._g[k].A), A0), B: add(lin(M, N._g[k].B), B0) };
    }).sort((p, q) => p.d - q.d);
    for (const c of kids) {
      const r = openX
        ? findShared(c.geom, c.M, c.A, c.B, Y, My, Ay, By, budget)
        : findShared(X, Mx, Ax, Bx, c.geom, c.M, c.A, c.B, budget);
      if (r) return r;
    }
    return null;
  }

  function tolFor(p) { return Math.min(0.1, 1e-6 + 1e-9 * Math.hypot(p[0], p[1])); }

  function gradeNode(node) {
    const kids = node.children;
    const g = new Array(kids.length).fill(null);
    g[0] = { A: [kids[0].T[2], kids[0].T[5]], B: [0, 0] };
    node._g = g;
    let progress = true;
    while (progress && g.some((x) => x === null)) {
      progress = false;
      for (let j = 0; j < kids.length; j++) {
        if (g[j]) continue;
        for (let i = 0; i < kids.length && !g[j]; i++) {
          if (!g[i]) continue;
          const r = findShared(kids[i].geom, kids[i].T, g[i].A, g[i].B,
                               kids[j].geom, kids[j].T, [0, 0], [0, 0], { n: 200000 });
          if (!r) continue;
          g[j] = { A: sub(r.x.A, r.y.A), B: sub(r.x.B, r.y.B) };
          progress = true;
        }
      }
    }
    if (g.some((x) => x === null)) throw new Error('could not grade every child');
    // Tile-space child transforms: same linear part, translation from the grading.
    node._tt = kids.map((k, i) => [k.T[0], k.T[1], ALPHA * g[i].A[0] + BETA * g[i].B[0],
                                   k.T[3], k.T[4], ALPHA * g[i].A[1] + BETA * g[i].B[1]]);
  }

  function prepare(node) {
    if (node._hc) return;
    if (isHat(node)) { node._hc = HAT_CIRCLE; node._tc = LEAF_CIRCLE; return; }
    for (const ch of node.children) prepare(ch.geom);
    node._hc = circleOfChildren(node.children, '_hc');
    gradeNode(node);
    node._tc = circleOfChildren(node.children.map((k, i) => ({ T: node._tt[i], geom: k.geom })), '_tc');
  }

  // Build `levels` levels of the hierarchy and return the top H metatile.
  function build(levels) {
    let tiles = [H_init, T_init, P_init, F_init];
    tiles.forEach(prepare);
    for (let i = 1; i < levels; i++) {
      tiles = constructMetatiles(constructPatch(...tiles));
      tiles.forEach(prepare);
    }
    return tiles[0];
  }

  // Visit every hat whose tile-space circle meets the box [x0,x1]x[y0,y1]
  // (after applying M). Calls fn(M) with the hat's full tile-space transform.
  function visit(node, M, box, fn) {
    const tc = node._tc;
    const c = app(M, tc.c), r = tc.r * scaleOf(M);
    if (c[0] + r < box[0] || c[0] - r > box[2] || c[1] + r < box[1] || c[1] - r > box[3]) return;
    if (isHat(node)) { fn(M); return; }
    const tt = node._tt;
    for (let i = 0; i < tt.length; i++) visit(node.children[i].geom, mulT(M, tt[i]), box, fn);
  }

  global.TilesCore = {
    build, visit, LEAF, PAPER, W, HAT, HA, HB, ALPHA, BETA, app, det, mul: mulT, collect,
  };
})(typeof window !== 'undefined' ? window : globalThis);
